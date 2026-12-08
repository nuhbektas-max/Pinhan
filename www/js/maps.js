/* Google Maps katmanı. Anahtar yoksa / yüklenemezse tüm çağrılar sessizce no-op olur. */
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

  let loadPromise = null;
  const Maps = {
    available() { return !!(window.google && google.maps); },
    load() {
      if (loadPromise) return loadPromise;
      const key = PN.CONFIG.GOOGLE_MAPS_API_KEY;
      loadPromise = new Promise((resolve, reject) => {
        if (Maps.available()) return resolve();
        if (!key) return reject(new Error('Google Maps API anahtarı tanımlı değil (www/js/config.js).'));
        window.__pnMapsReady = () => resolve();
        const s = document.createElement('script');
        s.src = 'https://maps.googleapis.com/maps/api/js?key=' + encodeURIComponent(key) + '&libraries=geometry&language=tr&region=TR&callback=__pnMapsReady';
        s.async = true; s.onerror = () => reject(new Error('Google Maps yüklenemedi (ağ / anahtar).'));
        window.gm_authFailure = () => { loadPromise = null; PN.UI && PN.UI.toast('Google Maps anahtarı reddedildi.', 'err'); };
        document.head.appendChild(s);
      });
      return loadPromise;
    },
    /** Geocoding: açık adres → {lat,lng,formatted} */
    geocode(address) {
      return Maps.load().then(() => new Promise((resolve, reject) => {
        new google.maps.Geocoder().geocode({ address, region: 'TR', language: 'tr' }, (res, st) => {
          if (st === 'OK' && res[0]) {
            const l = res[0].geometry.location;
            resolve({ lat: l.lat(), lng: l.lng(), formatted: res[0].formatted_address });
          } else reject(new Error('Adres bulunamadı (' + st + ')'));
        });
      }));
    },
    reverseGeocode(p) {
      return Maps.load().then(() => new Promise((resolve) => {
        new google.maps.Geocoder().geocode({ location: p, language: 'tr' }, (res, st) => resolve(st === 'OK' && res[0] ? res[0].formatted_address : ''));
      }));
    },
    /**
     * Directions API ile optimize rota.
     * origin/destination: {lat,lng}; stops: [{id,lat,lng}]. Dönüş: {order:[ids], path:[{lat,lng}], legs:[{distance,duration}]}
     * destination verilmezse son durak varış noktası olur (en uzak durak seçilir).
     */
    route(origin, stops, destination) {
      return Maps.load().then(() => new Promise((resolve, reject) => {
        let dest = destination, wps = stops.slice();
        if (!dest) {
          if (!wps.length) return reject(new Error('Durak yok'));
          wps.sort((a, b) => U.haversine(origin, b) - U.haversine(origin, a));
          dest = wps.shift();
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
          resolve({
            order, path: r.overview_path.map((p) => ({ lat: p.lat(), lng: p.lng() })),
            legs: r.legs.map((l) => ({ distance: l.distance.value, duration: (l.duration_in_traffic || l.duration).value })),
          });
        });
      }));
    },
  };

  class MapView {
    constructor(el) {
      this.el = el; this.map = null; this.markers = {}; this.poly = null; this.bus = null;
      this.anim = null; this.lastPos = null; this.night = false; this.tapCb = null; this.follow = true;
      this.ready = Maps.load().then(() => this._init()).catch((e) => { this._fail(e); throw e; });
      this.ready.catch(() => {});
    }
    _fail(e) {
      this.el.classList.add('nomap');
      this.el.innerHTML = '<div class="nomap-msg"><b>🗺️ Harita kullanılamıyor</b><span>' + U.esc(e.message) + '</span><small>Liste ve işlemler çalışmaya devam eder.</small></div>';
    }
    _init() {
      this.map = new google.maps.Map(this.el, {
        center: { lat: 39.92, lng: 32.85 }, zoom: 13, disableDefaultUI: true, zoomControl: false, gestureHandling: 'greedy',
        clickableIcons: false, styles: this.night ? NIGHT : null,
      });
      this.map.addListener('click', (e) => { if (this.tapCb) this.tapCb({ lat: e.latLng.lat(), lng: e.latLng.lng() }); });
      this.map.addListener('dragstart', () => { this.follow = false; });
    }
    run(fn) { return this.ready.then(() => fn(this.map)).catch(() => {}); }
    setNight(on) { this.night = on; this.run((m) => m.setOptions({ styles: on ? NIGHT : null })); }
    onTap(cb) { this.tapCb = cb; }
    pin(id, p, opts) {
      return this.run((m) => {
        let mk = this.markers[id];
        const icon = opts.icon || undefined;
        if (!p) { if (mk) { mk.setMap(null); delete this.markers[id]; } return; }
        if (!mk) mk = this.markers[id] = new google.maps.Marker({ map: m, position: p });
        mk.setPosition(p); mk.setLabel(opts.label ? { text: opts.label, color: opts.labelColor || '#fff', fontWeight: '700', fontSize: '12px' } : null);
        mk.setTitle(opts.title || ''); mk.setZIndex(opts.z || 1);
        if (icon) mk.setIcon(icon);
        if (opts.onClick) { google.maps.event.clearListeners(mk, 'click'); mk.addListener('click', opts.onClick); }
      });
    }
    circleIcon(color, scale) {
      return { path: google.maps.SymbolPath.CIRCLE, fillColor: color, fillOpacity: 1, strokeColor: '#fff', strokeWeight: 2, scale: scale || 13 };
    }
    /** Öğrenci durakları. stops: [{id,lat,lng,label,state}] */
    setStops(stops, onClick) {
      const keep = new Set(stops.map((s) => 'st:' + s.id));
      Object.keys(this.markers).filter((k) => k.startsWith('st:') && !keep.has(k)).forEach((k) => this.pin(k, null, {}));
      return this.run(() => stops.forEach((s) => {
        const color = { done: '#2e9e5b', next: '#f5b301', absent: '#8a93a6', home: '#1976d2', waiting: '#e8590c' }[s.state] || '#e8590c';
        this.pin('st:' + s.id, s, { icon: this.circleIcon(color, s.state === 'next' ? 16 : 13), label: s.label, title: s.title, z: s.state === 'next' ? 5 : 2, labelColor: s.state === 'next' ? '#222' : '#fff', onClick: onClick && (() => onClick(s.id)) });
      }));
    }
    setSchool(sc) {
      return this.run(() => this.pin('school', sc && { lat: sc.lat, lng: sc.lng }, { title: sc && sc.name, label: '🏫', z: 3, icon: { path: google.maps.SymbolPath.CIRCLE, fillColor: '#6a1b9a', fillOpacity: 1, strokeColor: '#fff', strokeWeight: 2, scale: 15 } }));
    }
    setRoute(path) {
      return this.run((m) => {
        if (this.poly) this.poly.setMap(null);
        this.poly = path && path.length ? new google.maps.Polyline({ map: m, path, strokeColor: '#1a73e8', strokeOpacity: 0.85, strokeWeight: 6, zIndex: 0 }) : null;
      });
    }
    /** Servis ikonu; interpolasyonlu hareket. loc: {lat,lng,bearing,ts} */
    setVehicle(loc, dur) {
      return this.run((m) => {
        if (!loc) { if (this.bus) { this.bus.setMap(null); this.bus = null; } this.lastPos = null; return; }
        const to = { lat: loc.lat, lng: loc.lng, bearing: loc.bearing || 0 };
        const icon = (b) => ({ path: BUS_PATH, fillColor: '#f5b301', fillOpacity: 1, strokeColor: '#222', strokeWeight: 1.5, scale: 1.5, rotation: b, anchor: new google.maps.Point(0, 0) });
        if (!this.bus) {
          this.bus = new google.maps.Marker({ map: m, position: to, icon: icon(to.bearing), zIndex: 10, title: 'Servis' });
          this.lastPos = to; if (this.follow) m.panTo(to); return;
        }
        const from = Object.assign({}, this.lastPos), t0 = performance.now(), D = dur || PN.CONFIG.PUSH_INTERVAL_MS;
        cancelAnimationFrame(this.anim);
        const step = (now) => {
          const t = Math.min(1, (now - t0) / D), p = U.lerp(from, to, t), b = U.lerpAngle(from.bearing, to.bearing, t);
          this.bus.setPosition(p); this.bus.setIcon(icon(b)); this.lastPos = { lat: p.lat, lng: p.lng, bearing: b };
          if (this.follow && t < 1) m.panTo(p);
          if (t < 1) this.anim = requestAnimationFrame(step);
        };
        this.anim = requestAnimationFrame(step);
      });
    }
    fit(points) {
      return this.run((m) => {
        const pts = points.filter(Boolean); if (!pts.length) return;
        const b = new google.maps.LatLngBounds(); pts.forEach((p) => b.extend(p)); m.fitBounds(b, 60);
        this.follow = false;
      });
    }
    center(p, z) { return this.run((m) => { m.setCenter(p); if (z) m.setZoom(z); }); }
    recenterOnVehicle() { this.follow = true; if (this.lastPos) this.run((m) => m.panTo(this.lastPos)); }
    resize() { this.run((m) => google.maps.event.trigger(m, 'resize')); }
  }

  PN.Maps = Maps; PN.MapView = MapView;
})();
