// Prepare the official CLI for an offline, Apple Silicon installation. Keep
// this dependency tree separate from the app's existing client SDK. No package
// install scripts run at build or launch. Native binaries are signed by bundle.sh.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync,
  renameSync, rmSync, writeFileSync,
} from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const native = fileURLToPath(new URL("..", import.meta.url));
const runtime = join(native, "runtime");
const target = process.argv[2];
const release = process.argv[3] === "release";
if (!target || basename(target) !== "daemon" || process.platform !== "darwin" || process.arch !== "arm64")
  throw new Error("Pass the Resources/daemon output folder on an Apple silicon Mac.");
const json = path => JSON.parse(readFileSync(path, "utf8"));
const manifest = json(join(runtime, "package.json"));
const lock = json(join(runtime, "package-lock.json"));
const version = manifest.dependencies["@getpaseo/cli"];
const web = json(join(native, "../web/package.json"));
if (web.dependencies["@getpaseo/client"] !== version || web.devDependencies["@getpaseo/plugin"] !== version)
  throw new Error("Build the client, plugin API and private daemon against the same Paseo version.");
for (const [path, record] of Object.entries(lock.packages)) {
  if (path && (!record.resolved?.startsWith("https://registry.npmjs.org/") || !record.integrity?.startsWith("sha512-")))
    throw new Error("Expected a pinned npm package with integrity for " + path);
}
for (const name of ["cli", "server", "protocol", "client"]) {
  if (lock.packages["node_modules/@getpaseo/" + name]?.version !== version)
    throw new Error("Paseo packages must agree on version " + version);
}

