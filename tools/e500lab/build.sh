#!/bin/zsh
# Сборка E500 Lab.app (нужны только Command Line Tools: xcode-select --install)
set -e
cd "$(dirname "$0")"
APP=E500Lab.app
rm -rf "$APP"; mkdir -p "$APP/Contents/MacOS"
cp Info.plist "$APP/Contents/Info.plist"
swiftc -O -target "$(uname -m)-apple-macos13.0" main.swift -o "$APP/Contents/MacOS/E500Lab"
codesign --force --sign - -r='designated => identifier "kz.aisports.e500lab"' "$APP" >/dev/null   # постоянное требование подписи: доступ к Bluetooth сохраняется между сборками
echo "собрано: $(pwd)/$APP"
