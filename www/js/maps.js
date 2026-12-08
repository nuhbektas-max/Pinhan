/* Çift sağlayıcılı harita katmanı: Google Maps (anahtar varsa) veya Leaflet + OpenStreetMap (ücretsiz).
   Servisler: Maps.geocode / reverseGeocode / route  — sağlayıcıya göre Google ya da Nominatim/OSRM.
   Görünüm: PN.MapView (aynı API, iki uygulama). Harita hiç açılamazsa çağrılar sessizce no-op olur. */
window.PN = window.PN || {};
(function () {
  const U = PN.U;
  const NIGHT = [
    { elementType: 'geometry', stylers: [{ color: '#1d2433' }] },
    { elementType: 'labels.text.fill', stylers: [{ color: '#9aa7c0' }] },
    { elementType: 'labels.text.stroke', stylers: [{ color: '#1d2433' }] },
    { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#2e3a52' }] },
    { featureType: 'road.highway', elementType: 'geometry', stylers: [{ color: '#3d4c6b' }] },
    { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#0f1624' }] },
    { featureType: 'poi', stylers: [{ visibility: 'off' }] },
  ];
  const BUS_PATH = 'M -7 -14 Q 0 -19 7 -14 L 7 14 Q 0 16 -7 14 Z M -5 -12 L 5 -12 L 5 -7 L -5 -7 Z';
  const STOP_COLORS = { done: '#2e9e5b', next: '#f5b301', absent: '#8a93a6', home: '#1976d2', waiting: '#e8590c' };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  /* ------------------------------------------------------------------ servisler */
  let initPromise = null, provider = null, googlePromise = null;

  function loadGoogle() {
    if (googlePromise) return googlePromise;
    const key = PN.CONFIG.GOOGLE_MAPS_API_KEY;
    googlePromise = new Promise((resolve, reject) => {
      if (window.google && google.maps) return resolve();
      if (!key) return reject(new Error('Google Maps API anahtarı tanımlı değil.'));
      window.__pnMapsReady = () => resolve();
      window.gm_authFailure = () => { PN.UI && PN.UI.toast('Google Maps anahtarı reddedildi; harita çalışmayabilir.', 'err', 6000); };
      const s = document.createElement('script');
      s.src = 'https://maps.googleapis.com/maps/api/js?key=' + encodeURIComponent(key) + '&libraries=geometry&language=tr&region=TR&callback=__pnMapsReady';
      s.async = true; s.onerror = () => reject(new Error('Google Maps yüklenemedi (ağ).'));
      setTimeout(() => reject(new Error('Google Maps zaman aşımı')), 15000);
      document.head.appendChild(s);
    });
    return googlePromise;
  }

  const Maps = {
    /** 'google' | 'osm' — ilk çağrıda belirlenir. Google istenip yüklenemezse OSM'e düşer. */
    init() {
      if (initPromise) return initPromise;
      const want = PN.CONFIG.MAP_PROVIDER || 'auto';
      initPromise = (async () => {
        if (want !== 'osm' && (PN.CONFIG.GOOGLE_MAPS_API_KEY || want === 'google')) {
          try { await loadGoogle(); provider = 'google'; return provider; }
          catch (e) { if (want === 'google') throw e; console.warn('Google Maps yok, OpenStreetMap kullanılıyor:', e.message); }
        }
        if (!window.L) throw new Error('Leaflet yüklenemedi.');
        provider = 'osm'; return provider;
      })();
      return initPromise;
    },
    provider() { return provider; },
    available() { return provider !== null; },

    async geocode(address) {
      await Maps.init();
      if (provider === 'google') return googleGeocode(address);
      const r = await nominatim('/search?format=jsonv2&limit=1&countrycodes=tr&accept-language=tr&q=' + encodeURIComponent(address));
      if (!r.length) throw new Error('Adres bulunamadı');
      return { lat: +r[0].lat, lng: +r[0].lon, formatted: r[0].display_name };
    },
    async reverseGeocode(p) {
      await Maps.init();
      if (provider === 'google') return googleReverse(p);
      try { const r = await nominatim('/reverse?format=jsonv2&accept-language=tr&lat=' + p.lat + '&lon=' + p.lng); return r.display_name || ''; } catch (e) { return ''; }
    },
    /** Optimize rota. origin {lat,lng}; stops [{id,lat,lng}]; destination verilirse son durak odur, yoksa serbest bitiş.
        Dönüş: {order:[ids], path:[{lat,lng}]} */
    async route(origin, stops, destination) {
      await Maps.init();
      return provider === 'google' ? googleRoute(origin, stops, destination) : osrmRoute(origin, stops, destination);
    },
  };

  // --- Google servisleri
  function googleGeocode(address) {
    return new Promise((resolve, reject) => new google.maps.Geocoder().geocode({ address, region: 'TR', language: 'tr' }, (res, st) => {
      if (st === 'OK' && res[0]) { const l = res[0].geometry.location; resolve({ lat: l.lat(), lng: l.lng(), formatted: res[0].formatted_address }); }
      else reject(new Error('Adres bulunamadı (' + st + ')'));
    }));
  }
  function googleReverse(p) {
    return new Promise((resolve) => new google.maps.Geocoder().geocode({ location: p, language: 'tr' }, (res, st) => resolve(st === 'OK' && res[0] ? res[0].formatted_address : '')));
  }
  function googleRoute(origin, stops, destination) {
    return new Promise((resolve, reject) => {
      let dest = destination, wps = stops.slice();
      if (!dest) {
        if (!wps.length) return reject(new Error('Durak yok'));
        wps.sort((a, b) => U.haversine(origin, b) - U.haversine(origin, a)); dest = wps.shift();
      }
      wps = wps.slice(0, 23);
      new google.maps.DirectionsService().route({
        origin, destination: { lat: dest.lat, lng: dest.lng },
        waypoints: wps.map((s) => ({ location: { lat: s.lat, lng: s.lng }, stopover: true })),
        optimizeWaypoints: true, travelMode: google.maps.TravelMode.DRIVING,
        drivingOptions: { departureTime: new Date(), trafficModel: 'bestguess' },
      }, (res, st) => {
        if (st !== 'OK') return reject(new Error('Rota hesaplanamadı (' + st + ')'));
        const r = res.routes[0], order = (r.waypoint_order || []).map((i) => wps[i].id);
        if (!destination) order.push(dest.id);
        resolve({ order, path: r.overview_path.map((p) => ({ lat: p.lat(), lng: p.lng() })) });
      });
    });
  }

  // --- OSM servisleri (Nominatim: en fazla 1 istek/sn → sıraya alınır)
  let nomChain = Promise.resolve(), nomLast = 0;
  function nominatim(path) {
    const run = async () => {
      const wait = nomLast + 1100 - Date.now(); if (wait > 0) await sleep(wait);
      nomLast = Date.now();
      const r = await fetch(PN.CONFIG.NOMINATIM_URL + path, { headers: { Accept: 'application/json' } });
      if (!r.ok) throw new Error('Adres servisi hatası (' + r.status + ')');
      return r.json();
    };
    const p = nomChain.then(run, run); nomChain = p.catch(() => {}); return p;
  }
  async function osrmRoute(origin, stops, destination) {
    if (!stops.length) throw new Error('Durak yok');
    // Trip API: ilk nokta sabit başlangıç; morning'de okul sabit son nokta, evening'de bitiş serbest.
    const pts = [origin, ...stops].concat(destination ? [destination] : []);
    const coords = pts.map((p) => p.lng.toFixed(6) + ',' + p.lat.toFixed(6)).join(';');
    const url = PN.CONFIG.OSRM_URL + '/trip/v1/driving/' + coords + '?roundtrip=false&source=first&destination=' + (destination ? 'last' : 'any') + '&geometries=polyline&overview=full';
    const r = await fetch(url); if (!r.ok) throw new Error('Rota servisi hatası (' + r.status + ')');
    const j = await r.json(); if (j.code !== 'Ok' || !j.trips || !j.trips[0]) throw new Error('Rota hesaplanamadı (' + j.code + ')');
    // waypoints[i].waypoint_index = i. girdi noktasının gezi sırası
    const ranked = j.waypoints.map((w, i) => ({ i, k: w.waypoint_index })).filter((x) => x.i >= 1 && x.i <= stops.length).sort((a, b) => a.k - b.k);
    return { order: ranked.map((x) => stops[x.i - 1].id), path: U.decodePath(j.trips[0].geometry) };
  }

  /* ------------------------------------------------------------------ görünüm */
  class MapView {
    constructor(el) {
      this.el = el; this.impl = null; this.follow = true; this.night = false; this.tapCb = null;
      this.ready = Maps.init().then((p) => { this.impl = p === 'google' ? new GoogleImpl(this) : new LeafletImpl(this); this.impl.init(); })
        .catch((e) => { this._fail(e); throw e; });
      this.ready.catch(() => {});
    }
    _fail(e) {
      this.el.classList.add('nomap');
      this.el.innerHTML = '<div class="nomap-msg"><b>🗺️ Harita kullanılamıyor</b><span>' + U.esc(e.message) + '</span><small>Liste ve işlemler çalışmaya devam eder.</small></div>';
    }
    call(fn) { return this.ready.then(() => fn(this.impl)).catch(() => {}); }
    setNight(on) { this.night = on; return this.call((i) => i.setNight(on)); }
    onTap(cb) { this.tapCb = cb; }
    setStops(stops, onClick) { return this.call((i) => i.setStops(stops, onClick)); }
    setSchool(sc) { return this.call((i) => i.setSchool(sc)); }
    setRoute(path) { return this.call((i) => i.setRoute(path)); }
    setVehicle(loc, dur) { return this.call((i) => i.setVehicle(loc, dur || PN.CONFIG.PUSH_INTERVAL_MS)); }
    fit(points) { return this.call((i) => { const p = points.filter(Boolean); if (p.length) { i.fit(p); this.follow = false; } }); }
    center(p, z) { return this.call((i) => i.center(p, z)); }
    recenterOnVehicle() { this.follow = true; return this.call((i) => i.recenter()); }
    resize() { return this.call((i) => i.resize()); }
    /** Kullanıcının kendi konumu (mavi nokta + doğruluk çemberi); null → kaldır. */
    setMe(loc) { return this.call((i) => i.setMe(loc)); }
  }

  /** Hareketi iki sağlayıcıda da aynı çalıştıran yardımcı: from→to arası D ms'de rAF ile ilerler. */
  function animate(self, to, D, apply) {
    const from = Object.assign({}, self.last), t0 = performance.now();
    cancelAnimationFrame(self.anim);
    const step = (now) => {
      const t = Math.min(1, (now - t0) / D), p = U.lerp(from, to, t), b = U.lerpAngle(from.bearing, to.bearing, t);
      self.last = { lat: p.lat, lng: p.lng, bearing: b }; apply(p, b, t);
      if (t < 1) self.anim = requestAnimationFrame(step);
    };
    self.anim = requestAnimationFrame(step);
  }

  /* ---- Google uygulaması */
  class GoogleImpl {
    constructor(v) { this.v = v; this.markers = {}; this.poly = null; this.bus = null; this.last = null; }
    init() {
      this.map = new google.maps.Map(this.v.el, { center: { lat: 39.92, lng: 32.85 }, zoom: 13, disableDefaultUI: true, gestureHandling: 'greedy', clickableIcons: false, styles: this.v.night ? NIGHT : null });
      this.map.addListener('click', (e) => { if (this.v.tapCb) this.v.tapCb({ lat: e.latLng.lat(), lng: e.latLng.lng() }); });
      this.map.addListener('dragstart', () => { this.v.follow = false; });
    }
    setNight(on) { this.map.setOptions({ styles: on ? NIGHT : null }); }
    circle(color, scale) { return { path: google.maps.SymbolPath.CIRCLE, fillColor: color, fillOpacity: 1, strokeColor: '#fff', strokeWeight: 2, scale }; }
    pin(id, p, o) {
      let mk = this.markers[id];
      if (!p) { if (mk) { mk.setMap(null); delete this.markers[id]; } return; }
      if (!mk) mk = this.markers[id] = new google.maps.Marker({ map: this.map, position: p });
      mk.setPosition(p); mk.setLabel(o.label ? { text: o.label, color: o.labelColor || '#fff', fontWeight: '700', fontSize: '12px' } : null);
      mk.setTitle(o.title || ''); mk.setZIndex(o.z || 1); if (o.icon) mk.setIcon(o.icon);
      google.maps.event.clearListeners(mk, 'click'); if (o.onClick) mk.addListener('click', o.onClick);
    }
    setStops(stops, onClick) {
      const keep = new Set(stops.map((s) => 'st:' + s.id));
      Object.keys(this.markers).filter((k) => k.startsWith('st:') && !keep.has(k)).forEach((k) => this.pin(k, null, {}));
      stops.forEach((s) => this.pin('st:' + s.id, s, { icon: this.circle(STOP_COLORS[s.state] || STOP_COLORS.waiting, s.state === 'next' ? 16 : 13), label: s.label, title: s.title, z: s.state === 'next' ? 5 : 2, labelColor: s.state === 'next' ? '#222' : '#fff', onClick: onClick && (() => onClick(s.id)) }));
    }
    setSchool(sc) { this.pin('school', sc && { lat: sc.lat, lng: sc.lng }, { title: sc && sc.name, label: '🏫', z: 3, icon: this.circle('#6a1b9a', 15) }); }
    setRoute(path) {
      if (this.poly) this.poly.setMap(null);
      this.poly = path && path.length ? new google.maps.Polyline({ map: this.map, path, strokeColor: '#1a73e8', strokeOpacity: 0.85, strokeWeight: 6, zIndex: 0 }) : null;
    }
    setVehicle(loc, D) {
      if (!loc) { if (this.bus) { this.bus.setMap(null); this.bus = null; } this.last = null; cancelAnimationFrame(this.anim); return; }
      const to = { lat: loc.lat, lng: loc.lng, bearing: loc.bearing || 0 };
      const icon = (b) => ({ path: BUS_PATH, fillColor: '#f5b301', fillOpacity: 1, strokeColor: '#222', strokeWeight: 1.5, scale: 1.5, rotation: b });
      if (!this.bus) { this.bus = new google.maps.Marker({ map: this.map, position: to, icon: icon(to.bearing), zIndex: 10, title: 'Servis' }); this.last = to; if (this.v.follow) this.map.panTo(to); return; }
      animate(this, to, D, (p, b) => { this.bus.setPosition(p); this.bus.setIcon(icon(b)); if (this.v.follow) this.map.panTo(p); });
    }
    fit(pts) { const b = new google.maps.LatLngBounds(); pts.forEach((p) => b.extend(p)); this.map.fitBounds(b, 60); }
    center(p, z) { this.map.setCenter(p); if (z) this.map.setZoom(z); }
    recenter() { if (this.last) this.map.panTo(this.last); }
    resize() { google.maps.event.trigger(this.map, 'resize'); }
    setMe(loc) {
      if (!loc) { if (this.me) { this.me.setMap(null); this.meAcc.setMap(null); this.me = null; } return; }
      const pos = { lat: loc.lat, lng: loc.lng };
      if (!this.me) {
        this.me = new google.maps.Marker({ map: this.map, position: pos, zIndex: 9, title: 'Konumum', icon: { path: google.maps.SymbolPath.CIRCLE, fillColor: '#1a73e8', fillOpacity: 1, strokeColor: '#fff', strokeWeight: 3, scale: 8 } });
        this.meAcc = new google.maps.Circle({ map: this.map, center: pos, radius: loc.acc || 30, fillColor: '#1a73e8', fillOpacity: 0.15, strokeOpacity: 0, clickable: false });
      } else { this.me.setPosition(pos); this.meAcc.setCenter(pos); this.meAcc.setRadius(loc.acc || 30); }
    }
  }

  /* ---- Leaflet / OpenStreetMap uygulaması */
  const BUS_SVG = (b) => `<svg width="40" height="40" viewBox="-20 -20 40 40" style="transform:rotate(${b}deg);display:block;filter:drop-shadow(0 1px 2px rgba(0,0,0,.5))"><g transform="scale(1.5)"><path d="${BUS_PATH}" fill="#f5b301" stroke="#222" stroke-width="1"/></g></svg>`;
  const dot = (color, size, label, lc) => L.divIcon({ className: 'pn-dot', iconSize: [size, size], iconAnchor: [size / 2, size / 2], html: `<div style="width:${size}px;height:${size}px;border-radius:50%;background:${color};border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.45);color:${lc || '#fff'};font:700 12px/${size - 4}px system-ui;text-align:center">${label || ''}</div>` });
  class LeafletImpl {
    constructor(v) { this.v = v; this.markers = {}; this.poly = null; this.bus = null; this.last = null; this.tiles = null; }
    init() {
      this.map = L.map(this.v.el, { zoomControl: false, attributionControl: true }).setView([39.92, 32.85], 13);
      this.map.attributionControl.setPrefix(false);
      this.setNight(this.v.night);
      this.map.on('click', (e) => { if (this.v.tapCb) this.v.tapCb({ lat: e.latlng.lat, lng: e.latlng.lng }); });
      this.map.on('dragstart', () => { this.v.follow = false; });
    }
    setNight(on) {
      if (this.tiles) this.map.removeLayer(this.tiles);
      this.tiles = L.tileLayer(on ? PN.CONFIG.OSM_NIGHT_TILE_URL : PN.CONFIG.OSM_TILE_URL, { maxZoom: 19, subdomains: 'abcd', attribution: on ? PN.CONFIG.OSM_NIGHT_ATTRIBUTION : PN.CONFIG.OSM_ATTRIBUTION }).addTo(this.map);
    }
    pin(id, p, icon, o) {
      let mk = this.markers[id];
      if (!p) { if (mk) { this.map.removeLayer(mk); delete this.markers[id]; } return; }
      if (!mk) mk = this.markers[id] = L.marker([p.lat, p.lng], { icon, keyboard: false });
      mk.setLatLng([p.lat, p.lng]).setIcon(icon).setZIndexOffset(o.z || 0); if (!this.map.hasLayer(mk)) mk.addTo(this.map);
      mk.off('click'); if (o.onClick) mk.on('click', o.onClick);
      mk.getElement && mk.getElement() && mk.getElement().setAttribute('title', o.title || '');
    }
    setStops(stops, onClick) {
      const keep = new Set(stops.map((s) => 'st:' + s.id));
      Object.keys(this.markers).filter((k) => k.startsWith('st:') && !keep.has(k)).forEach((k) => this.pin(k, null));
      stops.forEach((s) => this.pin('st:' + s.id, s, dot(STOP_COLORS[s.state] || STOP_COLORS.waiting, s.state === 'next' ? 32 : 26, s.label, s.state === 'next' ? '#222' : '#fff'), { z: s.state === 'next' ? 500 : 200, title: s.title, onClick: onClick && (() => onClick(s.id)) }));
    }
    setSchool(sc) { this.pin('school', sc && { lat: sc.lat, lng: sc.lng }, dot('#6a1b9a', 30, '🏫'), { z: 300, title: sc && sc.name }); }
    setRoute(path) {
      if (this.poly) { this.map.removeLayer(this.poly); this.poly = null; }
      if (path && path.length) this.poly = L.polyline(path.map((p) => [p.lat, p.lng]), { color: '#1a73e8', weight: 6, opacity: 0.85 }).addTo(this.map);
    }
    setVehicle(loc, D) {
      if (!loc) { if (this.bus) { this.map.removeLayer(this.bus); this.bus = null; } this.last = null; cancelAnimationFrame(this.anim); return; }
      const to = { lat: loc.lat, lng: loc.lng, bearing: loc.bearing || 0 };
      const icon = (b) => L.divIcon({ className: 'pn-bus', iconSize: [40, 40], iconAnchor: [20, 20], html: BUS_SVG(Math.round(b)) });
      if (!this.bus) { this.bus = L.marker([to.lat, to.lng], { icon: icon(to.bearing), zIndexOffset: 1000, keyboard: false }).addTo(this.map); this.last = to; if (this.v.follow) this.map.panTo([to.lat, to.lng], { animate: false }); return; }
      animate(this, to, D, (p, b) => { this.bus.setLatLng([p.lat, p.lng]); this.bus.setIcon(icon(b)); if (this.v.follow) this.map.panTo([p.lat, p.lng], { animate: false }); });
    }
    fit(pts) { this.map.fitBounds(L.latLngBounds(pts.map((p) => [p.lat, p.lng])), { padding: [60, 60] }); }
    center(p, z) { this.map.setView([p.lat, p.lng], z || this.map.getZoom()); }
    recenter() { if (this.last) this.map.panTo([this.last.lat, this.last.lng]); }
    resize() { this.map.invalidateSize(); }
    setMe(loc) {
      if (!loc) { if (this.me) { this.map.removeLayer(this.me); this.map.removeLayer(this.meAcc); this.me = null; } return; }
      const ll = [loc.lat, loc.lng];
      if (!this.me) {
        this.meAcc = L.circle(ll, { radius: loc.acc || 30, color: '#1a73e8', weight: 0, fillOpacity: 0.15, interactive: false }).addTo(this.map);
        this.me = L.circleMarker(ll, { radius: 8, color: '#fff', weight: 3, fillColor: '#1a73e8', fillOpacity: 1, interactive: false }).addTo(this.map);
      } else { this.me.setLatLng(ll); this.meAcc.setLatLng(ll).setRadius(loc.acc || 30); }
    }
  }

  PN.Maps = Maps; PN.MapView = MapView;
})();
