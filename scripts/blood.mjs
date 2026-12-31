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

const action = process.argv[2] || "build";
if (action === "test") {
  run("test", ...process.argv.slice(3));
} else if (action === "check") {
  run("check");
  run("lint");
} else if (action === "build") {
  mkdirSync(target, { recursive: true });
  mkdirSync(generated, { recursive: true });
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
  const names = new Set(WebAssembly.Module.exports(wasm).map(e => e.name).filter(n => n.startsWith("kf_")));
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
    if (args === slice + ", uint8_t *output_ptr, size_t output_len" && type === "int32_t") {
      lines.push(prefix + '<T>(request: unknown): T => runtime.query<T>(' + fn + ', request);');
    } else if (args === slice) {
      lines.push(prefix + '(input: string) => ' + (type === "bool" ? "!!" : "") + 'runtime.text(' + fn + ', input);');
    } else {
      if (!["bool", "int32_t", "uint32_t", "double"].includes(type)) throw new Error("Unsupported result for " + symbol);
      const params = args === "void" ? [] : args.split(", ").map(arg => {
        const [, kind, key] = /^(bool|int32_t|uint32_t|double) (\w+)$/.exec(arg) ?? [];
        if (!key) throw new Error("Unsupported Blood argument " + arg + " in " + symbol);
        return [key, kind === "bool" ? "boolean" : "number"];
      });
      const signature = params.map(([key, t]) => key + ": " + t).join(", ");
      const values = params.map(([key, t]) => t === "boolean" ? "+" + key : key);
      lines.push(prefix + '(' + signature + ') => ' + (type === "bool" ? "!!" : "") +
        'runtime.scalar(' + [fn, ...values].join(", ") + ')' + (type === "uint32_t" ? " >>> 0" : "") + ';');
    }
  }
  if (names.size || lines.length === 3) throw new Error("Incomplete Blood bindings " + [...names]);
  const out = join(generated, "engine.ts");
  const source = lines.join("\n") + "\n";
  if (!existsSync(out) || readFileSync(out, "utf8") !== source) {
    const tmp = out + "." + process.pid;
    writeFileSync(tmp, source);
    renameSync(tmp, out);
  }
  console.log("Kiteford · " + (lines.length - 3) + " Blood exports · " + bytes.length + " bytes");
} else throw new Error("Expected build, check or test");
