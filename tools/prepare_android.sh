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
# Our own Android code: updates of the web part without a new APK
JAVA=android/app/src/main/java/com/wmdispatch/hse10k/offline
test -f "$JAVA/MainActivity.java"
cp android-src/*.java "$JAVA/"
# The test build may talk to a test website on the same computer; the real app only uses https
mkdir -p android/app/src/debug
cat > android/app/src/debug/AndroidManifest.xml <<'XML'
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
    <application android:usesCleartextTraffic="true" />
</manifest>
XML
sed -i "s/versionCode 1$/versionCode $1/; s/versionName \"1.0\"/versionName \"$2\"/" android/app/build.gradle
grep -q "versionCode $1" android/app/build.gradle
npx cap sync android
# The question bank must be inside the APK
test -s android/app/src/main/assets/public/data/questions.json
