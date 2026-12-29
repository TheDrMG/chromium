#!/bin/bash
# Builds dist/menuboard.apk (TV app) and dist/menuboard.jar (computer version).
# On Ubuntu or Debian, first run:
#   sudo apt install default-jdk aapt apksigner zipalign dalvik-exchange curl
set -euo pipefail
cd "$(dirname "$0")"
OUT=build; rm -rf "$OUT/apk" "$OUT/jar"; mkdir -p "$OUT/apk/classes" "$OUT/jar/web" dist

# The Android system library to compile against.
VERSION=14-robolectric-10818077
ANDROID="$OUT/android-all-$VERSION.jar"
SUM=6be2218c6a53fe3c57bc22ebdc723edcb7270a8a6f187545708aa5c0ed813977
[ -f "$ANDROID" ] || curl -fL -o "$ANDROID" "https://repo1.maven.org/maven2/org/robolectric/android-all/$VERSION/android-all-$VERSION.jar"
echo "$SUM  $ANDROID" | sha256sum -c --quiet

echo "Computer version"
javac --release 8 -Xlint:-options -d "$OUT/jar" core/com/menuboard/*.java desktop/com/menuboard/*.java
cp -r web/* "$OUT/jar/web/"
jar cfe dist/menuboard.jar com.menuboard.Desktop -C "$OUT/jar" .

echo "TV app"
javac --release 8 -Xlint:-options -classpath "$ANDROID" -d "$OUT/apk/classes" \
  core/com/menuboard/*.java android/java/com/menuboard/*.java
dalvik-exchange --dex --min-sdk-version=23 --output="$OUT/apk/classes.dex" "$OUT/apk/classes"
mkdir -p "$OUT/apk/assets"; cp -r web "$OUT/apk/assets/web"
# -0 arsc: Android 11 and later need the resource table stored uncompressed.
aapt package -f -0 arsc -M android/AndroidManifest.xml -S android/res -A "$OUT/apk/assets" -I "$ANDROID" -F "$OUT/apk/raw.apk"
(cd "$OUT/apk" && aapt add raw.apk classes.dex > /dev/null)
zipalign -f -p 4 "$OUT/apk/raw.apk" "$OUT/apk/aligned.apk"

# Android only installs an update over the old app if the same key signed both.
# Keep this file private and backed up. It is not stored in git.
KEY=${MENUBOARD_KEY:-signing.p12}
[ -f "$KEY" ] || keytool -genkeypair -keystore "$KEY" -storetype PKCS12 -storepass menuboard \
  -alias menuboard -keyalg RSA -keysize 2048 -validity 10950 -dname "CN=Menu Board"
apksigner sign --ks "$KEY" --ks-pass pass:menuboard --out dist/menuboard.apk "$OUT/apk/aligned.apk"
rm -f dist/*.idsig
apksigner verify --min-sdk-version 23 dist/menuboard.apk
ls -l dist
