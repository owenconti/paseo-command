import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

execFileSync(process.execPath, [fileURLToPath(new URL('../../scripts/blood.mjs', import.meta.url))], { stdio: 'inherit' });

// Each test runs as one script: the sources it needs, then the test itself.
const tests = { LegacyState: ['Log', 'LegacyState'], WebOrigin: ['WebOrigin'], ShellEnvironment: ['ShellEnvironment'], ServerManager: ['Log', 'AppFlavor', 'ShellEnvironment', 'OldInstall', 'BundleHome', 'ServerManager'], BundleHome: ['AppFlavor', 'ShellEnvironment', 'OldInstall', 'BundleHome', 'ServerManager'], OldInstall: ['Log', 'AppFlavor', 'OldInstall'], Updater: ['AppFlavor', 'WebOrigin', 'Updater'], LinearLink: ['LinearLink'], CaptureBundle: ['Log', 'AppFlavor', 'CaptureBundle', 'CaptureMicrophone', 'CaptureVoice', 'CaptureRecorder'], CaptureVoice: ['Log', 'AppFlavor', 'CaptureBundle', 'CaptureVoice'], CaptureHUD: ['Log', 'AppFlavor', 'CaptureBundle', 'CaptureOverlay'],
  BrowserAutomation: ['BrowserAutomation'],
  AppKeys: ['AppFlavor', 'Textures', 'NativeTheme', 'ChromeControls', 'GlanceBar', 'ModeBar', 'EditorEmbed', 'AppKeys'],
  EditorEmbed: ['AppFlavor', 'Textures', 'NativeTheme', 'ChromeControls', 'GlanceBar', 'ModeBar', 'EditorEmbed', 'AppKeys'] };
for (const [name, sources] of Object.entries(tests)) {
  const needsEngine = sources.some(s => ["ServerManager", "AppKeys"].includes(s));
  const input = [...(needsEngine ? ["BloodEngine"] : []), ...sources].map(s => `../Sources/PaseoCommandNative/${s}.swift`).concat(`../tests/${name}Tests.swift`)
    .map(path => readFileSync(new URL(path, import.meta.url), 'utf8')).join('\n');
  process.stdout.write(execFileSync('swift', ['-'], { input, encoding: 'utf8' }));
}

// Use release runtime restrictions for the native Blood host. The remaining
// compiled tests need SwiftTerm, which the interpreter cannot import.
const native = fileURLToPath(new URL('..', import.meta.url));
const built = join(native, '.build/release');
if (!existsSync(join(built, 'SwiftTerm.o'))) execFileSync('swift', ['build', '-c', 'release'], { cwd: native, stdio: 'inherit' });
const compiled = {
  DesktopLaunch: { sources: ['BloodEngine', 'AppFlavor', 'DesktopLaunch'], args: [] },
  TerminalFont: { sources: ['BloodEngine', 'Log', 'AppFlavor', 'Textures', 'NativeTheme', 'ChromeControls', 'TerminalFont', 'TerminalQueries', 'TerminalSession', 'GlanceBar', 'ModeBar', 'EditorEmbed', 'EditorOverlay'],
    args: [join(native, 'fonts/SymbolsNerdFontMono-Regular.ttf')] },
  TerminalQueries: { sources: ['BloodEngine', 'TerminalQueries'], args: [] },
};
for (const [name, { sources, args }] of Object.entries(compiled)) {
  const dir = mkdtempSync(join(tmpdir(), `paseo-native-${name}-`));
  try {
    writeFileSync(join(dir, 'main.swift'), readFileSync(join(native, `tests/${name}Tests.swift`), 'utf8'));
    execFileSync('swiftc', ['-Onone', '-suppress-warnings', '-I', built, '-o', join(dir, 'test'),
      ...sources.map(s => join(native, `Sources/PaseoCommandNative/${s}.swift`)), join(dir, 'main.swift'),
      ...(name === 'DesktopLaunch' ? [] : [join(built, 'SwiftTerm.o')])],
      { stdio: ['ignore', 'inherit', 'inherit'] });
    if (name === 'DesktopLaunch') {
      execFileSync('codesign', ['--force', '--sign', '-', '-o', 'runtime',
        '--entitlements', join(native, 'entitlements/app.plist'), join(dir, 'test')]);
    }
    process.stdout.write(execFileSync(join(dir, 'test'), args, { encoding: 'utf8' }));
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
