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

if [ "${1:-}" = "--apk" ]; then
  (cd android && ./gradlew assembleDebug)
  echo "APK: android/app/build/outputs/apk/debug/app-debug.apk"
fi
