/* Uygulama yapılandırması — yayına almadan önce düzenleyin. */
window.PN = window.PN || {};
PN.CONFIG = {
  // 'local'  : Tarayıcı/telefon içi demo (localStorage). Sunucu gerekmez; aynı cihazdaki sekmeler arasında canlı çalışır.
  // 'remote' : server/app.py (Flask + SQLite) ile gerçek çok cihazlı çalışma.
  BACKEND: 'local',
  API_BASE: 'http://10.0.2.2:5000', // Android emülatöründen bilgisayardaki sunucu; gerçekte https://sunucu-adresiniz

  PUSH_INTERVAL_MS: 3000,   // Şoför konumunu sunucuya yazma aralığı (3-5 sn)
  POLL_INTERVAL_MS: 2500,   // Veli/şoför ekranı yenileme aralığı (remote mod)
  GEOFENCE_OPTIONS: [250, 500, 1000],
  SPEED_OPTIONS: [30, 50, 70],
};

// Gerçek sunucu adresi repoya yazılmaz: scripts/make-local-config.js → gitignore'lu www/js/local.config.js (PN.LOCAL.backend / apiBase)
if (PN.LOCAL) {
  if (PN.LOCAL.backend) PN.CONFIG.BACKEND = PN.LOCAL.backend;
  if (PN.LOCAL.apiBase) PN.CONFIG.API_BASE = PN.LOCAL.apiBase;
}

/* ---- Harita (tamamen ücretsiz) ----
   Leaflet (yerel, www/vendor) + OpenStreetMap karoları + OSRM rota + Nominatim adres. Hesap/anahtar gerekmez.
   Herkese açık sunucular yalnızca hafif kullanım içindir; yoğun kullanımda aşağıdaki adresleri kendi sunucunuzla değiştirin. */
PN.CONFIG.OSM_TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
PN.CONFIG.OSM_NIGHT_TILE_URL = 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png';
PN.CONFIG.OSM_ATTRIBUTION = '© OpenStreetMap katkıda bulunanlar';
PN.CONFIG.OSM_NIGHT_ATTRIBUTION = '© OpenStreetMap © CARTO';
PN.CONFIG.NOMINATIM_URL = 'https://nominatim.openstreetmap.org';
PN.CONFIG.OSRM_URL = 'https://router.project-osrm.org';
