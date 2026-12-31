#!/bin/sh
# Build the native app with its own Node, server and page.
#   sh native/scripts/bundle.sh             native/build/Paseo Command Dev.app (port 4321, signed with your
#                                           Developer ID when there is one, else ad hoc; no hardened runtime)
#   sh native/scripts/bundle.sh --release   native/release/Paseo Command.app (port 4310, signed with
#                                           your Developer ID under the hardened runtime, updating
#                                           itself with Sparkle; release.mjs notarizes it)
#   sh native/scripts/bundle.sh --release --unsigned   the same release app, ad hoc signed (no
#                                           Developer ID: release.mjs --unsigned, not notarized)
# The release goes to its own folder so it never replaces the old checkout app, which some
# checkouts still have at native/build/Paseo Command.app.
# Needs web/dist (npm run app:build) and web/dist-server/server.mjs (npm run app:bundle-server).
# A running copy keeps running: the new executable replaces the old one's file, and Restart app in
# the command palette swaps to it (see main.swift's `reload`).
set -eu
here=$(cd "$(dirname "$0")/.." && pwd)
root=$(cd "$here/.." && pwd)
config=release
case "${1:-} ${2:-}" in
  " ") flavour=dev; unsigned= ;;
  "--release ") flavour=release; unsigned= ;;
  "--release --unsigned") flavour=release; unsigned=1 ;;
  *) echo "usage: bundle.sh [--release [--unsigned]]" >&2; exit 2 ;;
esac
if [ "$flavour" = release ]; then
  # Sparkle installs only updates signed by the key whose public half is here.
  if [ -z "$(/usr/libexec/PlistBuddy -c "Print :SUPublicEDKey" "$here/Info.plist" 2>/dev/null)" ]; then
    echo "No SUPublicEDKey in native/Info.plist. Run npm run release:setup first." >&2
    exit 1
  fi
  if [ -n "$unsigned" ]; then
    # Ad hoc, like dev: the hardened runtime would refuse Sparkle's framework without a Team ID.
    identity=-
    hardened=
  else
    # The Developer ID Application identity (scripts/signing.mjs explains a missing or ambiguous one).
    identity=$(node "$root/scripts/signing.mjs" identity) || exit 1
    # Notarization needs the hardened runtime and a secure timestamp on every signed binary.
    hardened="-o runtime --timestamp"
  fi
  display="Kiteford"; name="Paseo Command"; id=io.github.owenconti.paseo-command; port=4310; out=release
else
  # Your Developer ID when there is one, so macOS knows each rebuild as the same app and keeps what you
  # allowed it (Screen & System Audio Recording for screen captures). An ad hoc signature is the build's own
  # hash, so every rebuild was a stranger whose grant had gone. Without one, ad hoc as before.
  identity=$(node "$root/scripts/signing.mjs" identity 2>/dev/null) || identity=-
  hardened=
  # Builds stay offline: no secure timestamp (only notarization needs one).
  stamp=--timestamp=none
  display="Kiteford Dev"; name="Paseo Command Dev"; id=io.github.owenconti.paseo-command.dev; port=4321; out=build
