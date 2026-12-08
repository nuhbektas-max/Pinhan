/* Uygulama yapılandırması — yayına almadan önce düzenleyin. */
window.PN = window.PN || {};
PN.CONFIG = {
  // Google Cloud Console'da şu API'leri etkinleştirin: Maps JavaScript API, Directions API, Geocoding API.
  // Anahtarı Android uygulama paketi (tr.okulservisi.takip) ve/veya HTTP yönlendirici ile kısıtlayın.
  GOOGLE_MAPS_API_KEY: '',

  // 'local'  : Tarayıcı/telefon içi demo (localStorage). Sunucu gerekmez; aynı cihazdaki sekmeler arasında canlı çalışır.
  // 'remote' : server/app.py (Flask + SQLite) ile gerçek çok cihazlı çalışma.
  BACKEND: 'local',
  API_BASE: 'http://10.0.2.2:5000', // Android emülatöründen bilgisayardaki sunucu; gerçekte https://sunucu-adresiniz

  PUSH_INTERVAL_MS: 3000,   // Şoför konumunu sunucuya yazma aralığı (3-5 sn)
  POLL_INTERVAL_MS: 2500,   // Veli/şoför ekranı yenileme aralığı (remote mod)
  GEOFENCE_OPTIONS: [250, 500, 1000],
  SPEED_OPTIONS: [30, 50, 70],
};

/* ---- Harita sağlayıcısı ----
   MAP_PROVIDER: 'auto'  → GOOGLE_MAPS_API_KEY varsa Google, yoksa (ya da Google yüklenemezse) OpenStreetMap
                 'google' | 'osm' → zorla.
   OSM sağlayıcısı: Leaflet (yerel, www/vendor) + OSM karoları + OSRM rota + Nominatim adres.
   Herkese açık OSM/OSRM/Nominatim sunucuları yalnızca hafif kullanım içindir (bkz. README); üretimde kendi/ücretli
   sunucunuzun adreslerini aşağıya yazın (ör. MapTiler, Stadia, OpenRouteService-uyumlu OSRM). */
PN.CONFIG.MAP_PROVIDER = 'osm'; // ücretsiz OpenStreetMap'e sabitlendi (Google için 'auto' + anahtar)
PN.CONFIG.OSM_TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
PN.CONFIG.OSM_NIGHT_TILE_URL = 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png';
PN.CONFIG.OSM_ATTRIBUTION = '© OpenStreetMap katkıda bulunanlar';
PN.CONFIG.OSM_NIGHT_ATTRIBUTION = '© OpenStreetMap © CARTO';
PN.CONFIG.NOMINATIM_URL = 'https://nominatim.openstreetmap.org';
PN.CONFIG.OSRM_URL = 'https://router.project-osrm.org';
