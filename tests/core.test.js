// node tests/core.test.js — iş mantığı (core.js) ve yardımcı (util.js) testleri
global.window = global; global.localStorage = { _d: {}, getItem(k) { return this._d[k] ?? null; }, setItem(k, v) { this._d[k] = String(v); }, removeItem(k) { delete this._d[k]; } };
const assert = require('assert');
require('../www/js/util.js'); require('../www/js/mock-data.js'); require('../www/js/core.js');
const { U } = PN, C = PN.Core, D = { role: 'driver' };
const doc = () => C.makeDoc(PN.MOCK.vehicle, PN.MOCK.demoStudents);
let n = 0; const t = (name, fn) => { fn(); n++; console.log('✓', name); };

t('polyline encode/decode gidiş-dönüş', () => {
  const p = [{ lat: 39.92384, lng: 32.81871 }, { lat: 39.9068, lng: 32.8541 }];
  const q = U.decodePath(U.encodePath(p));
  assert(Math.abs(q[0].lat - p[0].lat) < 1e-5 && Math.abs(q[1].lng - p[1].lng) < 1e-5);
});
t('telefon normalleştirme', () => { assert.equal(U.normPhone('+90 532 000 00 01'), '5320000001'); assert.equal(U.normPhone('0532 000 00 01'), '5320000001'); });
t('izinli öğrenci rotadan düşer', () => {
  const d = doc(); const id = d.students[0].id;
  C.ops.startTrip(d, { mode: 'morning' }, D);
  assert.equal(C.routeStudents(d, 'morning').length, 6);
  C.ops.setAbsence(d, { id, morning: true, evening: false }, D);
  assert.equal(C.routeStudents(d, 'morning').length, 5);
  assert.equal(C.routeStudents(d, 'evening').length, 6); // sadece sabah izinli
});
t('veli yalnız kendi çocuğunun izni', () => {
  const d = doc(), s = d.students[0];
  C.ops.setAbsence(d, { id: s.id, morning: true, evening: true }, { role: 'parent', phone: '05320000011' });
  assert(s.absentMorning && s.absentEvening);
  assert.throws(() => C.ops.setAbsence(d, { id: d.students[1].id, morning: true }, { role: 'parent', phone: '05320000011' }), /Yetki/);
});
t('geofence: 500 m içinde tek seferlik yaklaşma bildirimi', () => {
  const d = doc(), s = d.students[2]; C.ops.startTrip(d, { mode: 'morning' }, D);
  C.ops.pushLocation(d, { lat: s.lat + 0.01, lng: s.lng, speed: 30 }, D);
  assert(!d.events.some((e) => e.type === 'approach' && e.studentId === s.id));
  C.ops.pushLocation(d, { lat: s.lat + 0.003, lng: s.lng, speed: 30 }, D); // ~333 m
  C.ops.pushLocation(d, { lat: s.lat + 0.002, lng: s.lng, speed: 30 }, D);
  assert.equal(d.events.filter((e) => e.type === 'approach' && e.studentId === s.id).length, 1);
});
t('izinli öğrenciye yaklaşma bildirimi gitmez', () => {
  const d = doc(), s = d.students[2]; C.ops.startTrip(d, { mode: 'morning' }, D);
  C.ops.setAbsence(d, { id: s.id, morning: true }, D);
  C.ops.pushLocation(d, { lat: s.lat, lng: s.lng, speed: 10 }, D);
  assert(!d.events.some((e) => e.type === 'approach' && e.studentId === s.id));
});
t('hız aşımı loglanır ve dakikada bir ile sınırlanır', () => {
  const d = doc(); C.ops.startTrip(d, { mode: 'morning' }, D);
  C.ops.pushLocation(d, { lat: 39.9, lng: 32.8, speed: 80 }, D); C.ops.pushLocation(d, { lat: 39.9, lng: 32.8, speed: 85 }, D);
  assert.equal(d.events.filter((e) => e.type === 'speed').length, 1);
});
t('biniş/iniş olayları ve akşam seferi başlangıç durumu', () => {
  const d = doc(), s = d.students[0]; C.ops.startTrip(d, { mode: 'morning' }, D);
  C.ops.stopAction(d, { id: s.id, action: 'picked' }, D); assert.equal(s.stopState, 'picked');
  C.ops.dropAllAtSchool(d, {}, D); assert.equal(s.stopState, 'dropped');
  assert(d.events.some((e) => e.type === 'dropped' && /okula/.test(e.message)));
  C.ops.endTrip(d, {}, D); C.ops.startTrip(d, { mode: 'evening' }, D);
  assert(d.students.every((x) => x.stopState === 'picked'));
});
t('veli çocuk ekler, yönetici onaylar/reddeder', () => {
  const d = doc(), P = { role: 'parent', phone: '05329998877' }, A = { role: 'admin', phone: '05320000099' }, n0 = d.students.length;
  assert.throws(() => C.ops.addChildRequest(d, { name: 'D' }, P), /adres/i);
  assert.throws(() => C.ops.addChildRequest(d, { name: 'D', address: 'x' }, D), /veli/);
  C.ops.addChildRequest(d, { name: 'Deniz', cls: '1-A', address: 'Çankaya', lat: 39.9, lng: 32.8 }, P);
  assert.equal(d.students.length, n0); assert.equal(d.requests.length, 1);
  const id = d.requests[0].id;
  assert.throws(() => C.ops.resolveRequest(d, { id, approve: true }, P), /Yetki/);
  C.ops.resolveRequest(d, { id, approve: false, reason: 'eksik' }, A); assert.equal(d.requests[0].status, 'rejected');
  C.ops.addChildRequest(d, { id, name: 'Deniz', address: 'tam adres', lat: 39.9, lng: 32.8 }, P); assert.equal(d.requests[0].status, 'pending');
  C.ops.resolveRequest(d, { id, approve: true, edit: { cls: '2-B' } }, A);
  const kid = d.students[d.students.length - 1];
  assert.equal(d.requests.length, 0); assert.equal(kid.cls, '2-B'); assert.equal(kid.parentPhone, '5329998877'); assert(d.events.some((e) => e.type === 'childok' && e.studentId === kid.id));
  assert(d.events.some((e) => e.type === 'childlog' && /yönetici onayladı/.test(e.message)));
  assert(d.events.some((e) => e.type === 'childlog' && /reddetti \(eksik\)/.test(e.message)));
});
let pbkdfCheck;
t('PBKDF2 karması betikle üretilip istemcide doğrulanır (şifre düz saklanmaz)', () => {
  const cp = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
  const out = path.join(__dirname, '..', 'www', 'js', 'local.config.js'), had = fs.existsSync(out) && fs.readFileSync(out);
  try {
    cp.execFileSync('node', ['scripts/make-local-config.js'], { cwd: path.join(__dirname, '..'), env: Object.assign({}, process.env, { DRIVER_PHONE: '0544 111 22 33', ADMIN_USER: 'admin', ADMIN_PASSWORD: 'Gizli-Sifre-9' }) });
    const txt = fs.readFileSync(out, 'utf8'); assert(!txt.includes('Gizli-Sifre-9'));
    const L = JSON.parse(txt.slice(txt.indexOf('PN.LOCAL = ') + 11, txt.lastIndexOf(';')));
    assert.equal(L.driverPhone, '05441112233');
    pbkdfCheck = Promise.all([PN.U.pbkdf2('Gizli-Sifre-9', L.adminSalt, L.adminIter), PN.U.pbkdf2('yanlis', L.adminSalt, L.adminIter)])
      .then(([ok, bad]) => { assert.equal(ok, L.adminHash); assert.notEqual(bad, L.adminHash); });
  } finally { if (had) fs.writeFileSync(out, had); else fs.rmSync(out, { force: true }); }
});
t('tüm öğrenciler silinir; yabancı silemez', () => {
  const d = doc();
  assert.throws(() => C.ops.deleteAllStudents(d, {}, { role: 'parent', phone: '05320000011' }));
  C.ops.deleteAllStudents(d, {}, D); assert.equal(d.students.length, 0);
  assert.equal(C.makeDoc(PN.MOCK.vehicle, PN.MOCK.students).students.length, 0);
});
t('veli ev adresini doğrudan ayarlar; yabancı veli ayarlayamaz', () => {
  const d = doc(), s = d.students[0];
  C.ops.setHome(d, { id: s.id, lat: 3, lng: 4, address: 'x' }, { role: 'parent', phone: '05320000011' }); assert.equal(s.lat, 3);
  assert.throws(() => C.ops.setHome(d, { id: s.id, lat: 3, lng: 4 }, { role: 'parent', phone: '05999999999' }));
  assert.equal(s.address, 'x');
});
t('veli konum önerisi onay/ret', () => {
  const d = doc(), s = d.students[0];
  C.ops.proposeLocation(d, { id: s.id, lat: 1, lng: 2 }, { role: 'parent', phone: '05320000011' });
  C.ops.resolveLocation(d, { id: s.id, approve: true }, D); assert.equal(s.lat, 1); assert.equal(s.pendingLoc, null);
});
t('sürücü olmayan konum yazamaz', () => { assert.throws(() => C.ops.pushLocation(doc(), { lat: 1, lng: 1 }, { role: 'parent', phone: 'x' }), /Yetki/); });
t('veli görünümü başkasının verisini sızdırmaz', () => {
  require('../www/js/config.js'); require('../www/js/backend.js');
  const d = doc(); C.ops.startTrip(d, { mode: 'morning' }, D);
  const v = PN.viewFor(d, 'parent', '05320000011');
  assert.equal(v.students.length, 1); assert(v.events.every((e) => e.type === 'trip' || e.studentId === v.students[0].id));
});
t('CSV ayrıştırma (tırnak, noktalı virgül)', () => {
  const r = U.parseCsv('name;cls\n"Ali, V";3-A\n'); assert.deepEqual(r[1], ['Ali, V', '3-A']);
});
t('fotoğrafı yalnızca çocuğun velisi ekler; şoför/başka veli ekleyemez', () => {
  const d = doc(), s = d.students[0], img = 'data:image/jpeg;base64,/9j/4AAQ';
  C.ops.setPhoto(d, { id: s.id, photo: img }, { role: 'parent', phone: '05320000011' });
  assert.equal(s.photo, img); assert(s.photoVer > 0);
  assert.throws(() => C.ops.setPhoto(d, { id: s.id, photo: img }, D), /yalnızca veli/);
  assert.throws(() => C.ops.setPhoto(d, { id: s.id, photo: img }, { role: 'parent', phone: '05320000012' }), /yalnızca veli/);
  assert.throws(() => C.ops.setPhoto(d, { id: s.id, photo: 'http://x/a.png' }, { role: 'parent', phone: '05320000011' }), /Geçersiz/);
  C.ops.setPhoto(d, { id: s.id, photo: '' }, { role: 'parent', phone: '05320000011' }); assert.equal(s.photo, '');
});
t('şoför düzenlemesi/içe aktarma fotoğrafı ezmez ya da dışarıdan sokmaz', () => {
  const d = doc(), s = d.students[0]; s.photo = 'data:image/jpeg;base64,AAAA';
  C.ops.upsertStudent(d, { student: Object.assign({}, s, { photo: '', name: 'Yeni' }) }, D);
  assert.equal(s.photo, 'data:image/jpeg;base64,AAAA'); assert.equal(s.name, 'Yeni');
  C.ops.importStudents(d, { students: [{ name: 'X', photo: 'data:image/jpeg;base64,BBBB' }] }, D);
  assert.equal(d.students[d.students.length - 1].photo, '');
});
t('yönetici: öğrenci/ayar yönetir, sefer ve GPS işlemlerini yapamaz', () => {
  const d = doc(), A = { role: 'admin', phone: '05320000099' };
  C.ops.upsertStudent(d, { student: { name: 'Yeni' } }, A); C.ops.setSettings(d, { geofenceM: 250 }, A);
  C.ops.setAbsence(d, { id: d.students[0].id, morning: true }, A);
  assert.equal(d.vehicle.geofenceM, 250); assert.equal(d.students.length, 7);
  for (const [op, args] of [['startTrip', { mode: 'morning' }], ['pushLocation', { lat: 1, lng: 1 }], ['endTrip', {}], ['setRoute', {}]]) assert.throws(() => C.ops[op](d, args, A), /Yetki/, op);
  C.ops.startTrip(d, { mode: 'morning' }, D); assert.throws(() => C.ops.stopAction(d, { id: d.students[1].id, action: 'picked' }, A), /Aktif sefer|Yetki/);
});
t('yönetici girişi ve veliye yönetici telefonu sızmaz', () => {
  const d = doc(); assert(d.vehicle.adminPhone);
  assert.equal(PN.viewFor(d, 'parent', '05320000011').vehicle.adminPhone, undefined);
  assert.equal(PN.viewFor(d, 'admin', '05320000099').students.length, 6);
});
Promise.resolve(pbkdfCheck).then(() => { n++; console.log('✓ PBKDF2 istemci doğrulaması'); console.log(n + ' test geçti'); });
