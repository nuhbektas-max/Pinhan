/* Uygulama arayüzü: giriş, şoför paneli, veli paneli. */
(function () {
  const U = PN.U, C = PN.Core, B = PN.Backend;
  const $ = (id) => document.getElementById(id);
  const MODE_TR = { morning: 'Sabah seferi', evening: 'Akşam seferi' };
  const ROLE_TR = { parent: 'veli', driver: 'şoför', admin: 'yönetici' };
  const SK = 'pinhan.session';
  // Tarayıcıdaki yerel demoda her sekme ayrı oturum açabilsin (şoför + veli yan yana); gerçek kullanımda kalıcı.
  const SS = (PN.Backend.name === 'local' && !(window.Capacitor && Capacitor.isNativePlatform && Capacitor.isNativePlatform())) ? sessionStorage : localStorage;
  const native = () => !!(window.Capacitor && Capacitor.isNativePlatform && Capacitor.isNativePlatform());

  /* ---------- Ortak arayüz yardımcıları ---------- */
  let audioCtx = null;
  const UI = PN.UI = {
    toast(msg, kind, ms) {
      const el = document.createElement('div'); el.className = 'toast ' + (kind || ''); el.textContent = msg;
      $('toasts').appendChild(el); setTimeout(() => el.remove(), ms || 3500);
    },
    beep() {
      try {
        audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
        [0, 0.22].forEach((t, i) => {
          const o = audioCtx.createOscillator(), g = audioCtx.createGain();
          o.frequency.value = i ? 988 : 784; o.connect(g); g.connect(audioCtx.destination);
          g.gain.setValueAtTime(0.25, audioCtx.currentTime + t); g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + t + 0.2);
          o.start(audioCtx.currentTime + t); o.stop(audioCtx.currentTime + t + 0.21);
        });
        if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
      } catch (e) { /* ses yok */ }
    },
    /** Sinyal/internet kesilince ekranın üstünde sabit uyarı şeridi (msg boşsa gizler). */
    sigbar(msg) { const b = $('sigBar'); b.hidden = !msg; b.textContent = msg || ''; },
    unlockAudio() { try { audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)(); if (audioCtx.state === 'suspended') audioCtx.resume(); } catch (e) { /* */ } },
    /** Şoföre özel sesli alarm: yüksek bip + Türkçe sesli mesaj + titreşim (+ yerelde ALARM kanalı tonu). */
    alarm(msg) {
      try {
        audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
        if (audioCtx.state === 'suspended') audioCtx.resume();
        [0, 0.35, 0.7].forEach((t) => {
          const o = audioCtx.createOscillator(), g = audioCtx.createGain();
          o.type = 'square'; o.frequency.value = 880; o.connect(g); g.connect(audioCtx.destination);
          g.gain.setValueAtTime(0.5, audioCtx.currentTime + t); g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + t + 0.3);
          o.start(audioCtx.currentTime + t); o.stop(audioCtx.currentTime + t + 0.31);
        });
      } catch (e) { /* ses yok */ }
      try { if (navigator.vibrate) navigator.vibrate([500, 200, 500, 200, 500]); } catch (e) { /* */ }
      try {
        if (window.speechSynthesis) { const u = new SpeechSynthesisUtterance(msg); u.lang = 'tr-TR'; u.volume = 1; u.rate = 0.95; speechSynthesis.cancel(); speechSynthesis.speak(u); }
      } catch (e) { /* sesli okuma yok */ }
      if (native()) { try { Capacitor.registerPlugin('BatteryOptimization').alarm(); } catch (e) { /* */ } }
    },
    async notify(title, body) {
      UI.toast(title + ' — ' + body, 'alert', 7000); UI.beep();
      if (native()) {
        try {
          const LN = Capacitor.Plugins.LocalNotifications || Capacitor.registerPlugin('LocalNotifications');
          await LN.schedule({ notifications: [{ id: Math.floor(Math.random() * 2e9), title, body, schedule: { at: new Date(Date.now() + 200) } }] });
        } catch (e) { /* izin yok */ }
      }
    },
    locationDenied() { UI.toast('Konum izni verilmedi. Ayarlardan "Her zaman izin ver" seçin.', 'err', 6000); },
    modal(title, html, onMount) {
      $('mTitle').textContent = title; $('mBody').innerHTML = html; $('modal').classList.remove('hidden');
      if (onMount) onMount($('mBody'));
      return $('mBody');
    },
    closeModal() { if (UI.locked) return; $('modal').classList.add('hidden'); $('mBody').innerHTML = ''; },
    show(id) { document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('active', s.id === id)); },
    initials(n) { return (n || '?').split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase(); },
    avatar(s) {
      return `<canvas class="avatar prot" data-pid="${U.esc(s.id)}"></canvas>`; // PN.Photo.hydrate çizer
    },
    openExternal(url) { window.open(url, '_system'); },
    download(name, text, mime) {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([text], { type: mime || 'text/plain' })); a.download = name; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    },
  };
  $('mClose').onclick = UI.closeModal;
  $('modal').addEventListener('click', (e) => { if (e.target.id === 'modal') UI.closeModal(); });
  /* Tema: 'auto' (19:00–06:00 koyu) | 'dark' | 'light' — özellikle şoför ekranı için sabit koyu seçenek */
  const themePref = () => localStorage.getItem('pinhan.theme') || 'auto';
  const isNight = () => { const p = themePref(); if (p === 'dark') return true; if (p === 'light') return false; const h = new Date().getHours(); return h >= 19 || h < 6; };
  /* Yazı/düğme boyutu: 's' küçük | 'm' orta (varsayılan) | 'l' büyük; alt panelin açık/kapalı hali de hatırlanır */
  const fsPref = () => localStorage.getItem('pinhan.fs') || 'm';
  const applyFs = () => { ['s', 'm', 'l'].forEach((k) => document.body.classList.toggle('fs-' + k, fsPref() === k)); $('dSheet').classList.toggle('min', localStorage.getItem('pinhan.sheetmin') === '1'); [Driver.map, Parent.map].forEach((m) => m && m.resize && setTimeout(() => m.resize(), 50)); };
  const themeField = () => `<label>🌓 Tema<select id="sTheme"><option value="auto">Otomatik (gece koyu)</option><option value="dark">Hep koyu</option><option value="light">Hep açık</option></select></label>
    <label>🔤 Yazı ve düğme boyutu<select id="sFs"><option value="s">Küçük (harita daha büyük)</option><option value="m">Orta</option><option value="l">Büyük</option></select></label>`;
  function bindTheme(b) {
    const f = b.querySelector('#sFs'); if (f) { f.value = fsPref(); f.onchange = () => { localStorage.setItem('pinhan.fs', f.value); applyFs(); }; }
    const t = b.querySelector('#sTheme'); if (!t) return; t.value = themePref();
    t.onchange = () => { localStorage.setItem('pinhan.theme', t.value); const n = isNight(); document.body.classList.toggle('night', n); [Driver.map, Parent.map].forEach((m) => m && m.setNight(n)); };
  }

  /** "📍 Konumum" düğmesi: mavi noktayı aç/kapat; açılınca haritayı konuma ortalar. */
  function bindMe(btn, view) {
    let centered = false;
    btn.onclick = () => {
      if (PN.Me.active) { PN.Me.stop(); view.setMe(null); btn.classList.remove('on'); return; }
      centered = false;
      PN.Me.start((p) => { view.setMe(p); if (!centered) { centered = true; view.follow = false; view.center(p, 16); } }, (e) => { btn.classList.remove('on'); UI.toast(e.message, 'err', 5000); });
      btn.classList.add('on'); UI.toast('Konumunuz aranıyor…');
    };
  }
  function stopMe(view, btn) { PN.Me.stop(); view && view.setMe(null); btn && btn.classList.remove('on'); }

  /* ---------- FCM push (yalnızca Android/iOS uygulaması) ---------- */
  const Push = {
    token: null, listening: false,
    async register(sess) {
      if (!native() || B.name !== 'remote') return; // yerel demoda sunucu yok
      try {
        const P = Capacitor.registerPlugin('PushNotifications');
        if (!this.listening) {
          this.listening = true;
          P.addListener('registration', (t) => { this.token = t.value; B.op(App.sess || sess, 'registerPush', { token: t.value }).catch(() => {}); });
          P.addListener('registrationError', (e) => UI.toast('Push kaydı başarısız: ' + (e.error || ''), 'err', 5000));
        }
        await P.createChannel({ id: 'servis', name: 'Servis bildirimleri', importance: 5, sound: 'default', vibration: true }).catch(() => {});
        let perm = await P.checkPermissions();
        if (perm.receive !== 'granted') perm = await P.requestPermissions();
        if (perm.receive === 'granted') await P.register();
        else UI.toast('Bildirim izni verilmedi; uygulama kapalıyken bildirim alamazsınız.', 'err', 6000);
      } catch (e) { /* eklenti yok */ }
    },
    async unregister(sess) {
      if (this.token && sess) { await B.op(sess, 'unregisterPush', { token: this.token }).catch(() => {}); }
      this.token = null;
    },
  };

  /* ---------- Oturum ---------- */
  const App = { sess: null, unsub: null, doc: null };

  async function doLogin(code, phone, admin, invite) {
    $('loginErr').textContent = '';
    try {
      const sess = admin ? await B.loginAdmin(code, admin.user, admin.pass) : await B.login(code, phone, invite);
      if (admin) $('inPass').value = '';
      if (PN.ROLE && sess.role !== PN.ROLE) throw new Error('Bu uygulama yalnızca ' + ROLE_TR[PN.ROLE] + ' hesapları içindir. Bu numara ' + ROLE_TR[sess.role] + ' olarak kayıtlı; ilgili uygulamayı kullanın.');
      SS.setItem(SK, JSON.stringify(sess));
      enter(sess);
    } catch (e) { $('loginErr').textContent = e.message; }
  }
  function logout() {
    UI.closeModal(); UI.sigbar(''); Push.unregister(App.sess);
    if (App.unsub) App.unsub(); App.unsub = null;
    Driver.teardown(); Admin.teardown(); Parent.teardown(); stopMe(Driver.map, $('dMe')); stopMe(Admin.map, $('dMe')); stopMe(Parent.map, $('pMe'));
    PN.Photo.forget(); SS.removeItem(SK); App.sess = null; UI.show('login'); if (remote() && pending()) pollReq();
  }
  /** Onaylanmamış kullanıcıya kapatılamaz KVKK/sorumluluk ekranı; "Reddet" çıkış yapar. */
  let gateOpen = false;
  function legalGate(ver) {
    if (gateOpen) return; gateOpen = true;
    UI.modal('KVKK ve Sorumluluk Beyanı', PN.Legal.html() + `<label class="chk"><input type="checkbox" id="lgOk"> <span>Aydınlatma metnini okudum; çocuğuma/bana ait verilerin ve konumun işlenmesine <b>açık rıza veriyorum</b> ve sorumluluk beyanını kabul ediyorum.</span></label>
      <button class="btn ok big" id="lgYes" disabled>✅ Onaylıyorum</button><button class="btn sm" id="lgNo">Reddet ve çık</button>`, (b) => {
      $('mClose').hidden = true; UI.locked = true;
      const done = () => { gateOpen = false; UI.locked = false; $('mClose').hidden = false; };
      b.querySelector('#lgOk').onchange = (e) => { b.querySelector('#lgYes').disabled = !e.target.checked; };
      b.querySelector('#lgYes').onclick = async () => {
        try { await B.op(App.sess, 'acceptLegal', { ver, accept: true }); done(); UI.closeModal(); UI.toast('Onayınız kaydedildi', 'ok'); const d = await B.state(App.sess); App.doc = d; ({ driver: Driver, admin: Admin, parent: Parent }[App.sess.role]).render(d); }
        catch (e) { UI.toast(e.message, 'err'); }
      };
      b.querySelector('#lgNo').onclick = () => { done(); logout(); };
    });
  }
  function enter(sess) {
    App.sess = sess; document.body.classList.toggle('night', isNight()); applyFs();
    const M = { driver: Driver, admin: Admin, parent: Parent }[sess.role];
    UI.show(sess.role === 'parent' ? 'parent' : 'driver'); M.setup(); Push.register(sess);
    const sheet = $(sess.role === 'parent' ? 'pSheet' : 'dSheet'); sheet.classList.add('loading'); // ilk veri gelene dek iskelet görünümü
    App.unsub = B.subscribe(sess, (doc, err) => {
      if (err) { if (/bulunamad|kayıtlı|kaldırıldı|geçersiz/i.test(err.message)) return logout(); return; }
      App.doc = doc;
      if (doc.legal && !doc.legal.accepted) return legalGate(doc.legal.ver); // onaydan önce veri gelmez, ekran kilitli
      sheet.classList.remove('loading'); M.render(doc);
    });
  }
  /* Giriş ekranı: 'login' (telefon + davet kodu) | 'req' (erişim iste) | 'admin' (kullanıcı adı/şifre) */
  const REQ_KEY = 'pinhan.req';
  let view = PN.ROLE === 'admin' ? 'admin' : 'login', pollTimer = null;
  const remote = () => B.name === 'remote';
  function setView(v) {
    view = v;
    $('adminFields').hidden = v !== 'admin'; $('phoneRow').hidden = v === 'admin';
    $('inviteRow').hidden = v !== 'login' || !remote(); $('reqFields').hidden = v !== 'req';
    $('rqLegalRow').hidden = v !== 'req';
    $('btnLogin').textContent = v === 'req' ? 'Talebi Gönder' : 'Giriş Yap';
    $('btnReq').hidden = !remote() || v === 'admin' || !!PN.ROLE; $('btnReq').textContent = v === 'req' ? '← Girişe dön' : '📝 Erişim iste (yeni kullanıcı)';
    $('btnMode').textContent = v === 'admin' ? '📱 Telefonla giriş (şoför / veli)' : '🧑‍💼 Yönetici girişi (kullanıcı adı / şifre)';
    $('btnMode').hidden = !!PN.ROLE && PN.ROLE !== 'admin'; // rolü sabit APK'larda yönetici girişi yalnız yönetici sürümünde
    $('loginErr').textContent = '';
  }
  const pending = () => { try { return JSON.parse(localStorage.getItem(REQ_KEY)); } catch (e) { return null; } };
  function showWait(msg, bad) { const w = $('reqWait'); w.hidden = !msg; w.textContent = msg || ''; w.style.borderColor = bad ? '#d92d20' : ''; w.style.color = '#1d2939'; }
  function stopPoll() { clearTimeout(pollTimer); pollTimer = null; }
  async function pollReq() {
    stopPoll(); const r = pending(); if (!r || App.sess) return;
    try {
      const st = await B.requestStatus(r.code, r.phone, r.key);
      if (st.status === 'approved') { localStorage.removeItem(REQ_KEY); showWait(''); return doLogin(r.code, r.phone, null, r.key); }
      if (st.status === 'rejected') { localStorage.removeItem(REQ_KEY); showWait('Talebiniz reddedildi' + (st.reason ? ': ' + st.reason : '') + '. Yeniden talep edebilirsiniz.', true); return; }
      if (st.status === 'none') { localStorage.removeItem(REQ_KEY); showWait(''); return; }
      showWait('⏳ Talebiniz yöneticiye iletildi. Onaylanınca uygulama otomatik açılacak (' + r.phone + ').');
    } catch (e) { /* ağ yok: tekrar dene */ }
    pollTimer = setTimeout(pollReq, 4000);
  }
  async function doRequest() {
    $('loginErr').textContent = '';
    if (!$('rqLegal').checked) { $('loginErr').textContent = 'Devam etmek için KVKK aydınlatma metni ve sorumluluk beyanını onaylayın.'; return; }
    try {
      const phone = $('inPhone').value, code = $('inCode').value.trim().toUpperCase();
      const r = await B.requestAccess(code, phone, $('rqName').value, $('rqRole').value);
      localStorage.setItem(REQ_KEY, JSON.stringify({ code, phone, key: r.key }));
      setView('login'); pollReq();
    } catch (e) { $('loginErr').textContent = e.message; }
  }
  setView(view);
  if (remote() && pending()) { const r = pending(); $('inCode').value = r.code; $('inPhone').value = r.phone; pollReq(); }
  if (PN.LOCAL) { const d = $('demoBox'); if (d) d.hidden = true; } // gerçek kimlik bilgileri varsa demo hesapları gizli
  const showLegal = (e) => { e.preventDefault(); UI.modal('KVKK ve Sorumluluk Beyanı', PN.Legal.html()); };
  $('legalLink').onclick = showLegal; $('rqLegalLink').onclick = showLegal;
  $('btnMode').onclick = () => setView(view === 'admin' ? 'login' : 'admin');
  $('btnReq').onclick = () => setView(view === 'req' ? 'login' : 'req');
  $('btnLogin').onclick = () => (view === 'admin' ? doLogin($('inCode').value, null, { user: $('inUser').value, pass: $('inPass').value })
    : view === 'req' ? doRequest() : doLogin($('inCode').value, $('inPhone').value, null, $('inInvite').value));
  ['inPhone', 'inInvite', 'inPass'].forEach((id) => $(id).addEventListener('keydown', (e) => { if (e.key === 'Enter') $('btnLogin').click(); }));
  document.querySelectorAll('.chip[data-code]').forEach((c) => c.onclick = () => doLogin(c.dataset.code, c.dataset.phone));
  $('backendInfo').textContent = B.name === 'local'
    ? 'Yerel demo modu: veriler bu cihazda tutulur. Şoför ve veli hesaplarını farklı sekmelerde açarak canlı takibi deneyebilirsiniz.'
    : 'Sunucu: ' + PN.CONFIG.API_BASE;

  /* =========================================================
     ŞOFÖR
     ========================================================= */
  const Driver = {
    map: null, routeKey: '', routing: false, routePath: [], lastFix: null, night: null, ready: false, bound: false,
    setup() {
      if (!this.map) this.map = new PN.MapView($('dMap'));
      this.night = isNight(); this.map.setNight(this.night);
      if (!this.bound) { this.bind(); this.bound = true; }
      this.map.resize();
    },
    teardown() { clearInterval(this._wd); this._wd = null; PN.Sim.stop(); PN.Broadcaster.stop(); this.routeKey = ''; this.map && this.map.setVehicle(null); },
    bind() {
      $('dMainBtn').onclick = () => (App.doc && App.doc.trip ? this.confirmEnd() : this.chooseMode());
      $('dStudents').onclick = () => this.studentsModal();
      $('dRoute').onclick = () => this.routeModal();
      $('dSettings').onclick = () => this.settingsModal();
      $('dSim').onclick = () => this.toggleSim();
      $('dGrip').onclick = () => { const m = !$('dSheet').classList.contains('min'); localStorage.setItem('pinhan.sheetmin', m ? '1' : '0'); applyFs(); };
      $('dRecenter').onclick = () => this.map.recenterOnVehicle();
      bindMe($('dMe'), this.map);
      $('dTheme').onclick = () => { this.night = !this.night; document.body.classList.toggle('night', this.night); this.map.setNight(this.night); };
    },
    op(name, args) { return B.op(App.sess, name, args).catch((e) => { UI.toast(e.message, 'err'); throw e; }); },

    /* --- sefer yaşam döngüsü --- */
    chooseMode() {
      UI.modal('Sefer türü', `
        <button class="btn big primary" data-m="morning">🌅 Sabah — evlerden al, okula bırak</button>
        <button class="btn big primary" data-m="evening">🌇 Akşam — okuldan al, evlere bırak</button>`, (b) => {
        b.onclick = (e) => { const m = e.target.closest('[data-m]'); if (m) { UI.closeModal(); this.startTrip(m.dataset.m); } };
      });
    },
    async startTrip(mode) {
      UI.unlockAudio(); // alarm sesi için tarayıcı ses izni (kullanıcı dokunuşuyla)
      await this.batteryPrompt();
      this.noResume = true; // bu akış paylaşımı kendisi başlatır
      this.lastFixAt = Date.now();
      try {
        await this.op('startTrip', { mode });
        this.routeKey = '';
        if (!PN.Sim.active) {
          try {
            if (native()) { const LN = Capacitor.registerPlugin('LocalNotifications'); LN.requestPermissions().catch(() => {}); }
            await PN.Broadcaster.start((f) => this.onFix(f));
          } catch (e) { UI.toast(e.message, 'err'); }
        }
      } finally { this.noResume = false; }
      UI.toast(MODE_TR[mode] + ' başladı. Konum paylaşılıyor.', 'ok');
    },
    confirmEnd() {
      UI.modal('Seferi bitir', `<p>Konum paylaşımı durdurulacak. Emin misiniz?</p>
        <button class="btn big bad" id="yesEnd">⏹ Evet, seferi bitir</button><button class="btn big" id="noEnd">Vazgeç</button>`, (b) => {
        b.querySelector('#yesEnd').onclick = async () => { UI.closeModal(); await this.endTrip(); };
        b.querySelector('#noEnd').onclick = UI.closeModal;
      });
    },
    async endTrip() {
      this.noResume = true; // sunucu seferi kapatana dek konum paylaşımı yeniden başlamasın
      try {
        PN.Sim.stop(); await PN.Broadcaster.stop();
        await this.op('endTrip'); this.routeKey = ''; this.map.setRoute(null); this.map.setVehicle(null);
        UI.toast('Sefer bitti. Konum paylaşımı durduruldu.', 'ok');
      } finally { this.noResume = false; }
    },
    /** Sefer sürerken GPS konumu 20 sn gelmezse ya da sunucuya gönderim üst üste başarısız olursa şoföre SESLİ uyarı verir
        (yalnız şoför; veli/yönetici uygulamasında çalışmaz). Sorun sürdükçe 15 sn'de bir tekrarlar; düzelince bildirir. */
    watchdog() {
      if (this._wd) return;
      this._wd = setInterval(() => {
        const active = App.doc && App.doc.trip && App.sess && App.sess.role === 'driver' && !PN.Sim.active && PN.Broadcaster.active;
        if (!active) { if (this._lostWhy) UI.sigbar(''); this._lostWhy = null; return; }
        const now = Date.now(), why = now - (this.lastFixAt || now) > 20000 ? 'gps' : (this.netFails || 0) >= 3 ? 'net' : null;
        if (why) {
          if (now - (this._lastAlarm || 0) >= 15000 && localStorage.getItem('pinhan.alarm.off') !== '1') {
            this._lastAlarm = now;
            UI.alarm(why === 'gps' ? 'Dikkat! Konum sinyali kesildi.' : 'Dikkat! İnternet bağlantısı kesildi.');
          }
          UI.sigbar(why === 'gps' ? '⚠ Konum sinyali yok — velilere konum gitmiyor' : '⚠ İnternet yok — velilere konum gitmiyor');
          if (this._lostWhy !== why) UI.toast(why === 'gps' ? '⚠ Konum sinyali kesildi! GPS ve konum iznini kontrol edin.' : '⚠ İnternet bağlantısı yok; konum velilere gitmiyor.', 'err', 8000);
          this._lostWhy = why;
        } else if (this._lostWhy) {
          this._lostWhy = null; this._lastAlarm = 0; UI.sigbar(''); UI.toast('✅ Konum paylaşımı yeniden çalışıyor.', 'ok');
        }
      }, 5000);
    },
    /** Uygulama sefer sürerken kapanıp açıldıysa (çökme, yeniden başlatma) konum paylaşımını yeniden başlatır. */
    resumeBroadcast(doc) {
      if (!doc.trip || App.sess.role !== 'driver' || PN.Broadcaster.active || PN.Sim.active || this.noResume || this._resuming) return;
      this._resuming = true; this.lastFixAt = Date.now();
      PN.Broadcaster.start((f) => this.onFix(f)).then(() => UI.toast('Sefer sürüyor: konum paylaşımı yeniden başladı.', 'ok'))
        .catch((e) => UI.toast(e.message, 'err')).finally(() => { this._resuming = false; });
    },
    onFix(f) {
      this.lastFix = f; this.lastFixAt = Date.now(); this.map.setVehicle({ lat: f.lat, lng: f.lng, bearing: f.bearing });
      $('dSpeed').textContent = Math.round(f.speed) + ' km/s';
      const lim = App.doc && App.doc.vehicle.speedLimit;
      $('dSpeed').style.background = lim && f.speed > lim ? '#d92d20' : '';
      B.op(App.sess, 'pushLocation', f).then(() => { this.netFails = 0; }).catch(() => { this.netFails = (this.netFails || 0) + 1; });
      if (App.doc) App.doc.live = Object.assign({}, f, { ts: Date.now() });
      this.renderNext(App.doc);
    },
    async batteryPrompt() {
      if (!native() || localStorage.getItem('pinhan.battery.ok')) return;
      const BO = Capacitor.registerPlugin('BatteryOptimization');
      try { if ((await BO.isIgnoring()).value) return; } catch (e) { return; }
      await new Promise((res) => {
        UI.modal('Pil kısıtlamasını kaldırın', `<p>Ekran kapalıyken veya başka uygulamadayken konumun kesilmemesi için bu uygulamayı <b>pil optimizasyonundan muaf</b> tutmanız gerekir.</p>
          <small>Xiaomi/Redmi/Oppo/Huawei gibi telefonlarda ayrıca: Ayarlar → Uygulamalar → Okul Servisi → <b>Otomatik başlat</b> açık, <b>Pil tasarrufu: Kısıtlama yok</b>; son uygulamalarda uygulamayı kilitleyin.</small>
          <button class="btn big ok" id="bAllow">Ayarı Aç</button><button class="btn" id="bLater">Şimdilik geç</button>`, (b) => {
          b.querySelector('#bAllow').onclick = async () => { await BO.request().catch(() => {}); localStorage.setItem('pinhan.battery.ok', '1'); UI.closeModal(); res(); };
          b.querySelector('#bLater').onclick = () => { UI.closeModal(); res(); };
        });
      });
    },

    /* --- simülasyon --- */
    async toggleSim() {
      if (PN.Sim.active) { PN.Sim.stop(); $('dSim').textContent = '🧪 Sanal Araç'; UI.toast('Sanal araç durduruldu'); return; }
      let doc = App.doc;
      this.noResume = true; // sanal araç hazırlanırken gerçek GPS devreye girmesin
      try {
        if (!doc.trip) { await PN.Broadcaster.stop(); await this.op('startTrip', { mode: 'morning' }); doc = await B.state(App.sess); App.doc = doc; }
        await this.computeRoute(true);
      } finally { this.noResume = false; }
      const doc2 = App.doc, mode = doc2.trip.mode, school = doc2.vehicle.school;
      const stopsOrdered = (doc2.trip.order || []).map((id) => doc2.students.find((s) => s.id === id)).filter(Boolean);
      const path = this.routePath.length > 1 ? this.routePath : [school, ...stopsOrdered];
      const ok = PN.Sim.start(path, stopsOrdered, (f) => this.onFix(f), { kmh: 42, mult: 4 });
      if (ok) { $('dSim').textContent = '⏹ Simülasyonu Durdur'; UI.toast('Sanal araç yola çıktı (' + MODE_TR[mode] + ')', 'ok'); this.map.follow = true; }
    },

    /* --- rota --- */
    remaining(doc) {
      if (!doc.trip) return [];
      return C.routeStudents(doc, doc.trip.mode).filter((s) => (doc.trip.mode === 'morning' ? ['waiting', 'arrived'].includes(s.stopState) : s.stopState === 'picked'));
    },
    /** Rota sırası tercihi: 'saved' = önceki seferin (gün) sırası, 'nearest' = araca en yakın öğrenciden başla.
        Tercih yoksa: kayıtlı sıra varsa o, yoksa en yakından. */
    routeMode(doc) {
      const pref = localStorage.getItem('pinhan.routemode'), mode = doc.trip ? doc.trip.mode : 'morning';
      const has = !!((doc.savedOrder || {})[mode] || { ids: [] }).ids.length;
      return has && pref !== 'nearest' ? 'saved' : 'nearest';
    },
    /** Duraklar için sıralama: {ordered:[stop], why:'saved'|'nearest'} — rota servisinden bağımsız (ağ yok → yine çalışır). */
    async orderStops(doc, origin, stops, dest, mode) {
      const byId = new Map(stops.map((s) => [s.id, s])), saved = ((doc.savedOrder || {})[mode] || { ids: [] }).ids;
      if (this.routeMode(doc) === 'saved') {
        const first = saved.filter((id) => byId.has(id)).map((id) => byId.get(id)), rest = stops.filter((s) => !saved.includes(s.id)); // yeni öğrenciler sona, en yakın komşu sırasıyla
        return { ordered: first.concat(U.nearestOrder(first.length ? first[first.length - 1] : origin, rest)), why: 'saved' };
      }
      const near = U.nearestOrder(origin, stops)[0], rest = stops.filter((s) => s.id !== near.id); // araca en yakın öğrenciyle başla, kalanı en kısa tura göre
      let tail = [];
      if (rest.length) { try { tail = (await PN.Maps.route(near, rest, dest)).order.map((id) => byId.get(id)); } catch (e) { tail = U.nearestOrder(near, rest); } }
      return { ordered: [near, ...tail], why: 'nearest' };
    },
    async computeRoute(force) {
      const doc = App.doc; if (!doc || !doc.trip || this.routing) return;
      const rem = this.remaining(doc), mode = doc.trip.mode, school = doc.vehicle.school;
      const key = mode + ':' + this.routeMode(doc) + ':' + rem.map((s) => s.id).sort().join(',');
      if (!force && key === this.routeKey) return;
      this.routing = true; this.routeKey = key;
      try {
        const origin = doc.live ? { lat: doc.live.lat, lng: doc.live.lng } : { lat: school.lat, lng: school.lng };
        const stops = rem.map((s) => ({ id: s.id, lat: s.lat, lng: s.lng })), dest = mode === 'morning' ? { lat: school.lat, lng: school.lng } : null;
        let order, path;
        if (!stops.length) { order = []; path = mode === 'morning' ? [origin, school] : []; }
        else {
          // rota servisini beklemeden önce düz çizgili ilk rotayı hemen göster (başlatınca harita boş kalmasın)
          const quick = U.nearestOrder(origin, stops), q0 = [origin, ...quick].concat(dest ? [school] : []);
          await B.op(App.sess, 'setRoute', { routePolyline: U.encodePath(q0), order: quick.map((s) => s.id) }); App.doc = await B.state(App.sess); this.renderNext(App.doc); this.renderMap(App.doc);
          const { ordered } = await this.orderStops(doc, origin, stops, dest, mode);
          order = ordered.map((s) => s.id);
          const straight = [origin, ...ordered].concat(dest ? [school] : []);
          // sıra hemen yazılır (rota servisi yavaş/yok olsa da ekran doğru sırayı gösterir); gerçek yol çizgisi gelince güncellenir
          await B.op(App.sess, 'setRoute', { routePolyline: U.encodePath(straight), order }); App.doc = await B.state(App.sess); this.renderNext(App.doc); this.renderMap(App.doc);
          try { path = (await PN.Maps.routeOrdered(origin, ordered, dest)).path; } // sırayla gerçek yol çizgisi
          catch (e) { path = straight; } // rota servisi yok → düz çizgi
        }
        this.routePath = path;
        await B.op(App.sess, 'setRoute', { routePolyline: U.encodePath(path), order });
        App.doc = await B.state(App.sess); this.renderMap(App.doc);
      } finally { this.routing = false; }
    },

    /** "Rota": sıra tercihi + okula kadar tüm duraklar (mesafe/süre) ve yol tarifi düğmeleri. */
    routeModal() {
      const draw = () => {
        const doc = App.doc, t = doc.trip, mode = t ? t.mode : 'morning', school = doc.vehicle.school, body = $('mBody');
        const saved = ((doc.savedOrder || {})[mode] || { ids: [], ts: 0 }), cur = this.routeMode(doc), isDriver = App.sess.role === 'driver';
        const here = doc.live || this._myPos || null; // araç konumu; yoksa sürücünün anlık konumu
        let from = here || (mode === 'morning' ? null : school);
        let list;
        if (t) list = (t.order || []).map((id) => doc.students.find((s) => s.id === id)).filter((s) => s && this.remaining(doc).some((r) => r.id === s.id));
        else { // sefer yokken önizleme: kayıtlı sıra (yoksa listedeki sıra)
          const sv = saved.ids.map((id) => doc.students.find((s) => s.id === id)).filter(Boolean);
          list = cur === 'saved' ? sv.concat(doc.students.filter((s) => !saved.ids.includes(s.id))) : doc.students.slice();
          list = list.filter((s) => C.hasLoc(s) && !C.isAbsent(s, mode));
          if (cur === 'nearest') { // araca (yoksa okula) en yakın öğrenciden başla, kalanı en yakın komşu sırasıyla
            const o = here || (mode === 'morning' ? null : school);
            if (o) { list = U.nearestOrder(o, list); from = o; }
            else if (list.length) { const f = list[0]; list = [f].concat(U.nearestOrder(f, list.slice(1))); from = null; }
          }
        }
        let prev = from, total = 0, secs = 0;
        const rows = list.map((s, i) => {
          const d = prev ? U.roadDist(prev, s) : null, e = d != null ? U.etaSec(d, 30) : null;
          if (d != null) { total += d; secs += e; } prev = s;
          return `<div class="card"><div class="top"><div style="flex:1"><div class="nm">${i + 1}. ${U.esc(s.name)} <small>${U.esc(s.cls || '')}</small></div>
            <small>${U.esc(s.address || 'Adres yok')}</small></div><div style="text-align:right"><b>${d != null ? U.fmtDist(d) : '—'}</b><br><small>${e != null ? '~' + U.fmtEta(e) : ''}</small></div></div>
            <div class="btnrow"><button class="btn sm" data-nav="${s.id}">🧭 Yol tarifi</button></div></div>`;
        }).join('');
        let sch = '';
        if (mode === 'morning') {
          const d = prev ? U.roadDist(prev, school) : null; if (d != null) { total += d; secs += U.etaSec(d, 30); }
          sch = `<div class="card"><div class="top"><div style="flex:1"><div class="nm">🏫 ${U.esc(school.name)}</div><small>Son durak: okul</small></div><div style="text-align:right"><b>${d != null ? U.fmtDist(d) : '—'}</b></div></div>
            <div class="btnrow"><button class="btn sm" data-nav="school">🧭 Okula yol tarifi</button></div></div>`;
        }
        const when = saved.ts ? new Date(saved.ts).toLocaleDateString('tr-TR') : '';
        body.innerHTML = (isDriver ? `<div class="btnrow"><button class="btn sm ${cur === 'saved' ? 'primary' : ''}" data-mode="saved" ${saved.ids.length ? '' : 'disabled'}>📋 Önceki sıra${when ? ' (' + when + ')' : ''}</button>
            <button class="btn sm ${cur === 'nearest' ? 'primary' : ''}" data-mode="nearest">📍 Araca en yakından başla</button></div>
            <small>${cur === 'saved' ? 'Önceki seferdeki ' + (mode === 'morning' ? 'alış' : 'teslim') + ' sırası kullanılıyor; yeni öğrenciler sona eklenir.' : 'Araç konumuna en yakın öğrenciden başlanır, kalan öğrenciler en kısa yola göre sıralanır.'}</small>` : '')
          + `<b>${t ? 'Sıradaki duraklar' : 'Sefer önizlemesi'} · ${list.length} öğrenci${mode === 'morning' ? ' + okul' : ''}</b>
          <small>Toplam yaklaşık ${U.fmtDist(total)} · ~${U.fmtEta(secs)} (tahmini)</small>` + (rows + sch || '<p>Gösterilecek durak yok.</p>');
      };
      UI.modal('Rota', '', (b) => {
        draw();
        if (App.sess.role === 'driver' && !App.doc.live && !this._myPos) { // araç konumu yok → sürücünün konumunu al, sıralamayı buna göre yap
          PN.Broadcaster.oneShot().then((p) => { this._myPos = p; if (document.contains(b)) draw(); }).catch(() => {});
        }
        b.onclick = async (e) => {
          const m = e.target.closest('[data-mode]'), n = e.target.closest('[data-nav]');
          if (m && !m.disabled) { localStorage.setItem('pinhan.routemode', m.dataset.mode); this.routeKey = ''; if (App.doc.trip) await this.computeRoute(true); draw(); }
          if (n) { const doc = App.doc, st = n.dataset.nav === 'school' ? doc.vehicle.school : doc.students.find((s) => s.id === n.dataset.nav); if (st) this.navigate(st); }
        };
      });
    },

    /* --- ekran --- */
    render(doc) {
      const t = doc.trip;
      $('dStatus').textContent = t ? '● ' + MODE_TR[t.mode] : 'Sefer yok';
      $('dStatus').classList.toggle('live', !!t);
      const mb = $('dMainBtn'); mb.textContent = t ? '⏹ Seferi Bitir' : '▶ Seferi Başlat'; mb.className = 'btn big ' + (t ? 'bad' : 'ok');
      if (!PN.Sim.active) $('dSim').textContent = '🧪 Sanal Araç';
      if (t) { this.computeRoute(); this.resumeBroadcast(doc); }
      if (App.sess.role === 'driver') {
        this.watchdog();
        if (B.name === 'remote' && !this._askedInfo && !localStorage.getItem('pinhan.drvinfo.' + App.sess.phone)) { this._askedInfo = true; this.driverInfoModal(true); } // ilk girişte bilgi iste
      }
      this.handleEvents(doc);
      this.renderNext(doc); this.renderMap(doc);
      if (!this.studentsOpen) return; // modal açıkken yeniden çizilmez
    },
    renderMap(doc) {
      const m = this.map, t = doc.trip, mode = t && t.mode, next = this.nextStop(doc);
      m.setSchool(doc.vehicle.school);
      m.setStops(doc.students.filter(C.hasLoc).map((s, i) => {
        const absent = C.isAbsent(s, mode || 'morning') && t;
        const done = t && (mode === 'morning' ? ['picked', 'dropped'].includes(s.stopState) : s.stopState === 'dropped');
        return { id: s.id, lat: s.lat, lng: s.lng, label: String(i + 1), title: s.name, state: absent ? 'absent' : done ? 'done' : next && next.id === s.id ? 'next' : t ? 'waiting' : 'home' };
      }));
      if (t) { const p = t.routePolyline ? U.decodePath(t.routePolyline) : []; m.setRoute(p); } else m.setRoute(null);
      if (!PN.Sim.active && !PN.Broadcaster.active) m.setVehicle(doc.live || null);
      if (!this._fitted && doc.students.length) { this._fitted = true; m.fit([doc.vehicle.school, ...doc.students.filter(C.hasLoc)]); }
    },
    nextStop(doc) {
      if (!doc.trip) return null;
      const rem = this.remaining(doc); if (!rem.length) return null;
      for (const id of doc.trip.order || []) { const s = rem.find((x) => x.id === id); if (s) return s; }
      const from = doc.live || doc.vehicle.school;
      return rem.slice().sort((a, b) => U.haversine(from, a) - U.haversine(from, b))[0];
    },
    renderNext(doc) {
      if (!doc) return;
      const el = $('dNext'), act = $('dActions'); act.innerHTML = '';
      if (!doc.trip) {
        const n = doc.students.filter((s) => !s.absentMorning || !s.absentEvening).length, ab = doc.students.filter((s) => s.absentMorning || s.absentEvening).length;
        el.className = 'next-card empty';
        el.innerHTML = `<b>Bugün: ${doc.students.length} öğrenci</b><span>${ab ? ab + ' öğrenci bugün izinli/kısmen izinli. ' : ''}Seferi başlatınca rota izinliler çıkarılarak çizilir.</span>`;
        const pend = doc.students.filter((s) => s.pendingLoc).length;
        if (pend) el.innerHTML += `<span class="tag warn">📍 ${pend} konum onayı bekliyor</span>`;
        return;
      }
      const s = this.nextStop(doc), mode = doc.trip.mode, school = doc.vehicle.school;
      if (!s) {
        el.className = 'next-card';
        const onboard = doc.students.filter((x) => x.stopState === 'picked').length;
        if (mode === 'morning') {
          el.innerHTML = `<div class="nm" style="font-size:20px;font-weight:800">🏫 Sıradaki: ${U.esc(school.name)}</div><div>Tüm duraklar tamamlandı. Serviste ${onboard} öğrenci var.</div>
            <button class="btn ok" id="nvSchool">🧭 Okula Navigasyon</button>`;
          if (onboard) { const b = document.createElement('button'); b.className = 'btn big ok'; b.textContent = `🏫 Okula Teslim Edildi (${onboard})`; b.onclick = () => this.op('dropAllAtSchool'); act.appendChild(b); }
          el.querySelector('#nvSchool').onclick = () => this.navigate(school);
        } else { el.innerHTML = '<b>✅ Tüm öğrenciler teslim edildi.</b><span>Seferi bitirebilirsiniz.</span>'; }
        return;
      }
      const from = doc.live, d = from ? U.roadDist(from, s) : null, eta = d != null ? U.etaSec(d, from.speed) : null;
      el.className = 'next-card';
      el.innerHTML = `<div class="next-top">${UI.avatar(s)}<div style="flex:1"><div class="nm">${U.esc(s.name)} <small>${U.esc(s.cls)}</small></div><div class="ad">${U.esc(s.address || 'Adres yok')}</div></div>
        <a class="btn sm" href="${U.telLink(s.parentPhone)}">📞</a></div>
        <div class="kv"><span><b>${U.fmtDist(d)}</b>kalan</span><span><b>${U.fmtEta(eta)}</b>ETA</span><span><b>${doc.trip.order.indexOf(s.id) + 1 || '•'}/${this.remaining(doc).length + (doc.students.filter((x) => x.stopState === 'dropped' || (mode === 'morning' && x.stopState === 'picked')).length)}</b>durak</span></div>
        <button class="btn primary" id="nvGo">🧭 Harita Uygulamasında Yol Tarifi</button>`;
      PN.Photo.hydrate(el);
      el.querySelector('#nvGo').onclick = () => this.navigate(s);
      const mk = (label, cls, fn) => { const b = document.createElement('button'); b.className = 'btn big ' + cls; b.textContent = label; b.onclick = fn; act.appendChild(b); };
      if (mode === 'morning') {
        if (s.stopState !== 'arrived') mk('🔔 Kapıda Bekleniyor', 'warn', () => this.op('stopAction', { id: s.id, action: 'arrived' }).then(() => UI.toast('Veliye çağrı gönderildi', 'ok')));
        mk('✅ Öğrenci Alındı', 'ok', () => this.op('stopAction', { id: s.id, action: 'picked' }));
      } else {
        if (s.stopState !== 'arrived') mk('🔔 Kapıda Bekleniyor', 'warn', () => this.op('stopAction', { id: s.id, action: 'arrived' }).then(() => UI.toast('Veliye çağrı gönderildi', 'ok')));
        mk('🏠 Eve Teslim Edildi', 'ok', () => this.op('stopAction', { id: s.id, action: 'dropped' }));
      }
    },
    navigate(p) { UI.openExternal(native() ? `geo:${p.lat},${p.lng}?q=${p.lat},${p.lng}` : `https://www.openstreetmap.org/directions?engine=fossgis_osrm_car&route=%3B${p.lat}%2C${p.lng}`); },
    handleEvents(doc) {
      const pend = (doc.requests || []).filter((q) => q.status === 'pending').length;
      $('dStudents').textContent = '👥 Öğrenciler' + (pend ? ' (' + pend + ' onay bekliyor)' : '');
      const key = 'pinhan.dseen.' + App.sess.code, seen = +localStorage.getItem(key) || (doc.events.length ? doc.events[doc.events.length - 1].id : 0);
      const fresh = doc.events.filter((e) => e.id > seen && ['absence', 'locreq', 'speed', 'childreq', 'childlog'].includes(e.type));
      fresh.forEach((e) => UI.notify(e.type === 'speed' ? '⚠️ Hız uyarısı' : e.type === 'absence' ? '🚫 Servis değişikliği' : e.type === 'childreq' ? '🧒 Yeni öğrenci kaydı' : e.type === 'childlog' ? '🧒 Kayıt kararı' : '📍 Konum isteği', e.message));
      if (doc.events.length) localStorage.setItem(key, doc.events[doc.events.length - 1].id);
      if (fresh.some((e) => e.type === 'locreq') && !this.studentsOpen) { /* kart üzerinde de görünür */ }
    },

    /* --- öğrenci yönetimi --- */
    studentsOpen: false, filter: '',
    studentsModal() {
      this.studentsOpen = true;
      const draw = () => {
        const doc = App.doc, q = this.filter.toLowerCase();
        const list = doc.students.filter((s) => !q || (s.name + s.cls + s.parentName + s.address).toLowerCase().includes(q));
        const body = $('mBody'), keep = body.querySelector('#stSearch');
        const html = `<div class="btnrow"><input id="stSearch" placeholder="Ara…" value="${U.esc(this.filter)}" style="flex:1"><button class="btn sm primary" data-a="new">＋ Yeni</button>${doc.students.length ? '<button class="btn sm bad" data-a="del-all">🗑 Tümünü Sil</button>' : ''}</div>` +
          (doc.requests || []).filter((q) => q.status === 'pending').map((q) => `<div class="card rq"><div class="top"><div style="flex:1"><div class="nm">🧒 ${U.esc(q.name)} <small>${U.esc(q.cls)} · ${U.esc(q.school || '')}</small></div>
            <small>👪 ${U.esc(q.parentName || '—')} · ${U.esc(q.parentPhone)}</small><br><small>${U.esc(q.address || 'Adres yok')}</small></div>
            <div>${typeof q.lat === 'number' ? '<span class="tag ok">📍 konumlu</span>' : '<span class="tag bad">konum yok</span>'}</div></div>
            <div class="notice show">Veli ekledi — onayınızı bekliyor.</div>
            <div class="btnrow"><button class="btn sm ok" data-a="rq-ok" data-id="${q.id}">✅ Onayla</button><button class="btn sm bad" data-a="rq-no" data-id="${q.id}">✖ Reddet</button></div></div>`).join('') +
          list.map((s) => `<div class="card"><div class="top">${UI.avatar(s)}<div style="flex:1"><div class="nm">${U.esc(s.name)} <small>${U.esc(s.cls)} · ${U.esc(s.school || doc.vehicle.school.name)}</small></div>
            <small>👪 ${U.esc(s.parentName)} · ${U.esc(s.parentPhone)}</small><br><small>${U.esc(s.address || 'Adres yok')}</small></div>
            <div>${C.hasLoc(s) ? '<span class="tag ok">📍 konumlu</span>' : '<span class="tag bad">konum yok</span>'}</div></div>
            ${s.pendingLoc ? `<div class="notice show">Veli yeni ev konumu gönderdi. <div class="btnrow" style="margin-top:6px"><button class="btn sm ok" data-a="loc-ok" data-id="${s.id}">Onayla</button><button class="btn sm bad" data-a="loc-no" data-id="${s.id}">Reddet</button></div></div>` : ''}
            <div class="btnrow"><button class="btn sm ${s.absentMorning ? 'warn' : ''}" data-a="abs-m" data-id="${s.id}">🌅 Sabah ${s.absentMorning ? 'İZİNLİ' : 'biner'}</button>
            <button class="btn sm ${s.absentEvening ? 'warn' : ''}" data-a="abs-e" data-id="${s.id}">🌇 Akşam ${s.absentEvening ? 'İZİNLİ' : 'biner'}</button></div>
            <div class="btnrow"><a class="btn sm" href="${U.telLink(s.parentPhone)}">📞 Ara</a><a class="btn sm" href="${U.waLink(s.parentPhone, 'Merhaba, servis hakkında yazıyorum.')}" target="_blank" rel="noopener">💬 WhatsApp</a>
            <button class="btn sm" data-a="edit" data-id="${s.id}">✏️ Düzenle</button><button class="btn sm bad" data-a="del" data-id="${s.id}">🗑</button></div></div>`).join('') || '<p>Kayıt yok.</p>';
        if (keep && body.dataset.view === 'students') { // yazarken odağı kaybetmemek için yalnızca listeyi güncelle
          body.querySelectorAll('.card, p').forEach((n) => n.remove()); body.insertAdjacentHTML('beforeend', html.slice(html.indexOf('</div>') + 6));
        } else { body.innerHTML = html; body.dataset.view = 'students'; }
        PN.Photo.hydrate(body);
      };
      UI.modal('Öğrenciler', '', (b) => {
        draw(); this._redraw = draw;
        b.oninput = (e) => { if (e.target.id === 'stSearch') { this.filter = e.target.value; draw(); } };
        b.onclick = async (e) => {
          const t = e.target.closest('[data-a]'); if (!t) return; const id = t.dataset.id, s = App.doc.students.find((x) => x.id === id);
          switch (t.dataset.a) {
            case 'new': return this.studentForm();
            case 'edit': return this.studentForm(s);
            case 'rq-ok': await this.op('resolveRequest', { id, approve: true }); UI.toast('Öğrenci onaylandı', 'ok'); break;
            case 'rq-no': { const why = prompt('Ret nedeni (veliye gösterilir):', 'Adres eksik/hatalı'); if (why === null) break; await this.op('resolveRequest', { id, approve: false, reason: why }); UI.toast('Kayıt reddedildi'); break; }
            case 'del-all': if (confirm('TÜM öğrenciler (' + App.doc.students.length + ') silinsin mi? Bu işlem geri alınamaz.') && confirm('Emin misiniz? Fotoğraflar ve veli kayıtları da silinir.')) { await this.op('deleteAllStudents', {}); UI.toast('Tüm öğrenciler silindi', 'ok'); } break;
            case 'del': if (confirm(s.name + ' silinsin mi?')) { await this.op('deleteStudent', { id }); } break;
            case 'abs-m': await this.op('setAbsence', { id, morning: !s.absentMorning, evening: s.absentEvening }); break;
            case 'abs-e': await this.op('setAbsence', { id, morning: s.absentMorning, evening: !s.absentEvening }); break;
            case 'loc-ok': { let addr = ''; try { addr = await PN.Maps.reverseGeocode(s.pendingLoc); } catch (er) { /* */ } await this.op('resolveLocation', { id, approve: true, address: addr }); break; }
            case 'loc-no': await this.op('resolveLocation', { id, approve: false }); break;
          }
          App.doc = await B.state(App.sess); draw(); this.render(App.doc);
        };
      });
      const orig = UI.closeModal; // kapanınca bayrağı sıfırla
      const watcher = new MutationObserver(() => { if ($('modal').classList.contains('hidden')) { this.studentsOpen = false; this._redraw = null; watcher.disconnect(); } });
      watcher.observe($('modal'), { attributes: true });
    },
    draft: null,
    studentForm(s) {
      const d = this.draft = this.draft && this.draft._keep ? this.draft : Object.assign({ name: '', cls: '', school: '', parentName: '', parentPhone: '', address: '', lat: null, lng: null }, s || {});
      d._keep = false;
      const f = (k, label, type) => `<label>${label}<input data-k="${k}" type="${type || 'text'}" value="${U.esc(d[k] == null ? '' : d[k])}"></label>`;
      UI.modal(d.id ? 'Öğrenciyi düzenle' : 'Yeni öğrenci', `
        <div class="grid2">${f('name', 'Ad Soyad')}${f('cls', 'Sınıf')}</div>${f('school', 'Okul adı')}
        <div class="grid2">${f('parentName', 'Veli adı')}${f('parentPhone', 'Veli telefonu', 'tel')}</div>
        ${f('address', 'Açık adres')}
        <div class="btnrow"><button class="btn sm primary" data-a="geo">🔎 Adresi Haritada Bul</button><button class="btn sm" data-a="pick">👆 Haritadan Seç</button></div>
        <div id="locInfo" class="notice show ${C.hasLoc(d) ? 'ok' : ''}">${C.hasLoc(d) ? `📍 Konum: ${(+d.lat).toFixed(5)}, ${(+d.lng).toFixed(5)}` : 'Konum yok. Adres yazıp haritada bulun, haritadan seçin ya da veli uygulamadan "Ev Konumumu Güncelle" göndersin.'}</div>
        <button class="btn big ok" data-a="save">💾 Kaydet</button>`, (b) => {
        b.oninput = (e) => { const k = e.target.dataset.k; if (k) d[k] = e.target.value; };
        b.onclick = async (e) => {
          const a = e.target.closest('[data-a]'); if (!a) return;
          if (a.dataset.a === 'geo') {
            try { const g = await PN.Maps.geocode(d.address); d.lat = g.lat; d.lng = g.lng; d.address = d.address || g.formatted; this.draft._keep = true; this.studentForm(); UI.toast('Adres işaretlendi', 'ok'); this.map.center(g, 16); }
            catch (er) { UI.toast(er.message, 'err'); }
          } else if (a.dataset.a === 'pick') {
            this.draft._keep = true; UI.closeModal(); UI.toast('Haritaya dokunarak ev konumunu işaretleyin', 'ok', 5000);
            this.map.follow = false;
            this.map.onTap((p) => { this.map.onTap(null); d.lat = p.lat; d.lng = p.lng; this.studentForm(); });
          } else if (a.dataset.a === 'save') {
            try { const sv = Object.assign({}, d); delete sv._keep; await this.op('upsertStudent', { student: sv }); this.draft = null; UI.closeModal(); this.studentsModal(); }
            catch (er) { /* toast gösterildi */ }
          }
        };
      });
    },

    /* --- kullanıcı tanımlama (yönetici): şoför/veli + davet kodu --- */
    usersModal() {
      const draw = () => {
        const inv = (App.doc.invites || []), ROLE = { driver: '👨‍✈️ Şoför', parent: '👪 Veli', admin: '🛡 Yönetici' };
        const reqs = (App.doc.accessRequests || []).map((q) => `<div class="card rq"><div class="top"><div style="flex:1"><div class="nm">📝 ${U.esc(q.name)}</div>
            <small>${U.esc(q.phone)} · ${U.fmtTime(q.ts)}</small></div>
            <div><select data-role="${q.id}"><option value="parent" ${q.role === 'parent' ? 'selected' : ''}>👪 Veli</option><option value="driver" ${q.role === 'driver' ? 'selected' : ''}>👨‍✈️ Şoför</option></select></div></div>
            <div class="btnrow"><button class="btn sm ok" data-ok="${q.id}">✅ Onayla</button><button class="btn sm bad" data-no="${q.id}">✖ Reddet</button></div></div>`).join('');
        const html = (reqs ? '<b>Bekleyen erişim talepleri</b>' + reqs : '') + `<small>Kişi uygulamadan "Erişim iste" ile talep eder; siz görevini (şoför/veli) seçip onaylarsınız. İsterseniz kişiyi aşağıdan kendiniz de tanımlayıp 6 haneli kodu iletebilirsiniz. Silerseniz erişim hemen kapanır.</small>
          <div class="card"><div class="grid2"><label>Görev<select id="uRole"><option value="parent">👪 Veli</option><option value="driver">👨‍✈️ Şoför</option><option value="admin">🛡 Yönetici</option></select></label>
          <label>Ad soyad<input id="uName" placeholder="Ad Soyad"></label></div>
          <label>Telefon<input id="uPhone" type="tel" inputmode="tel" placeholder="05xx xxx xx xx"></label>
          <button class="btn ok" id="uAdd">＋ Tanımla ve kod üret</button></div>` +
          (inv.length ? inv.map((i) => `<div class="card"><div class="top"><div style="flex:1"><div class="nm">${ROLE[i.role] || i.role} · ${U.esc(i.name || '—')}</div>
            <small>${U.esc(i.phone)} · ${i.lastLogin ? 'son giriş ' + U.fmtTime(i.lastLogin) : 'henüz girmedi'}</small></div>
            <div><b style="font-size:1.3em;letter-spacing:2px">${U.esc(i.code)}</b></div></div>
            <div class="btnrow"><button class="btn sm bad" data-id="${i.id}">🗑 Sil</button></div></div>`).join('') : '<small>Henüz tanımlı kullanıcı yok.</small>');
        const body = $('mBody'); $('mTitle').textContent = 'Kullanıcılar'; body.innerHTML = html;
        body.querySelector('#uAdd').onclick = async () => {
          try { await this.op('addInvite', { role: body.querySelector('#uRole').value, name: body.querySelector('#uName').value, phone: body.querySelector('#uPhone').value }); UI.toast('Tanımlandı — kodu kişiye iletin', 'ok'); await refresh(); } catch (e) { /* this.op uyardı */ }
        };
        body.querySelectorAll('button[data-ok]').forEach((bt) => bt.onclick = async () => {
          try { await this.op('approveAccess', { id: bt.dataset.ok, role: body.querySelector('select[data-role="' + bt.dataset.ok + '"]').value }); UI.toast('Onaylandı — kişi uygulamaya girebilir', 'ok'); await refresh(); } catch (e) { /* this.op uyardı */ }
        });
        body.querySelectorAll('button[data-no]').forEach((bt) => bt.onclick = async () => {
          const reason = prompt('Red sebebi (isteğe bağlı):', '');
          if (reason === null) return;
          try { await this.op('rejectAccess', { id: bt.dataset.no, reason }); await refresh(); } catch (e) { /* this.op uyardı */ }
        });
        body.querySelectorAll('button[data-id]').forEach((bt) => bt.onclick = async () => {
          if (!confirm('Bu kullanıcının erişimi kapatılsın mı?')) return;
          try { await this.op('removeInvite', { id: bt.dataset.id }); await refresh(); } catch (e) { /* this.op uyardı */ }
        });
      };
      const refresh = async () => { App.doc = await B.state(App.sess); draw(); };
      UI.modal('Kullanıcılar', '', draw);
    },

    /** Şoför adı, telefonu ve plaka: tüm veliler görür. first=true → ilk girişte otomatik açılır. */
    driverInfoModal(first) {
      const v = App.doc.vehicle;
      UI.modal('Şoför bilgilerim', `<small>${first ? 'Hoş geldiniz! ' : ''}Adınız, telefonunuz ve plaka <b>tüm velilere</b> görünür; veliler sizi buradan arar.</small>
        <label>Ad soyad<input id="diName" value="${U.esc(v.driverName || '')}" placeholder="Ad Soyad"></label>
        <label>Telefon<input id="diPhone" type="tel" inputmode="tel" value="${U.esc(v.driverPhone || '')}" placeholder="05xx xxx xx xx"></label>
        <label>Araç plakası<input id="diPlate" value="${U.esc(v.plate || '')}" placeholder="34 ABC 123" autocapitalize="characters"></label>
        <button class="btn ok big" id="diSave">💾 Kaydet</button>`, (b) => {
        b.querySelector('#diSave').onclick = async () => {
          try {
            await this.op('setDriverInfo', { name: b.querySelector('#diName').value, phone: b.querySelector('#diPhone').value, plate: b.querySelector('#diPlate').value });
            localStorage.setItem('pinhan.drvinfo.' + App.sess.phone, '1'); UI.closeModal(); UI.toast('Bilgileriniz kaydedildi; veliler görebilir', 'ok');
          } catch (e) { /* this.op uyardı */ }
        };
      });
    },
    /* --- ayarlar / yedek --- */
    settingsModal() {
      const doc = App.doc, v = doc.vehicle, opt = (arr, cur, fmt) => arr.map((x) => `<option value="${x}" ${x === cur ? 'selected' : ''}>${fmt(x)}</option>`).join('');
      UI.modal('Ayarlar', `
        <div class="card"><b>🚌 ${U.esc(v.plate)} · Kod: ${U.esc(v.code)}</b><small>Şoför: ${U.esc(v.driverName)}</small></div>
        <div class="grid2"><label>Yaklaşma alarmı<select id="sGeo">${opt(PN.CONFIG.GEOFENCE_OPTIONS, v.geofenceM, (x) => (x >= 1000 ? x / 1000 + ' km' : x + ' m'))}</select></label>
        <label>Hız limiti<select id="sSpd">${opt(PN.CONFIG.SPEED_OPTIONS, v.speedLimit, (x) => x + ' km/s')}</select></label></div>
        <label>Okul adı<input id="sSchool" value="${U.esc(v.school.name)}"></label>
        <div class="btnrow"><button class="btn sm" id="sSchoolGeo">🔎 Adresten bul</button><button class="btn sm" id="sSchoolPick">👆 Haritadan seç</button></div>
        <button class="btn ok" id="sSave">💾 Ayarları Kaydet</button>
        <b>Yedekleme / Toplu yükleme</b>
        <div class="btnrow"><button class="btn sm" id="xJson">⬇ JSON</button><button class="btn sm" id="xCsv">⬇ CSV</button><label class="btn sm" style="display:flex;align-items:center;justify-content:center;color:var(--ink)">⬆ İçe aktar<input id="xImp" type="file" accept=".json,.csv" hidden></label></div>
        <label><input type="checkbox" id="xRep" style="width:auto"> İçe aktarırken mevcut listeyi sil (yeni dönem)</label>
        ${themeField()}
        ${App.sess.role === 'driver' ? '<label><input type="checkbox" id="sAlarm" style="width:auto"> 🔔 Konum/internet kesilince sesli uyarı ver</label>' : ''}
        <b>Hız aşımı günlüğü</b><div id="spdLog"></div>
        ${native() && App.sess.role === 'driver' ? '<button class="btn" id="sBat">🔋 Pil optimizasyonu muafiyeti</button>' : ''}
        <button class="btn" id="sDrv">👤 Şoför bilgileri (velilere görünür)</button>
        ${App.sess.role === 'admin' && B.name === 'remote' ? '<button class="btn" id="sUsers">👥 Kullanıcılar ve erişim talepleri' + ((doc.accessRequests || []).length ? ' (' + doc.accessRequests.length + ' bekliyor)' : '') + '</button>' : ''}
        ${B.name === 'local' ? '<button class="btn" id="sReset">♻ Demo verisini sıfırla</button>' : ''}
        <button class="btn bad" id="sOut">Çıkış Yap</button>`, (b) => {
        const speed = doc.events.filter((e) => e.type === 'speed').slice(-8).reverse();
        b.querySelector('#spdLog').innerHTML = speed.length ? speed.map((e) => `<div class="evt"><time>${U.fmtTime(e.ts)}</time><span>${U.esc(e.message)}</span></div>`).join('') : '<small>Kayıt yok.</small>';
        let school = Object.assign({}, v.school);
        b.querySelector('#sSchoolGeo').onclick = async () => { try { const g = await PN.Maps.geocode(b.querySelector('#sSchool').value); school.lat = g.lat; school.lng = g.lng; UI.toast('Okul konumu güncellendi (kaydetmeyi unutmayın)', 'ok'); } catch (e) { UI.toast(e.message, 'err'); } };
        b.querySelector('#sSchoolPick').onclick = () => { UI.closeModal(); UI.toast('Okulun konumuna dokunun', 'ok'); this.map.onTap((p) => { this.map.onTap(null); this.op('setSettings', { school: { name: v.school.name, lat: p.lat, lng: p.lng } }).then(() => UI.toast('Okul konumu kaydedildi', 'ok')); }); };
        b.querySelector('#sSave').onclick = async () => {
          await this.op('setSettings', { geofenceM: b.querySelector('#sGeo').value, speedLimit: b.querySelector('#sSpd').value, school: { name: b.querySelector('#sSchool').value, lat: school.lat, lng: school.lng } });
          UI.closeModal(); UI.toast('Ayarlar kaydedildi', 'ok');
        };
        b.querySelector('#xJson').onclick = () => UI.download('ogrenciler.json', JSON.stringify(doc.students.map(({ id, stopState, notified, pendingLoc, photo, photoVer, hasPhoto, ...r }) => r), null, 2), 'application/json');
        b.querySelector('#xCsv').onclick = () => {
          const cols = ['name', 'cls', 'school', 'parentName', 'parentPhone', 'address', 'lat', 'lng'];
          UI.download('ogrenciler.csv', '﻿' + [cols.join(',')].concat(doc.students.map((s) => cols.map((c) => U.csvEscape(s[c])).join(','))).join('\n'), 'text/csv');
        };
        b.querySelector('#xImp').onchange = async (e) => {
          const f = e.target.files[0]; if (!f) return; const txt = await f.text(); let list;
          try {
            if (/\.json$/i.test(f.name)) list = JSON.parse(txt);
            else { const rows = U.parseCsv(txt.replace(/^﻿/, '')), h = rows[0].map((x) => x.trim()); list = rows.slice(1).map((r) => Object.fromEntries(h.map((k, i) => [k, r[i]]))); }
            list = list.map((s) => Object.assign({}, s, { lat: s.lat === '' || s.lat == null ? null : +s.lat, lng: s.lng === '' || s.lng == null ? null : +s.lng }));
            await this.op('importStudents', { students: list, replace: b.querySelector('#xRep').checked });
            UI.toast(list.length + ' öğrenci içe aktarıldı', 'ok'); UI.closeModal();
          } catch (er) { UI.toast('Dosya okunamadı: ' + er.message, 'err'); }
        };
        bindTheme(b);
        const al = b.querySelector('#sAlarm'); if (al) { al.checked = localStorage.getItem('pinhan.alarm.off') !== '1'; al.onchange = () => { if (al.checked) { localStorage.removeItem('pinhan.alarm.off'); UI.alarm('Sesli uyarı açık.'); } else localStorage.setItem('pinhan.alarm.off', '1'); }; }
        const bat = b.querySelector('#sBat'); if (bat) bat.onclick = () => { localStorage.removeItem('pinhan.battery.ok'); UI.closeModal(); this.batteryPrompt(); };
        b.querySelector('#sDrv').onclick = () => this.driverInfoModal(false);
        const us = b.querySelector('#sUsers'); if (us) us.onclick = () => this.usersModal();
        const rs = b.querySelector('#sReset'); if (rs) rs.onclick = () => { if (confirm('Tüm demo verisi sıfırlansın mı?')) { PN.LocalBackend.reset(); logout(); } };
        b.querySelector('#sOut').onclick = logout;
      });
    },
  };

  /* =========================================================
     YÖNETİCİ — şoför ekranının izleme/yönetim sürümü: GPS yayını ve sefer kontrolü yok
     ========================================================= */
  const Admin = Object.assign(Object.create(Driver), {
    setup() { document.body.classList.add('role-admin'); Driver.setup.call(this); },
    teardown() { document.body.classList.remove('role-admin'); if (this.map) this.map.setVehicle(null); },
    render(doc) {
      const t = doc.trip, live = doc.live;
      $('dStatus').textContent = t ? '● ' + MODE_TR[t.mode] : 'Sefer yok'; $('dStatus').classList.toggle('live', !!t);
      $('dSpeed').textContent = live ? Math.round(live.speed) + ' km/s' : '—';
      $('dSpeed').style.background = live && live.speed > doc.vehicle.speedLimit ? '#d92d20' : '';
      this.handleEvents(doc); this.renderAdminCard(doc); this.renderMap(doc);
    },
    renderAdminCard(doc) {
      const el = $('dNext'), act = $('dActions'), t = doc.trip, v = doc.vehicle;
      const pend = doc.students.filter((s) => s.pendingLoc).length, ab = doc.students.filter((s) => s.absentMorning || s.absentEvening).length;
      let html = `<b>🚌 ${U.esc(v.plate)} · ${U.esc(v.driverName)}</b>`;
      if (!t) html += `<span>Sefer yok. ${doc.students.length} öğrenci kayıtlı${ab ? ', ' + ab + ' izinli/kısmen izinli' : ''}.</span>`;
      else {
        const s = this.nextStop(doc), done = doc.students.filter((x) => x.stopState === 'dropped' || (t.mode === 'morning' && x.stopState === 'picked')).length;
        const d = s && doc.live ? U.roadDist(doc.live, s) : null;
        html += `<span>${MODE_TR[t.mode]} · başlangıç ${U.fmtTime(t.startedAt)} · ${done}/${doc.students.length} tamamlandı</span>` +
          (s ? `<span>Sıradaki: <b>${U.esc(s.name)}</b>${d != null ? ' · ' + U.fmtDist(d) + ' · ~' + U.fmtEta(U.etaSec(d, doc.live.speed)) : ''}</span>` : '<span>Tüm duraklar tamamlandı.</span>');
        if (!doc.live) html += '<span class="tag warn">Konum bekleniyor</span>';
      }
      if ((doc.accessRequests || []).length) html += `<span class="tag warn">📝 ${doc.accessRequests.length} erişim talebi bekliyor (Ayarlar → Kullanıcılar)</span>`;
      if (pend) html += `<span class="tag warn">📍 ${pend} konum onayı bekliyor (Öğrenciler)</span>`;
      el.className = 'next-card' + (t ? '' : ' empty'); el.innerHTML = html;
      act.innerHTML = ''; const b = document.createElement('button'); b.className = 'btn'; b.textContent = '📋 Olaylar ve Günlük';
      b.onclick = () => this.logModal(doc); act.appendChild(b);
    },
    logModal() {
      const ev = App.doc.events.filter((e) => e.type !== 'track').slice().reverse().slice(0, 60);
      UI.modal('Olaylar ve Günlük', ev.length ? ev.map((e) => `<div class="evt"><time>${U.fmtTime(e.ts)}</time><span>${U.esc(e.message)}</span></div>`).join('') : '<p>Henüz olay yok.</p>');
    },
  });

  /* =========================================================
     VELİ
     ========================================================= */
  const Parent = {
    map: null, kid: null, bound: false, lastTs: 0,
    setup() {
      if (!this.map) this.map = new PN.MapView($('pMap'));
      this.map.setNight(isNight()); this.kid = null; this.map.resize();
      if (!this.bound) { this.bind(); this.bound = true; }
    },
    teardown() { this.kid = null; this.map && this.map.setVehicle(null); },
    bind() {
      $('pRecenter').onclick = () => this.map.recenterOnVehicle();
      bindMe($('pMe'), this.map);
      $('pMenu').onclick = () => UI.modal('Menü', `<div class="card"><b>👪 ${U.esc(App.sess.phone)}</b><small>Servis: ${U.esc(App.sess.code)}</small></div>${themeField()}<button class="btn bad" id="pOut">Çıkış Yap</button>`, (b) => { bindTheme(b); b.querySelector('#pOut').onclick = logout; });
      $('pCall').onclick = () => { window.location.href = U.telLink(App.doc.vehicle.driverPhone); };
      $('pAbsent').onclick = () => this.absentModal();
      $('pMyLoc').onclick = () => this.homeModal();
      $('pLog').onclick = () => this.logModal();
      $('pPhoto').onclick = () => this.photoModal();
      $('pAdd').onclick = () => this.childModal();
    },
    kids(doc) { return doc.students; },
    render(doc) {
      const kids = this.kids(doc);
      $('pSheet').classList.toggle('empty', !kids.length);
      this.renderRequests(doc); this.renderDriver(doc);
      $('pEmpty').hidden = !!kids.length || !!(doc.requests || []).length;
      if (!kids.length) { this.map.setVehicle(null); this.map.setStops([]); this.map.setSchool(doc.vehicle.school); if (!this._fitE) { this._fitE = true; this.map.fit([doc.vehicle.school]); } return; }
      if (!this.kid || !kids.find((k) => k.id === this.kid)) this.kid = kids[0].id;
      const kid = kids.find((k) => k.id === this.kid), t = doc.trip, live = doc.live;
      // çocuk seçici
      $('pKids').innerHTML = kids.length > 1 ? kids.map((k) => `<button class="chip ${k.id === this.kid ? 'on' : ''}" data-id="${k.id}">${U.esc(k.name.split(' ')[0])}</button>`).join('') : '';
      $('pKids').onclick = (e) => { const c = e.target.closest('[data-id]'); if (c) { this.kid = c.dataset.id; this.render(App.doc); this.map.fit([doc.vehicle.school, kids.find((k) => k.id === this.kid)]); } };
      $('pKidPhoto').dataset.pid = kid.id; $('pKidName').textContent = kid.name; $('pKidInfo').textContent = kid.cls + (kid.address ? ' · ' + kid.address : '');
      PN.Photo.hydrate($('pSheet'));
      $('pStatus').textContent = t ? '● ' + MODE_TR[t.mode] : 'Şu an sefer yok';
      $('pStatus').classList.toggle('live', !!t);
      // harita
      const mode = t ? t.mode : 'morning', absent = C.isAbsent(kid, mode);
      this.map.setSchool(doc.vehicle.school);
      this.map.setStops(C.hasLoc(kid) ? [{ id: kid.id, lat: kid.lat, lng: kid.lng, label: '🏠', title: kid.name, state: 'home' }] : []);
      this.map.setRoute(t && t.routePolyline ? U.decodePath(t.routePolyline) : null);
      if (live && t) { if (live.ts !== this.lastTs) { this.lastTs = live.ts; this.map.setVehicle(live); } } else { this.map.setVehicle(null); this.lastTs = 0; }
      if (!this._fit) { this._fit = true; this.map.fit([doc.vehicle.school, C.hasLoc(kid) ? kid : null, live && t ? live : null]); }
      // istatistik
      let dist = null, eta = null, msg = '', cls = '';
      if (t && live && C.hasLoc(kid) && !absent) {
        const done = mode === 'morning' ? ['picked', 'dropped'].includes(kid.stopState) : kid.stopState === 'dropped';
        if (done) msg = mode === 'morning' ? '✅ Çocuğunuz servise bindi.' : '🏠 Çocuğunuz eve teslim edildi.';
        else { dist = U.roadDist(live, kid); eta = U.etaSec(dist, live.speed); }
        if (kid.stopState === 'arrived') msg = '🔔 Servis kapınızda bekliyor!';
      }
      if (absent && t) msg = '🚫 Bu sefer için "binmeyecek" olarak işaretlendi.'; cls = absent ? '' : 'ok';
      if (kid.pendingLoc) msg += (msg ? ' ' : '') + '📍 Yeni konumunuz şoför onayında.';
      $('pSpeed').textContent = live && t ? Math.round(live.speed) + ' km/s' : '—';
      $('pDist').textContent = U.fmtDist(dist); $('pEta').textContent = U.fmtEta(eta);
      const n = $('pMsg'); n.textContent = msg; n.className = 'notice' + (msg ? ' show ' + cls : '');
      this.renderStat({ t, live, kid, absent, mode, dist, eta, geo: doc.vehicle.geofenceM || 300 });
      const abs = kid.absentMorning || kid.absentEvening;
      $('pAbsent').textContent = abs ? '↩ İzni Düzenle' : '🚫 Bugün Binmeyecek';
      this.handleEvents(doc);
    },
    /** Tek bakışta durum kartı: renk + simge + yazı (renk körlüğü için yalnız renge güvenmez). */
    renderStat({ t, live, kid, absent, mode, dist, eta, geo }) {
      const done = t && ['picked', 'dropped'].includes(kid.stopState) && (mode === 'morning' || kid.stopState === 'dropped');
      const mins = eta != null ? U.fmtEta(eta) : '';
      let cls = 'idle', ic = '⚪', ti = 'Şu an sefer yok', su = 'Sefer başlayınca burada görünecek.';
      if (t && absent) { cls = 'idle'; ic = '🚫'; ti = 'Bu sefer binmeyecek'; su = 'Şoföre bildirildi; rotadan çıkarıldı.'; }
      else if (t && done) { cls = 'ok'; ic = '✅'; ti = mode === 'morning' ? 'Çocuğunuz servise bindi' : 'Çocuğunuz eve teslim edildi'; su = ''; }
      else if (t && kid.stopState === 'arrived') { cls = 'near'; ic = '🔔'; ti = 'Servis kapınızda'; su = 'Şoför sizi bekliyor.'; }
      else if (t && !live) { cls = 'warn'; ic = '⏳'; ti = 'Servis yola çıktı'; su = 'Konum bekleniyor…'; }
      else if (t && Date.now() - live.ts > 60000) { cls = 'warn'; ic = '⚠️'; ti = 'Konum güncellenmiyor'; su = 'Şoförün sinyali geçici kesilmiş olabilir.'; }
      else if (t && dist != null && dist <= geo) { cls = 'near'; ic = '🟡'; ti = 'Servis yaklaşıyor' + (mins ? ' · ' + mins : ''); su = U.fmtDist(dist) + ' kaldı'; }
      else if (t && dist != null) { cls = 'go'; ic = '🟢'; ti = 'Servis yolda' + (mins ? ' · ' + mins : ''); su = U.fmtDist(dist) + ' kaldı'; }
      else if (t) { cls = 'go'; ic = '🟢'; ti = 'Servis yolda'; su = 'Konumunuz eklenince varış süresi görünür.'; }
      const el = $('pStat'); el.className = 'statcard ' + cls; el.querySelector('.si').textContent = ic;
      el.querySelector('b').textContent = ti; el.querySelector('small').textContent = su;
      if (cls === 'near' && this._lastCls !== 'near' && navigator.vibrate) { try { navigator.vibrate([150, 80, 150]); } catch (e) { /* */ } } // yaklaşınca hafif titreşim
      this._lastCls = cls;
    },
    /** Velinin bekleyen/reddedilen kayıtları ve "çocuk ekle" düğmesi (sheet üstünde ayrı blok). */
    /** Şoför bilgisi: tüm velilere (çocuğu onaylanmamış olanlara da) açık. */
    renderDriver(doc) {
      const v = doc.vehicle, el = $('pDriver'); el.hidden = !(v.driverName || v.driverPhone);
      el.innerHTML = `<div class="top"><div style="flex:1"><div class="nm">🚌 ${U.esc(v.plate || '')}</div><small>Şoför: <b>${U.esc(v.driverName || '—')}</b>${v.driverPhone ? ' · ' + U.esc(v.driverPhone) : ''}</small></div>
        ${v.driverPhone ? `<a class="btn sm call" href="${U.telLink(v.driverPhone)}">📞 Ara</a>` : ''}</div>`;
    },
    renderRequests(doc) {
      const el = $('pReq'), rq = doc.requests || [];
      el.innerHTML = rq.map((q) => `<div class="card"><div class="top"><div style="flex:1"><div class="nm">🧒 ${U.esc(q.name)} <small>${U.esc(q.cls)}</small></div><small>${U.esc(q.address || '')}</small></div>
        <span class="tag ${q.status === 'rejected' ? 'bad' : 'ok'}">${q.status === 'rejected' ? 'Reddedildi' : '⏳ Onay bekliyor'}</span></div>
        ${q.status === 'rejected' ? `<div class="notice show">Ret nedeni: ${U.esc(q.reason || '—')}</div>` : ''}
        <div class="btnrow">${q.status === 'rejected' ? `<button class="btn sm primary" data-a="rq-edit" data-id="${q.id}">✏️ Düzelt ve Gönder</button>` : ''}<button class="btn sm bad" data-a="rq-del" data-id="${q.id}">🗑 İptal</button></div></div>`).join('');
      el.onclick = (e) => {
        const b = e.target.closest('[data-a]'); if (!b) return; const q = rq.find((x) => x.id === b.dataset.id); if (!q) return;
        if (b.dataset.a === 'rq-edit') this.childModal(q);
        else if (confirm('Bu kayıt iptal edilsin mi?')) B.op(App.sess, 'cancelRequest', { id: q.id }).catch((er) => UI.toast(er.message, 'err'));
      };
      $('pAdd').style.display = '';
    },
    /** Çocuk bilgisi + ev adresi; şoför/yönetici onayına gönderilir. q verilirse reddedilen kaydı düzeltir. */
    childModal(q) {
      q = q || {};
      UI.modal(q.id ? 'Kaydı Düzelt' : 'Çocuğumu Ekle', `
        <p class="notice show">Bilgileri girin; <b>şoför/yönetici onaylayınca</b> çocuğunuz servise eklenir ve canlı takip açılır.</p>
        <label>Çocuğun adı soyadı<input id="cName" value="${U.esc(q.name || '')}"></label>
        <label>Sınıfı<input id="cCls" placeholder="örn. 2-A" value="${U.esc(q.cls || '')}"></label>
        <label>Adınız soyadınız (veli)<input id="cPar" value="${U.esc(q.parentName || '')}"></label>
        <label>Ev adresi<textarea id="cAddr" rows="3" placeholder="Mahalle, sokak, no, ilçe">${U.esc(q.address || '')}</textarea></label>
        <button class="btn big primary" id="cSend">📍 Adresi Bul ve Onaya Gönder</button>
        <button class="btn big" id="cGps">🎯 Şu Anki Konumum Ev Adresi — Onaya Gönder</button>`, (b) => {
        const v = (id) => b.querySelector('#' + id).value.trim();
        const send = async (loc) => {
          try {
            if (!v('cName')) throw new Error('Çocuğun adını girin');
            const body = { id: q.id, name: v('cName'), cls: v('cCls'), parentName: v('cPar'), address: v('cAddr') };
            Object.assign(body, await loc(body.address));
            await B.op(App.sess, 'addChildRequest', body); UI.toast('Onaya gönderildi', 'ok'); UI.closeModal();
          } catch (e) { UI.toast(e.message, 'err'); }
        };
        b.querySelector('#cSend').onclick = () => send(async (addr) => {
          if (!addr) throw new Error('Ev adresini yazın');
          UI.toast('Adres aranıyor…');
          try { const g = await PN.Maps.geocode(addr); return { lat: g.lat, lng: g.lng }; } catch (e) { return {}; } // bulunamazsa konumsuz gönderilir; şoför/yönetici düzeltir
        });
        b.querySelector('#cGps').onclick = () => send(async (addr) => {
          UI.toast('Konum alınıyor…'); const p = await PN.Broadcaster.oneShot();
          let a = addr; if (!a) { try { a = await PN.Maps.reverseGeocode(p); } catch (er) { /* */ } }
          return { lat: p.lat, lng: p.lng, address: a || 'Konumdan eklendi' };
        });
      });
    },
    handleEvents(doc) {
      const key = 'pinhan.pseen.' + App.sess.phone + '.' + App.sess.code, evs = doc.events;
      const stored = localStorage.getItem(key), seen = stored != null ? +stored : (evs.length ? evs[evs.length - 1].id : 0);
      const titles = { approach: '🚌 Servis yaklaşıyor', arrived: '🔔 Servis kapıda', picked: '✅ Servise bindi', dropped: '🏠 Teslim edildi', trip: '🚌 Sefer', childok: '✅ Kaydınız onaylandı' };
      evs.filter((e) => e.id > seen && titles[e.type]).forEach((e) => UI.notify(titles[e.type], e.message));
      if (evs.length) localStorage.setItem(key, evs[evs.length - 1].id);
    },
    absentModal() {
      const k = App.doc.students.find((x) => x.id === this.kid);
      const cur = k.absentMorning && k.absentEvening ? 'all' : k.absentMorning ? 'm' : k.absentEvening ? 'e' : 'none';
      UI.modal(U.esc(k.name) + ' — Servis bildirimi', `<p>Şoförün ekranına anında düşer ve rotadan çıkarılır.</p>
        <div class="seg" id="seg">${[['m', '🌅 Sabah'], ['e', '🌇 Akşam'], ['all', 'Tüm gün']].map(([v, l]) => `<button data-v="${v}" class="${cur === v ? 'on' : ''}">${l}</button>`).join('')}</div>
        <button class="btn big warn" id="aSave">Bildir</button><button class="btn" id="aClear">✔ Servisi kullanacak</button>`, (b) => {
        let val = cur === 'none' ? 'all' : cur;
        b.querySelector('#seg').onclick = (e) => { const t = e.target.closest('[data-v]'); if (!t) return; val = t.dataset.v; b.querySelectorAll('#seg button').forEach((x) => x.classList.toggle('on', x === t)); };
        const send = async (m, ev) => { try { await B.op(App.sess, 'setAbsence', { id: k.id, morning: m, evening: ev }); UI.closeModal(); UI.toast('Bildirim şoföre iletildi', 'ok'); } catch (e) { UI.toast(e.message, 'err'); } };
        b.querySelector('#aSave').onclick = () => send(val === 'm' || val === 'all', val === 'e' || val === 'all');
        b.querySelector('#aClear').onclick = () => send(false, false);
      });
    },
    photoModal() {
      const k = App.doc.students.find((x) => x.id === this.kid);
      UI.modal(U.esc(k.name) + ' — Fotoğraf', `<canvas class="avatar prot photo-prev" data-pid="${U.esc(k.id)}"></canvas>
        <p class="notice show">Fotoğraf isteğe bağlıdır. Yalnızca <b>siz ve servis şoförü</b> görebilirsiniz; kaydedilemez, dışa aktarılamaz ve ekran görüntüsü alınamaz. Üzerinde sizin numaranızla filigran görünür.</p>
        <label class="btn big primary">📷 Fotoğraf Seç / Çek<input id="phFile" type="file" accept="image/*" hidden></label>
        ${k.hasPhoto ? '<button class="btn bad" id="phDel">🗑 Fotoğrafı Kaldır</button>' : ''}`, (b) => {
        PN.Photo.hydrate(b);
        b.querySelector('#phFile').onchange = async (e) => {
          try {
            const data = await PN.Photo.prepare(e.target.files[0]);
            await B.op(App.sess, 'setPhoto', { id: k.id, photo: data });
            UI.toast('Fotoğraf kaydedildi', 'ok'); UI.closeModal();
          } catch (er) { UI.toast(er.message, 'err'); }
        };
        const del = b.querySelector('#phDel');
        if (del) del.onclick = async () => { await B.op(App.sess, 'setPhoto', { id: k.id, photo: '' }); PN.Photo.forget(); UI.toast('Fotoğraf silindi', 'ok'); UI.closeModal(); };
      });
    },
    homeModal() {
      const k = App.doc.students.find((x) => x.id === this.kid) || {};
      UI.modal('Ev Adresi / Konumu', `
        <p class="notice show">Adresi yazıp kaydedin ya da şu anki konumunuzu kullanın. Değişiklik onay beklemeden hemen uygulanır.</p>
        <label>Ev adresi<textarea id="hAddr" rows="3" placeholder="Mahalle, sokak, no, ilçe">${U.esc(k.address || '')}</textarea></label>
        <button class="btn big primary" id="hSave">📍 Adresi Bul ve Kaydet</button>
        <button class="btn big" id="hGps">🎯 Şu Anki Konumumu Ev Yap</button>`, (b) => {
        const save = async (fn) => {
          try { const r = await fn(); await B.op(App.sess, 'setHome', { id: k.id, lat: r.lat, lng: r.lng, address: r.address }); UI.toast('Ev konumu güncellendi', 'ok'); UI.closeModal(); }
          catch (e) { UI.toast(e.message, 'err'); }
        };
        b.querySelector('#hSave').onclick = () => save(async () => {
          const q = b.querySelector('#hAddr').value.trim(); need(q, 'Adres girin');
          UI.toast('Adres aranıyor…'); const g = await PN.Maps.geocode(q); return { lat: g.lat, lng: g.lng, address: q };
        });
        b.querySelector('#hGps').onclick = () => save(async () => {
          UI.toast('Konum alınıyor…'); const p = await PN.Broadcaster.oneShot();
          let addr = ''; try { addr = await PN.Maps.reverseGeocode(p); } catch (er) { /* */ }
          return { lat: p.lat, lng: p.lng, address: addr || (k.address || '') };
        });
      });
      function need(c, m) { if (!c) throw new Error(m); }
    },
    logModal() {
      const ev = App.doc.events.slice().reverse();
      UI.modal('Bildirimler', ev.length ? ev.map((e) => `<div class="evt"><time>${U.fmtTime(e.ts)}</time><span>${U.esc(e.message)}</span></div>`).join('') : '<p>Henüz bildirim yok.</p>');
    },
  };

  /* ---------- Başlangıç ---------- */
  if (PN.ROLE) {
    const T = { parent: ['👪', 'Servis Takip — Veli'], driver: ['🚌', 'Servis — Şoför'], admin: ['🧑‍💼', 'Servis — Yönetici'] }[PN.ROLE];
    document.querySelector('.logo').textContent = T[0]; $('appTitle').textContent = T[1]; document.title = T[1];
    document.querySelectorAll('.chip[data-role]').forEach((c) => { if (c.dataset.role !== PN.ROLE) c.remove(); });
  }
  document.addEventListener('DOMContentLoaded', () => {});
  if (window.Capacitor && Capacitor.Plugins && Capacitor.Plugins.App) {
    Capacitor.Plugins.App.addListener('backButton', () => { if (!$('modal').classList.contains('hidden')) UI.closeModal(); else Capacitor.Plugins.App.minimizeApp && Capacitor.Plugins.App.minimizeApp(); });
  }
  try { const s = JSON.parse(SS.getItem(SK)); if (s && s.token && (!PN.ROLE || s.role === PN.ROLE)) { B.state(s).then(() => enter(s)).catch(() => SS.removeItem(SK)); } } catch (e) { /* */ }
  PN.App = App; PN.Driver = Driver; PN.Parent = Parent;
})();
