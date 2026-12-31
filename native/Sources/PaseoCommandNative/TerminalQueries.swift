import Foundation

/// The queries a program asks its terminal (device attributes, cursor position,
/// colours, modes, versions…) in the bytes a `TerminalSession` feeds SwiftTerm,
/// which answers each by typing its reply into the terminal. Two kinds of
/// answer would be typed into the wrong program, so their queries are taken
/// out of the bytes before SwiftTerm sees them (they never change the screen):
///
/// - Those in a replay (the screen sent first on connect): whoever asked them
///   has had its answer long ago, so a fresh one goes to whatever runs now.
/// - Those the daemon answers itself, at once, from its own headless terminal
///   (`@getpaseo/server`'s `terminal.js` and `TerminalInputModeTracker`): DA1
///   (`CSI c`, `CSI 0 c`), `CSI 5 n`, `CSI 6 n`, `CSI ? 6 n`, `OSC 10/11/12;?`
///   and kitty's `CSI ? u`. SwiftTerm's answer would be a second one, a round
///   trip later: nvim asks DA1 as it quits, leaves on the daemon's answer, and
///   SwiftTerm's (`ESC[?65;4;1;2;6;21;22;17;28c`) reached the shell's prompt.
///
/// The others (DA2, DA3, other DSRs, DECRQM, XTVERSION, window reports, OSC 4
/// and other colour queries, XTGETTCAP, DECRQSS) only SwiftTerm answers, so
/// live ones pass through. The filter also notes shell-integration prompt
/// marks (`OSC 633;A|D`, `OSC 133;A|D`): a query before one came from a
/// program that has finished, whose answer the session then drops.
struct TerminalQueryFilter {
    /// What one chunk became: the bytes to feed, and where in them the queries
    /// left for SwiftTerm to answer and the prompt marks fell.
    struct Output: Equatable {
        var bytes: [UInt8] = []
        var queries: [Int] = []
        var prompts: [Int] = []
        /// Queries taken out.
        var removed = 0
    }

    /// Byte 0 carries the historical flag for an incomplete query, then its
    /// bytes. Blood consumes this prefix and the next frame together.
    private var pending = Data([0])

    mutating func reset() { pending = Data([0]) }

    mutating func filter(_ chunk: [UInt8], replay: Bool) -> Output {
        if pending.count == 1 && !chunk.contains(0x1b) { return Output(bytes: chunk) }
        pending[0] |= replay ? 1 : 0
        pending.append(contentsOf: chunk)
        guard let data = try? BloodEngine.shared.get().bytes("kn_vt_filter", pending, capacity: pending.count * 3 + 16),
              data.count >= 12, data[3] == 1 else { return failed() }
        // The 12-byte header comes before any partial sequence, the query
        // and prompt offsets, and finally exactly what SwiftTerm should draw.
        let carry = Int(data[1]) + (Int(data[2]) << 8)
        func word(_ offset: Int) -> Int {
            data.withUnsafeBytes { Int(UInt32(littleEndian: $0.loadUnaligned(fromByteOffset: offset, as: UInt32.self))) }
        }
        let events = word(8)
        let start = 12 + carry
        let text = start + 4 * events
        guard carry <= 516, data.count >= text else { return failed() }
        pending = Data([data[0]])
        pending.append(data[12..<start])
        var result = Output(bytes: Array(data[text...]), removed: word(4))
        for i in 0..<events {
            let event = word(start + 4 * i)
            if event & 1 == 1 { result.prompts.append(event >> 1) }
            else { result.queries.append(event >> 1) }
        }
        return result
    }

    private mutating func failed() -> Output {
        // Never feed a raw replay through on a protocol error.
        reset()
        return Output(bytes: Array("\r\n[Kiteford couldn’t read this terminal frame.]\r\n".utf8))
    }

    static func isReply(_ bytes: ArraySlice<UInt8>) -> Bool {
        guard bytes.first == 0x1b else { return false }
        return (try? BloodEngine.shared.get().bytes("kn_vt_reply", Data(bytes), capacity: 1).first) == 1
    }
}

/// A `TerminalSession`'s queries and SwiftTerm's answers to them: what it feeds
/// (`received`), and what becomes of what SwiftTerm sends (`sent`). Binary
/// frames are counted as the relay counts them, so an answer names the frame
/// its query came in; the relay drops it if a prompt mark has gone out since
/// (`web/server/api/terminals.ts`), and a mark in the same chunk after the
/// query, or in a later one already here, drops it at once.
struct TerminalAnswers {
    /// Between the relay's `replay` and `live` messages.
    var replaying = false
    private var filter = TerminalQueryFilter()
    private var frames = 0
    private var awaiting: [(frame: Int, at: Date, stale: Bool)] = []
    /// For checks: queries taken out, answers sent, answers dropped.
    private(set) var removed = 0, answered = 0, dropped = 0

    enum Outgoing: Equatable {
        /// Typed: sent as it is.
        case key
        /// SwiftTerm's answer to a query that came in frame `frame`.
        case reply(frame: Int)
        /// An answer for a program that has finished.
        case drop
    }

    /// A replay begins: an unfinished sequence from before it goes.
    mutating func beginReplay() {
        replaying = true
        filter.reset()
    }

    /// One binary frame from the relay: the bytes to feed SwiftTerm.
    mutating func received(_ bytes: [UInt8], now: Date = Date()) -> [UInt8] {
        let frame = frames
        frames += 1
        let out = filter.filter(bytes, replay: replaying)
        removed += out.removed
        if !out.prompts.isEmpty { for i in awaiting.indices { awaiting[i].stale = true } }
        for query in out.queries { awaiting.append((frame, now, out.prompts.contains { $0 > query })) }
        return out.bytes
    }

    /// Bytes SwiftTerm sent: a key, or the answer to the oldest query waiting (answers come in order, within moments).
    mutating func sent(_ bytes: ArraySlice<UInt8>, now: Date = Date()) -> Outgoing {
        awaiting.removeAll { now.timeIntervalSince($0.at) > 2 }
        guard !awaiting.isEmpty, TerminalQueryFilter.isReply(bytes) else { return .key }
        let query = awaiting.removeFirst()
        if query.stale { dropped += 1; return .drop }
        answered += 1
        return .reply(frame: query.frame)
    }

    var json: [String: Any] { ["removed": removed, "answered": answered, "dropped": dropped, "frames": frames] }
}