const digest = createHash("sha256").update(JSON.stringify([manifest, lock])).digest("hex");
const cache = join(native, ".cache", "runtime");
mkdirSync(cache, { recursive: true });
// A distributable build always stages a new, integrity-checked dependency
// tree. Only dev builds can reuse the local install between iterations.
const fresh = release ? mkdtempSync(join(cache, "release-")) : undefined;
if (fresh) process.on("exit", () => rmSync(fresh, { recursive: true, force: true }));
const installed = join(fresh ?? cache, digest);
if (!existsSync(installed)) {
  const stage = mkdtempSync(join(cache, "install-"));
  try {
    for (const file of ["package.json", "package-lock.json"]) cpSync(join(runtime, file), join(stage, file));
    execFileSync("npm", [
      "ci", "--ignore-scripts", "--no-bin-links", "--no-audit", "--no-fund", "--prefer-offline",
      "--omit=dev", "--omit=optional",
    ], { cwd: stage, stdio: "inherit" });
    renameSync(stage, installed);
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}

const modules = join(installed, "node_modules");
const copy = join(target, "node_modules");
const filter = path => {
  const file = relative(modules, path);
  // node-pty ships every platform in one tarball. This bundle is arm64 only.
  if (/^node-pty\/(?:third_party|src|scripts|prebuilds\/(?!darwin-arm64(?:\/|$)))/.test(file)) return false;
  if (/\.d\.(?:ts|mts|cts)$|\.map$|(^|\/)\.package-lock\.json$/.test(file)) return false;
  return true;
};
// Copy only the declared plugin sources. The daemon loads its own SDK and
// Zod. No plugin installation scripts or development dependencies ship.
const extensions = {
  "bot-memory": [],
  "visual-replies": [],
  "host-stats": [],
  "language-servers": ["server/session.ts"],
  "bot-mail": ["server/context.ts", "server/delivery.ts", "server/mailbox.ts", "server/profile.ts", "shared/mail.ts"],
  "thread-move": ["server/git.ts"],
};
const hash = createHash("sha256").update(digest).update(readFileSync(fileURLToPath(import.meta.url)));
const content = new Map();
for (const [id, extra] of Object.entries(extensions)) {
  const base = id === "bot-mail" || id === "thread-move" ? "plugins" : "web/extensions";
  const source = join(native, "..", base, id);
  if (json(join(source, "paseo-plugin.json")).id !== id) throw new Error("Unexpected extension " + id);
  for (const file of ["paseo-plugin.json", "index.server.ts", ...extra]) {
    const path = join(source, file);
    if (!lstatSync(path).isFile()) throw new Error("Expected an ordinary file " + file);
    const bytes = readFileSync(path);
    const destination = join("extensions", id, file);
    hash.update(destination).update(bytes);
    content.set(destination, bytes);
  }
}
// The runtime also redistributes native libraries and SDKs whose npm
// tarballs link to upstream licenses without shipping those files.
const licenses = {
  "@esbuild/darwin-arm64": ["node_modules/esbuild/LICENSE.md"],
  "@opencode-ai/sdk": ["licenses/opencode.txt"],
  "@opencode/client": ["licenses/opencode.txt"],
  "@opencode/protocol": ["licenses/opencode.txt"],
  "@opencode/schema": ["licenses/opencode.txt"],
  "sherpa-onnx-node": ["licenses/sherpa-onnx.txt"],
  "sherpa-onnx-darwin-arm64": ["licenses/sherpa-onnx.txt", "licenses/onnxruntime.txt", "licenses/onnxruntime-notices.txt"],
};
for (const file of new Set(Object.values(licenses).flat())) {
  if (!file.startsWith("licenses/")) continue;
  const bytes = readFileSync(join(native, "../licenses/runtime", basename(file)));
  hash.update(file).update(bytes);
  content.set(file, bytes);
}
const build = hash.digest("hex");
const previous = join(target, "lock.sha256");
if (release || !(existsSync(previous) && readFileSync(previous, "utf8") === build && existsSync(copy))) {
  mkdirSync(dirname(target), { recursive: true });
  const stage = mkdtempSync(join(dirname(target), ".runtime-"));
  try {
    cpSync(modules, join(stage, "node_modules"), { recursive: true, filter });
    for (const [name, bytes] of content) {
      mkdirSync(dirname(join(stage, name)), { recursive: true });
      writeFileSync(join(stage, name), bytes);
    }
    const packages = [];
    for (const [path, row] of Object.entries(lock.packages)) {
      if (!path || !existsSync(join(stage, path, "package.json"))) continue;
      const info = json(join(stage, path, "package.json"));
      if (info.version !== row.version) throw new Error("Unexpected dependency version in " + path);
      const notices = readdirSync(join(stage, path)).filter(name => /^(licen[cs]e|copying|notice|copyright)/i.test(name))
        .map(name => join(path, name));
      if (info.name === "cookie-signature") notices.push(join(path, "Readme.md"));
      if (Object.hasOwn(licenses, info.name)) notices.push(...licenses[info.name]);
      if (!notices.length || notices.some(file => !existsSync(join(stage, file))))
        throw new Error("Check license files for " + info.name);
      packages.push({ name: info.name, version: info.version, license: info.license, source: row.resolved, notices });
    }
    writeFileSync(join(stage, "notices.json"), JSON.stringify(packages, null, 2) + "\n");
    cpSync(join(native, "../licenses/paseo.txt"), join(stage, "LICENSE-Paseo"));
    writeFileSync(join(stage, "lock.sha256"), build);
    // Keep any live daemon working until its replacement is fully staged.
    const old = target + ".previous";
    rmSync(old, { recursive: true, force: true });
    if (existsSync(target)) renameSync(target, old);
    try {
      renameSync(stage, target);
    } catch (error) {
      if (existsSync(old)) renameSync(old, target);
      throw error;
    }
    rmSync(old, { recursive: true, force: true });
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}
for (const file of [
  "@getpaseo/cli/dist/index.js", "@getpaseo/server/dist/scripts/supervisor-entrypoint.js", "@getpaseo/server/dist/server/server/daemon-instance.js",
  "node-pty/prebuilds/darwin-arm64/spawn-helper", "node-pty/prebuilds/darwin-arm64/pty.node",
  "@esbuild/darwin-arm64/bin/esbuild", "sherpa-onnx-darwin-arm64/sherpa-onnx.node",
]) if (!existsSync(join(copy, file))) throw new Error("Missing daemon dependency " + file);
for (const [name, bytes] of content)
  if (!readFileSync(join(target, name)).equals(bytes)) throw new Error("Unexpected runtime content " + name);
if (existsSync(join(copy, "@anthropic-ai/claude-agent-sdk-darwin-arm64")))
  throw new Error("A provider CLI was included. Check npm's optional dependency settings.");
console.log("Paseo daemon " + version + " ready for signing.");
