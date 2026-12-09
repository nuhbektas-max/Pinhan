# Okul Servisi Canlı Takip ve Akıllı Güzergâh Sistemi

Şoförün GPS konumunu velilerle gerçek zamanlı paylaşan, öğrenci evlerini haritada işaretleyip rota öneren, Capacitor ile **Android APK** olarak paketlenen uygulama. Roller: **Şoför**, **Yönetici** ve **Veli** (sunucu modunda: yönetici şifreyle girer; şoför ve veli yöneticinin verdiği **davet koduyla** girer).

## Hızlı deneme (sunucu ve Android gerekmez)
```bash
npm run web            # http://localhost:8080
```
Giriş ekranındaki demo düğmeleriyle **bir sekmede Şoför, diğerinde Veli** olarak girin; şoförde **🧪 Sanal Araç**'a basın — araç Ankara güzergâhında yürür, veli sekmesinde canlı hareket, hız/mesafe/ETA ve yaklaşma bildirimleri görünür. Veriler `localStorage`'da tutulur (`BACKEND: 'local'`).

**Öğrenci listesi boş başlar.** Veli kendi çocuğunu ve ev adresini ekler, **şoför/yönetici onaylar** (bkz. "Öğrenci kaydı"); isterseniz 👥 Öğrenciler → ＋ Yeni ile siz de ekleyebilirsiniz ("🗑 Tümünü Sil" de vardır). Hesaplar (servis kodu `ANK-001`): Şoför `0532 000 00 01`, Yönetici `0532 000 00 99`; **herhangi bir telefon veli olarak girebilir** ve çocuğunu ekleyip onaya gönderir. Örnek Ankara öğrencileri `www/js/mock-data.js` içindeki `demoStudents`'te durur (testler kullanır); sunucuda `SEED_DEMO=1` ile yüklenir.

