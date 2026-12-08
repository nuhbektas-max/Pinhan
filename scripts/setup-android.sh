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

# Üç ayrı uygulama (flavor): veli / sofor / yonetici — farklı paket adı, ad ve (assets üzerinden) sabit rol
declare -A FNAME=( [veli]="Servis Veli" [sofor]="Servis Şoför" [yonetici]="Servis Yönetici" )
declare -A FROLE=( [veli]="parent" [sofor]="driver" [yonetici]="admin" )
for f in veli sofor yonetici; do
  mkdir -p "android/app/src/$f/assets/public/js" "android/app/src/$f/res/values"
  printf "window.PN = window.PN || {};\nPN.ROLE = '%s';\n" "${FROLE[$f]}" > "android/app/src/$f/assets/public/js/role.js"
  cat > "android/app/src/$f/res/values/strings.xml" <<XML
<?xml version='1.0' encoding='utf-8'?>
<resources>
    <string name="app_name">${FNAME[$f]}</string>
    <string name="title_activity_main">${FNAME[$f]}</string>
</resources>
XML
done
python3 - android/app/build.gradle <<'PY'
import sys
p = sys.argv[1]; s = open(p, encoding='utf-8').read()
if 'productFlavors' not in s:
    block = """    flavorDimensions "rol"
    productFlavors {
        veli     { dimension "rol"; applicationId "tr.okulservisi.veli" }
        sofor    { dimension "rol"; applicationId "tr.okulservisi.sofor" }
        yonetici { dimension "rol"; applicationId "tr.okulservisi.yonetici" }
    }
"""
    s = s.replace('    buildTypes {', block + '    buildTypes {', 1)
    open(p, 'w', encoding='utf-8').write(s)
    print('build.gradle: veli/sofor/yonetici flavor eklendi')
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
