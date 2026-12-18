#!/usr/bin/env bash
# Builds a local Android test shell APK, signed with the debug key. No upload or deployment.
set -euo pipefail
cd "$(dirname "$0")/.."
# The shell sets Capacitor's server at runtime from the build chosen in its switcher, so it packages the same
# generated configuration and plugin list as a normal development build and leaves them as they are for that build.
node_modules/.bin/cap copy android
(cd android && ./gradlew :app:assembleShell)
printf '\nLocal app: %s\n' "$PWD/android/app/build/outputs/apk/shell/app-shell.apk"
