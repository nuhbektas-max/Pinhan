#!/usr/bin/env bash
# TEK İMZALI RELEASE APK üretir (şoför/veli/yönetici rolü sunucudan gelir; isteğe bağlı Play Store AAB).
#   ./scripts/release-android.sh            → dist/okul-servisi-release.apk
#   ./scripts/release-android.sh --aab      → ayrıca dist/okul-servisi-release.aab
# İlk çalıştırmada keystore/release.jks ve keystore.properties oluşturulur (ikisi de git'e girmez).
# ⚠ keystore/ klasörünü ve keystore.properties'i GÜVENLİ YERE YEDEKLEYİN: kaybederseniz uygulamayı bir daha güncelleyemezsiniz.
set -euo pipefail
cd "$(dirname "$0")/.."

if [ ! -f keystore.properties ]; then
  command -v keytool >/dev/null || { echo "keytool (JDK) gerekli"; exit 1; }
  mkdir -p keystore
  PASS=$(python3 -c "import secrets,string;print(''.join(secrets.choice(string.ascii_letters+string.digits) for _ in range(24)))")
  keytool -genkeypair -v -keystore keystore/release.jks -storetype PKCS12 -alias okulservisi \
    -keyalg RSA -keysize 4096 -validity 10000 -storepass "$PASS" -keypass "$PASS" \
    -dname "CN=Okul Servisi Takip, O=Okul Servisi, C=TR" >/dev/null 2>&1
  umask 077
  printf 'storeFile=keystore/release.jks\nstorePassword=%s\nkeyAlias=okulservisi\nkeyPassword=%s\n' "$PASS" "$PASS" > keystore.properties
  echo "Yeni keystore üretildi: keystore/release.jks  (şifre: keystore.properties)"
  echo "⚠ Bu iki dosyayı şimdi yedekleyin!"
fi

./scripts/setup-android.sh          # www → android, izinler, flavor'lar, imza ayarı
(cd android && ./gradlew assembleServisRelease $([ "${1:-}" = "--aab" ] && echo bundleServisRelease))

mkdir -p dist; rm -f dist/okul-servisi-*
BT=$(ls -d "${ANDROID_HOME:-$HOME/Android/Sdk}"/build-tools/* 2>/dev/null | sort -V | tail -1)
cp android/app/build/outputs/apk/servis/release/app-servis-release.apk dist/okul-servisi-release.apk
[ "${1:-}" = "--aab" ] && cp android/app/build/outputs/bundle/servisRelease/app-servis-release.aab dist/okul-servisi-release.aab
[ -n "$BT" ] && echo "İmza: $("$BT/apksigner" verify --print-certs dist/okul-servisi-release.apk | grep 'SHA-256' | head -1)"
echo "Hazır: dist/okul-servisi-release.apk"
