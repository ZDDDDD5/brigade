#!/bin/bash
# Build on the destination Mac; only a service launcher's path is stored in the bundle.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../../.." && pwd)"
dest="${1:-/Applications}"
mkdir -p "$dest"
dest="$(cd "$dest" && pwd)"
bundle="$dest/DD Bot.app"
identifier="io.github.zddddd5.ddbot.local"
if [[ -e "$bundle" ]] && [[ "$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$bundle/Contents/Info.plist" 2>/dev/null || true)" != "$identifier" ]]; then
  echo "Another application already exists at $bundle" >&2
  exit 1
fi
stage="$(mktemp -d "$dest/.ddbot-install.XXXXXX")"
cleanup() {
  if [[ -e "$stage/previous.app" && ! -e "$bundle" ]]; then mv "$stage/previous.app" "$bundle"; fi
  rm -rf "$stage"
}
trap cleanup EXIT
app="$stage/DD Bot.app/Contents"
mkdir -p "$app/MacOS" "$app/Resources"
export MACOSX_DEPLOYMENT_TARGET=13.0
xcrun swiftc -swift-version 5 -O "$here/DDBot.swift" -o "$app/MacOS/DDBot"
cp "$root/apps/desktop/assets/icon.icns" "$app/Resources/AppIcon.icns"
info="$app/Info.plist"
plutil -create xml1 "$info"
add() { plutil -insert "$1" -string "$2" "$info"; }
add CFBundleIdentifier "$identifier"
add CFBundleExecutable DDBot
add CFBundleName "DD Bot"
add CFBundleDisplayName "DD Bot"
add CFBundleIconFile AppIcon.icns
add CFBundlePackageType APPL
add CFBundleShortVersionString "$(node -p 'require(process.argv[1]).version' "$root/package.json")"
add CFBundleVersion 1
add CFBundleDevelopmentRegion zh_CN
add LSMinimumSystemVersion 13.0
add NSHumanReadableCopyright "DD Bot · 有事滴一下。 基于 Brigade。"
plutil -insert NSAppTransportSecurity -dictionary "$info"
plutil -insert NSAppTransportSecurity.NSAllowsLocalNetworking -bool YES "$info"
if [[ -n "${DDBOT_START_COMMAND:-}" || -x "$root/.local-run/start.command" ]]; then
  launcher="${DDBOT_START_COMMAND:-$root/.local-run/start.command}"
  [[ -x "$launcher" && "$launcher" == /* ]] || { echo "Expected an absolute executable service launcher" >&2; exit 1; }
  add DDBotServiceLauncher "$launcher"
fi
codesign --force --sign - "$stage/DD Bot.app"
codesign --verify --strict "$stage/DD Bot.app"
if [[ -e "$bundle" ]]; then mv "$bundle" "$stage/previous.app"; fi
mv "$stage/DD Bot.app" "$bundle"
echo "Installed $bundle"
