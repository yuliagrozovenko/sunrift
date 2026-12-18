#!/usr/bin/env bash
# Автономный APK. Секреты и подпись владельца намеренно не принимаются.
set -euo pipefail
cd "$(dirname "$0")/.."
sdk=${ANDROID_HOME:-${ANDROID_SDK_ROOT:?set ANDROID_HOME}}
tools="$sdk/build-tools/36.0.0"
export PATH="$tools:$PATH"
jar="$sdk/platforms/android-36/android.jar"
out="$PWD/dist/rustore"
work=$(mktemp -d)
trap 'find "$work" -depth -delete' EXIT
mkdir -p "$out" "$work/res/drawable-nodpi" "$work/cls" "$work/dex"
cp -r android/res/values "$work/res/"
cp promo/icon.png "$work/res/drawable-nodpi/icon.png"
aapt2 compile --dir "$work/res" -o "$work/res.zip"
javac -source 8 -target 8 -classpath "$jar" -encoding UTF-8 -d "$work/cls" android/src/GameActivity.java
jar --create --file "$work/classes.jar" -C "$work/cls" .
d8 --min-api 26 --lib "$jar" --output "$work/dex" "$work/classes.jar"
export TEST_PASS=$(openssl rand -hex 24)
keytool -genkeypair -keystore "$work/local.p12" -storetype PKCS12 \
  -storepass:env TEST_PASS -keypass:env TEST_PASS -alias local -dname CN=Sunrift-Test-Only \
  -validity 365 -keyalg RSA -keysize 2048 >/dev/null
base=ru.yuliagrozovenko.sunrift
code=$(node --input-type=commonjs -p 'require("./promo/rustore/listing.ru.json").versionCodeCandidate')
version=$(node --input-type=commonjs -p 'require("./package.json").version')
for variant in unsigned preview demo; do
  mode=rustore
  app="$base"
  if [[ "$variant" = demo ]]; then mode=rustore-demo; fi
  if [[ "$variant" != unsigned ]]; then app="$base.$variant"; fi
  file="$out/sunrift-$variant.apk"
  cp android/AndroidManifest.xml "$work/AndroidManifest.xml"
  if [[ "$variant" != unsigned ]]; then
    sed -i "s|@string/app_name|@string/${variant}_name|" "$work/AndroidManifest.xml"
  fi
  aapt2 link -I "$jar" --manifest "$work/AndroidManifest.xml" --rename-manifest-package "$app" \
    -A "dist/android/$mode" -o "$work/$variant.apk" "$work/res.zip"
  zip -q -j "$work/$variant.apk" "$work/dex/classes.dex"
  zipalign -f 4 "$work/$variant.apk" "$work/aligned.apk"
  if [[ "$variant" = unsigned ]]; then
    cp "$work/aligned.apk" "$file"
    if apksigner verify "$file" >/dev/null 2>&1; then echo 'Unexpected signature'; exit 1; fi
  else
    apksigner sign --ks "$work/local.p12" --ks-pass env:TEST_PASS --key-pass env:TEST_PASS \
      --v4-signing-enabled false --out "$file" "$work/aligned.apk"
    apksigner verify --verbose --print-certs "$file"
  fi
  zipalign -c 4 "$file"
  unzip -tq "$file"
  unzip -p "$file" assets/index.html | cmp - "dist/android/$mode/index.html"
  unzip -p "$file" classes.dex | cmp - "$work/dex/classes.dex"
  aapt dump badging "$file" > "$work/summary"
  grep -F "package: name='$app' versionCode='$code' versionName='$version'" "$work/summary"
  grep -Fx "sdkVersion:'26'" "$work/summary"
  grep -Fx "targetSdkVersion:'36'" "$work/summary"
  grep -F "launchable-activity: name='$base.GameActivity'" "$work/summary"
  if grep -q '^uses-permission' "$work/summary"; then echo 'Unexpected permission'; exit 1; fi
done
unset TEST_PASS
(cd "$out" && sha256sum sunrift-{unsigned,preview,demo}.apk > SHA256SUMS.txt && sha256sum -c SHA256SUMS.txt)
