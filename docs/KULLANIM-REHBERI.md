---
title: "Okul Servisi — Kullanım Rehberi"
lang: tr
---

**Okul Servisi**, servis aracının canlı konumunu velilerle paylaşan Android uygulamasıdır. Herkes **aynı uygulamayı** kurar; ekranı **rolünüz** belirler: **Veli**, **Şoför** ya da **Yönetici**.

# 1. Herkes için: kurulum ve giriş

## Kurulum
1. Size gönderilen **okul-servisi-release.apk** dosyasını telefona indirin.
2. Dosyaya dokunup kurun. "Bilinmeyen kaynaklardan yükleme" uyarısı çıkarsa **izin verin** (Ayarlar → bu kaynaktan yüklemeye izin ver).
3. Uygulamanın **konum**, **bildirim** ve (şoför için) **pil** izin isteklerini kabul edin.

Yeni sürüm geldiğinde yeni APK'yı eskisinin üstüne kurun; kaldırmanız gerekmez.

## Giriş (veli ve şoför): "Erişim iste"
Uygulamaya kimse kendi kendine giremez; **yönetici onaylar**.

1. Uygulamayı açın. **Servis Kodu** alanına yöneticinizin verdiği kodu yazın (örnek: `ANK-001`).
2. **📝 Erişim iste (yeni kullanıcı)** düğmesine basın.
3. **Ad soyad**, **telefon numaranız** ve **görevinizi** (Veli ya da Şoför) girin.
4. **KVKK aydınlatma metni ve sorumluluk beyanını** okuyun, kutuyu işaretleyin.
5. **Talebi Gönder** deyin. Talebiniz yöneticiye iletilir ve ekranda bekleme mesajı görünür.
6. Yönetici onaylayınca uygulama **kendiliğinden açılır**.

> **Yönetici size 6 haneli bir davet kodu verdiyse:** Servis kodu + telefon numaranız + davet kodunuzla doğrudan giriş yapabilirsiniz.

## KVKK ve sorumluluk onayı
İlk girişte **KVKK aydınlatma metni, açık rıza ve sorumluluk beyanı** ekranı çıkar. Onaylamadan uygulama açılmaz (kişisel veriler gösterilmez). **Reddet ve çık** derseniz oturumunuz kapanır. Metne giriş ekranındaki *KVKK Aydınlatma Metni* bağlantısından her zaman ulaşabilirsiniz.

## Ekran ayarları
**Ayarlar** (veli için **☰ Menü**) bölümünde:

- **🌓 Tema:** Otomatik (akşam koyu) / Hep koyu / Hep açık
- **🔤 Yazı ve düğme boyutu:** Küçük, Orta, Büyük. Yazılar fazla büyük geliyorsa *Küçük*'ü seçin; harita büyür.

# 2. Veli rehberi

## İlk adım: çocuğunuzu ekleyin
1. **➕ Çocuğumu Ekle**'ye basın.
2. Çocuğun **adı soyadı**, **sınıfı** ve **ev adresini** girin.
3. **📍 Adresi Bul ve Onaya Gönder** ile adresi aratıp gönderin. Evdeyseniz **🎯 Şu Anki Konumum Ev Adresi — Onaya Gönder** daha kesin sonuç verir. Kayıt **"onay bekliyor"** olur.
4. **Şoför ya da yönetici onaylayınca** size bildirim gelir ve canlı takip açılır. Reddedilirse **nedenini** görürsünüz; düzeltip yeniden gönderebilirsiniz.

Onaylanana kadar canlı konum **görünmez**. Birden fazla çocuğunuz varsa ayrı ayrı ekleyin; üstteki çocuk adlarından seçim yaparsınız.

## Ana ekran
- **Durum kartı** servisin durumunu renkle söyler:
    - 🟢 **Servis yolda**
    - 🟡 **Servis yaklaşıyor**
    - 🔔 **Servis kapıda**
    - ✅ **Tamamlandı** (bindi / teslim edildi)
    - ⚪ **Servis bekleniyor** (sefer yok)
