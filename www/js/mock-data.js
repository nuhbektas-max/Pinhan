/* Örnek (mock) Ankara güzergâhı — yerel test / simülasyon modu için.
   Servis kodu: ANK-001 | Şoför: 0532 000 00 01 | Yönetici: 0532 000 00 99 | Örnek veliler (yalnız demoStudents): 0532 000 00 11 ... 16 */
window.PN = window.PN || {};
PN.MOCK = {
  vehicle: {
    code: 'ANK-001', plate: '06 SRV 001', driverName: 'Mehmet Yılmaz', driverPhone: '05320000001',
    adminName: 'Ayşe Kara (Müdür Yrd.)', adminPhone: '05320000099',
    school: { name: 'Çankaya Atatürk İlkokulu', lat: 39.9068, lng: 32.8541 },
    geofenceM: 500, speedLimit: 50,
  },
  // Gerçek kullanımda öğrenciler boş başlar; şoför/yönetici kendisi ekler. Demo/test için aşağıdaki örnek liste kullanılabilir.
  students: [],
  demoStudents: [
    { name: 'Elif Demir', cls: '2-A', parentName: 'Ayşe Demir', parentPhone: '05320000011', address: 'Bahçelievler 7. Cd., Çankaya', lat: 39.9238, lng: 32.8187 },
    { name: 'Ahmet Kaya', cls: '3-B', parentName: 'Hasan Kaya', parentPhone: '05320000012', address: 'Emek Mah., Çankaya', lat: 39.9302, lng: 32.8236 },
    { name: 'Zeynep Çelik', cls: '1-C', parentName: 'Fatma Çelik', parentPhone: '05320000013', address: 'Kavaklıdere, Tunalı Hilmi Cd.', lat: 39.9045, lng: 32.8625 },
    { name: 'Mustafa Arslan', cls: '4-A', parentName: 'Ali Arslan', parentPhone: '05320000014', address: 'Oran Mah., Çankaya', lat: 39.8860, lng: 32.8570 },
    { name: 'Defne Şahin', cls: '2-B', parentName: 'Emine Şahin', parentPhone: '05320000015', address: 'Çukurambar, Çankaya', lat: 39.9020, lng: 32.8105 },
    { name: 'Can Öztürk', cls: '3-A', parentName: 'Murat Öztürk', parentPhone: '05320000016', address: 'Balgat, Çankaya', lat: 39.9068, lng: 32.8290 },
  ],
};
/* Gerçek kimlik bilgileri repoda tutulmaz: scripts/make-local-config.js, gitignore'lu www/js/local.config.js üretir
   (şoför telefonu + yönetici kullanıcı adı ve PBKDF2 karması). Varsa demo hesapları devre dışı kalır. */
if (PN.LOCAL) {
  if (PN.LOCAL.driverPhone) PN.MOCK.vehicle.driverPhone = PN.LOCAL.driverPhone;
  if (PN.LOCAL.adminHash) PN.MOCK.vehicle.adminPhone = ''; // şifre varken yalnız telefonla yönetici girişi yok
  if (PN.LOCAL.driverName) PN.MOCK.vehicle.driverName = PN.LOCAL.driverName;
}
