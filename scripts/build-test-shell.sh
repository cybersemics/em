#!/usr/bin/env bash
# Builds a local iOS simulator shell. No signing, upload, or deployment.
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ "${SKIP_WEB_BUILD:-0}" != 1 ]]; then
  yarn build
fi
node scripts/test-shell-manifest.mjs
NODE_ENV=production BUILD_MODE=static yarn exec cap copy ios
mkdir -p .local/test-shell
python3 - <<'PY'
import plistlib
from pathlib import Path
with open('ios/App/App/Info.plist', 'rb') as source:
    info = plistlib.load(source)
info['CFBundleDisplayName'] = 'em Test Shell'
info['NSLocalNetworkUsageDescription'] = 'Find em development servers on your local network.'
info['NSBonjourServices'] = ['_em-dev._tcp']
info['NSCameraUsageDescription'] = 'Scan an em preview QR code to choose a test build.'
with open('.local/test-shell/Info.plist', 'wb') as target:
    plistlib.dump(info, target)
PY
xcodebuild -workspace ios/App/App.xcworkspace -scheme App \
  -configuration "${SHELL_CONFIGURATION:-Debug}" -sdk iphonesimulator \
  -destination 'generic/platform=iOS Simulator' \
  -derivedDataPath "$PWD/.local/test-shell/DerivedData" \
  CODE_SIGNING_ALLOWED=NO ARCHS=arm64 IPHONEOS_DEPLOYMENT_TARGET=17.0 \
  EM_APP_ID=com.thinkwithem.em.testshell EM_INFO_PLIST="$PWD/.local/test-shell/Info.plist" \
  SWIFT_ACTIVE_COMPILATION_CONDITIONS='$(inherited) TEST_SHELL' build
printf '\nLocal app: %s\n' "$PWD/.local/test-shell/DerivedData/Build/Products/${SHELL_CONFIGURATION:-Debug}-iphonesimulator/App.app"