- **Harita:** Servis aracı canlı hareket eder; evinizin ve okulun konumu işaretlidir.
- **Hız / Evinize kalan / Tahmini varış:** Aracın hızı, size kalan yol ve tahmini varış süresi.
- **Şoför kartı:** Şoförün adı, telefonu ve plakası görünür. **📞 Şoförü Ara** ile arayabilirsiniz.

## Bildirimler
Servis evinize **yaklaşırken**, **kapıya geldiğinde**, çocuğunuz **bindiğinde**, **teslim edildiğinde** ve **sefer başladığında / bittiğinde** uyarı alırsınız. Geçmiş bildirimler için **🔔 Bildirimler**'e dokunun.

> **Not:** Bildirimler şu an uygulama **açıkken** garanti çalışır. Uygulama kapalıyken bildirim için Firebase ayarı gerekir (yönetici tarafından yapılır).

## Bugün binmeyecek
Çocuğunuz servise binmeyecekse **🚫 Bugün Binmeyecek**'e basın. **🌅 Sabah**, **🌇 Akşam** ya da **Tüm gün** seçip **Bildir**'e basın. Bildirim şoförün ekranına anında düşer ve çocuğunuz rotadan çıkarılır. Fikir değiştirirseniz düğme **↩ İzni Düzenle**'ye döner; **✔ Servisi kullanacak** ile izni kaldırın.

## Ev adresi / konumu
Taşındıysanız **📍 Ev Adresi / Konumu**'na basın. Yeni adresi yazıp **📍 Adresi Bul ve Kaydet**'e basın ya da evdeyken **🎯 Şu Anki Konumumu Ev Yap**'ı kullanın. Değişiklik **onay beklemeden hemen** uygulanır ve olay günlüğüne düşer.

## Fotoğraf (isteğe bağlı)
**📷 Fotoğraf** ile yalnızca **kendi çocuğunuzun** fotoğrafını ekleyip silebilirsiniz. Fotoğraf şoföre görünür, korumalıdır (ekran görüntüsü engellidir, üzerinde filigran vardır).

## Çıkış
**☰ Menü → Çıkış Yap**.

# 3. Şoför rehberi

## İlk girişte
**Şoför bilgileri** penceresi açılır: **ad**, **telefon** ve **plaka** yazın. Bu bilgi **velilere görünür** (veliler sizi arayabilir). Sonradan **⚙ Ayarlar → Şoför bilgileri**'nden değiştirilir.

## Telefon ayarları (önemli, bir kez)
- Konum iznini **"Her zaman izin ver"** yapın. Yoksa ekran kapanınca konum kesilir.
- **Pil optimizasyonu muafiyeti:** Uygulama açılışta isteyecek, **Ayarı Aç**'a basın. Xiaomi / Redmi / Oppo / Huawei telefonlarda ayrıca: Ayarlar → Uygulamalar → Okul Servisi → **Otomatik başlat: Açık**, **Pil tasarrufu: Kısıtlama yok**; son uygulamalarda uygulamayı **kilitleyin**.

## Seferi başlatma
1. **▶ Seferi Başlat**'a basın.
2. **🌅 Sabah** (evlerden al, okula bırak) ya da **🌇 Akşam** (okuldan al, evlere bırak) seçin.
3. Konum paylaşımı başlar, rota haritada çizilir. Üstte **● Sabah seferi** ve hızınız görünür.

## Sefer sırasında
- Altta **sıradaki öğrenci** kartı vardır (adı, adresi, kalan yol ve süre). **🧭 Harita Uygulamasında Yol Tarifi** ile telefonunuzdaki harita uygulaması açılır.
- Durağa vardığınızda **🔔 Kapıda Bekleniyor**'a basın. Veliye "servis kapıda" bildirimi gider.
- Çocuk **sabah** servise bindiğinde **✅ Öğrenci Alındı**; **akşam** evde indiğinde **🏠 Eve Teslim Edildi**'ye basın.
- Sabah tüm öğrenciler alınınca **🏫 Okula Teslim Edildi** çıkar.
- İşiniz bitince **⏹ Seferi Bitir**'e basın (onay sorar). Konum paylaşımı durur.

