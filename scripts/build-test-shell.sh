#!/usr/bin/env bash
# Builds a local iOS simulator shell. No signing, upload, or deployment.
set -euo pipefail
cd "$(dirname "$0")/.."
configuration="${SHELL_CONFIGURATION:-Debug}-Shell"
xcodebuild -workspace ios/App/App.xcworkspace -scheme 'Test Shell' \
  -configuration "$configuration" -sdk iphonesimulator \
  -destination 'generic/platform=iOS Simulator' \
  -derivedDataPath "$PWD/.local/test-shell/DerivedData" \
  ${EM_MAIN_HOST:+"EM_MAIN_HOST=$EM_MAIN_HOST"} CODE_SIGNING_ALLOWED=NO ARCHS=arm64 build
printf '\nLocal app: %s\n' "$PWD/.local/test-shell/DerivedData/Build/Products/$configuration-iphonesimulator/App.app"