fi
cd "$here"
[ -f "$root/web/dist/index.html" ] || { echo "Missing web/dist: run npm run app:build first." >&2; exit 1; }
[ -f "$root/web/dist-server/server.mjs" ] && [ -f "$root/web/dist-server/headless.mjs" ] || { echo "Missing web/dist-server/server.mjs or headless.mjs: run npm run app:bundle-server first." >&2; exit 1; }
node "$root/scripts/blood.mjs"
node scripts/verify-engine.mjs
node scripts/theme.mjs --check
swift build -c "$config"
bin=$(swift build -c "$config" --show-bin-path)
node_bin=$(node scripts/fetch-node.mjs)
app="$here/$out/$name.app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources/node" "$app/Contents/Resources/server"
cp "$here/Info.plist" "$app/Contents/Info.plist"
plist="$app/Contents/Info.plist"
version=$(node -p "require('$root/package.json').version")
build=$(git -C "$root" rev-list --count HEAD)
buddy() { /usr/libexec/PlistBuddy -c "$1" "$plist"; }
buddy "Set :CFBundleIdentifier $id"
# The installed bundle ID, on-disk updater name and data directory are
# compatibility keys. The product name in Finder, menus and alerts is Kiteford.
buddy "Set :CFBundleName $display"
buddy "Set :CFBundleDisplayName $display"
buddy "Set :CFBundleShortVersionString $version"
buddy "Set :CFBundleVersion $build"
buddy "Add :PaseoCommandFlavor string $flavour"
buddy "Add :PaseoCommandPort string $port"
if [ "$flavour" = release ]; then
  buddy "Add :SUFeedURL string https://github.com/owenconti/paseo-command/releases/latest/download/appcast.xml"
  buddy "Add :SUEnableAutomaticChecks bool true"
  buddy "Add :SUAutomaticallyUpdate bool true"
  buddy "Add :SUScheduledCheckInterval integer 3600"
else
  # Dev copies never update themselves (Updater.shared is nil).
  buddy "Delete :SUPublicEDKey"
  # Where it was built, and the main checkout (git's first worktree): a deleted workspace copy names the
  # main checkout's to open, and a workspace copy leaves the main one's port alone (AppFlavor.isWorkspaceBuild).
  main=$(git -C "$root" worktree list --porcelain | sed -n '1s/^worktree //p')
  plutil -insert PaseoCommandCheckout -string "$root" "$plist"
  plutil -insert PaseoCommandMainCheckout -string "${main:-$root}" "$plist"
fi
cp "$here/AppIcon.icns" "$app/Contents/Resources/AppIcon.icns"
cp "$root/web/src/brand/kite.svg" "$app/Contents/Resources/kite.svg"
cp "$here/../LICENSE" "$here/../THIRD_PARTY_NOTICES.md" "$app/Contents/Resources/"
mkdir -p "$app/Contents/Resources/blood"
install -m 644 "$root/blood/target/engine.wasm" "$app/Contents/Resources/blood/engine.wasm"
cp "$root/licenses/blood/"* "$app/Contents/Resources/blood/"
# The splash's lettering: the page's own header and body fonts.
cp "$here/../web/src/themes/fonts/paseo-barlow-600.woff2" "$here/../web/src/themes/fonts/paseo-source-sans-400.woff2" "$app/Contents/Resources/"
# The native controls use the React panel’s body fonts too.
cp "$here/../web/node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2" "$app/Contents/Resources/"
# The terminals' icon fallback (Nerd Fonts' symbols), registered for the app's process only (TerminalFont.swift).
mkdir -p "$app/Contents/Resources/fonts"
cp "$here/fonts/SymbolsNerdFontMono-Regular.ttf" "$app/Contents/Resources/fonts/"
# The server finds its page at ../ui. Node is replaced like the executable below, as a running
# copy's server is that file.
cp "$node_bin" "$app/Contents/Resources/node/.node.new"
mv -f "$app/Contents/Resources/node/.node.new" "$app/Contents/Resources/node/node"
cp "$root/web/dist-server/server.mjs" "$app/Contents/Resources/server/server.mjs"
# Headless mode's command-line tool (web/server/headless.ts): Resources/bin/paseo-command runs it with the bundle's Node.
cp "$root/web/dist-server/headless.mjs" "$app/Contents/Resources/server/headless.mjs"
mkdir -p "$app/Contents/Resources/bin"
cp "$here/bin/paseo-command" "$app/Contents/Resources/bin/paseo-command"
chmod 755 "$app/Contents/Resources/bin/paseo-command"
cp "$here/bin/paseo-command" "$app/Contents/Resources/bin/kiteford"
chmod 755 "$app/Contents/Resources/bin/kiteford"
cp "$here/bin/paseo" "$app/Contents/Resources/bin/paseo"
chmod 755 "$app/Contents/Resources/bin/paseo"
node scripts/bundle-daemon.mjs "$app/Contents/Resources/daemon" "$flavour"
ui="$app/Contents/Resources/ui"
if [ "$flavour" = dev ]; then
  # A running copy's page loads its panes (Files, your editor, the browser, GitHub, Activity) only when first shown,
  # from hashed files the next build doesn't have: replacing them all made the first ⇧⌘F after a rebuild fail and
  # take the page with it. So earlier builds' assets stay (new ones replace only same-named files), and those
  # unchanged for 14 days go; everything else is this build's.
  mkdir -p "$ui"
  find "$ui" -mindepth 1 -maxdepth 1 ! -name assets -exec rm -rf {} +
  [ -d "$ui/assets" ] && find "$ui/assets" -type f -mtime +14 -delete
  cp -R "$root/web/dist/." "$ui/"
