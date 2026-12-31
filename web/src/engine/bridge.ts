/** One synchronous sandbox per JS realm. The bytes travel with the app so
 * loading a page never requires another server, filesystem access or a compiler.
 * The host owns I/O. Blood sees only the values passed for this operation. */
export function instantiate(encoded: string) {
  const binary = Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
  const module = new WebAssembly.Module(binary);
  const encoder = new TextEncoder();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const create = () => {
    const api = new WebAssembly.Instance(module).exports;
    (api.__wasm_call_ctors as (() => void) | undefined)?.();
    return api;
  };
  let api = create();
  function scalar(name: string, ...args: number[]): number {
    try {
      return (api[name] as (...values: number[]) => number)(...args);
    } catch (cause) {
      // A trap can unwind past the guest allocator. Retire this instance.
      api = create();
      throw new Error("Kiteford engine failed in " + name, { cause });
    }
  }
  function buffer<T>(size: number, run: (address: number) => T) {
    const owner = api;
    const ptr = scalar("blood_alloc", size, 16) >>> 0;
    if (!ptr) throw new RangeError("Kiteford could not allocate " + size + " bytes.");
    try {
      return run(ptr);
    } finally {
      if (owner === api) scalar("blood_free", ptr, size);
    }
  }
  function view(address: number, length: number) {
    // Allocating or running a command can grow memory and detach old views.
    return new Uint8Array((api.memory as WebAssembly.Memory).buffer, address, length);
  }
  function text(name: string, input: string) {
    const bytes = encoder.encode(input);
    return buffer(Math.max(1, bytes.length), ptr => {
      view(ptr, bytes.length).set(bytes);
      return scalar(name, ptr, bytes.length);
    });
  }
  function query<T>(name: string, request: unknown): T {
    const bytes = encoder.encode(JSON.stringify(request));
    return buffer(bytes.length, ptr => {
      view(ptr, bytes.length).set(bytes);
      function execute(capacity: number): string | number {
        return buffer(capacity, out => {
          const n = scalar(name, ptr, bytes.length, out, capacity);
          if (n < 0) return -n;
          if (!n || n > capacity) throw new Error("Invalid Blood request for " + name);
          return decoder.decode(view(out, n));
        });
      }
      const first = execute(Math.max(256, bytes.length));
      const result = typeof first === "number" ? execute(first) : first;
      if (typeof result !== "string") throw new Error("Inconsistent response from " + name);
      return JSON.parse(result) as T;
    });
  }
  return { scalar, text, query };
}
