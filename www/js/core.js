/* Sefer iş mantığı — yerel (mock) arka uç bu modülü kullanır; server/app.py aynı kuralları uygular.
   Durum belgesi (doc): { vehicle, students[], trip, live, events[], seq } */
window.PN = window.PN || {};
(function () {
  const U = () => PN.U;
  const MAX_EVENTS = 150;
  const MODES = ['morning', 'evening'];

  const isAbsent = (s, mode) => (mode === 'evening' ? s.absentEvening : s.absentMorning);
  const hasLoc = (s) => typeof s.lat === 'number' && typeof s.lng === 'number';
  /** Seferde yer alacak öğrenciler (izinliler ve konumsuzlar hariç) */
  const routeStudents = (doc, mode) => doc.students.filter((s) => !isAbsent(s, mode || (doc.trip && doc.trip.mode) || 'morning') && hasLoc(s));

  function newStudent(p) {
    return Object.assign({
      id: U().uid('s'), name: '', cls: '', school: '', parentName: '', parentPhone: '', address: '', photo: '', photoVer: 0,
      lat: null, lng: null, absentMorning: false, absentEvening: false,
      stopState: 'waiting', notified: false, pendingLoc: null,
    }, p);
  }

  function addEvent(doc, ev) {
    doc.seq = (doc.seq || 0) + 1;
    doc.events.push(Object.assign({ id: doc.seq, ts: Date.now(), studentId: null }, ev));
    if (doc.events.length > MAX_EVENTS) doc.events.splice(0, doc.events.length - MAX_EVENTS);
  }

  function makeDoc(vehicle, students) {
    return { vehicle: JSON.parse(JSON.stringify(vehicle)), students: students.map(newStudent), trip: null, live: null, events: [], seq: 0, requests: [] };
  }

  /** Yönetim yetkisi: şoför ve yönetici (sefer/GPS işlemleri yalnızca şoförde kalır). */
  const ROLE_TR_C = { driver: 'şoför', admin: 'yönetici' };
  const canManage = (auth) => auth.role === 'driver' || auth.role === 'admin';
  const need = (cond, msg) => { if (!cond) throw new Error(msg); };
  const findStudent = (doc, id) => { const s = doc.students.find((x) => x.id === id); need(s, 'Öğrenci bulunamadı'); return s; };

  /** auth: {role:'driver'|'parent', phone}. */
  const ops = {
    registerPush() {}, unregisterPush() {}, // yerel modda push yok
    pushLocation(doc, a, auth) {
      need(auth.role === 'driver', 'Yetki yok');
      const loc = { lat: +a.lat, lng: +a.lng, speed: +a.speed || 0, bearing: +a.bearing || 0, ts: Date.now() };
      doc.live = loc;
      if (!doc.trip) return;
      doc.trip.maxSpeed = Math.max(doc.trip.maxSpeed || 0, loc.speed);
      const v = doc.vehicle;
      // Yaklaşma alarmı (geofence)
      for (const s of routeStudents(doc, doc.trip.mode)) {
        const waiting = doc.trip.mode === 'morning' ? s.stopState === 'waiting' : s.stopState === 'picked';
        if (!waiting || s.notified) continue;
        const d = U().haversine(loc, s);
        if (d <= v.geofenceM) {
          s.notified = true;
          const min = Math.max(1, Math.round(U().etaSec(d * U().ROAD_FACTOR, loc.speed) / 60));
          addEvent(doc, { type: 'approach', studentId: s.id, message: doc.trip.mode === 'morning'
            ? `Servis aracınız yaklaşmaktadır, tahmini varış ${min} dakika.`
            : `Servis aracı eve yaklaşmaktadır, tahmini varış ${min} dakika.` });
        }
      }
      // Hız aşımı kaydı (dakikada en çok bir kez)
      if (loc.speed > v.speedLimit && loc.ts - (doc.trip.lastSpeedLog || 0) > 60000) {
        doc.trip.lastSpeedLog = loc.ts;
        addEvent(doc, { type: 'speed', message: `Hız aşımı: ${Math.round(loc.speed)} km/s (limit ${v.speedLimit})`, lat: loc.lat, lng: loc.lng, speed: loc.speed });
      }
    },
    startTrip(doc, a, auth) {
      need(auth.role === 'driver', 'Yetki yok');
      need(MODES.includes(a.mode), 'Geçersiz sefer türü');
      doc.trip = { id: U().uid('t'), mode: a.mode, startedAt: Date.now(), routePolyline: '', order: [], maxSpeed: 0 };
      for (const s of doc.students) {
        s.notified = false; s.pendingLoc = s.pendingLoc || null;
        s.stopState = a.mode === 'evening' && !s.absentEvening ? 'picked' : 'waiting';
      }
      addEvent(doc, { type: 'trip', message: a.mode === 'morning' ? 'Sabah seferi başladı.' : 'Akşam seferi başladı, servis okuldan çıktı.' });
    },
    setRoute(doc, a, auth) {
      need(auth.role === 'driver', 'Yetki yok');
      if (!doc.trip) return;
      doc.trip.routePolyline = a.routePolyline || '';
      doc.trip.order = Array.isArray(a.order) ? a.order : [];
    },
    endTrip(doc, a, auth) {
      need(auth.role === 'driver', 'Yetki yok');
      if (!doc.trip) return;
      addEvent(doc, { type: 'trip', message: 'Sefer sona erdi.' });
      doc.trip = null; doc.live = null;
      doc.students.forEach((s) => { s.stopState = 'waiting'; s.notified = false; });
    },
    stopAction(doc, a, auth) {
      need(auth.role === 'driver' && doc.trip, 'Aktif sefer yok');
      const s = findStudent(doc, a.id), t = U().fmtTime(Date.now()), mode = doc.trip.mode;
      if (a.action === 'arrived') {
        s.stopState = 'arrived';
        addEvent(doc, { type: 'arrived', studentId: s.id, message: `Servis kapınızda bekliyor (${t}). Lütfen çocuğunuzu gönderin.` });
      } else if (a.action === 'picked') {
        s.stopState = 'picked';
        addEvent(doc, { type: 'picked', studentId: s.id, message: `${s.name} servise bindi (${t}).` });
      } else if (a.action === 'dropped') {
        s.stopState = 'dropped';
        addEvent(doc, { type: 'dropped', studentId: s.id, message: mode === 'morning' ? `${s.name} okula teslim edildi (${t}).` : `${s.name} eve teslim edildi (${t}).` });
      } else throw new Error('Geçersiz işlem');
    },
    /** Sabah seferinde okula varış: binmiş tüm öğrenciler teslim edilir. */
    dropAllAtSchool(doc, a, auth) {
      need(auth.role === 'driver' && doc.trip, 'Aktif sefer yok');
      doc.students.filter((s) => s.stopState === 'picked').forEach((s) => ops.stopAction(doc, { id: s.id, action: 'dropped' }, auth));
    },
    setAbsence(doc, a, auth) {
      const s = findStudent(doc, a.id);
      need(canManage(auth) || U().normPhone(s.parentPhone) === U().normPhone(auth.phone), 'Yetki yok');
      s.absentMorning = !!a.morning; s.absentEvening = !!a.evening;
      const label = s.absentMorning && s.absentEvening ? 'bugün hiç binmeyecek' : s.absentMorning ? 'sabah binmeyecek' : s.absentEvening ? 'akşam binmeyecek' : 'servisi kullanacak';
      addEvent(doc, { type: 'absence', studentId: s.id, message: `${s.name} ${label}.` });
    },
    proposeLocation(doc, a, auth) {
      const s = findStudent(doc, a.id);
      need(auth.role === 'parent' ? U().normPhone(s.parentPhone) === U().normPhone(auth.phone) : true, 'Yetki yok');
      s.pendingLoc = { lat: +a.lat, lng: +a.lng, ts: Date.now() };
      addEvent(doc, { type: 'locreq', studentId: s.id, message: `${s.name} için yeni ev konumu onay bekliyor.` });
    },
    /** Veli kendi çocuğunun ev adresini/konumunu doğrudan günceller (onay gerekmez). */
    setHome(doc, a, auth) {
      const s = findStudent(doc, a.id);
      need(canManage(auth) || U().normPhone(s.parentPhone) === U().normPhone(auth.phone), 'Yetki yok');
      const lat = +a.lat, lng = +a.lng;
      need(isFinite(lat) && isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180, 'Geçersiz konum');
      s.lat = lat; s.lng = lng; s.address = String(a.address || s.address || '').slice(0, 300); s.pendingLoc = null;
      addEvent(doc, { type: 'locreq', studentId: s.id, message: `${s.name} için ev konumu veli tarafından güncellendi.` });
    },
    resolveLocation(doc, a, auth) {
      need(canManage(auth), 'Yetki yok');
      const s = findStudent(doc, a.id);
      if (a.approve && s.pendingLoc) { s.lat = s.pendingLoc.lat; s.lng = s.pendingLoc.lng; s.address = a.address || s.address; }
      s.pendingLoc = null;
    },
    upsertStudent(doc, a, auth) {
      need(canManage(auth), 'Yetki yok');
      const p = Object.assign({}, a.student || {});
      delete p.photo; delete p.photoVer; delete p.hasPhoto; // fotoğrafı yalnızca veli yönetir
      need(p.name && p.name.trim(), 'Öğrenci adı gerekli');
      const i = p.id ? doc.students.findIndex((x) => x.id === p.id) : -1;
      if (i >= 0) doc.students[i] = Object.assign(doc.students[i], p);
      else doc.students.push(newStudent(p));
    },
    /** Fotoğrafı yalnızca çocuğun velisi ekler/siler (JPEG data-URL, ≤250 KB). */
    setPhoto(doc, a, auth) {
      const s = findStudent(doc, a.id);
      need(auth.role === 'parent' && U().normPhone(s.parentPhone) === U().normPhone(auth.phone), 'Fotoğrafı yalnızca veli ekleyebilir');
      const ph = a.photo || '';
      if (ph) need(/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(ph) && ph.length < 340000, 'Geçersiz veya çok büyük fotoğraf');
      s.photo = ph; s.photoVer = ph ? Date.now() : 0;
    },
    deleteStudent(doc, a, auth) {
      need(canManage(auth), 'Yetki yok');
      doc.students = doc.students.filter((s) => s.id !== a.id);
    },
    /** Veli çocuğunu (adres/konumla) ekler; şoför/yönetici onaylayana kadar rotaya girmez. a.id verilirse reddedilen kaydı düzeltip yeniden gönderir. */
    addChildRequest(doc, a, auth) {
      need(auth.role === 'parent', 'Yalnızca veli çocuk ekleyebilir');
      const phone = U().normPhone(auth.phone), list = (doc.requests = doc.requests || []);
      const name = String(a.name || '').trim().slice(0, 80); need(name, 'Öğrenci adı gerekli');
      const address = String(a.address || '').trim().slice(0, 300);
      const lat = a.lat == null || a.lat === '' ? null : +a.lat, lng = a.lng == null || a.lng === '' ? null : +a.lng;
      need(address || (lat != null && lng != null), 'Ev adresi veya konum gerekli');
      need(lat == null || (isFinite(lat) && isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180), 'Geçersiz konum');
      const f = { name, cls: String(a.cls || '').trim().slice(0, 20), school: String(a.school || doc.vehicle.school.name || '').slice(0, 120),
        address, lat, lng, parentName: String(a.parentName || '').trim().slice(0, 80), parentPhone: phone, status: 'pending', reason: '', ts: Date.now() };
      let r = a.id ? list.find((x) => x.id === a.id && U().normPhone(x.parentPhone) === phone) : null;
      if (a.id) need(r, 'Kayıt bulunamadı');
      if (r) Object.assign(r, f);
      else { need(list.filter((x) => U().normPhone(x.parentPhone) === phone).length < 5, 'En fazla 5 bekleyen kayıt olabilir'); list.push(Object.assign({ id: U().uid('r') }, f)); }
      addEvent(doc, { type: 'childreq', message: `${name} için yeni öğrenci kaydı onay bekliyor (veli: ${f.parentName || phone}).` });
    },
    cancelRequest(doc, a, auth) {
      const list = (doc.requests = doc.requests || []);
      const r = list.find((x) => x.id === a.id); need(r, 'Kayıt bulunamadı');
      need(canManage(auth) || U().normPhone(r.parentPhone) === U().normPhone(auth.phone), 'Yetki yok');
      doc.requests = list.filter((x) => x.id !== a.id);
    },
    /** Şoför/yönetici: kaydı onaylar (öğrenci olur; konum/ad/sınıf düzeltilebilir) ya da reddeder. */
    resolveRequest(doc, a, auth) {
      need(canManage(auth), 'Yetki yok');
      const list = (doc.requests = doc.requests || []), r = list.find((x) => x.id === a.id); need(r, 'Kayıt bulunamadı');
      if (a.approve) {
        const o = a.edit || {};
        const st = newStudent({ name: o.name || r.name, cls: o.cls != null ? o.cls : r.cls, school: r.school, address: o.address != null ? o.address : r.address,
          lat: o.lat != null ? +o.lat : r.lat, lng: o.lng != null ? +o.lng : r.lng, parentName: r.parentName, parentPhone: r.parentPhone });
        doc.students.push(st); doc.requests = list.filter((x) => x.id !== r.id);
        addEvent(doc, { type: 'childok', studentId: st.id, message: `${st.name} kaydı onaylandı; artık servis takibinde.` });
        addEvent(doc, { type: 'childlog', message: `✅ ${st.name} kaydını ${ROLE_TR_C[auth.role]} onayladı.` });
      } else {
        r.status = 'rejected'; r.reason = String(a.reason || '').slice(0, 200);
        addEvent(doc, { type: 'childlog', message: `✖ ${r.name} kaydını ${ROLE_TR_C[auth.role]} reddetti${r.reason ? ' (' + r.reason + ')' : ''}.` });
      }
    },
    deleteAllStudents(doc, a, auth) {
      need(canManage(auth), 'Yetki yok');
      doc.students = []; if (doc.trip) doc.trip.order = [];
    },
    importStudents(doc, a, auth) {
      need(canManage(auth), 'Yetki yok');
      const list = (a.students || []).filter((s) => s && s.name);
      if (a.replace) doc.students = [];
      list.forEach((s) => doc.students.push(newStudent(Object.assign({}, s, { photo: '', photoVer: 0, hasPhoto: undefined, id: undefined, stopState: 'waiting', notified: false }))));
    },
    setDriverInfo(doc, a, auth) {
      need(canManage(auth), 'Yetki yok');
      const name = String(a.name || '').trim().slice(0, 80), phone = U().normPhone(a.phone);
      need(name, 'Şoför adını girin.'); need(phone.length >= 10, 'Geçerli bir telefon numarası girin.');
      const v = doc.vehicle; v.driverName = name; v.driverPhone = phone; if (a.plate && String(a.plate).trim()) v.plate = String(a.plate).trim().slice(0, 20);
    },
    setSettings(doc, a, auth) {
      need(canManage(auth), 'Yetki yok');
      const v = doc.vehicle;
      if (a.geofenceM) v.geofenceM = +a.geofenceM;
      if (a.speedLimit) v.speedLimit = +a.speedLimit;
      if (a.school) v.school = { name: a.school.name || v.school.name, lat: +a.school.lat, lng: +a.school.lng };
    },
  };

  PN.Core = { ops, makeDoc, routeStudents, isAbsent, hasLoc, newStudent, addEvent };
  if (typeof module !== 'undefined') module.exports = PN;
})();
