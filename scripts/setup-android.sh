#!/usr/bin/env bash
# Android projesini oluşturur, izinleri/eklentileri yerleştirir ve (isteğe bağlı) debug APK derler.
#   ./scripts/setup-android.sh          → projeyi hazırla
#   ./scripts/setup-android.sh --apk    → ayrıca android/app/build/outputs/apk/debug/app-debug.apk üret
set -euo pipefail
cd "$(dirname "$0")/.."
npm install
[ -d android ] || npx cap add android
npx cap sync android

APP=android/app/src/main
PKG_DIR=$APP/java/tr/okulservisi/takip
mkdir -p "$PKG_DIR" "$APP/res/drawable"
cp android-additions/java/*.java "$PKG_DIR/"
cp android-additions/res/drawable/*.xml "$APP/res/drawable/"
# Marka ikonu (scripts/make-icons.js üretir) + lacivert açılış ekranı
for d in android-additions/res/mipmap-*; do mkdir -p "$APP/res/$(basename "$d")"; cp "$d"/*.png "$APP/res/$(basename "$d")/"; done
cp android-additions/res/values/ic_launcher_background.xml "$APP/res/values/"
find "$APP/res" -name 'ic_launcher*.webp' -delete 2>/dev/null || true
cat > "$APP/res/drawable/splash_navy.xml" <<'XML'
<?xml version="1.0" encoding="utf-8"?>
<layer-list xmlns:android="http://schemas.android.com/apk/res/android">
    <item><shape android:shape="rectangle"><solid android:color="#14213d"/></shape></item>
    <item android:gravity="center" android:width="160dp" android:height="160dp"><bitmap android:src="@mipmap/ic_launcher_foreground" android:gravity="fill"/></item>
</layer-list>
XML
sed -i 's#@drawable/splash<#@drawable/splash_navy<#' "$APP/res/values/styles.xml"

if [ -f android-additions/google-services.json ]; then
  cp android-additions/google-services.json android/app/google-services.json
else
  echo "UYARI: android-additions/google-services.json yok; push (FCM) çalışmaz (README: Push bildirimleri)."
fi

python3 - "$APP/AndroidManifest.xml" <<'PY'
import re, sys
p = sys.argv[1]; s = open(p, encoding='utf-8').read()
add = open('android-additions/AndroidManifest-additions.xml', encoding='utf-8').read()
add = re.sub(r'<!--.*?-->', '', add, flags=re.S).strip()
# zaten eklenmiş izinleri tekrarlama
lines = [l.strip() for l in add.splitlines() if l.strip() and l.strip() not in s]
if lines:
    s = s.replace('<application', '\n    '.join(lines) + '\n\n    <application', 1)
    open(p, 'w', encoding='utf-8').write(s)
print('Manifest güncellendi:', len(lines), 'satır eklendi')
PY

# Tek uygulama (flavor "servis"): rol sunucudan gelir (yönetici tanımlar/onaylar); eski rol flavor'ları temizlenir
rm -rf android/app/src/veli android/app/src/sofor android/app/src/yonetici
mkdir -p android/app/src/servis/res/values
cat > android/app/src/servis/res/values/strings.xml <<XML
<?xml version='1.0' encoding='utf-8'?>
<resources>
    <string name="app_name">Okul Servisi</string>
    <string name="title_activity_main">Okul Servisi</string>
</resources>
XML
python3 - android/app/build.gradle <<'PY'
import re, sys
p = sys.argv[1]; s = open(p, encoding='utf-8').read()
block = """    flavorDimensions "uygulama"
    productFlavors {
        servis { dimension "uygulama"; applicationId "tr.okulservisi.takip" }
    }
"""
if 'productFlavors' in s:
    s = re.sub(r'    flavorDimensions[^\n]*\n    productFlavors \{.*?\n    \}\n', block, s, count=1, flags=re.S)
else:
    s = s.replace('    buildTypes {', block + '    buildTypes {', 1)
open(p, 'w', encoding='utf-8').write(s)
print('build.gradle: tek "servis" flavor')
PY

# Release imzası: keystore.properties varsa (scripts/release-android.sh üretir) release derlemesi onunla imzalanır
python3 - android/app/build.gradle <<'PY'
import sys
p = sys.argv[1]; s = open(p, encoding='utf-8').read()
if 'keystore.properties' not in s:
    block = """    def ksFile = rootProject.file('../keystore.properties')
    def ks = new Properties()
    if (ksFile.exists()) { ksFile.withInputStream { ks.load(it) } }
    signingConfigs {
        release {
            if (ksFile.exists()) {
                storeFile rootProject.file('../' + ks['storeFile'])
                storePassword ks['storePassword']
                keyAlias ks['keyAlias']
                keyPassword ks['keyPassword']
            }
        }
    }
"""
    s = s.replace('    buildTypes {', block + '    buildTypes {', 1)
    s = s.replace('        release {\n            minifyEnabled false', '        release {\n            if (ksFile.exists()) { signingConfig signingConfigs.release }\n            minifyEnabled false', 1)
    open(p, 'w', encoding='utf-8').write(s)
    print('build.gradle: release imza ayarı eklendi')
PY

if [ "${1:-}" = "--apk" ]; then
  (cd android && ./gradlew assembleDebug)
  echo "Debug APK'lar:"; ls android/app/build/outputs/apk/*/debug/*.apk
fi
