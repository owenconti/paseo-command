import Foundation

let basic = try Options(["Kiteford"], defaultURL: nil)
assert(basic.size == nil && basic.url.port == AppFlavor.port && basic.manageServer)
assert(!basic.front && !basic.background && !basic.urlGiven && basic.info == nil)
let configured = try Options(["Kiteford", "--size", "950x810", "--no-server", "--background",
                              "--url", "http://127.0.0.1:4832/alpha", "--ignore-occlusion", "--info", "/tmp/测试 a.json"])
assert(configured.size == CGSize(width: 950, height: 810))
assert(configured.url.absoluteString == "http://127.0.0.1:4832/alpha" && configured.urlGiven)
assert(configured.info == "/tmp/测试 a.json" && configured.background && configured.ignoreOcclusion)
assert(!configured.manageServer && !configured.front)
assert(configured.restart == ["--no-server", "--background", "--ignore-occlusion", "--info", "/tmp/测试 a.json"])
let invalid = try Options(["Kiteford", "--size", "0x10", "--url", "about:blank"])
assert(invalid.size == nil && invalid.url.port == AppFlavor.port && !invalid.urlGiven)
let large = String(repeating: "🌙", count: 30_000)
let repeated = try Options(["Kiteford", "--info", large])
assert(repeated.info == large && repeated.restart.last == large)
let old = try BloodEngine.shared.get()
do {
    _ = try old.bytes("missing_symbol", Data([1]), capacity: 100)
    assertionFailure("Unexpected success")
} catch BloodEngine.Issue.trap {}
let next = try Options(["Kiteford", "--front"])
assert(next.front)
print("Blood desktop launch checks passed.")
