#!/usr/bin/env bash
# Build the web app and create the Android project around it (folder android/).
# Usage: tools/prepare_android.sh VERSION_CODE VERSION_NAME
set -euo pipefail
cd "$(dirname "$0")/.."
npm run build
rm -rf android
npx cap add android
RES=android/app/src/main/res
find "$RES" -name 'splash.png' -delete
# The start screen is ours; the launcher icon is the standard one from the Capacitor template
cp -r android-res/. "$RES/"
MANIFEST=android/app/src/main/AndroidManifest.xml
# Lets the app notice when the phone goes online or offline
sed -i 's#</manifest>#    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />\n</manifest>#' "$MANIFEST"
grep -q ACCESS_NETWORK_STATE "$MANIFEST"
sed -i "s/versionCode 1$/versionCode $1/; s/versionName \"1.0\"/versionName \"$2\"/" android/app/build.gradle
grep -q "versionCode $1" android/app/build.gradle
npx cap sync android
# The question bank must be inside the APK
test -s android/app/src/main/assets/public/data/questions.json
