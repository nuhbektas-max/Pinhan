#!/usr/bin/env node
/* Gerçek kimlik bilgilerini (repoya girmeyen) www/js/local.config.js olarak üretir.
   Kullanım:  API_BASE=https://sunucu-adresiniz DRIVER_PHONE=05xx... ADMIN_USER=admin ADMIN_PASSWORD='...' node scripts/make-local-config.js
   Şifre dosyaya yazılmaz; yalnızca tuzlu PBKDF2-SHA256 karması yazılır. Dosya .gitignore'dadır. */
const crypto = require('crypto'), fs = require('fs'), path = require('path');
const { DRIVER_PHONE, ADMIN_USER, ADMIN_PASSWORD, DRIVER_NAME, API_BASE } = process.env;
if (!API_BASE && !DRIVER_PHONE && !(ADMIN_USER && ADMIN_PASSWORD)) { console.error('DRIVER_PHONE ve/veya ADMIN_USER + ADMIN_PASSWORD verin.'); process.exit(1); }
const L = {};
if (DRIVER_PHONE) L.driverPhone = '0' + DRIVER_PHONE.replace(/\D/g, '').slice(-10);
if (DRIVER_NAME) L.driverName = DRIVER_NAME;
if (API_BASE) { L.backend = 'remote'; L.apiBase = API_BASE.replace(/\/+$/, ''); } // sunucu modu: kimlik doğrulama sunucuda yapılır
if (ADMIN_USER && ADMIN_PASSWORD) {
  const salt = crypto.randomBytes(16), iter = 120000;
  L.adminUser = ADMIN_USER; L.adminSalt = salt.toString('hex'); L.adminIter = iter;
  L.adminHash = crypto.pbkdf2Sync(ADMIN_PASSWORD, salt, iter, 32, 'sha256').toString('hex');
}
const out = path.join(__dirname, '..', 'www', 'js', 'local.config.js');
fs.writeFileSync(out, '/* Otomatik üretildi (scripts/make-local-config.js) — git\'e girmez. */\nwindow.PN = window.PN || {};\nPN.LOCAL = ' + JSON.stringify(L, null, 2) + ';\n');
console.log('Yazıldı:', out, '(' + Object.keys(L).join(', ') + ')');