Yaklaşma, hız ve izin bildirimleri otomatiktir: servis bir eve belirlenen mesafede yaklaşınca veliye uyarı gider; hız limitini aşarsanız size ve yöneticiye uyarı düşer.

## Rota ekranı (📋 Rota)
- **📋 Önceki sıra:** Bir önceki seferdeki sırayı kullanır (yeni öğrenciler sona eklenir). Her gün aynı sıra ise en kolayı budur.
- **📍 Araca en yakından başla:** Araca en yakın öğrenciyle başlar, kalanı en kısa yola göre sıralar. Sabah sefer okulda biter.
- Her durak için **mesafe, süre ve 🧭 Yol tarifi** düğmesi vardır.

## Öğrenciler (👥 Öğrenciler)
- Velilerin eklediği **onay bekleyen** kayıtlar listenin başında görünür. **Onayla** ya da **Reddet** (nedenini yazın).
- **＋ Yeni** ile siz de öğrenci ekleyebilir, mevcut öğrenciyi düzenleyebilirsiniz (adres/konum haritadan seçilebilir).

## Uyarılar
Sefer sırasında **GPS ya da internet kesilirse** ekranın üstünde **kırmızı uyarı şeridi** çıkar ve sesli uyarı verilir. Konumu açın ya da internete bağlanın; düzelince bildirir.

## Ekranı düzenleme
- Alt panelin üstündeki **çizgiye (tutamaç) dokunun**: panel küçülür, harita büyür. Tekrar dokunun, açılır.
- **Ayarlar → Yazı ve düğme boyutu** ile Küçük / Orta / Büyük seçin.

## 🧪 Sanal Araç (deneme)
Gerçek seferden önce sistemi denemek için **🧪 Sanal Araç** araç hareketini simüle eder. **Veliler sanal konumu da görür**, bu yüzden gerçek servis saatinde kullanmayın.

# 4. Yönetici rehberi

## Giriş
Girişte **🧑‍💼 Yönetici girişi (kullanıcı adı / şifre)** düğmesine basın. Servis kodu, **kullanıcı adı** ve **şifrenizi** girin. 5 yanlış denemeden sonra 60 saniye kilitlenir.

> **Şifrenizi kimseyle paylaşmayın.** İkinci bir yönetici gerekiyorsa şifre paylaşmak yerine aşağıdaki "Yönetici ekleme" bölümünü kullanın.

Yönetici ekranı **izleme ekranıdır**: aracı canlı görür, sefer başlatamaz.

## Kullanıcıları yönetme
**⚙ Ayarlar → 👥 Kullanıcılar ve erişim talepleri**:

- **Bekleyen erişim talepleri:** Kişi uygulamadan "Erişim iste" dediğinde burada görünür. **Görevini** (Veli / Şoför) seçip **✅ Onayla** ya da **✖ Reddet** (neden yazın). Onaylanınca kişinin uygulaması kendiliğinden açılır.
- **Elle tanımlama:** **Görev** (Veli / Şoför / **🛡 Yönetici**), **ad soyad** ve **telefon** yazıp **Tanımla ve kod üret**'e basın. Çıkan **6 haneli kodu** kişiye iletin. Kişi servis kodu + telefonu + bu kodla girer.
- **🗑 Sil:** Kişinin erişimini **hemen** kapatır; açık oturumu da düşer.

### Yönetici ekleme (ikinci yönetici telefonu)
1. Görev olarak **🛡 Yönetici**'yi seçin, ad ve telefonu yazın, **Tanımla ve kod üret**'e basın.
2. 6 haneli kodu o kişiye iletin.
3. Kişi uygulamada **servis kodu + kendi telefonu + kod** ile girer ve yönetici ekranını görür. Kullanıcı adı/şifre gerekmez.

