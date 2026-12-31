import Foundation
import JavaScriptCore

/// The desktop host loads the same import-free Blood module as the page
/// and daemon adapter. JavaScriptCore runs it in a private context without
/// WebKit, a DOM or any bridge back to the app.
final class BloodEngine {
    enum Issue: Error {
        case missing, invalid, memory, trap, response
    }
    private let lock = NSLock()
    private let context: JSContext
    private let create: JSValue
    private var api: JSValue
    static let shared = Result { try BloodEngine() }

    init() throws {
        let url: URL
        if let packaged = Bundle.main.url(forResource: "engine", withExtension: "wasm", subdirectory: "blood") {
            url = packaged
        } else {
            // Swift scripts and compiled unit tests run outside any app.
            // A packaged build never loads code from the working directory.
            guard Bundle.main.bundleURL.pathExtension != "app" else { throw Issue.missing }
            let cwd = URL(fileURLWithPath: FileManager.default.currentDirectoryPath)
            url = (cwd.lastPathComponent == "native" ? cwd.deletingLastPathComponent() : cwd)
                .appendingPathComponent("blood/target/engine.wasm")
        }
        let data = try Data(contentsOf: url, options: .mappedIfSafe)
        guard let js = JSContext(),
              let input = js.evaluateScript("new Uint8Array(\(data.count))"),
              let pointer = JSObjectGetTypedArrayBytesPtr(js.jsGlobalContextRef, input.jsValueRef, nil)
        else { throw Issue.invalid }
        data.copyBytes(to: pointer.assumingMemoryBound(to: UInt8.self), count: data.count)
        guard let load = js.evaluateScript("""
          bytes => {
            const module = new WebAssembly.Module(bytes);
            if (WebAssembly.Module.imports(module).length) throw new Error("Unexpected import");
            return () => {
              const api = new WebAssembly.Instance(module).exports;
              api.__wasm_call_ctors?.();
              return (name, input, capacity) => {
                if (!/^(?:kf|kn)_/.test(name)) throw new Error("Unknown command");
                const size = Math.max(1, input.byteLength);
                const ptr = api.blood_alloc(size, 16) >>> 0;
                if (!ptr) throw new Error("Input too large");
                new Uint8Array(api.memory.buffer, ptr, size).set(input);
                for (let attempt = 0; attempt < 2; attempt++) {
                  const out = api.blood_alloc(capacity, 16) >>> 0;
                  if (!out) throw new Error("Output too large");
                  const n = api[name](ptr, input.byteLength, out, capacity);
                  if (!n || n > capacity) throw new Error("Invalid response");
                  if (n > 0) {
                    const bytes = new Uint8Array(api.memory.buffer, out, n).slice();
                    api.blood_free(out, capacity);
                    api.blood_free(ptr, size);
                    return bytes;
                  }
                  api.blood_free(out, capacity);
                  capacity = -n;
                }
                throw new Error("Response size changed");
              };
            };
          }
        """), let make = load.call(withArguments: [input]),
              let engine = make.call(withArguments: []),
              engine.isObject, js.exception == nil
        else { throw Issue.invalid }
        context = js
        create = make
        api = engine
    }

    /// A typed request enters the same UTF-8 interface as a web or SDK call.
    static func query<Input: Encodable, Output: Decodable>(_ name: String, _ input: Input, as: Output.Type) throws -> Output {
        let body = try JSONEncoder().encode(input)
        let reply = try shared.get().bytes(name, body, capacity: max(512, body.count))
        return try JSONDecoder().decode(Output.self, from: reply)
    }

    /// Only ordinary typed arrays cross this boundary. JavaScriptCore
    /// owns WebAssembly.Memory and may replace its backing buffer on growth.
    func bytes(_ name: String, _ input: Data, capacity: Int) throws -> Data {
        lock.lock()
        defer { lock.unlock() }
        guard capacity > 0, capacity < Int(Int32.max), input.count < Int(Int32.max),
              let buffer = JSObjectMakeTypedArray(context.jsGlobalContextRef, kJSTypedArrayTypeUint8Array, input.count, nil),
              let value = JSValue(jsValueRef: buffer, in: context)
        else { throw Issue.memory }
        if !input.isEmpty {
            guard let ptr = JSObjectGetTypedArrayBytesPtr(context.jsGlobalContextRef, buffer, nil) else { throw Issue.memory }
            input.copyBytes(to: ptr.assumingMemoryBound(to: UInt8.self), count: input.count)
        }
        do {
            guard let result = api.call(withArguments: [name, value, capacity]), context.exception == nil,
                  result.isObject else { throw Issue.trap }
            let n = JSObjectGetTypedArrayByteLength(context.jsGlobalContextRef, result.jsValueRef, nil)
            guard n > 0, let ptr = JSObjectGetTypedArrayBytesPtr(context.jsGlobalContextRef, result.jsValueRef, nil)
            else { throw Issue.response }
            return withExtendedLifetime(result) { Data(bytes: ptr, count: n) }
        } catch {
            // A trap can unwind the guest past an allocation. Release that
            // entire instance instead of touching its allocator again.
            context.exception = nil
            if let next = create.call(withArguments: []), next.isObject { api = next }
            throw error
        }
    }
}
