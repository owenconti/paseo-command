import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/** All hosts must ship the same program. Inspect only the UI chunks reached
 * from this index. A running Dev app can keep older chunks alongside them. */
export function verifyEngine(engine, ui, server) {
  const bytes = readFileSync(engine);
  const code = bytes.toString("base64");
  const module = new WebAssembly.Module(bytes);
  const symbols = new Set(WebAssembly.Module.exports(module).map(e => e.name));
  if (WebAssembly.Module.imports(module).length) throw new Error("The Blood engine has host imports.");
  for (const symbol of ["kf_startup", "kf_shortcut", "kf_server_owner", "kf_runtime_plan", "kf_terminal_font", "kn_vt_filter", "kn_vt_reply", "kf_route", "kf_cli"])
    if (!symbols.has(symbol)) throw new Error("Missing Blood entry point " + symbol);
  const index = readFileSync(join(ui, "index.html"), "utf8");
  const scripts = [...index.matchAll(/(?:src|href)="\/?(assets\/[\w.-]+\.js)"/g)].map(m => m[1]);
  if (!scripts.some(file => readFileSync(join(ui, file)).includes(code)))
    throw new Error("The web UI uses a different Blood program. Run npm run app:update.");
  for (const file of ["server.mjs", "headless.mjs"]) {
    if (!readFileSync(join(server, file)).includes(code))
      throw new Error(file + " uses a different Blood program. Run npm run app:update.");
  }
}

if (fileURLToPath(import.meta.url) === process.argv[1]) {
  const root = fileURLToPath(new URL("../..", import.meta.url));
  verifyEngine(join(root, "blood/target/engine.wasm"), join(root, "web/dist"), join(root, "web/dist-server"));
  console.log("The desktop, web UI, server and CLI share the same Blood build.");
}
