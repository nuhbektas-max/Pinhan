/* Konum yayıncısı (Capacitor arka plan servisi / tarayıcı GPS) ve sanal araç simülatörü. */
window.PN = window.PN || {};
(function () {
  const U = PN.U;
  const isNative = () => !!(window.Capacitor && Capacitor.isNativePlatform && Capacitor.isNativePlatform());

  const Broadcaster = {
    _id: null, _web: null, _last: null, _lastEmit: 0, _wake: null, active: false,
    isNative,
    /** onFix({lat,lng,speed(km/s),bearing}) — en fazla PUSH_INTERVAL_MS'de bir çağrılır */
    async start(onFix) {
      if (this.active) return; this.active = true; this._last = null; this._lastEmit = 0;
      const emit = (f) => {
        const now = Date.now();
        if (now - this._lastEmit < PN.CONFIG.PUSH_INTERVAL_MS - 200) return;
        let speed = f.speed != null && f.speed >= 0 ? f.speed * 3.6 : null, bearing = f.bearing;
        if (this._last) {
          const dt = (now - this._last.t) / 1000, d = U.haversine(this._last, f);
          if (speed == null && dt > 0) speed = (d / dt) * 3.6;
          if ((bearing == null || isNaN(bearing)) && d > 3) bearing = U.bearing(this._last, f);
        }
        this._last = { lat: f.lat, lng: f.lng, t: now }; this._lastEmit = now;
        onFix({ lat: f.lat, lng: f.lng, speed: speed || 0, bearing: bearing || 0 });
      };
      if (isNative()) {
        try { await Capacitor.registerPlugin('BatteryOptimization').keepAwake(); } catch (e) { /* eski sürüm */ }
        const BG = Capacitor.registerPlugin('BackgroundGeolocation');
        this._id = await BG.addWatcher({
          backgroundTitle: 'Servis seferi sürüyor', backgroundMessage: 'Konumunuz velilerle paylaşılıyor.',
          requestPermissions: true, stale: false, distanceFilter: 0,
        }, (loc, err) => {
          if (err) { if (err.code === 'NOT_AUTHORIZED') PN.UI.locationDenied(); return; }
          emit({ lat: loc.latitude, lng: loc.longitude, speed: loc.speed, bearing: loc.bearing });
        });
      } else {
        if (!navigator.geolocation) throw new Error('Bu cihazda GPS desteklenmiyor.');
        this._web = navigator.geolocation.watchPosition(
          (p) => emit({ lat: p.coords.latitude, lng: p.coords.longitude, speed: p.coords.speed, bearing: p.coords.heading }),
          (e) => PN.UI.toast('GPS hatası: ' + e.message, 'err'), { enableHighAccuracy: true, maximumAge: 1000, timeout: 15000 });
        try { this._wake = await navigator.wakeLock.request('screen'); } catch (e) { /* desteklenmiyor */ }
      }
    },
    async stop() {
      this.active = false;
      if (isNative()) { try { await Capacitor.registerPlugin('BatteryOptimization').release(); } catch (e) { /* */ } }
      if (this._id != null) { try { await Capacitor.registerPlugin('BackgroundGeolocation').removeWatcher({ id: this._id }); } catch (e) { /* */ } this._id = null; }
      if (this._web != null) { navigator.geolocation.clearWatch(this._web); this._web = null; }
      if (this._wake) { try { await this._wake.release(); } catch (e) { /* */ } this._wake = null; }
    },
    async oneShot() {
      if (isNative()) {
        // Tek seferlik konum için kısa süreli watcher
        const BG = Capacitor.registerPlugin('BackgroundGeolocation');
        return new Promise(async (resolve, reject) => {
          let id = null; const t = setTimeout(async () => { if (id) await BG.removeWatcher({ id }); reject(new Error('Konum alınamadı')); }, 15000);
          id = await BG.addWatcher({ requestPermissions: true, stale: false }, async (loc, err) => {
            if (err) { clearTimeout(t); await BG.removeWatcher({ id }); return reject(new Error('Konum izni verilmedi')); }
            clearTimeout(t); await BG.removeWatcher({ id }); resolve({ lat: loc.latitude, lng: loc.longitude });
          });
        });
      }
      return new Promise((resolve, reject) => navigator.geolocation
        ? navigator.geolocation.getCurrentPosition((p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }), (e) => reject(new Error('Konum alınamadı: ' + e.message)), { enableHighAccuracy: true, timeout: 15000 })
        : reject(new Error('GPS desteklenmiyor')));
    },
  };

  /** Sanal araç: verilen yolu (≈10 m adımlarla) PUSH aralığında yürür; duraklarda bekler. */
  const Sim = {
    timer: null, active: false,
    /** path: [{lat,lng}], stops: [{lat,lng}], opts:{kmh, mult} */
    start(path, stops, onFix, opts) {
      this.stop();
      const pts = U.densify(path, 10);
      if (pts.length < 2) { PN.UI.toast('Simülasyon için rota yok', 'err'); return false; }
      this.active = true;
      const kmh = (opts && opts.kmh) || 40, mult = (opts && opts.mult) || 4, dt = PN.CONFIG.PUSH_INTERVAL_MS / 1000;
      const visited = new Set(); let i = 0, dwell = 0;
      const tick = () => {
        const p = pts[Math.min(i, pts.length - 1)], nxt = pts[Math.min(i + 1, pts.length - 1)];
        const bearing = U.bearing(p, nxt);
        stops.forEach((s, k) => { if (!visited.has(k) && U.haversine(p, s) < 30) { visited.add(k); dwell = 2; } });
        if (dwell > 0) { dwell--; onFix({ lat: p.lat, lng: p.lng, speed: 0, bearing }); return; }
        onFix({ lat: p.lat, lng: p.lng, speed: kmh, bearing });
        i += Math.max(1, Math.round((kmh / 3.6) * dt * mult / 10));
        if (i >= pts.length) { this.stop(); PN.UI.toast('Sanal araç rotayı tamamladı', 'ok'); }
      };
      tick(); this.timer = setInterval(tick, PN.CONFIG.PUSH_INTERVAL_MS);
      return true;
    },
    stop() { clearInterval(this.timer); this.timer = null; this.active = false; },
  };

  /** "Konumum": yalnızca ekranda mavi nokta için hafif GPS izleme (sunucuya hiçbir şey yazmaz, arka plan servisi başlatmaz). */
  const Me = {
    _w: null, last: null, active: false,
    start(onFix, onErr) {
      if (!navigator.geolocation) { onErr(new Error('Bu cihazda GPS desteklenmiyor.')); return false; }
      this.active = true;
      this._w = navigator.geolocation.watchPosition((p) => {
        this.last = { lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy };
        onFix(this.last);
      }, (e) => {
        if (e.code === 1) { this.stop(); onErr(new Error('Konum izni verilmedi. Ayarlardan konum iznini açın.')); } // kalıcı hata
        else if (!this._warned) { this._warned = true; PN.UI.toast('Konum şu an alınamıyor, aranıyor…'); } // geçici hata: izlemeyi sürdür
      },
      { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 });
      return true;
    },
    stop() { if (this._w != null) navigator.geolocation.clearWatch(this._w); this._w = null; this.active = false; this.last = null; this._warned = false; },
  };

  PN.Me = Me; PN.Broadcaster = Broadcaster; PN.Sim = Sim;
})();
