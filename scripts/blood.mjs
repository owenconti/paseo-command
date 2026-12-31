// Build one import-free Blood engine for React and the bundled Node host.
// Generate bindings from Blood's own header so a changed signature cannot
// silently leave the host passing its arguments in the old order.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const cwd = fileURLToPath(new URL("../blood", import.meta.url));
const bin = (name, paths) => paths.find(p => p && existsSync(p)) || name;
const blood = process.env.BLOOD_BIN || bin("blood", [join(homedir(), ".blood/bin/blood")]);
const target = join(cwd, "target");
const generated = resolve(cwd, "../web/.blood");
const env = { ...process.env };
function run(...args) {
  const { status, error } = spawnSync(blood, args, { cwd, env, stdio: "inherit" });
  if (error) {
    console.error("Blood is required to build Kiteford. Install the pinned version from blood-lang.org or set BLOOD_BIN.");
    throw error;
  }
  if (status !== 0) process.exit(status ?? 1);
}

// Compile-time only. JSON schema comes from the very same records the
// guest decodes. This covers defaulted fields, nested arrays and Options
// without a second handwritten catalog of TypeScript request shapes.
function requestTypes() {
  const tool = join(target, "contracts");
  run("build", "kiteford.contracts.main", "--dev", "-o", tool);
  const result = spawnSync(tool, [], { cwd, encoding: "utf8", maxBuffer: 4 * 1024 * 1024 });
  if (result.error || result.status !== 0) throw result.error ?? new Error(result.stderr);
  const { properties } = JSON.parse(result.stdout);
  return new Map(Object.entries(properties));
}
function typeOf(schema) {
  if (Array.isArray(schema.type)) return schema.type.map(type => typeOf({ ...schema, type })).join(" | ");
  switch (schema.type) {
    case "integer": case "number": return "number";
    case "string": case "boolean": case "null": return schema.type;
    case "array": return "ReadonlyArray<" + typeOf(schema.items) + ">";
    case "object": {
      const fields = Object.entries(schema.properties ?? {}).map(([key, field]) =>
        JSON.stringify(key) + (schema.required?.includes(key) ? "" : "?") + ": " + typeOf(field));
      return "{ " + fields.join("; ") + " }";
    }
    default: throw new Error("Unsupported Blood schema " + JSON.stringify(schema));
  }
}

const action = process.argv[2] || "build";
if (action === "test") {
  run("test", ...process.argv.slice(3));
} else if (action === "check") {
  run("check");
  run("lint");
} else if (action === "build") {
  mkdirSync(target, { recursive: true });
  mkdirSync(generated, { recursive: true });
  const requests = requestTypes();
  // Xcode's clang doesn't include WebAssembly. Prefer Homebrew LLVM on Mac.
  if (process.platform === "darwin") {
    env.BLOOD_CC ||= bin("clang", ["/opt/homebrew/opt/llvm/bin/clang", "/usr/local/opt/llvm/bin/clang"]);
    env.BLOOD_WASM_LD ||= bin("wasm-ld", ["/opt/homebrew/opt/lld/bin/wasm-ld", "/usr/local/opt/lld/bin/wasm-ld"]);
  }
  run("build", "kiteford", "--target", "wasm32-unknown-unknown", "--emit", "cdylib",
    "--release", "--opt", "z", "--emit-header", "target/engine.h", "-o", "target/engine.wasm");
  const bytes = readFileSync(join(target, "engine.wasm"));
  const wasm = new WebAssembly.Module(bytes);
  if (WebAssembly.Module.imports(wasm).length) throw new Error("The engine may not import host functions.");
  const header = readFileSync(join(target, "engine.h"), "utf8");
  const exported = WebAssembly.Module.exports(wasm).map(e => e.name);
  const names = new Set(exported.filter(n => n.startsWith("kf_")));
  const native = new Set(exported.filter(n => n.startsWith("kn_")));
  for (const symbol of ["kn_vt_filter", "kn_vt_reply"]) {
    if (!native.has(symbol) || !header.includes("extern int32_t " + symbol +
      "(const uint8_t *input_ptr, size_t input_len, uint8_t *output_ptr, size_t output_len);"))
      throw new Error("Missing native binary interface " + symbol);
  }
  const lines = [
    "// Generated from blood/src by scripts/blood.mjs.",
    'import { instantiate } from "../src/engine/bridge";',
    'const runtime = instantiate("' + bytes.toString("base64") + '");',
  ];
  const slice = "const uint8_t *input_ptr, size_t input_len";
  for (const [, type, symbol, args] of header.matchAll(/^extern (\w+) (kf_\w+)\(([^)]*)\);/gm)) {
    if (!names.delete(symbol)) throw new Error("Missing Blood export " + symbol);
    const name = symbol.slice(3).replace(/_(\w)/g, (_, c) => c.toUpperCase());
    const prefix = "export const " + name + " = ";
    const fn = JSON.stringify(symbol);
    const cast = expression => {
      if (type === "bool") return "!!" + expression;
      if (type === "uint32_t") return expression + " >>> 0";
      if (type === "int32_t" || type === "double") return expression;
      throw new Error("Unsupported result for " + symbol);
    };
    if (args === slice + ", uint8_t *output_ptr, size_t output_len" && type === "int32_t") {
      const schema = requests.get(symbol);
      if (!schema) throw new Error("Declare the request for " + symbol + " in contracts.blood");
      requests.delete(symbol);
      lines.push(prefix + "<T>(request: " + typeOf(schema) + "): T => runtime.query<T>(" + fn + ", request);");
    } else if (args === slice + ", int32_t previous") {
      lines.push(prefix + "(input: Uint8Array, previous: number) => " +
        cast("runtime.bytes(" + fn + ", input, previous)") + ";");
    } else if (args === slice) {
      lines.push(prefix + '(input: string) => ' + cast('runtime.text(' + fn + ', input)') + ';');
    } else {
      const params = args === "void" ? [] : args.split(", ").map(arg => {
        const [, kind, key] = /^(bool|int32_t|uint32_t|double) (\w+)$/.exec(arg) ?? [];
        if (!key) throw new Error("Unsupported Blood argument " + arg + " in " + symbol);
        return [key, kind === "bool" ? "boolean" : "number"];
      });
      // Consecutive boolean parameters look identical at a JS call site.
      // Keep their names on the host while preserving the scalar Wasm ABI.
      const named = params.filter(([, t]) => t === "boolean").length > 1;
      const fields = params.map(([key, t]) => key + ": " + t).join(", ");
      const signature = named ? "args: { " + fields + " }" : fields;
      const values = params.map(([key, t]) => (t === "boolean" ? "+" : "") + (named ? "args." : "") + key);
      lines.push(prefix + "(" + signature + ") => " + cast("runtime.scalar(" + [fn, ...values].join(", ") + ")") + ";");
    }
  }
  if (requests.size) throw new Error("No Blood exports for " + [...requests.keys()]);
  if (names.size || lines.length === 3) throw new Error("Incomplete Blood bindings " + [...names]);
  const out = join(generated, "engine.ts");
  const source = lines.join("\n") + "\n";
  if (!existsSync(out) || readFileSync(out, "utf8") !== source) {
    const tmp = out + "." + process.pid;
    writeFileSync(tmp, source);
    renameSync(tmp, out);
  }
  console.log("Kiteford · " + (lines.length - 3 + native.size) + " Blood exports · " + bytes.length + " bytes");
} else throw new Error("Expected build, check or test");