Bir yönetici başka kullanıcı ekleyebilir ve silebilir; bu yüzden yönetici görevini yalnızca güvendiğiniz kişilere verin. Şoför ve veliler yönetici ekleyemez.

## Öğrenciler ve onaylar
- Veli çocuğunu eklediğinde **bildirim ve sayaç** çıkar. **👥 Öğrenciler**'de bekleyenleri **onaylayın / reddedin**. Şoför de onaylayabilir; her karar olay günlüğüne düşer.
- **＋ Yeni**, düzenleme ve **🗑 Tümünü Sil** (yeni dönem) buradadır.
- Konum güncelleme istekleri (**📍 onay bekliyor**) burada çıkar.

## Yedekleme ve toplu yükleme
**Ayarlar → Yedekleme / Toplu yükleme**:

- **⬇ JSON / ⬇ CSV:** Öğrenci listesini indirir.
- **⬆ İçe aktar:** JSON ya da CSV dosyasından öğrencileri yükler. *"Mevcut listeyi sil"* kutusu yeni dönem içindir.

(Sunucu veritabanının otomatik gece yedeği ayrıca alınır; bu ekrandaki dosya sizin ek kopyanızdır.)

## Ayarlar
- **Yaklaşma alarmı:** Servis bir eve bu mesafeye gelince veliye uyarı gider.
- **Hız limiti:** Aşılırsa uyarı düşer; **Hız aşımı günlüğü**nde son kayıtlar görünür.
- **Okul adı ve konumu:** Adresten ya da haritadan seçilir.
- **Olaylar ve Günlük:** Onaylar, sefer başlangıç/bitişleri, uyarılar.

# 5. Sık sorulanlar ve sorunlar

**Giriş yapamıyorum.** Servis kodunu, telefonu ve (varsa) davet kodunu kontrol edin. "Yönetici sizi tanımlamış olmalı" uyarısı çıkarsa yönetici sizi henüz onaylamamıştır. Yönetici sizi sildiyse oturumunuz kapanır; yeniden **Erişim iste** yapın.

**"Çok fazla hatalı deneme" diyor.** 60 saniye bekleyip tekrar deneyin.

**Servis haritada görünmüyor.** Sefer başlamamıştır ya da çocuğunuzun kaydı henüz onaylanmamıştır. Şoförün seferi başlattığından emin olun.

**Konum eski kalıyor (şoför).** Konum iznini "Her zaman izin ver" yapın, pil muafiyetini verin, internet ve GPS'in açık olduğunu kontrol edin. Ekran üstündeki kırmızı şeride bakın.

**Bildirim gelmiyor (veli).** Uygulama kapalıyken bildirim için sunucuda Firebase ayarının yapılmış olması gerekir; yapılana kadar bildirimler uygulama açıkken gelir. Telefonun bildirim iznini ve pil tasarrufu kısıtlamasını kontrol edin.

**Yazılar çok büyük / harita küçük.** Ayarlar'dan **Yazı ve düğme boyutu → Küçük** seçin, şoförse alt panelin çizgisine dokunarak paneli küçültün.

**Adres bulunamıyor.** Mahalle ve sokağı sadeleştirerek yazın ya da **şu anki konumumu kullan** deyin. Adres hâlâ bulunamazsa şoför/yönetici öğrenciyi **haritadan** işaretleyebilir.

**Şifremi unuttum (yönetici).** Şifre sunucu ayarındadır; sunucuyu yöneten kişi yenisini tanımlar. Kendi şifrenizi başkalarına göndermeyin.

# 6. Gizlilik

- Veli yalnızca **kendi çocuğunun** bilgisini ve servis konumunu görür; yönetici bilgisi velilere gitmez.
- Konum yalnızca **sefer sırasında** paylaşılır, sefer bitince durur.
- Uygulama KVKK onayı alınmadan kişisel veri göstermez.
- Verileriniz hakkında bilgi, düzeltme ve silme talepleriniz için servis işletmecisine başvurabilirsiniz.

*Sorunlarda yöneticinize ya da servis işletmecisine ulaşın.*
