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
    return { vehicle: JSON.parse(JSON.stringify(vehicle)), students: students.map(newStudent), trip: null, live: null, events: [], seq: 0 };
  }

  /** Yönetim yetkisi: şoför ve yönetici (sefer/GPS işlemleri yalnızca şoförde kalır). */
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
