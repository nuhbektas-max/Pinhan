// node tests/core.test.js — iş mantığı (core.js) ve yardımcı (util.js) testleri
global.window = global; global.localStorage = { _d: {}, getItem(k) { return this._d[k] ?? null; }, setItem(k, v) { this._d[k] = String(v); }, removeItem(k) { delete this._d[k]; } };
const assert = require('assert');
require('../www/js/util.js'); require('../www/js/mock-data.js'); require('../www/js/core.js');
const { U } = PN, C = PN.Core, D = { role: 'driver' };
const doc = () => C.makeDoc(PN.MOCK.vehicle, PN.MOCK.students);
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
console.log(n + ' test geçti');
