/* Korumalı çocuk fotoğrafı: <canvas> üzerine çizilir (img/URL yok → "resmi kaydet", sürükle-bırak, uzun basma yok),
   izleyen kişinin telefon son hanelerini içeren filigran taşır, kaynak (Blob) hiçbir zaman DOM'a verilmez.
   Android'de ekran görüntüsü/ekran kaydı ayrıca MainActivity'deki FLAG_SECURE ile engellenir. */
window.PN = window.PN || {};
(function () {
  const U = PN.U, SIZE = 192, cache = new Map();

  async function bitmap(sess, s) {
    const key = s.id + ':' + s.photoVer;
    if (!cache.has(key)) {
      for (const k of cache.keys()) if (k.startsWith(s.id + ':')) cache.delete(k); // eski sürümü at
      cache.set(key, PN.Backend.photoBlob(sess, s.id).then((b) => createImageBitmap(b)).catch(() => { cache.delete(key); return null; }));
    }
    return cache.get(key);
  }

  function watermark(ctx, text) {
    ctx.save(); ctx.globalAlpha = 0.22; ctx.fillStyle = '#fff'; ctx.strokeStyle = '#000'; ctx.lineWidth = 2;
    ctx.font = 'bold 20px sans-serif'; ctx.rotate(-Math.PI / 6);
    for (let y = -SIZE; y < SIZE * 2; y += 48) for (let x = -SIZE; x < SIZE * 2; x += 90) { ctx.strokeText(text, x, y); ctx.fillText(text, x, y); }
    ctx.restore();
  }

  const Photo = {
    SIZE,
    async paint(canvas, s, sess) {
      const ctx = canvas.getContext('2d'); canvas.width = canvas.height = SIZE;
      ctx.clearRect(0, 0, SIZE, SIZE);
      const bmp = s.hasPhoto ? await bitmap(sess, s) : null;
      if (bmp) {
        const k = Math.max(SIZE / bmp.width, SIZE / bmp.height), w = bmp.width * k, h = bmp.height * k;
        ctx.drawImage(bmp, (SIZE - w) / 2, (SIZE - h) / 2, w, h);
        watermark(ctx, '···' + U.normPhone(sess.phone).slice(-4));
      } else {
        ctx.fillStyle = '#14213d'; ctx.fillRect(0, 0, SIZE, SIZE); ctx.fillStyle = '#fff'; ctx.font = 'bold 80px sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText((s.name || '?').split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase(), SIZE / 2, SIZE / 2 + 4);
      }
    },
    hydrate(root) {
      const doc = PN.App.doc, sess = PN.App.sess; if (!doc || !sess) return;
      root.querySelectorAll('canvas[data-pid]').forEach((c) => { const s = doc.students.find((x) => x.id === c.dataset.pid); if (s) Photo.paint(c, s, sess); });
    },
    /** Seçilen görüntüyü JPEG'e çevirir (EXIF/konum bilgisi silinir), ≤320 px. */
    prepare(file) {
      return new Promise((resolve, reject) => {
        if (!file || !/^image\//.test(file.type)) return reject(new Error('Lütfen bir görüntü seçin'));
        createImageBitmap(file).then((img) => {
          const k = Math.min(1, 320 / Math.max(img.width, img.height)), c = document.createElement('canvas');
          c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
          c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
          resolve(c.toDataURL('image/jpeg', 0.75));
        }).catch(() => reject(new Error('Görüntü okunamadı')));
      });
    },
    forget() { cache.clear(); },
  };
  // Korunan alanlarda uzun basma / sağ tık / sürükleme menüsünü kapat
  ['contextmenu', 'dragstart', 'selectstart'].forEach((ev) => document.addEventListener(ev, (e) => { if (e.target.closest && e.target.closest('.prot')) e.preventDefault(); }));
  PN.Photo = Photo;
})();