else
  # The release ships this build's files only (Sparkle replaces the whole app and it starts again).
  rm -rf "$ui"
  cp -R "$root/web/dist" "$ui"
fi
# Replaced, not overwritten: a running copy keeps its own executable.
cp "$bin/PaseoCommandNative" "$app/Contents/MacOS/.PaseoCommandNative.new"
mv -f "$app/Contents/MacOS/.PaseoCommandNative.new" "$app/Contents/MacOS/PaseoCommandNative"
# Sparkle's framework, its symlinks kept (ditto), where the executable's rpath looks.
mkdir -p "$app/Contents/Frameworks"
rm -rf "$app/Contents/Frameworks/Sparkle.framework"
ditto "$bin/Sparkle.framework" "$app/Contents/Frameworks/Sparkle.framework"
# Signed inside out, without --deep: Node, Sparkle's helpers then Sparkle (as Sparkle's
# docs sign it outside Xcode), then the app. codesign's own output is kept for a failure.
sign() {
  target=$1; shift
  if ! log=$(codesign --force --sign "$identity" ${stamp:-} "$@" "$target" 2>&1); then
    echo "codesign failed for $target:" >&2
    echo "$log" >&2
    exit 1
  fi
}
# Release signing adds the hardened runtime and timestamps ($hardened, empty for dev), and the
# entitlements that runtime needs: JIT for Node.
sign "$app/Contents/Resources/node/node" $hardened --entitlements "$here/entitlements/node.plist"
# The bundled CLI loads the pseudoterminal and speech libraries in the same
# hardened Node process. Sign each one with the app's identity before sealing it.
modules="$app/Contents/Resources/daemon/node_modules"
pty="$modules/node-pty/prebuilds/darwin-arm64"
speech="$modules/sherpa-onnx-darwin-arm64"
for part in "$pty/pty.node" "$pty/spawn-helper" "$modules/@esbuild/darwin-arm64/bin/esbuild" \
            "$speech"/*.dylib "$speech/sherpa-onnx.node"; do
  sign "$part" $hardened
done
sparkle="$app/Contents/Frameworks/Sparkle.framework/Versions/B"
sign "$sparkle/XPCServices/Installer.xpc" -o runtime ${hardened:+--timestamp}
sign "$sparkle/XPCServices/Downloader.xpc" -o runtime ${hardened:+--timestamp} --preserve-metadata=entitlements
sign "$sparkle/Autoupdate" -o runtime ${hardened:+--timestamp}
sign "$sparkle/Updater.app" -o runtime ${hardened:+--timestamp}
sign "$app/Contents/Frameworks/Sparkle.framework" -o runtime ${hardened:+--timestamp}
# The app's own: the microphone, for a screen capture's voice (the hardened runtime refuses it otherwise).
sign "$app" $hardened --entitlements "$here/entitlements/app.plist"
echo "$app"