## Gerçek kimlik bilgileri (şoför telefonu, yönetici kullanıcı adı/şifre)
Repo herkese açık olabileceğinden **telefon ve şifre koda yazılmaz**; üretilen yerel dosya/ortam değişkeniyle verilir. Şifre hiçbir yerde düz metin saklanmaz (PBKDF2/werkzeug karması).
- **Yerel mod / APK:** `DRIVER_PHONE=05xx... ADMIN_USER=admin ADMIN_PASSWORD='...' node scripts/make-local-config.js` → `www/js/local.config.js` (gitignore'lu; şoför telefonu + tuzlu PBKDF2 karması). Dosya varsa demo hesapları gizlenir, şifre tanımlı yöneticinin telefonla girişi kapanır. **APK'yı bu dosya yerindeyken derleyin**; yoksa uygulama demo numaralarıyla açılır. Not: yerel modda veri cihazdadır ve APK içindeki karma çıkarılabilir; gerçek güvenlik için sunucu modunu kullanın.
- **Sunucu (`BACKEND: 'remote'`):** `DRIVER_PHONE=... ADMIN_USER=admin ADMIN_PASSWORD='...' [SERVICE_CODE=ANK-001] python3 server/app.py` — açılışta şoför telefonu ve yönetici karması veritabanına uygulanır. Yönetici girişi `/api/login` (`username` + `password`); 5 hatalı denemeden sonra 60 sn kilit. Şifre tanımlıysa yöneticinin yalnız telefonla girişi kapanır.
- **Kullanıcı tanımlama (sunucu modu):** Yönetici uygulamasında ⚙ Ayarlar → "👥 Şoför ve veli tanımla" ile kişinin **telefonu, adı ve görevi** (şoför/veli) girilir; 6 haneli **davet kodu** üretilir ve kişiye iletilir. Kişi uygulamayı kurar, **servis kodu + telefon + davet kodu** ile girer; görevi (şoför/veli) yönetici atamıştır. Tanımsız numara giremez. Yönetici kaydı silerse kişinin açık oturumu da hemen kapanır. 5 hatalı denemeden sonra 60 sn kilit. `DRIVER_PHONE` artık yalnızca şoför bilgisini görüntü için yazar; giriş için şoföre de davet gerekir. Yerel (demo) modda bu sistem yoktur.
- Girişte yönetici için "🧑‍💼 Yönetici girişi (kullanıcı adı / şifre)" düğmesi çıkar (Yönetici APK'sında varsayılan). Yerel demo modunda şoför/veli servis kodu + telefonla girer; sunucu modunda davet kodu gerekir.

## Harita (tamamen ücretsiz)
Hesap, anahtar veya kart gerekmez: Leaflet (yerel, `www/vendor/leaflet`, v1.9.4) + OpenStreetMap karoları + **OSRM** rota (`/trip`, durak sırasını optimize eder) + **Nominatim** adres arama. Rota servisi yanıt vermezse en yakın komşu sıralaması kullanılır. Şoförün "Yol Tarifi" düğmesi cihazdaki harita uygulamasını açar (`geo:`).

**OSM sınırları:** herkese açık OSM karo, OSRM ve Nominatim sunucuları yalnızca hafif kullanım içindir (Nominatim ≤1 istek/sn; yoğun/ticari uygulama trafiğine izin vermez). Trafik bilgisi yoktur, Türkiye adres kalitesi ticari haritalardan düşük olabilir (haritadan seçme her zaman çalışır). Yoğun kullanımda `OSM_TILE_URL`, `OSRM_URL`, `NOMINATIM_URL` değerlerini kendi/ücretli sunucunuza (MapTiler, Stadia, kendi OSRM'iniz…) çevirin. Gece teması CARTO karolarını kullanır (atıf şartı vardır).

## Öğrenci kaydı: veli ekler, şoför/yönetici onaylar
1. Veli (yöneticinin tanımladığı telefon + davet kodu) girer → "➕ Çocuğumu Ekle": çocuğun adı, sınıfı, **ev adresi** (adres aranır) ya da anlık konum.
2. Kayıt **"onay bekliyor"** olarak şoför/yönetici ekranında 👥 Öğrenciler listesinin başında görünür (bildirim + sayaç). Onaylanana kadar rota, geofence ve seferde yer almaz.
3. **Onayla** → öğrenci olur, veliye "kaydınız onaylandı" bildirimi gider ve canlı takip açılır. **Reddet** (nedenle) → veli nedeni görür, düzeltip yeniden gönderir.
- **Şoför ve yönetici ikisi de onaylayabilir; yönetici takip eder:** her karar ("✅ Deniz kaydını şoför onayladı" / "✖ … yönetici reddetti (neden)") şoför ve yöneticinin olay günlüğüne düşer ve ikisine de bildirim gider; veli bu günlüğü görmez.
- Onaylı çocuğu olmayan veli canlı konumu ve şoför bilgisini göremez; bir veli en fazla 5 bekleyen kayıt açabilir.
- **Güvenlik notu:** sunucu modunda yalnızca yöneticinin tanımladığı ve davet kodunu bilen kişiler girebilir.
- Sunucu: `student_requests` tablosu, `addChildRequest` / `cancelRequest` / `resolveRequest` işlemleri.

## Ev adresi / konumu (veli)
Veli, "📍 Ev Adresi / Konumu" ekranından adresi yazıp (Nominatim ile aranır) ya da şu anki konumunu kullanarak çocuğunun ev konumunu **doğrudan** günceller; şoför onayı gerekmez (`setHome`). Yalnızca o çocuğun velisi, şoför veya yönetici kullanabilir; her değişiklik olay günlüğüne düşer. Şoför/yönetici, öğrenci düzenlemede de konumu haritadan, adresten veya anlık konumdan ayarlayabilir.

## Sunucu kurulumu (Fly.io, adım adım)
Veli, şoför ve yöneticinin birbirini görmesi için sunucu şarttır. Aşağıdaki dosyalar hazırdır: `Dockerfile`, `fly.toml`, `server/wsgi.py` (gunicorn). **Hesabı ve dağıtımı siz yaparsınız** (kredi kartı doğrulaması ister; küçük bir makine + 1 GB disk için aylık birkaç dolar).
```bash
# 1) flyctl kurun ve giriş yapın: https://fly.io/docs/flyctl/install/
fly auth login
# 2) Uygulamayı oluşturun (ad yalnızca küçük harf/rakam/tire; fly.toml'daki `app = "pinhan"` ile aynı olmalı)
fly launch --no-deploy --copy-config --name pinhan
# 3) Kalıcı disk (SQLite verisi burada durur — yoksa her dağıtımda veri silinir)
fly volumes create pinhan_data --size 1 --region fra
# 4) Gizli ayarlar (repoya girmez)
fly secrets set PINHAN_SECRET="$(openssl rand -hex 32)" \
  DRIVER_PHONE=05xxxxxxxxx ADMIN_USER=admin ADMIN_PASSWORD='sifreniz'
# 5) Dağıtım — tek makine (SQLite)
fly deploy --ha=false
fly status      # adres: https://pinhan.fly.dev  →  /api/health "ok" dönmeli
```
Sonra APK'yı sunucuya bağlayarak derleyin (adres repoya yazılmaz; gitignore'lu `local.config.js`'e gider):
```bash
API_BASE=https://pinhan.fly.dev node scripts/make-local-config.js
./scripts/release-android.sh --aab
```
- **Fly panelinden (GitHub ile) dağıtıyorsanız:** *Secrets* bölümüne `PINHAN_SECRET`, `DRIVER_PHONE`, `ADMIN_USER`, `ADMIN_PASSWORD` değerlerini girin, sonra *Retry from latest commit (main)* deyin. `pinhan_data` diski (1 GB) `fly.toml`'daki `initial_size` sayesinde dağıtım sırasında otomatik oluşturulur; oluşmazsa `fly volumes create pinhan_data --size 1 --region fra -a pinhan` komutunu kullanın (panelde disk oluşturma düğmesi yoktur).
- **Otomatik dağıtım:** `.github/workflows/fly-deploy.yml` her `main` birleştirmesinde Fly'a dağıtır (GitHub Actions → Fly dağıtımı → Run workflow ile elle de). Bir kez `FLY_API_TOKEN` secret'ı gerekir: Fly'da https://fly.io/apps/pinhan/tokens ile anahtar oluşturun, GitHub'da Settings → Secrets and variables → Actions'a ekleyin. Panelden ilk kurulum sonrası yeni sürümler kendiliğinden yüklenmez.
- İlk açılışta ANK-001 servisi, boş öğrenci listesiyle oluşur; şoför telefonu ve yönetici şifresi `fly secrets` değerlerinden uygulanır (değiştirmek için `fly secrets set` ile yeniden yazın).
- Yedek: `fly ssh sftp get /data/pinhan.db` ile veritabanını indirin (düzenli yedek alın).
- Push (FCM) için ek olarak Firebase hizmet hesabı gerekir (aşağıdaki "Push bildirimleri"); sunucuda `FCM_SERVICE_ACCOUNT` dosya yolu olarak, ya da (Fly) JSON içeriği `FCM_SERVICE_ACCOUNT_JSON` gizli değişkeni olarak verilir.
- Başka bir barındırma (VPS, Render, Railway…) kullanırsanız aynı `Dockerfile` çalışır: `/data` kalıcı diske bağlanmalı, HTTPS olmalı, tek örnek çalışmalıdır. Render'ın ücretsiz katmanı kalıcı disk vermez (veri kaybolur).

## Gerçek (çok cihazlı) çalışma — Flask + SQLite
```bash
pip install -r server/requirements.txt
python3 server/app.py          # :5000, ilk açılışta şema + Ankara örnek verisi
```
`config.js`'te `BACKEND: 'remote'` ve `API_BASE` (https sunucu adresiniz) ayarlayın. Şema: `server/schema.sql` (vehicles, parents, students, trips, live_positions, trip_logs). Şoför konumu 3 sn'de bir `pushLocation` ile yazılır; istemciler 2,5 sn'de bir sorgular.

## Android APK — tek uygulama (`tr.okulservisi.takip`, "Okul Servisi")
Herkes aynı uygulamayı kurar; **rolü yönetici belirler** (sunucu modunda):
- **Yönetici** kullanıcı adı + şifreyle girer. Kullanıcıları ⚙ Ayarlar → "👥 Kullanıcılar ve erişim talepleri" ekranından yönetir.
- **Şoför / veli** girişte **"📝 Erişim iste"** der (servis kodu, ad, telefon, görev). Yönetici talebi görür, görevi (şoför/veli) seçip **onaylar** veya sebep yazarak reddeder; onaylanınca uygulama kendiliğinden açılır (cihazdaki gizli anahtar giriş kodu olur). Yönetici isterse kişiyi kendisi tanımlayıp 6 haneli davet kodu da verebilir.
- Tanımsız/onaysız kimse giremez; yönetici kaydı silince kişinin oturumu hemen kapanır.
- **Şoför bilgileri:** Şoför ilk girişte ad, telefon ve plakasını girer (sonradan ⚙ Ayarlar → Şoför bilgileri). Bu bilgi **tüm velilere** (çocuğu henüz onaylanmamış olanlara da) görünür, "📞 Ara" ile aranır; canlı konum yalnız çocuğu onaylı velilere gider.
- **Rota sırası (şoför):** Sefer bitince gerçek sıra kaydedilir (sabah: öğrencinin alındığı sıra, akşam: teslim sırası; aracın o andaki konumuyla). Sonraki sefer **önceki sırayla** başlar, yeni öğrenciler sona eklenir. 📋 Rota ekranından istenirse **"Araca en yakından başla"** seçilir: araç konumuna en yakın öğrenciden başlanır, kalanı en kısa yola göre sıralanır, sabah okul son durak olur. Rota ekranı okula kadar tüm durakları mesafe/süre ve **yol tarifi** düğmeleriyle listeler. Çoklu duraklı tek harita bağlantısı ücretsiz OSM ile mümkün olmadığından yol tarifi durak durak açılır.
- Role göre ekran: şoför → sefer/GPS/rota/durak; veli → canlı takip, "binmeyecek", çocuk ve ev adresi ekleme (onay yönetici/şoförde); yönetici → izleme, onaylar, öğrenci CRUD, ayarlar (GPS yayını/sefer yok). Sunucu, rol dışı işlemleri reddeder.


```bash
./scripts/setup-android.sh --apk      # debug APK: android/app/build/outputs/apk/servis/debug/
./scripts/release-android.sh --aab    # imzalı release APK (+AAB): dist/okul-servisi-release.apk/.aab
```
Release betiği ilk çalıştırmada `keystore/release.jks` ve `keystore.properties` üretir (git'e girmez; **yedekleyin**, kaybederseniz güncelleme yapılamaz). Gereksinim: Node 18+, JDK 17+, Android SDK.
- Push (FCM) için Firebase'de `tr.okulservisi.takip` paket adını kaydedin.
- İzinler: `android-additions/AndroidManifest-additions.xml`. Arka plan konumu: `@capacitor-community/background-geolocation`. Pil muafiyeti: özel `BatteryOptimization` eklentisi (şoför).

## Push bildirimleri (FCM)
1. Firebase konsolunda proje açın, Android uygulaması ekleyin (paket adı `tr.okulservisi.takip`), **`google-services.json`**'u `android-additions/google-services.json` olarak koyun (`setup-android.sh` `android/app/`'a kopyalar).
2. Firebase → Proje ayarları → Hizmet hesapları → özel anahtar JSON'u indirin; sunucuda:
```bash
pip install -r server/requirements.txt
export FCM_SERVICE_ACCOUNT=/yol/service-account.json
python3 server/app.py
```
3. Uygulama girişte bildirim iznini ister, FCM token'ını `registerPush` ile sunucuya yazar (`push_tokens` tablosu), çıkışta siler.
- Veliye: yaklaşma, kapıda, biniş, teslim, sefer başladı/bitti (yalnız kendi çocuğu). Şoföre: izin bildirimi, konum isteği, hız aşımı.
- Ölü token'lar (UNREGISTERED) otomatik silinir. Yalnız `BACKEND: 'remote'` + gerçek cihazda çalışır; gerçek FCM gönderimi bu ortamda denenmedi (testler sahte gönderici kullanır).

## Çocuk fotoğrafı (isteğe bağlı, korumalı)
Veli, "📷 Fotoğraf" ile yalnızca kendi çocuğunun fotoğrafını ekler/siler; şoför yalnızca görüntüler.
- **Sunucu:** fotoğraf durum (`/api/state`) içinde taşınmaz; yalnızca `GET /api/photo/<id>` ile, `X-Token` başlığıyla, çocuğun velisine veya o servisin şoförüne, `Cache-Control: no-store` ile verilir. Yükleme: yalnızca JPEG, ≤250 KB, imza doğrulanır.
- **Arayüz:** `<img>`/URL yok; `<canvas>`'a çizilir (kaydet/sürükle/uzun basma kapalı), izleyenin numarasıyla filigran taşır. JSON/CSV dışa aktarma ve içe aktarma fotoğrafı içermez. Yüklenirken EXIF/konum bilgisi silinir.
- **Android:** `MainActivity` `FLAG_SECURE` ile ekran görüntüsü/ekran kaydını engeller (uygulamanın tamamında; son uygulamalar önizlemesi de boş görünür).
- **Sınır:** başka bir kamerayla ekranın fotoğrafını çekmek veya kök (root) erişimli cihazları teknik olarak engellemek mümkün değildir; filigran bunu caydırmak içindir. Tarayıcı (web) sürümünde ekran görüntüsü engellenemez.

## Özellikler → dosyalar
| Alan | Dosya |
|---|---|
| İş kuralları (geofence, hız logu, izin, biniş/iniş) | `www/js/core.js` ↔ `server/app.py` |
| Yerel/uzak arka uç | `www/js/backend.js` |
| Harita (OSM), rota, adres arama, interpolasyonlu servis ikonu | `www/js/maps.js` |
| Arka plan GPS yayını + sanal araç | `www/js/location.js` |
| Şoför/veli arayüzü, JSON/CSV yedek | `www/js/app.js` |
| Testler | `npm test` (`tests/core.test.js`), `python3 -m unittest tests.test_server` |

## Bilinen sınırlar (dürüst notlar)
- **Push (FCM) kurulum gerektirir:** Kodu hazır, ama Firebase projesi sizin olmalı (aşağıdaki "Push bildirimleri" bölümü). Kurulmazsa uygulama açıkken yerel bildirim + ses çalışır, kapalıyken bildirim gelmez.
- Veli ETA'sı kuş uçuşu×1,3 ve güncel hızdan (20–60 km/s) hesaplanır; trafikli canlı ETA değildir. Şoför ekranındaki rota OSRM ile hesaplanır.
- Davet kodu 6 haneli; kilit mekanizması vardır. İsterseniz SMS OTP eklenebilir. Sunucuyu HTTPS arkasında çalıştırın.
- APK'lar derlenip imzalandı ancak **gerçek bir cihazda/emülatörde denenmedi**; web arayüzü ve sunucu test edildi (`npm test`: 17 JS testi, `python3 -m unittest tests.test_server`: 4 test, tarayıcı duman testi). OSM sunucularına bu geliştirme ortamından erişilemediği için gerçek karo/rota/adres çağrıları testlerde sahte yanıtla denendi.
- Eski `proposeLocation`/`resolveLocation` (konum önerisi + onay) arka uçta durur ama veli arayüzü artık `setHome` kullanır.

## KVKK / sorumluluk beyanı

- Metinler `www/js/legal.js` içindedir (aydınlatma, açık rıza, sorumluluk reddi). **Genel şablondur**: yayınlamadan önce `[SERVİS İŞLETMECİSİ ÜNVANI, ADRES, İLETİŞİM]` alanını doldurun ve hukuk danışmanına gösterin.
- Herkes (yönetici, şoför, veli) ilk girişte kapatılamaz bir ekranda onaylar; "Reddet" çıkış yapar. Erişim talebinde onay kutusu zorunludur.
- Sunucu onayı `consents` tablosunda (kim, sürüm, zaman, IP) tutar. Onaylanmamış oturuma kişisel veri **gönderilmez** ve işlem yapılamaz (403).
- Metin değişince `legal.js` `VER` ile `server/app.py` `LEGAL_VERSION` birlikte artırılır → herkesten yeniden onay istenir.

## Görsel kimlik ve arayüz

- Marka: lacivert (#14213d) + okul servisi sarısı (#f5b301). `NODE_PATH=$(npm root -g) node scripts/make-icons.js` logoyu (`www/img/logo.svg`) ve Android ikonlarını üretir; `setup-android.sh` bunları ve lacivert açılış ekranını projeye koyar.
- Veli: tek bakışta durum kartı (🟢 yolda · 🟡 yaklaşıyor · 🔔 kapıda · ✅ bindi · ⏳/⚠️ konum yok · ⚪ sefer yok), renk + simge + yazı birlikte. Haritada ev/okul damla işaretçileri, çocuk yoksa boş durum kartı, ilk veri gelene dek iskelet.
- Şoför: büyük sıradaki öğrenci kartı, büyük eylem düğmeleri, sakin ikincil düğmeler; sinyal/internet kesilince ekranın üstünde kırmızı sabit uyarı şeridi.
- Tema: Ayarlar'dan (şoför) veya Menü'den (veli) Otomatik / Hep koyu / Hep açık.
