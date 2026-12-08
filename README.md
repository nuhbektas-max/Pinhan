# Okul Servisi Canlı Takip ve Akıllı Güzergâh Sistemi

Şoförün GPS konumunu velilerle gerçek zamanlı paylaşan, öğrenci evlerini haritada işaretleyip rota öneren, Capacitor ile **Android APK** olarak paketlenen uygulama. Roller: **Şoför/Yönetici** ve **Veli** (Servis Kodu + Telefon ile şifresiz giriş).

## Hızlı deneme (sunucu ve Android gerekmez)
```bash
npm run web            # http://localhost:8080
```
Giriş ekranındaki demo düğmeleriyle **bir sekmede Şoför, diğerinde Veli** olarak girin; şoförde **🧪 Sanal Araç**'a basın — araç Ankara güzergâhında yürür, veli sekmesinde canlı hareket, hız/mesafe/ETA ve yaklaşma bildirimleri görünür. Veriler `localStorage`'da tutulur (`BACKEND: 'local'`).

Demo hesapları (servis kodu `ANK-001`): Şoför `0532 000 00 01`, Veliler `0532 000 00 11…16`.

## Google Maps anahtarı
`www/js/config.js` → `GOOGLE_MAPS_API_KEY`. Maps JavaScript API, Directions API ve Geocoding API etkin olmalı. **Anahtar yoksa harita yerine bilgi kartı görünür**, öğrenci/sefer/bildirim mantığı ve simülasyon çalışmaya devam eder (rota, en yakın komşu sıralamasıyla çizilir; Directions varsa `optimizeWaypoints` + trafik kullanılır).

## Gerçek (çok cihazlı) çalışma — Flask + SQLite
```bash
pip install -r server/requirements.txt
python3 server/app.py          # :5000, ilk açılışta şema + Ankara örnek verisi
```
`config.js`'te `BACKEND: 'remote'` ve `API_BASE` (https sunucu adresiniz) ayarlayın. Şema: `server/schema.sql` (vehicles, parents, students, trips, live_positions, trip_logs). Şoför konumu 3 sn'de bir `pushLocation` ile yazılır; istemciler 2,5 sn'de bir sorgular.

## Android APK
```bash
./scripts/setup-android.sh --apk    # android/app/build/outputs/apk/debug/app-debug.apk
```
Betik: `npm install` → `cap add android` → `cap sync` → izinleri `AndroidManifest.xml`'e ekler → `BatteryOptimizationPlugin` + `MainActivity` + bildirim ikonunu kopyalar → (isteğe bağlı) `gradlew assembleDebug`. Gereksinim: Node 18+, JDK 17, Android SDK.
- İzinler: `android-additions/AndroidManifest-additions.xml` (FINE/COARSE/BACKGROUND_LOCATION, FOREGROUND_SERVICE(+_LOCATION), POST_NOTIFICATIONS, CALL_PHONE, INTERNET, ACCESS_NETWORK_STATE).
- Arka plan konumu: `@capacitor-community/background-geolocation` (ön plan servisi bildirimiyle). Pil muafiyeti: özel `BatteryOptimization` eklentisi, ilk seferde yönlendirme penceresi gösterir.

## Özellikler → dosyalar
| Alan | Dosya |
|---|---|
| İş kuralları (geofence, hız logu, izin, biniş/iniş) | `www/js/core.js` ↔ `server/app.py` |
| Yerel/uzak arka uç | `www/js/backend.js` |
| Harita, Directions, Geocoding, interpolasyonlu servis ikonu | `www/js/maps.js` |
| Arka plan GPS yayını + sanal araç | `www/js/location.js` |
| Şoför/veli arayüzü, JSON/CSV yedek | `www/js/app.js` |
| Testler | `npm test` (`tests/`) |

## Bilinen sınırlar (dürüst notlar)
- **Uygulama kapalıyken push yok:** Yaklaşma/biniş bildirimleri uygulama açık/arka plandayken yerel bildirim + sesle verilir. Uygulama tamamen kapalıyken bildirim için FCM (`@capacitor/push-notifications` + sunucuda gönderim) eklenmelidir.
- Veli ETA'sı kuş uçuşu×1,3 ve güncel hızdan (20–60 km/s) hesaplanır; Directions tabanlı canlı ETA değildir. Şoför ekranındaki rota Directions ile hesaplanır.
- Directions en fazla 23 ara durak destekler.
- Şifresiz giriş (kod + telefon) tahmin edilebilir; üretimde SMS OTP eklenmesi önerilir. Sunucuyu HTTPS arkasında çalıştırın.
- Bu ortamda Android SDK olmadığından APK derlenmedi; web arayüzü ve sunucu test edildi (`npm test`, tarayıcı duman testi).
