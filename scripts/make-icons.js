#!/usr/bin/env node
/* Marka ikonlarını üretir: www/img/logo.svg + android-additions/res/mipmap-*, values, drawable (Playwright/Chromium ile PNG).
   Kullanım: NODE_PATH=$(npm root -g) node scripts/make-icons.js */
const fs = require('fs'), path = require('path'), { chromium } = require('playwright');
const root = path.join(__dirname, '..'), res = path.join(root, 'android-additions/res');
const NAVY = '#14213d', YEL = '#f5b301';
const bus = `<g>
  <rect x="86" y="168" width="340" height="166" rx="34" fill="${YEL}"/>
  <rect x="112" y="196" width="60" height="58" rx="10" fill="#274472"/><rect x="182" y="196" width="60" height="58" rx="10" fill="#274472"/>
  <rect x="252" y="196" width="60" height="58" rx="10" fill="#274472"/><path d="M326 196h50a22 22 0 0 1 22 22v36h-72z" fill="#274472"/>
  <rect x="86" y="272" width="340" height="12" fill="${NAVY}" opacity=".85"/>
  <circle cx="168" cy="338" r="36" fill="#0c1426"/><circle cx="168" cy="338" r="15" fill="${YEL}"/>
  <circle cx="352" cy="338" r="36" fill="#0c1426"/><circle cx="352" cy="338" r="15" fill="${YEL}"/>
</g>`;
const full = (clip) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><defs><clipPath id="c">${clip}</clipPath></defs><g clip-path="url(#c)"><rect width="512" height="512" fill="${NAVY}"/>${bus}</g></svg>`;
const sq = full('<rect width="512" height="512" rx="112"/>'), circ = full('<circle cx="256" cy="256" r="256"/>');
const fg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><g transform="translate(256 256) scale(.62) translate(-256 -253)">${bus}</g></svg>`;
const logo = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" role="img" aria-label="Okul Servisi"><rect width="512" height="512" rx="112" fill="${NAVY}"/>${bus}</svg>`;
fs.writeFileSync(path.join(root, 'www/img/logo.svg'), logo);
const dens = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
(async () => {
  const br = await chromium.launch(); const pg = await br.newPage();
  const render = async (svg, px, file) => {
    await pg.setViewportSize({ width: px, height: px });
    await pg.setContent(`<style>html,body{margin:0;background:transparent}svg{width:${px}px;height:${px}px;display:block}</style>${svg}`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    await pg.screenshot({ path: file, omitBackground: true, clip: { x: 0, y: 0, width: px, height: px } });
  };
  for (const [d, m] of Object.entries(dens)) {
    const dir = path.join(res, 'mipmap-' + d);
    await render(sq, Math.round(48 * m), path.join(dir, 'ic_launcher.png'));
    await render(circ, Math.round(48 * m), path.join(dir, 'ic_launcher_round.png'));
    await render(fg, Math.round(108 * m), path.join(dir, 'ic_launcher_foreground.png'));
  }
  await render(logo, 512, path.join(root, 'www/img/logo-512.png'));
  fs.mkdirSync(path.join(res, 'values'), { recursive: true });
  fs.writeFileSync(path.join(res, 'values/ic_launcher_background.xml'), `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">${NAVY}</color>\n</resources>\n`);
  await br.close(); console.log('ikonlar üretildi');
})();
