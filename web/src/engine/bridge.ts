/** One synchronous sandbox per JS realm. The bytes travel with the app so
 * loading a page never requires another server, filesystem access or a compiler.
 * The host owns I/O. Blood sees only the values passed for this operation. */
export function instantiate(encoded: string) {
  // Avoid building an intermediate JS array of one number per byte on
  // older WebKit builds. A precompiled module can be re-instantiated on trap.
  const source = atob(encoded);
  const binary = new Uint8Array(source.length);
  for (let i = 0; i < source.length; i++) binary[i] = source.charCodeAt(i);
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
  function bytes(name: string, input: Uint8Array, ...args: number[]) {
    return buffer(Math.max(1, input.length), ptr => {
      view(ptr, input.length).set(input);
      return scalar(name, ptr, input.length, ...args);
    });
  }
  function text(name: string, input: string) {
    return bytes(name, encoder.encode(input));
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
  return { scalar, text, bytes, query };
}
