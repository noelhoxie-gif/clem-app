#!/usr/bin/env bash
# ios/ is generated (and gitignored), so Clem's native tweaks live here. Safe to re-run
# after `npx cap add ios` or whenever the native project is regenerated.
set -euo pipefail
cd "$(dirname "$0")/.."
APP=ios/App/App
PROJ=ios/App/App.xcodeproj/project.pbxproj
[ -d "$APP" ] || { echo "No ios/ project. Run: npx cap add ios"; exit 1; }

# 1. 64-bit only (armv7 is long gone and App Store Connect rejects it)
/usr/libexec/PlistBuddy -c "Set :UIRequiredDeviceCapabilities:0 arm64" "$APP/Info.plist"

# 2. iPhone only (no iPad layout has been designed or tested)
sed -i '' 's/TARGETED_DEVICE_FAMILY = "1,2";/TARGETED_DEVICE_FAMILY = "1";/' "$PROJ"

# 3. Branded launch image replaces Capacitor's stock splash
TMP="$(mktemp -d)"
swift scripts/make-ios-splash.swift "$TMP/splash.png"
for f in splash-2732x2732.png splash-2732x2732-1.png splash-2732x2732-2.png; do
  cp "$TMP/splash.png" "$APP/Assets.xcassets/Splash.imageset/$f"
done

# 4. Privacy manifest
cp scripts/ios-resources/PrivacyInfo.xcprivacy "$APP/PrivacyInfo.xcprivacy"
GEMS=/opt/homebrew/Cellar/cocoapods/*/libexec/gems
LIBS=""
for d in $GEMS/*/lib; do LIBS="$LIBS -I $d"; done
# shellcheck disable=SC2086
ruby $LIBS scripts/add-privacy-manifest.rb ios/App/App.xcodeproj
echo "iOS native setup done."
