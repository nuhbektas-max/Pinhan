/* Uygulama rolü. Web/demo: null → giriş ekranı tüm rolleri kabul eder.
   Android flavor derlemelerinde bu dosya, flavor'un kendi role.js'iyle (assets üzerinden) değiştirilir:
   'parent' (Veli), 'driver' (Şoför), 'admin' (Yönetici). */
window.PN = window.PN || {};
PN.ROLE = null;
