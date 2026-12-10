/* نسخة التجربة: تشغّل الباك إند الحقيقي داخل المتصفح + لوحة تجربة */
(function () {
  'use strict';
  const SV = window.AlmasarServer;
  const { db, fs, constants, geo } = SV;
  const UP = '/data/uploads/';
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} },
  };

  // ── ساعة التجربة ──
  let offset = Number(store.get('almasar_demo_clock') || 0) || 0;
  const nowMs = () => Date.now() + offset;
  const clockISO = () => new Date(nowMs()).toISOString();
  const local = () => new Date(nowMs() + 180 * 60000); // بغداد
  const todayStr = () => local().toISOString().slice(0, 10);
  function setOffset(o) { offset = o; store.set('almasar_demo_clock', String(o)); }
  function setClockTo(hhmm) {
    const [h, m] = hhmm.split(':').map(Number);
    const target = Date.parse(`${todayStr()}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00Z`) - 180 * 60000;
    setOffset(target - Date.now());
  }

  // ── تشغيل الباك إند ──
  let app = null;
  async function boot(reset) {
    if (reset) { fs.__reset(); setOffset(0); }
    await db.init();
    if (!db.get('SELECT COUNT(*) AS c FROM users').c) {
      SV.seedData(db, SV.hashPassword, (name, content) => fs.writeFileSync(UP + name, content));
      db.saveNow();
    }
    app = SV.createApp();
  }
  let ready = boot(false);

  async function call(method, url, token, body) {
    await ready;
    const headers = { 'x-test-now': clockISO() };
    if (token) headers.authorization = 'Bearer ' + token;
    return app.handle({ method, url, headers, body: body ? JSON.parse(JSON.stringify(body)) : undefined });
  }

  // نعترض طلبات /api ونوجهها للسيرفر اللي داخل الصفحة
  const realFetch = window.fetch ? window.fetch.bind(window) : null;
  window.fetch = async function (input, init = {}) {
    const url = typeof input === 'string' ? input : input.url;
    if (!url.startsWith('/api/')) {
      if (!realFetch) throw new Error('offline');
      return realFetch(input, init);
    }
    await ready;
    let body;
    if (init.body) { try { body = JSON.parse(init.body); } catch (e) { return new Response(JSON.stringify({ error: 'بيانات غير صالحة' }), { status: 400 }); } }
    const h = {};
    const ih = init.headers || {};
    Object.keys(ih).forEach((k) => (h[k.toLowerCase()] = ih[k]));
    h['x-test-now'] = clockISO();
    const r = await app.handle({ method: (init.method || 'GET').toUpperCase(), url, headers: h, body });
    return new Response(JSON.stringify(r.body === undefined ? null : r.body), { status: r.status, headers: { 'content-type': 'application/json' } });
  };

  // ── الصور ──
  const imgCache = new Map();
  function img(u) {
    const m = /\/api\/files\/(id|face|car)\/(\d+)/.exec(u);
    if (!m || !app) return '';
    const d = db.get('SELECT * FROM drivers WHERE user_id=?', [Number(m[2])]);
    const file = d && d[m[1] + '_photo'];
    if (!file) return '';
    const key = file + ':' + ((fs.__files.get(UP + file) || '').length);
    if (imgCache.has(key)) return imgCache.get(key);
    const data = fs.__files.get(UP + file);
    if (!data) return '';
    let url;
    if (typeof data === 'string') url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(data);
    else {
      let bin = ''; for (let i = 0; i < data.length; i += 0x8000) bin += String.fromCharCode.apply(null, data.subarray(i, i + 0x8000));
      const ext = file.split('.').pop();
      url = `data:image/${ext === 'svg' ? 'svg+xml' : ext};base64,` + btoa(bin);
    }
    imgCache.set(key, url);
    return url;
  }

  // ── موقع تجريبي (المتصفح هنا ما يسمح بالـ GPS) ──
  function pos(user) {
    const jitter = () => (Math.random() - 0.5) * 0.0008;
    if (user && user.home_lat != null) return { lat: user.home_lat + jitter(), lng: user.home_lng + jitter() };
    if (user && user.role === 'driver') {
      const l = db.get('SELECT start_lat, start_lng FROM lines WHERE driver_id=? AND active=1 ORDER BY id LIMIT 1', [user.id]);
      if (l) return { lat: l.start_lat - 0.006, lng: l.start_lng - 0.01 };
    }
    return { lat: 33.2550 + jitter(), lng: 44.4010 + jitter() };
  }

  // ── خريطة بدون إنترنت: دجلة + المناطق + الجامعات ──
  const TIGRIS = [[33.43, 44.32], [33.405, 44.35], [33.385, 44.362], [33.368, 44.372], [33.352, 44.386], [33.336, 44.397], [33.322, 44.404], [33.307, 44.401], [33.292, 44.393], [33.279, 44.385], [33.268, 44.382], [33.262, 44.392], [33.266, 44.410], [33.278, 44.425], [33.288, 44.438], [33.287, 44.455], [33.272, 44.468], [33.25, 44.478], [33.22, 44.49], [33.19, 44.50]];
  function basemap(m, L) {
    m.getContainer().classList.add('demo-map');
    L.polyline(TIGRIS, { color: '#b9d3e6', weight: 18, opacity: 1, interactive: false, lineCap: 'round' }).addTo(m);
    L.polyline(TIGRIS, { color: '#9cc2dd', weight: 4, opacity: 1, interactive: false }).addTo(m);
    constants.AREAS.forEach((a) => L.marker([a.lat, a.lng], { interactive: false, keyboard: false, icon: L.divIcon({ className: 'bm-label', html: `<span>${a.name}</span>`, iconSize: [90, 18], iconAnchor: [45, 9] }) }).addTo(m));
    constants.UNIVERSITIES.forEach((u) => L.marker([u.lat, u.lng], { interactive: false, keyboard: false, icon: L.divIcon({ className: 'bm-label uni', html: `<span>${u.name}</span>`, iconSize: [130, 18], iconAnchor: [65, -10] }) }).addTo(m));
    m.attributionControl.addAttribution('خريطة مبسطة للتجربة');
  }

  // ── السواقة التلقائية ──
  let autoDrive = store.get('almasar_demo_auto') !== '0';
  function setAuto(v) { autoDrive = v; store.set('almasar_demo_auto', v ? '1' : '0'); }
  function driverToken(driverId) {
    let s = db.get('SELECT token FROM sessions WHERE user_id=? AND token LIKE ?', [driverId, 'demo-%']);
    if (!s) { const token = 'demo-' + driverId + '-' + Math.random().toString(36).slice(2); db.run('INSERT INTO sessions (token,user_id) VALUES (?,?)', [token, driverId]); return token; }
    return s.token;
  }
  let ticking = false;
  async function tick() {
    if (!autoDrive || ticking || !app) return;
    ticking = true;
    try {
      const trips = db.all("SELECT t.*, l.driver_id FROM trips t JOIN lines l ON l.id=t.line_id WHERE t.status='started' AND t.date=?", [todayStr()]);
      for (const t of trips) {
        const tok = driverToken(t.driver_id);
        const r = await call('GET', `/api/trips/${t.id}/route`, tok);
        if (r.status !== 200) continue;
        const route = r.body.route;
        const cur = route.start;
        const target = route.stops[0] || route.end;
        if (!target) { await call('POST', `/api/trips/${t.id}/complete`, tok); continue; }
        const d = geo.distanceKm(cur, target);
        const step = 0.45;
        let next;
        if (d <= step) {
          next = { lat: target.lat, lng: target.lng };
          await call('POST', '/api/location', tok, next);
          if (route.stops[0]) await call('POST', `/api/trips/${t.id}/picked`, tok, { student_id: target.student_id });
          else await call('POST', `/api/trips/${t.id}/complete`, tok);
        } else {
          const k = step / d;
          next = { lat: cur.lat + (target.lat - cur.lat) * k, lng: cur.lng + (target.lng - cur.lng) * k };
          await call('POST', '/api/location', tok, next);
        }
      }
    } catch (e) { console.warn('auto-drive', e); }
    ticking = false;
  }
  setInterval(tick, 2500);
  // التسديد التلقائي يشتغل حسب ساعة التجربة
  let billing = false;
  async function bill() {
    if (!app || billing) return;
    billing = true;
    try { await app.runBilling({ headers: { 'x-test-now': clockISO() } }); } catch (e) { console.warn('billing', e); }
    billing = false;
  }
  setInterval(bill, 3000);

  async function startDemoTrip() {
    await ready;
    const drv = db.get("SELECT id FROM users WHERE phone='07801111111'");
    if (!drv) throw new Error('حساب السايق التجريبي مو موجود — رجّع البيانات من الصفر');
    const line = db.get('SELECT * FROM lines WHERE driver_id=? AND active=1 ORDER BY id LIMIT 1', [drv.id]);
    if (!line) throw new Error('السايق ما عنده خط');
    const tok = driverToken(drv.id);
    const t = db.get('SELECT * FROM trips WHERE line_id=? AND date=? AND direction=?', [line.id, todayStr(), 'go']);
    if (t && t.status === 'started') { setAuto(true); return 'الرحلة بادية أصلاً — السيارة تمشي'; }
    if (t && (t.status === 'completed' || t.status === 'cancelled')) {
      db.run("UPDATE trips SET status='scheduled', started_at=NULL, ended_at=NULL WHERE id=?", [t.id]);
      db.run("DELETE FROM attendance WHERE line_id=? AND date=? AND direction='go' AND status IN ('picked','arrived','no_show')", [line.id, todayStr()]);
    }
    const r = await call('POST', '/api/trips/start', tok, { line_id: line.id, direction: 'go', lat: line.start_lat - 0.008, lng: line.start_lng - 0.012 });
    if (r.status !== 200) throw new Error(r.body.error);
    setAuto(true);
    return 'بدت رحلة أبو محمد — السيارة تمشي لحالها هسه';
  }

  // ── لوحة التجربة ──
  const ACCOUNTS = [
    ['07711111111', 'زهراء', 'طالبة مشتركة'], ['07733333333', 'مريم', 'طالبة جديدة'], ['07722222222', 'حسين', 'طالب'], ['07755500000', 'د. علي', 'تدريسي (دكتور)'],
    ['07744444444', 'أبو زهراء', 'ولي أمر'], ['07801111111', 'أبو محمد', 'سايق'], ['07802222222', 'أم علي', 'سايقة خط بنات'],
    ['07804444444', 'كرار', 'سايق غير موثّق'], ['07700000000', 'الإدارة', 'لوحة الإدارة', 'admin123'],
  ];
  const DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
  const A = () => window.__almasarApp;
  function esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
  function clockText() { const d = local(); return `${DAYS[d.getUTCDay()]} ${d.toISOString().slice(0, 10)} · ${d.toISOString().slice(11, 16)}`; }
  function flash(msg, err) { const t = document.getElementById('toast'); t.textContent = msg; t.className = 'show' + (err ? ' err' : ''); setTimeout(() => (t.className = ''), 3000); }

  async function loginAs(phone, pw) {
    const r = await call('POST', '/api/auth/login', null, { phone, password: pw || '123456' });
    if (r.status !== 200) throw new Error(r.body.error);
    const a = A(); a.setSession(r.body.token, r.body.user); a.S.unread = 0; a.S.hist = []; a.go('');
  }
  async function refreshApp() { const a = A(); a.S.meta = null; a.render(); }

  function panelHtml() {
    const cur = A() && A().S.user;
    return `<div class="dp-sheet" role="dialog" aria-label="لوحة التجربة">
      <div class="row between"><h2>لوحة التجربة</h2><button class="btn sm ghost" data-dp="close">سكّر</button></div>
      <p class="small muted">هاي الأدوات للتجربة بس، وما تبين بالنسخة الحقيقية. كل البيانات محفوظة بمتصفحك.</p>
      <h3>بدّل الحساب ${cur ? `<span class="small muted">· هسه: ${esc(cur.name)}</span>` : ''}</h3>
      <div class="dp-grid">${ACCOUNTS.map(([p, n, d, pw]) => `<button class="dp-acc ${cur && cur.phone === p ? 'on' : ''}" data-acc="${p}" data-pw="${pw || ''}"><b>${n}</b><span>${d}</span></button>`).join('')}
        <button class="dp-acc" data-dp="new"><b>+ حساب جديد</b><span>جرّب التسجيل</span></button></div>
      <h3>الرحلة المباشرة</h3>
      <button class="btn primary block" data-dp="trip">🚐 شغّل رحلة أبو محمد هسه</button>
      <label class="check"><input type="checkbox" data-dp="auto" ${autoDrive ? 'checked' : ''}> السيارة تمشي لحالها (تمر على الطلاب وتوصل الجامعة)</label>
      <h3>الوقت <span class="small muted num">${clockText()}</span></h3>
      <div class="dp-grid three">
        <button class="btn sm" data-clock="07:00">7:00 الصبح</button><button class="btn sm" data-clock="07:55">7:55</button><button class="btn sm" data-clock="13:45">1:45 الظهر</button>
        <button class="btn sm" data-add="30">+ نص ساعة</button><button class="btn sm" data-add="1440">+ يوم</button><button class="btn sm" data-add="10080">+ أسبوع</button>
        <button class="btn sm" data-add="43200">+ شهر</button><button class="btn sm" data-dp="real">الوقت الحقيقي</button>
      </div>
      <p class="small muted">مثلاً: خلي الساعة 7:55 وادخل بحساب زهراء ودوس "الخط ما اجه" ← ينحسب تعويض وتطلع خطوط بديلة.</p>
      <details class="card tight"><summary><b>سيناريوهات تجربها</b></summary><ol class="small dp-steps">
        <li><b>التنبيهات:</b> ادخل زهراء وشغّل رحلة أبو محمد. راح يطلعلك تنبيه بصوت: "الخط طلع"، بعدين "الخط قريب منك"، "الخط وصل عندك"، و"وصلنا الجامعة". نفس التنبيهات توصل لأبو زهراء.</li>
        <li><b>الدفع بالبطاقة:</b> كل الاشتراكات تندفع بالماستر فقط. زهراء ← خطوطي: اشتراكها مدفوع ويتجدد تلقائياً. دوس "+ شهر" وشوف التجديد والإشعار. أبو زهراء يكدر يخلي بطاقته هي اللي تدفع من "أولادي".</li>
        <li><b>أصناف الخطوط والخط البديل:</b> بالرئيسية تحت "أصناف الخطوط" (شهري، أسبوعي، يومي)، وبرحلة اليوم زر "🔁 خط بديل لليوم".</li>
        <li><b>الدكاترة:</b> ادخل د. علي ← يطلعله خط التدريسيين، والطلاب ما يشوفونه.</li>
        <li><b>المطابقة الذكية:</b> ادخل مريم ← الرئيسية: الأفضل/الأقرب/الأرخص/المتوفر ← اشترك بخط البنات (أضف بطاقة ماستر) ← ادخل أم علي ووافق، والمبلغ ينسحب من البطاقة.</li>
        <li><b>الخط ما اجه:</b> الوقت 7:55 ← زهراء ← الخط ما اجه ← خط بديل واحجز يومي.</li>
        <li><b>السايق يلغي:</b> أبو محمد ← اليوم ← "ما اكدر اليوم" بالرجعة ← الطلاب يتعوضون.</li>
        <li><b>طلب خط:</b> مريم ← اطلب خط لجامعة النهرين ← أبو محمد ← الطلب ← افتح خط لهم.</li>
        <li><b>التوثيق والتحويلات:</b> الإدارة ← التوثيق (كرار) ← العمولات ← حوّلت (حصة السايق بعد 5%).</li>
        <li><b>التسجيل:</b> حساب جديد ← سايق ← ارفع صور ← الإدارة توثقه.</li>
      </ol></details>
      <button class="btn danger block" data-dp="reset">رجّع البيانات من الصفر</button>
    </div>`;
  }
  function openPanel() {
    const o = document.getElementById('dp');
    o.innerHTML = panelHtml(); o.hidden = false;
    o.onclick = async (e) => {
      if (e.target === o) return closePanel();
      const b = e.target.closest('button, input'); if (!b) return;
      const run = async (fn) => { b.disabled = true; try { const m = await fn(); if (m) flash(m); } catch (er) { flash(er.message, true); } b.disabled = false; };
      if (b.dataset.acc) return run(async () => { await loginAs(b.dataset.acc, b.dataset.pw); closePanel(); });
      if (b.dataset.clock) return run(async () => { setClockTo(b.dataset.clock); await refreshApp(); openPanel(); return 'الساعة صارت ' + b.dataset.clock; });
      if (b.dataset.add) return run(async () => { setOffset(offset + Number(b.dataset.add) * 60000); await bill(); await refreshApp(); openPanel(); return 'تقدم الوقت'; });
      const a = b.dataset.dp;
      if (a === 'close') closePanel();
      if (a === 'real') return run(async () => { setOffset(0); await refreshApp(); openPanel(); return 'رجع الوقت الحقيقي'; });
      if (a === 'auto') { setAuto(b.checked); flash(b.checked ? 'السيارة تمشي لحالها' : 'السواقة التلقائية وكفت'); }
      if (a === 'trip') return run(async () => { const m = await startDemoTrip(); A().render(); closePanel(); return m; });
      if (a === 'new') { A().logout(); closePanel(); setTimeout(() => A().go('#/register'), 50); }
      if (a === 'reset') return run(async () => { ready = boot(true); await ready; const s = A().S; s.token = null; s.user = null; s.meta = null; s.hist = []; s.route = ''; try { localStorage.removeItem('almasar_token'); } catch (er) {} A().render(); closePanel(); return 'رجعت البيانات من الصفر'; });
    };
  }
  function closePanel() { const o = document.getElementById('dp'); o.hidden = true; o.innerHTML = ''; }

  function mountUi() {
    const fab = document.createElement('button');
    fab.id = 'dpFab'; fab.type = 'button'; fab.innerHTML = '<span>🧪</span> التجربة';
    fab.onclick = openPanel;
    const ov = document.createElement('div'); ov.id = 'dp'; ov.hidden = true;
    document.body.append(fab, ov);
    if (!store.get('almasar_demo_seen')) {
      store.set('almasar_demo_seen', '1');
      const w = document.createElement('div'); w.id = 'dpWelcome';
      w.innerHTML = `<div class="dp-sheet"><span class="brandmark" style="color:var(--ink)"><i></i>المسار — نسخة MVP</span>
        <h2>كل الميزات شغالة هنا</h2>
        <p>هاي نسخة كاملة تشتغل داخل المتصفح، وبيها بيانات جاهزة: طلاب وسواق وولي أمر وإدارة.</p>
        <p>زر <b>🧪 التجربة</b> يبدّلك بين الحسابات بضغطة، ويقدّم الوقت، ويشغّل رحلة تمشي لحالها حتى تشوف التتبع المباشر.</p>
        <button class="btn primary block" id="dpGo">يلا نجرب</button></div>`;
      document.body.append(w);
      w.querySelector('#dpGo').onclick = () => { w.remove(); openPanel(); };
    }
  }

  window.ALMASAR_DEMO = { img, pos, basemap, onDriverTrip: () => setAuto(true), ready: () => ready };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountUi); else mountUi();
})();
