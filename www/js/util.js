/* Ortak yardımcılar (global: PN.U) */
window.PN = window.PN || {};
(function () {
  const R = 6371000;
  const rad = (d) => (d * Math.PI) / 180;
  const deg = (r) => (r * 180) / Math.PI;

  const U = {
    haversine(a, b) {
      const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
      const h = Math.sin(dLat / 2) ** 2 +
        Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
      return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
    },
    bearing(a, b) {
      const y = Math.sin(rad(b.lng - a.lng)) * Math.cos(rad(b.lat));
      const x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) -
        Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lng - a.lng));
      return (deg(Math.atan2(y, x)) + 360) % 360;
    },
    /** a'dan b'ye t (0..1) oranında doğrusal ara nokta */
    lerp(a, b, t) { return { lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t }; },
    lerpAngle(a, b, t) {
      const d = ((b - a + 540) % 360) - 180;
      return (a + d * t + 360) % 360;
    },
    /** Kuş uçuşu mesafeyi yola çevirmek için yaklaşık katsayı */
    ROAD_FACTOR: 1.3,
    roadDist(a, b) { return U.haversine(a, b) * U.ROAD_FACTOR; },
    /** Mesafe (m) ve ortalama hıza (km/s) göre tahmini süre (sn). Hız 20-60 km/s arasına sıkıştırılır. */
    etaSec(distM, speedKmh) {
      const v = Math.min(60, Math.max(20, speedKmh || 0)) / 3.6;
      return distM / v;
    },
    fmtDist(m) {
      if (m == null || isNaN(m)) return '—';
      return m < 1000 ? Math.round(m / 10) * 10 + ' m' : (m / 1000).toFixed(1).replace('.', ',') + ' km';
    },
    fmtEta(sec) {
      if (sec == null || isNaN(sec)) return '—';
      const m = Math.max(1, Math.round(sec / 60));
      if (m < 60) return m + ' dk';
      return Math.floor(m / 60) + ' sa ' + (m % 60) + ' dk';
    },
    fmtTime(ts) {
      return new Date(ts).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
    },
    /** Telefonu karşılaştırma için normalleştirir: son 10 hane (5xx xxx xx xx). */
    normPhone(p) {
      const d = String(p || '').replace(/\D/g, '');
      return d.length > 10 ? d.slice(-10) : d;
    },
    waLink(phone, text) {
      return 'https://wa.me/90' + U.normPhone(phone) + (text ? '?text=' + encodeURIComponent(text) : '');
    },
    telLink(phone) { return 'tel:+90' + U.normPhone(phone); },
    uid(prefix) { return (prefix || 'id') + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-3); },
    esc(s) {
      return String(s == null ? '' : s).replace(/[&<>"']/g, (c) =>
        ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    },
    /** Google encoded polyline (precision 5) */
    encodePath(pts) {
      let lastLat = 0, lastLng = 0, out = '';
      const enc = (v) => {
        v = v < 0 ? ~(v << 1) : v << 1;
        let s = '';
        while (v >= 0x20) { s += String.fromCharCode((0x20 | (v & 0x1f)) + 63); v >>= 5; }
        return s + String.fromCharCode(v + 63);
      };
      for (const p of pts) {
        const la = Math.round(p.lat * 1e5), ln = Math.round(p.lng * 1e5);
        out += enc(la - lastLat) + enc(ln - lastLng);
        lastLat = la; lastLng = ln;
      }
      return out;
    },
    /** PBKDF2-SHA256 (WebCrypto) → hex. Yerel modda yönetici şifresi yalnızca karmayla doğrulanır. */
    async pbkdf2(password, saltHex, iter) {
      const salt = new Uint8Array((saltHex.match(/../g) || []).map((h) => parseInt(h, 16)));
      const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
      const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, key, 256);
      return [...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, '0')).join('');
    },
    decodePath(str) {
      const pts = []; let i = 0, lat = 0, lng = 0;
      while (i < (str || '').length) {
        for (const k of [0, 1]) {
          let shift = 0, res = 0, b;
          do { b = str.charCodeAt(i++) - 63; res |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20);
          const d = res & 1 ? ~(res >> 1) : res >> 1;
          if (k === 0) lat += d; else lng += d;
        }
        pts.push({ lat: lat / 1e5, lng: lng / 1e5 });
      }
      return pts;
    },
    /** En yakın komşu sıralaması (Directions yokken yedek rota). */
    nearestOrder(start, stops) {
      const left = stops.slice(), out = [];
      let cur = start;
      while (left.length) {
        let bi = 0, bd = Infinity;
        left.forEach((s, i) => { const d = U.haversine(cur, s); if (d < bd) { bd = d; bi = i; } });
        const [n] = left.splice(bi, 1); out.push(n); cur = n;
      }
      return out;
    },
    /** Yolu ~step metrelik aralıklarla sıklaştırır (simülasyon için). */
    densify(path, step) {
      const out = [];
      for (let i = 0; i < path.length - 1; i++) {
        const a = path[i], b = path[i + 1], d = U.haversine(a, b), n = Math.max(1, Math.round(d / step));
        for (let k = 0; k < n; k++) out.push(U.lerp(a, b, k / n));
      }
      if (path.length) out.push(path[path.length - 1]);
      return out;
    },
    csvEscape(v) { v = String(v == null ? '' : v); return /[",\n;]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; },
    parseCsv(text) {
      const rows = []; let row = [], cur = '', q = false;
      const delim = (text.split('\n')[0].match(/;/g) || []).length > (text.split('\n')[0].match(/,/g) || []).length ? ';' : ',';
      for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
        else if (c === '"') q = true;
        else if (c === delim) { row.push(cur); cur = ''; }
        else if (c === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; }
        else if (c !== '\r') cur += c;
      }
      if (cur || row.length) { row.push(cur); rows.push(row); }
      return rows.filter((r) => r.some((x) => x.trim() !== ''));
    },
  };
  PN.U = U;
  if (typeof module !== 'undefined') module.exports = PN;
})();
