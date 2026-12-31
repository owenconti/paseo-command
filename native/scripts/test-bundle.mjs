// Checks the built app bundles: each flavour carries an Apple silicon Node of the pinned version,
// the server and the page, with the right identity, and verifies as signed.
import { existsSync, lstatSync, mkdirSync, mkdtempSync, writeFileSync, readFileSync, rmSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { verifyEngine } from './verify-engine.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const run = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const pinned = JSON.parse(readFileSync(join(root, 'native/node-version.json'), 'utf8')).version;
const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;
const flavours = [
  { flavour: 'dev', dir: 'native/build/Paseo Command Dev.app', id: 'io.github.owenconti.paseo-command.dev', name: 'Kiteford Dev', port: '4321' },
  { flavour: 'release', dir: 'native/release/Paseo Command.app', id: 'io.github.owenconti.paseo-command', name: 'Kiteford', port: '4310' },
];

const requireRelease = process.argv.includes('--release');
let checked = 0;
const failures = [];
for (const f of flavours) {
  if (requireRelease && f.flavour !== 'release') continue;
  const app = join(root, f.dir);
  if (!existsSync(app)) {
    if (requireRelease) throw new Error('Missing release app');
    console.log('skip ' + f.dir + ': not built'); continue;
  }
  const key = k => { try { return run('/usr/libexec/PlistBuddy', ['-c', `Print :${k}`, join(app, 'Contents/Info.plist')]); } catch { return '<missing>'; } };
  // An app from before the flavours (the old checkout app) is not one of these bundles.
  if (!requireRelease && key('PaseoCommandFlavor') === '<missing>') {
    console.log('skip ' + f.dir + ': no PaseoCommandFlavor (an older build)'); continue;
  }
  // An old published release can coexist with a current Dev app in the same
  // checkout. Its original artifact predates the private runtime. The release
  // pipeline always checks its new artifact in strict mode below.
  if (!requireRelease && f.flavour === 'release' && key('CFBundleName') === 'Paseo Command' &&
      Number(key('CFBundleVersion')) < Number(run('git', ['-C', root, 'rev-list', '--count', 'HEAD']))) {
    console.log('skip ' + f.dir + ': archived pre-Kiteford release'); continue;
  }
  const check = (label, ok, detail = '') => { if (!ok) failures.push(`${f.dir}: ${label} ${detail}`.trim()); };
  const res = join(app, 'Contents/Resources');
  const node = join(res, 'node/node');
  check('node exists', existsSync(node));
  if (existsSync(node)) {
    const archs = run('lipo', ['-archs', node]).split(/\s+/).filter(Boolean);
    check('node is Apple silicon only', archs.length === 1 && archs[0] === 'arm64', `(${archs})`);
    check('node version', run(node, ['--version']) === `v${pinned}`, `(want v${pinned})`);
  }
  const engineFile = join(res, 'blood/engine.wasm');
  if (existsSync(engineFile)) {
    const bytes = readFileSync(engineFile);
    if (requireRelease)
      check('the bundled engine is the one just built', bytes.equals(readFileSync(join(root, 'blood/target/engine.wasm'))));
    try { verifyEngine(engineFile, join(res, 'ui'), join(res, 'server')); }
    catch (error) { check('all four hosts use one Blood program', false, error.message); }
  } else check('Blood desktop engine is bundled', false);
  check('server.mjs', existsSync(join(res, 'server/server.mjs')));
  // Headless mode's command-line tool and what it runs (web/server/headless.ts).
  check('server/headless.mjs', existsSync(join(res, 'server/headless.mjs')));
  const cli = join(res, 'bin/paseo-command');
  check('bin/paseo-command is executable', existsSync(cli) && (statSync(cli).mode & 0o111) !== 0);
  if (existsSync(cli)) {
    let help = '';
    try { help = run(cli, ['help']); } catch (e) { help = String(e.stderr ?? e); }
    check('paseo-command help', help.includes('kiteford install'), `(got ${help.slice(0, 120)})`);
  }
  check('ui/index.html', existsSync(join(res, 'ui/index.html')));
  check('the product CLI can run', run(join(res, 'bin/kiteford'), ['help']).includes('kiteford install'));
  const runtime = join(res, 'daemon');
  const daemonCli = join(res, 'bin/paseo');
  const runtimeVersion = JSON.parse(readFileSync(join(root, 'native/runtime/package.json'), 'utf8')).dependencies['@getpaseo/cli'];
  const temp = mkdtempSync(join(tmpdir(), 'kiteford bundle '));
  try {
    // No developer PATH, global Node, current agent or real Paseo home. The
    // only calls into the CLI are read-only. Lifecycle tests use fakes.
    const isolated = (cmd, args) => execFileSync(cmd, args, {
      env: { PATH: '/usr/bin:/bin', HOME: temp, PASEO_HOME: join(temp, 'empty') },
      timeout: 15000, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
    check('offline Paseo CLI version', isolated(daemonCli, ['--version']) === runtimeVersion);
    const status = JSON.parse(isolated(daemonCli, ['status', '--json']));
    check('bundled CLI discovers an isolated home', status.localDaemon === 'stopped' &&
      status.pid === null && status.listen === null && status.desktopManaged === false);
    const launcher = join(res, 'bin/kiteford');
    check('CLI entry point runs without an installed Paseo', isolated(launcher, ['cli', '--version']) === runtimeVersion);
    const home = join(temp, 'Library/Application Support', f.flavour === 'dev' ? 'Paseo Command Dev' : 'Paseo Command', 'daemon');
    mkdirSync(home, { recursive: true });
    writeFileSync(join(home, 'config.json'), JSON.stringify({daemon: {listen: '127.0.0.1:0', relay: {enabled: false}}}));
    const own = JSON.parse(isolated(launcher, ['cli', 'status', '--json']));
    check('the user command selects this app’s home, even when another home is set', own.localDaemon === 'stopped' &&
      own.configuredListen === '127.0.0.1:0' && own.desktopManaged === false && own.pid === null);
    check('supervisor entrypoint', existsSync(join(runtime, 'node_modules/@getpaseo/server/dist/scripts/supervisor-entrypoint.js')));
    check('worker entrypoint', existsSync(join(runtime, 'node_modules/@getpaseo/server/dist/server/server/daemon-worker.js')));
    // Load the server's startup dependency graph, without calling its factory
    // or opening a listener. Verify the actual runtime's interpretation of
    // our private configuration, including a random loopback port.
    const startup = isolated(node, ['--input-type=module', '-e', [
      'import { pathToFileURL } from "node:url";',
      'import { readFileSync } from "node:fs";',
      'const base = pathToFileURL(process.argv[1] + "/node_modules/@getpaseo/server/dist/server/server/");',
      'const { createPaseoDaemon, parseListenString } = await import(new URL("bootstrap.js", base));',
      'const { resolveConfigFromPersisted } = await import(new URL("config.js", base));',
      'const data = JSON.parse(readFileSync(process.argv[2] + "/config.json", "utf8"));',
      'const config = resolveConfigFromPersisted(process.argv[2], data, {env: {}});',
      'const listen = parseListenString(config.listen);',
      'if (typeof createPaseoDaemon !== "function" || config.relayEnabled || config.pluginsEnabled ||',
      '    listen.type !== "tcp" || listen.host !== "127.0.0.1" || listen.port !== 0) process.exit(1);',
      'console.log("ok");',
    ].join(" "), runtime, home]);
    check('offline daemon startup dependencies and private listener configuration', startup === 'ok');
    // The CLI pins older transitive libraries. Check the actual Paseo code
    // that consumes the updated Markdown parser, HTML parser and UUID API.
    const formats = isolated(node, ['--input-type=module', '-e', [
      'import { pathToFileURL } from "node:url";',
      'import assert from "node:assert/strict";',
      'const base = pathToFileURL(process.argv[1] + "/node_modules/@getpaseo/server/dist/server/server/");',
      'const search = await import(new URL("agent/timeline/internal/search.js", base));',
      'const omp = await import(new URL("agent/providers/omp/html-form.js", base));',
      'const ids = await import(new URL("client-message-id.js", base));',
      'const item = { type: "assistant_message", text: "**fixture** _row_" };',
      'const pattern = search.createTimelineSearchPattern("fixture row");',
      'assert.equal(search.matchTimelineSearchRow({ item, seqEnd: 4 }, pattern).count, 1);',
      'const form = omp.parseOmpHtmlForm("<form><label>Owner<input name=owner></label></form>");',
      'assert.equal(form.fields[0].name, "owner");',
      'assert.equal(ids.resolveClientMessageId().length, 36);',
      'console.log("ok");',
    ].join(" "), runtime]);
    check('timeline search, form parsing and message IDs', formats === 'ok');
    // Compile, without installing or activating anything, exactly as the
    // shipped daemon would. Nothing can resolve through the checkout's web/.
    const compiled = isolated(node, ['--input-type=module', '-e', [
      'import { pathToFileURL } from "node:url";',
      'import { join } from "node:path";',
      'import { readdirSync } from "node:fs";',
      'const [base, version] = process.argv.slice(1);',
      'const { compileDirectoryPlugin } = await import(pathToFileURL(join(base, "node_modules/@getpaseo/server/dist/server/server/plugins/compiler-build.js")));',
      'const plugins = join(base, "extensions");',
      'for (const id of readdirSync(plugins).sort()) {',
      '  const result = await compileDirectoryPlugin(join(plugins, id), version);',
      '  if (result.manifest.id !== id || !result.serverBundle || result.clientBundle) process.exit(1);',
      '  console.log(id);',
      '}',
    ].join(" "), runtime, runtimeVersion]);
    check('optional extensions compile offline', compiled.split(/\s+/).join(' ') ===
      'bot-mail bot-memory host-stats language-servers thread-move visual-replies');
    check('native terminal, speech and build dependencies', isolated(node, ['-e', [
      'const load = require("node:module").createRequire(process.argv[1]);',
      'load("sherpa-onnx-node");',
      'if (!load("esbuild").transformSync("2 + 2").code) process.exit(1);',
      // Loading pty.node alone does not establish that the signed spawn
      // helper survived packaging or that it can start a terminal.
      'const pty = load("node-pty").spawn("/usr/bin/printf", ["Kiteford 🪁"], {',
      '  cwd: process.env.HOME, name: "xterm-256color", cols: 100, rows: 30,',
      '  env: { HOME: process.env.HOME, PATH: "/usr/bin:/bin", LANG: "en_US.UTF-8" },',
      '});',
      'let text = "";',
      'pty.onData(data => text += data);',
      'pty.onExit(({ exitCode }) => {',
      '  if (exitCode || text !== "Kiteford 🪁") process.exit(1);',
      '  console.log("ok");',
      '});',
    ].join(" "), join(runtime, 'check.js')]) === 'ok');
  } catch (e) {
    check('standalone daemon', false, String(e.stderr ?? e).slice(0, 500));
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
  for (const [k, want] of [
    ['CFBundleIdentifier', f.id], ['CFBundleName', f.name], ['CFBundleDisplayName', f.name], ['CFBundleShortVersionString', version],
    ['PaseoCommandFlavor', f.flavour], ['PaseoCommandPort', f.port],
  ]) check(k, key(k) === want, `(got ${key(k)}, want ${want})`);
  // A dev copy records where it was built and the main checkout (a deleted workspace copy names the
  // main one; a workspace copy leaves its port alone); the release, published, carries no paths.
  if (f.flavour === 'dev') {
    check('PaseoCommandCheckout', key('PaseoCommandCheckout') === root.replace(/\/$/, ''), `(got ${key('PaseoCommandCheckout')})`);
    check('PaseoCommandMainCheckout', existsSync(key('PaseoCommandMainCheckout')), `(got ${key('PaseoCommandMainCheckout')})`);
  } else for (const k of ['PaseoCommandCheckout', 'PaseoCommandMainCheckout']) check(k, key(k) === '<missing>', `(got ${key(k)})`);
  // Sparkle: its framework with symlinks kept; updates (and their keys) in the release only.
  const sparkle = join(app, 'Contents/Frameworks/Sparkle.framework');
  check('Sparkle.framework', existsSync(join(sparkle, 'Versions/B/Sparkle')));
  check('Sparkle symlinks kept', existsSync(sparkle) && lstatSync(join(sparkle, 'Versions/Current')).isSymbolicLink());
  const updates = f.flavour === 'release'
    ? [['SUFeedURL', 'https://github.com/owenconti/paseo-command/releases/latest/download/appcast.xml'],
       ['SUEnableAutomaticChecks', 'true'], ['SUAutomaticallyUpdate', 'true'], ['SUScheduledCheckInterval', '3600']]
    : [['SUFeedURL', '<missing>'], ['SUPublicEDKey', '<missing>']];
  for (const [k, want] of updates) check(k, key(k) === want, `(got ${key(k)}, want ${want})`);
  if (f.flavour === 'release') check('SUPublicEDKey', !['', '<missing>'].includes(key('SUPublicEDKey')));
  const build = key('CFBundleVersion');
  check('CFBundleVersion', /^[1-9][0-9]*$/.test(build), `(got ${build}, want a positive integer)`);
  try { run('codesign', ['--verify', '--deep', '--strict', app]); } catch (e) { check('codesign', false, String(e.stderr ?? e).trim()); }
  const adhoc = /flags=0x\w*\(adhoc/.test(execFileSync('sh', ['-c', 'codesign -dvv "$0" 2>&1', app], { encoding: 'utf8' }));
  // A dev copy signed with a Developer ID is required by its identity and team, not its hash, so a rebuild
  // keeps what macOS allowed it (Screen & System Audio Recording).
  if (f.flavour === 'dev' && !adhoc) {
    const requirement = execFileSync('sh', ['-c', 'codesign -dr - "$0" 2>&1', app], { encoding: 'utf8' });
    check('dev designated requirement', !/cdhash/.test(requirement) && /certificate leaf/.test(requirement), `(got ${requirement.trim().split('\n').pop()})`);
  }
  if (f.flavour === 'release' && adhoc) console.log(`${f.dir}: unsigned (ad hoc) release build; Developer ID checks skipped`);
  if (f.flavour === 'release' && !adhoc) {
    // Notarization needs Developer ID signatures under the hardened runtime, with the entitlements it needs.
    for (const path of [app, join(res, 'node/node')]) {
      const info = execFileSync('sh', ['-c', 'codesign -dvv "$0" 2>&1', path], { encoding: 'utf8' });
      check(`${path.slice(app.length) || 'app'} Developer ID`, /Authority=Developer ID Application: /.test(info));
      check(`${path.slice(app.length) || 'app'} hardened runtime`, /flags=0x\w*\(runtime\)/.test(info));
      check(`${path.slice(app.length) || 'app'} timestamp`, /Timestamp=/.test(info));
    }
    const entitlements = (path) => execFileSync('sh', ['-c', 'codesign -d --entitlements - --xml "$0" 2>/dev/null', path], { encoding: 'utf8' });
    check('node may JIT', entitlements(join(res, 'node/node')).includes('com.apple.security.cs.allow-jit'));
  }
  // A screen capture records your voice: the app may use the microphone (the hardened runtime needs the
  // entitlement) and says why when macOS asks.
  const appEntitlements = execFileSync('sh', ['-c', 'codesign -d --entitlements - --xml "$0" 2>/dev/null', app], { encoding: 'utf8' });
  check('app may use the microphone', appEntitlements.includes('com.apple.security.device.audio-input'));
  check('NSMicrophoneUsageDescription', !['', '<missing>'].includes(key('NSMicrophoneUsageDescription')));
  // Test the real CLI's launch and rediscovery in a throwaway runtime
  // without a daemon worker. Its only supervisor is our test fixture.
  if (requireRelease || f.flavour === "dev") {
    execFileSync(join(root, "web/node_modules/.bin/tsx"), [
      "--import", "./web/server/test-setup.ts", "native/scripts/test-standalone.ts", app,
    ], { cwd: root, stdio: "inherit", timeout: 90000 });
  }
  checked++;
}
if (failures.length) { console.error(failures.join('\n')); process.exit(1); }
console.log(checked ? `bundle checks passed (${checked} flavour${checked > 1 ? 's' : ''})` : 'no app built; run npm run native:build first');
