/* Arka uç soyutlaması: LocalBackend (localStorage) ve RemoteBackend (Flask REST).
   Arayüz: login(code, phone) / state(sess) / op(sess, name, args) / subscribe(sess, cb) */
window.PN = window.PN || {};
(function () {
  const U = PN.U, C = PN.Core;
  const KEY = 'pinhan.db.v1';

  /** Role göre filtrelenmiş görünüm (sunucudaki ile aynı kural). */
  function viewFor(doc, role, phone) {
    const v = JSON.parse(JSON.stringify(doc));
    v.students.forEach((s) => { s.hasPhoto = !!s.photo; });
    if (role === 'parent') {
      delete v.vehicle.adminPhone; delete v.vehicle.adminName;
      const mine = v.students.filter((s) => U.normPhone(s.parentPhone) === U.normPhone(phone));
      const ids = new Set(mine.map((s) => s.id));
      v.students = mine;
      v.requests = (v.requests || []).filter((r) => U.normPhone(r.parentPhone) === U.normPhone(phone));
      if (!mine.length) v.live = null; // onaylı çocuğu olmayan veli canlı konumu görmez (şoför adı/telefonu tüm velilere açık)
      v.events = v.events.filter((e) => (e.studentId && ids.has(e.studentId)) || e.type === 'trip');
      if (v.trip) v.trip.order = v.trip.order.filter((i) => ids.has(i));
    }
    return v;
  }

  const LocalBackend = {
    name: 'local',
    _load() {
      let db; try { db = JSON.parse(localStorage.getItem(KEY)); } catch (e) { db = null; }
      if (!db || !db.vehicles) {
        db = { vehicles: {} };
        db.vehicles[PN.MOCK.vehicle.code] = C.makeDoc(PN.MOCK.vehicle, PN.MOCK.students);
        this._save(db);
      }
      return db;
    },
    _save(db) { localStorage.setItem(KEY, JSON.stringify(db)); },
    reset() { localStorage.removeItem(KEY); },
    async login(code, phone) {
      code = String(code || '').trim().toUpperCase(); const p = U.normPhone(phone);
      const doc = this._load().vehicles[code];
      if (!doc || p.length < 10) throw new Error('Servis kodu veya telefon numarası hatalı.');
      let role = null;
      if (U.normPhone(doc.vehicle.driverPhone) === p) role = 'driver';
      else if (doc.vehicle.adminPhone && U.normPhone(doc.vehicle.adminPhone) === p) role = 'admin';
      else role = 'parent'; // kayıtlı öğrencisi olmayan veli de girebilir; çocuğunu ekleyip onaya gönderir
      return { code, phone: p, role, token: btoa(JSON.stringify({ code, phone: p, role })) };
    },
    /** Yönetici kullanıcı adı/şifre (yerel mod): www/js/local.config.js içindeki PBKDF2 karmasıyla doğrulanır. */
    async loginAdmin(code, username, password) {
      code = String(code || '').trim().toUpperCase();
      const L = PN.LOCAL || {}, doc = this._load().vehicles[code];
      const ok = doc && L.adminUser && L.adminHash && String(username || '').trim().toLowerCase() === String(L.adminUser).toLowerCase()
        && (await U.pbkdf2(String(password || ''), L.adminSalt, L.adminIter || 120000)) === L.adminHash;
      if (!ok) throw new Error('Servis kodu, kullanıcı adı veya şifre hatalı.');
      return { code, phone: 'admin', role: 'admin', token: btoa(JSON.stringify({ code, phone: 'admin', role: 'admin' })) };
    },
    async state(sess) {
      const doc = this._load().vehicles[sess.code];
      if (!doc) throw new Error('Servis bulunamadı');
      return viewFor(doc, sess.role, sess.phone);
    },
    async op(sess, name, args) {
      const db = this._load(), doc = db.vehicles[sess.code];
      if (!C.ops[name]) throw new Error('Bilinmeyen işlem: ' + name);
      const res = C.ops[name](doc, args || {}, { role: sess.role, phone: sess.phone });
      this._save(db);
      return res;
    },
    /** Fotoğraf baytları (Blob). Yerel modda belgeden, uzak modda yetkili uçtan gelir; DOM'a URL olarak verilmez. */
    async photoBlob(sess, id) {
      const s = this._load().vehicles[sess.code].students.find((x) => x.id === id);
      const ok = s && s.photo && (sess.role !== 'parent' || U.normPhone(s.parentPhone) === U.normPhone(sess.phone));
      if (!ok) throw new Error('Fotoğraf yok');
      return (await fetch(s.photo)).blob();
    },
    subscribe(sess, cb) {
      let alive = true, last = '';
      const tick = async () => {
        if (!alive) return;
        try {
          const s = await this.state(sess), j = JSON.stringify(s);
          if (j !== last) { last = j; cb(s); }
        } catch (e) { cb(null, e); }
      };
      const onStorage = (e) => { if (e.key === KEY) tick(); };
      window.addEventListener('storage', onStorage);
      const iv = setInterval(tick, 1000); tick();
      return () => { alive = false; clearInterval(iv); window.removeEventListener('storage', onStorage); };
    },
  };

  const RemoteBackend = {
    name: 'remote',
    async _req(path, opts) {
      const r = await fetch(PN.CONFIG.API_BASE.replace(/\/$/, '') + path, Object.assign({ headers: { 'Content-Type': 'application/json' } }, opts));
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'Sunucu hatası (' + r.status + ')');
      return j;
    },
    login(code, phone, invite) {
      return this._req('/api/login', { method: 'POST', body: JSON.stringify({ code, phone, invite }) });
    },
    loginAdmin(code, username, password) {
      return this._req('/api/login', { method: 'POST', body: JSON.stringify({ code, username, password }) });
    },
    requestAccess(code, phone, name, role) { return this._req('/api/request', { method: 'POST', body: JSON.stringify({ code, phone, name, role, consent: true, legalVer: PN.Legal.VER }) }); },
    requestStatus(code, phone, key) { return this._req('/api/request_status', { method: 'POST', body: JSON.stringify({ code, phone, key }) }); },
    state(sess) { return this._req('/api/state?token=' + encodeURIComponent(sess.token)); },
    async photoBlob(sess, id) {
      const r = await fetch(PN.CONFIG.API_BASE.replace(/\/$/, '') + '/api/photo/' + encodeURIComponent(id), { headers: { 'X-Token': sess.token }, cache: 'no-store' });
      if (!r.ok) throw new Error('Fotoğraf yok');
      return r.blob();
    },
    op(sess, name, args) {
      return this._req('/api/op', { method: 'POST', body: JSON.stringify({ token: sess.token, op: name, args: args || {} }) });
    },
    subscribe(sess, cb) {
      let alive = true, timer = null, last = '';
      const tick = async () => {
        if (!alive) return;
        try { const s = await this.state(sess), j = JSON.stringify(s); if (j !== last) { last = j; cb(s); } }
        catch (e) { cb(null, e); }
        if (alive) timer = setTimeout(tick, PN.CONFIG.POLL_INTERVAL_MS);
      };
      tick();
      return () => { alive = false; clearTimeout(timer); };
    },
  };

  PN.Backend = PN.CONFIG.BACKEND === 'remote' ? RemoteBackend : LocalBackend;
  PN.LocalBackend = LocalBackend;
  PN.viewFor = viewFor;
  if (typeof module !== 'undefined') module.exports = PN;
})();
