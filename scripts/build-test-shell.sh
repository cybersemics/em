#!/usr/bin/env bash
# Builds a local iOS simulator shell. No signing, upload, or deployment.
set -euo pipefail
cd "$(dirname "$0")/.."
# Capacitor requires an index.html to create its bridge, even when loading a remote server.
# Package only a connection screen; em itself always comes from the selected server.
mkdir -p .local/test-shell/web
cat > .local/test-shell/web/index.html <<'HTML'
<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="background:#000;color:#fff;font-family:system-ui;padding:2rem">Choose a server with Change Build.</body></html>
HTML
CAPACITOR_TEST_SHELL=1 NODE_ENV=production yarn exec cap copy ios
python3 - <<'PY'
import plistlib
from pathlib import Path
with open('ios/App/App/Info.plist', 'rb') as source:
    info = plistlib.load(source)
info['CFBundleDisplayName'] = 'em'
info['NSLocalNetworkUsageDescription'] = 'Find em development servers on your local network.'
info['NSBonjourServices'] = ['_em-dev._tcp']
info['NSCameraUsageDescription'] = 'Scan an em preview QR code to choose a test build.'
with open('.local/test-shell/Info.plist', 'wb') as target:
    plistlib.dump(info, target)
PY
# The shell uses the main app's identifier, which belongs to its own team. A device build signed by another team
# sets SHELL_APP_ID to a throwaway identifier, since signing registers the identifier to that team. This simulator
# build is unsigned and registers nothing.
xcodebuild -workspace ios/App/App.xcworkspace -scheme App \
  -configuration "${SHELL_CONFIGURATION:-Debug}" -sdk iphonesimulator \
  -destination 'generic/platform=iOS Simulator' \
  -derivedDataPath "$PWD/.local/test-shell/DerivedData" \
  CODE_SIGNING_ALLOWED=NO ARCHS=arm64 IPHONEOS_DEPLOYMENT_TARGET=17.0 \
  EM_APP_ID="${SHELL_APP_ID:-com.thinkwithem.em}" EM_INFO_PLIST="$PWD/.local/test-shell/Info.plist" \
  SWIFT_ACTIVE_COMPILATION_CONDITIONS='$(inherited) TEST_SHELL' build
printf '\nLocal app: %s\n' "$PWD/.local/test-shell/DerivedData/Build/Products/${SHELL_CONFIGURATION:-Debug}-iphonesimulator/App.app"
