/* المسار — الواجهة (بدون أي مكتبات غير الخريطة) */
'use strict';

// ───────────── الحالة والأدوات ─────────────
const DEMO = window.ALMASAR_DEMO || null; // نسخة التجربة بالمتصفح
const API_BASE = (window.ALMASAR_API || '').replace(/\/$/, ''); // بتطبيق الموبايل: رابط السيرفر
const store = {
  get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* ممنوع */ } },
  del(k) { try { localStorage.removeItem(k); } catch (e) { /* ممنوع */ } },
};
const S = {
  token: store.get('almasar_token') || null, route: '', hist: [],
  user: null, meta: null, unread: 0,
  timers: [], watchId: null, maps: [], nav: 0, onClose: null,
};
const app = document.getElementById('app');
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => (n == null ? '—' : Number(n).toLocaleString('en-US'));
const iqd = (n) => `<span class="num">${fmt(n)}</span> د.ع`;
const PLAN = { monthly: 'شهري', weekly: 'أسبوعي', daily: 'يومي' };
const DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const GENDER_POLICY = { mixed: 'مختلط', female: 'بنات فقط', male: 'أولاد فقط' };
const AUDIENCE = { all: 'طلاب وتدريسيين', students: 'طلاب فقط', staff: 'تدريسيين فقط' };
const isRider = (r) => r === 'student' || r === 'staff';
const imgUrl = (u) => (!u ? '' : DEMO ? DEMO.img(u) : `${API_BASE}${u}?t=${encodeURIComponent(S.token)}`);
// صيغة العدد: طالب واحد / طالبين / 3 طلاب / 11 طالب
const plural = (n, one, two, few, many) => (n === 1 ? one : n === 2 ? two : n % 100 >= 3 && n % 100 <= 10 ? `${n} ${few}` : `${n} ${many}`);
const riders = (n) => plural(n, 'طالب واحد', 'طالبين', 'طلاب', 'طالب');
const linesN = (n) => plural(n, 'خط واحد', 'خطين', 'خطوط', 'خط');
const stopsN = (n) => plural(n, 'وقفة وحدة', 'وقفتين', 'وقفات', 'وقفة');
// تاريخ السيرفر (UTC) بتوقيت بغداد
const localTime = (at) => { const d = Date.parse(String(at || '').replace(' ', 'T') + 'Z'); return isNaN(d) ? String(at || '') : new Date(d + 180 * 60000).toISOString().slice(0, 16).replace('T', ' '); };
const firstName = (n) => { const w = String(n || '').split(' '); return ['أبو', 'أم', 'د.', 'دكتور', 'م.'].includes(w[0]) && w[1] ? `${w[0]} ${w[1]}` : w[0]; };
const curHash = () => (DEMO ? S.route : location.hash) || '';

async function api(method, url, body) {
  let res;
  try {
    res = await fetch(API_BASE + url, {
    method,
    headers: { 'content-type': 'application/json', ...(S.token ? { authorization: `Bearer ${S.token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    });
  } catch (e) { throw new Error('ماكو اتصال بالإنترنت — تأكد من الشبكة وحاول مرة ثانية'); }
  let data = null;
  try { data = await res.json(); } catch (e) { /* فارغ */ }
  if (res.status === 401 && S.token && !url.includes('/auth/')) { logout(true); throw new Error('انتهت الجلسة'); }
  if (!res.ok) throw Object.assign(new Error((data && data.error) || 'صار خطأ، حاول مرة ثانية'), { status: res.status });
  return data;
}
// إذا المستخدم انتقل لصفحة ثانية قبل ما يوصل الجواب، نوقف الصفحة القديمة حتى ما ترسم فوق الجديدة
const STALE = new Promise(() => {});
const GET = (u) => {
  const n = S.nav;
  return api('GET', u).then((r) => (n === S.nav ? r : STALE), (e) => { if (n !== S.nav) return STALE; throw e; });
};
const POST = (u, b) => api('POST', u, b || {});

let toastT;
function toast(msg, err = false) {
  const t = $('#toast');
  t.textContent = msg; t.className = 'show' + (err ? ' err' : '');
  clearTimeout(toastT); toastT = setTimeout(() => { t.className = ''; }, 3000);
}
// تشغيل أكشن مع رسالة خطأ
async function act(btn, fn, okMsg) {
  const n = S.nav;
  let r;
  if (btn) btn.disabled = true;
  try { r = await fn(); if (okMsg) toast(okMsg); }
  catch (e) { toast(e.message, true); }
  finally { if (btn) btn.disabled = false; }
  return n === S.nav ? r : STALE;
}

function go(route) {
  if (DEMO) { if (S.route !== route) S.hist.push(S.route); S.route = route; render(); window.scrollTo(0, 0); return; }
  if (location.hash === route) render(); else location.hash = route;
}
function back() { if (DEMO) { S.route = S.hist.pop() || ''; render(); return; } if (history.length > 1) history.back(); else go(S.user ? homeOf(S.user.role) : '#/login'); }
function every(ms, fn) { S.timers.push(setInterval(fn, ms)); }
function stopAll() {
  S.timers.forEach(clearInterval); S.timers = [];
  if (S.watchId != null && navigator.geolocation) { navigator.geolocation.clearWatch(S.watchId); S.watchId = null; }
  S.maps.forEach((m) => { try { m.remove(); } catch (e) {} }); S.maps = [];
  closeModal();
}

function getPos(timeout = 10000) {
  if (DEMO) return Promise.resolve(DEMO.pos(S.user));
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('الجهاز ما يدعم تحديد الموقع'));
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
      () => reject(new Error('ما گدرنا ناخذ موقعك — فعّل الموقع (GPS) واسمح للتطبيق')),
      { enableHighAccuracy: true, timeout, maximumAge: 20000 }
    );
  });
}

function fileToDataUrl(file, max = 1100) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', 0.82));
    };
    img.onerror = () => reject(new Error('الصورة ما انفتحت'));
    img.src = url;
  });
}

// ───────────── المودال ─────────────
function openModal(html, bind) {
  closeModal();
  const m = $('#modal');
  m.innerHTML = `<div class="sheet"><div class="grab"></div>${html}</div>`;
  m.hidden = false;
  m.onclick = (e) => { if (e.target === m) closeModal(); };
  $$('[data-close]', m).forEach((b) => (b.onclick = closeModal));
  if (bind) bind(m);
}
function closeModal() {
  const m = $('#modal'), f = S.onClose; S.onClose = null;
  if (m) { m.hidden = true; m.innerHTML = ''; }
  if (f) f();
}
function confirmBox(title, body, okText = 'تأكيد', danger = false) {
  return new Promise((resolve) => {
    openModal(`<h2>${esc(title)}</h2>${body ? `<p class="muted">${esc(body)}</p>` : ''}
      <div class="btns"><button class="btn ghost" data-close>رجوع</button><button class="btn ${danger ? 'danger fill' : 'dark'}" id="ok">${esc(okText)}</button></div>`,
    (m) => { $('#ok', m).onclick = () => { resolve(true); closeModal(); }; });
    S.onClose = () => resolve(false);
  });
}

// ───────────── الأيقونات ─────────────
const ICON = {
  home: '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>',
  ticket: '<path d="M3 8a2 2 0 0 0 2-2h14a2 2 0 0 0 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 0-2 2H5a2 2 0 0 0-2-2v-2a2 2 0 0 0 0-4z"/><path d="M13 6v12" stroke-dasharray="2 2"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/>',
  bus: '<rect x="4" y="3" width="16" height="14" rx="3"/><path d="M4 11h16M8 21v-4M16 21v-4"/><circle cx="8" cy="14" r=".5"/><circle cx="16" cy="14" r=".5"/>',
  route: '<circle cx="6" cy="19" r="2"/><circle cx="18" cy="5" r="2"/><path d="M8 19h8a3 3 0 0 0 0-6H8a3 3 0 0 1 0-6h8"/>',
  fire: '<path d="M12 3c1 4 5 5 5 10a5 5 0 0 1-10 0c0-3 2-4 2-7 1 1 2 2 3 2 0-2-1-3 0-5z"/>',
  money: '<rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="3"/>',
  kids: '<circle cx="8" cy="8" r="3"/><circle cx="17" cy="9" r="2.5"/><path d="M2 20c0-3 3-5 6-5s6 2 6 5M14 20c0-2 1.5-4 3.5-4S21 18 21 20"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
  flag: '<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>',
  bell: '<path d="M6 16V11a6 6 0 1 1 12 0v5l2 2H4z"/><path d="M10 21h4"/>',
};
const svg = (name, size = 22) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${ICON[name]}</svg>`;

const TABS = {
  student: [['#/s/home', 'home', 'الرئيسية'], ['#/s/search', 'search', 'دوّر خط'], ['#/s/subs', 'ticket', 'خطوطي'], ['#/account', 'user', 'حسابي']],
  driver: [['#/d/today', 'bus', 'اليوم'], ['#/d/lines', 'route', 'خطوطي'], ['#/d/demand', 'fire', 'الطلب'], ['#/d/earnings', 'money', 'الأرباح'], ['#/account', 'user', 'حسابي']],
  parent: [['#/p/kids', 'kids', 'أولادي'], ['#/notifs', 'bell', 'الإشعارات'], ['#/account', 'user', 'حسابي']],
  admin: [['#/a/dash', 'chart', 'اللوحة'], ['#/a/drivers', 'shield', 'التوثيق'], ['#/a/reports', 'flag', 'البلاغات'], ['#/a/money', 'money', 'العمولات'], ['#/account', 'user', 'حسابي']],
};

function shell(title, body, opts = {}) {
  const tabs = S.user && !opts.noTabs ? TABS[S.user.role] : null;
  const cur = curHash().split('?')[0];
  app.innerHTML = `
    <header class="top">
      ${opts.back ? `<button class="back" id="backBtn" aria-label="رجوع">→</button>` : ''}
      <div class="title">${opts.brand || !title ? '<span class="brandmark"><i></i>المسار</span>' : esc(title)}</div>
      ${S.user ? `<button class="bell" id="bellBtn" aria-label="الإشعارات">${svg('bell')}${S.unread ? `<span class="dot">${S.unread > 9 ? '9+' : S.unread}</span>` : ''}</button>` : ''}
    </header>
    ${opts.raw ? body : `<main class="page">${body}</main>`}
    ${tabs ? `<nav class="tabs"><div class="in">${tabs.map(([r, ic, l]) => `<button data-go="${r}" class="${cur.startsWith(r) ? 'on' : ''}">${svg(ic)}<span>${l}</span></button>`).join('')}</div></nav>` : ''}`;
  if (opts.back) $('#backBtn').onclick = () => (typeof opts.back === 'string' ? go(opts.back) : back());
  const bell = $('#bellBtn'); if (bell) bell.onclick = () => go('#/notifs');
  $$('[data-go]').forEach((b) => (b.onclick = () => go(b.dataset.go)));
}
const loading = (title) => shell(title, '<div class="spinner"></div>');
const empty = (ic, text, extra = '') => `<div class="empty"><div class="ic">${ic}</div><p>${text}</p>${extra}</div>`;

function setBadge() {
  const bell = $('#bellBtn');
  if (bell) bell.innerHTML = svg('bell') + (S.unread ? `<span class="dot">${S.unread > 9 ? '9+' : S.unread}</span>` : '');
}
async function refreshUnread() {
  if (!S.token) return;
  try {
    const n = await api('GET', '/api/notifications');
    if (!S.token) return;
    if (n.unread !== S.unread) { S.unread = n.unread; setBadge(); }
    if (S.lastNotif == null) { S.lastNotif = n.items.length ? n.items[0].id : 0; return; }
    const fresh = n.items.filter((x) => x.id > S.lastNotif && !x.read);
    if (fresh.length) { S.lastNotif = fresh[0].id; showAlert(fresh[0], fresh.length); }
  } catch (e) { /* ignore */ }
}

// ───────────── التنبيهات الفورية (شريط + صوت + اهتزاز) ─────────────
const URGENT = /^(track|near|at|arrived|picked|trip|sos|noshow|alt)/;
function beep(urgent) {
  try {
    const C = window.AudioContext || window.webkitAudioContext; if (!C) return;
    S.ac = S.ac || new C(); const ac = S.ac;
    if (ac.state === 'suspended') ac.resume();
    (urgent ? [880, 660, 990] : [740]).forEach((f, i) => {
      const o = ac.createOscillator(), g = ac.createGain();
      o.frequency.value = f; o.connect(g); g.connect(ac.destination);
      const t = ac.currentTime + i * 0.2;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.25, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
      o.start(t); o.stop(t + 0.19);
    });
  } catch (e) { /* بدون صوت */ }
}
function showAlert(n, count = 1) {
  const urgent = URGENT.test(n.kind || '');
  let bar = $('#alertbar');
  if (!bar) { bar = document.createElement('div'); bar.id = 'alertbar'; bar.setAttribute('role', 'alert'); document.body.appendChild(bar); }
  bar.className = 'show' + (urgent ? ' urgent' : '') + ((n.kind || '').startsWith('sos') ? ' sos' : '');
  bar.innerHTML = `<div class="grow"><b>${esc(n.title)}</b>${n.body ? `<span>${esc(n.body)}</span>` : ''}${count > 1 ? `<span class="small">+${count - 1} تنبيهات ثانية</span>` : ''}</div><button aria-label="سكّر">✕</button>`;
  bar.onclick = (e) => { bar.className = ''; if (!e.target.closest('button')) openKind(n.kind); };
  clearTimeout(S.alertT); S.alertT = setTimeout(() => { bar.className = ''; }, urgent ? 9000 : 5000);
  if (urgent) { beep(true); try { navigator.vibrate && navigator.vibrate([250, 120, 250]); } catch (e) {} } else beep(false);
  try { if (document.hidden && window.Notification && Notification.permission === 'granted') new Notification(n.title, { body: n.body || '', tag: String(n.id), icon: '/icon.svg' }); } catch (e) {}
}
// بث مباشر من السيرفر (أسرع من الاستعلام)
function startStream() {
  if (DEMO || !window.EventSource || !S.token || S.es) return;
  try {
    S.es = new EventSource(`${API_BASE}/api/stream?t=${encodeURIComponent(S.token)}`);
    S.es.addEventListener('notification', (e) => {
      const n = JSON.parse(e.data);
      S.unread++; setBadge();
      if (n.id > (S.lastNotif || 0)) { S.lastNotif = n.id; showAlert(n); }
    });
    S.es.onerror = () => { /* المتصفح يعيد الاتصال تلقائياً */ };
  } catch (e) { S.es = null; }
}
// إشعارات الموبايل (Firebase) — بتطبيق الأندرويد لما تكون مفعلة بالبناء
let pushDone = false;
async function setupPush() {
  const C = window.Capacitor;
  if (pushDone || DEMO || !window.ALMASAR_PUSH || !C || !C.isNativePlatform || !C.isNativePlatform()) return;
  const P = C.Plugins && C.Plugins.PushNotifications;
  if (!P || C.getPlatform() !== 'android') return;
  pushDone = true;
  try {
    let perm = await P.checkPermissions();
    if (perm.receive === 'prompt') perm = await P.requestPermissions();
    if (perm.receive !== 'granted') return;
    await P.createChannel({ id: 'trips', name: 'تنبيهات الرحلة', importance: 5, sound: 'default', vibration: true }).catch(() => {});
    P.addListener('registration', (t) => { if (S.token) POST('/api/devices', { token: t.value, platform: C.getPlatform() }).catch(() => {}); });
    P.addListener('pushNotificationActionPerformed', (a) => { const k = a.notification && a.notification.data && a.notification.data.kind; if (k) openKind(k); });
    await P.register();
  } catch (e) { pushDone = false; }
}
function stopStream() { if (S.es) { S.es.close(); S.es = null; } S.lastNotif = null; const bar = $('#alertbar'); if (bar) bar.className = ''; }
function openKind(kind) {
  const [k, a, b] = String(kind || '').split(':');
  const role = S.user && S.user.role;
  if (['track', 'near', 'at'].includes(k) && a) go(`#/track/${a}`);
  else if (k === 'line' && a) go(`#/line/${a}`);
  else if (k === 'alt' && a) go(`#/alt/${a}/${b || 'go'}`);
  else if (k === 'rate' && a) rateSheet(Number(a));
  else if (k === 'trip' && a) go(`#/d/trip/${a}`);
  else if (k === 'sub' && role === 'driver') go('#/d/lines');
  else if (k === 'sub' && role === 'student') go('#/s/subs');
  else if (k === 'demand') go('#/d/demand');
  else if (k === 'verify' && role === 'admin') go('#/a/drivers');
  else if ((k === 'sos' || k === 'report' || k === 'missed') && role === 'admin') go('#/a/reports');
  else if (role === 'parent' && ['arrived', 'picked', 'absent', 'sos', 'missed'].includes(k)) go('#/p/kids');
  else go('#/notifs');
}

// ───────────── الخريطة ─────────────
const BAGHDAD = [33.3152, 44.3661];
function pinIcon(cls, label = '') {
  return L.divIcon({ className: '', html: `<div class="pin ${cls}"><span>${label}</span></div>`, iconSize: [30, 30], iconAnchor: cls === 'car' ? [17, 17] : [15, 30] });
}
function makeMap(el, center = BAGHDAD, zoom = 12) {
  if (!el) return null;
  if (!window.L) { el.innerHTML = '<div class="map-fallback">الخريطة تحتاج إنترنت حتى تنفتح</div>'; return null; }
  const m = L.map(el, { zoomControl: false, attributionControl: true, zoomAnimation: false, fadeAnimation: false, markerZoomAnimation: false }).setView(center, zoom);
  if (DEMO) DEMO.basemap(m, L);
  else L.tileLayer(window.ALMASAR_TILES || 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: window.ALMASAR_TILES_ATTR || '© OpenStreetMap' }).addTo(m);
  L.control.zoom({ position: 'topleft' }).addTo(m);
  S.maps.push(m);
  setTimeout(() => { if (S.maps.includes(m)) m.invalidateSize(); }, 60);
  return m;
}
// اختيار نقطة على الخريطة
function mapPicker(el, initial, onChange, cls = 'me', label = '') {
  const m = makeMap(el, initial && initial.lat ? [initial.lat, initial.lng] : BAGHDAD, initial && initial.lat ? 14 : 11);
  if (!m) return { set() {} };
  let mk = null;
  const set = (p, pan = true) => {
    if (!p || p.lat == null) return;
    if (!mk) mk = L.marker([p.lat, p.lng], { icon: pinIcon(cls, label), draggable: true }).addTo(m).on('dragend', () => { const ll = mk.getLatLng(); onChange({ lat: ll.lat, lng: ll.lng }); });
    else mk.setLatLng([p.lat, p.lng]);
    if (pan) m.setView([p.lat, p.lng], Math.max(m.getZoom(), 14), { animate: false });
  };
  if (initial && initial.lat) set(initial, false);
  m.on('click', (e) => { set({ lat: e.latlng.lat, lng: e.latlng.lng }, false); onChange({ lat: e.latlng.lat, lng: e.latlng.lng }); });
  return { set, map: m };
}
// طريق على الشوارع (OSRM) وإذا ما اشتغل نرسم خط مستقيم
async function roadLine(map, pts, color = '#1b1b1b') {
  if (!map || pts.length < 2) return null;
  const straight = () => L.polyline(pts.map((p) => [p.lat, p.lng]), { color, weight: 4, opacity: .7, dashArray: '6 8' }).addTo(map);
  if (DEMO) return straight();
  try {
    const coords = pts.map((p) => `${p.lng.toFixed(5)},${p.lat.toFixed(5)}`).join(';');
    const ctl = new AbortController(); setTimeout(() => ctl.abort(), 5000);
    const r = await fetch(`https://router.project-osrm.org/route/v1/driving/${coords}?overview=full&geometries=geojson`, { signal: ctl.signal });
    const j = await r.json();
    if (!j.routes || !j.routes[0]) return straight();
    return L.polyline(j.routes[0].geometry.coordinates.map(([lng, lat]) => [lat, lng]), { color, weight: 5, opacity: .8 }).addTo(map);
  } catch (e) { return straight(); }
}
function gmapsLink(start, stops, end) {
  const f = (p) => `${p.lat},${p.lng}`;
  const dest = end || stops[stops.length - 1] || start;
  const wps = (end ? stops : stops.slice(0, -1)).map(f).join('|');
  return `https://www.google.com/maps/dir/?api=1&origin=${f(start)}&destination=${f(dest)}${wps ? `&waypoints=${encodeURIComponent(wps)}` : ''}&travelmode=driving`;
}

// ───────────── الدخول والتسجيل ─────────────
function logout(silent) {
  if (S.token && !silent) api('POST', '/api/auth/logout').catch(() => {});
  stopStream(); S.token = null; S.user = null; store.del('almasar_token');
  go('#/login');
}
function setSession(token, user) {
  stopStream(); S.token = token; S.user = user; store.set('almasar_token', token);
}
function homeOf(role) { return { student: '#/s/home', driver: '#/d/today', parent: '#/p/kids', admin: '#/a/dash' }[role] || '#/login'; }

function screenLogin() {
  app.innerHTML = `
    <section class="hero">
      <span class="brandmark"><i></i>المسار</span>
      <h1>خطك للجامعة،<br>بدون لف ودوران</h1>
      <p>لگه خط قريب منك بسعر واضح، وسايق موثّق، وأهلك يتابعون وصولك.</p>
      <div class="road"></div>
    </section>
    <main class="page">
      <form class="card form" id="f">
        <h2>تسجيل الدخول</h2>
        <label class="f">رقم الهاتف<input type="tel" name="phone" placeholder="07xxxxxxxxx" autocomplete="tel" required></label>
        <label class="f">الرمز<input type="password" name="password" autocomplete="current-password" required></label>
        <button class="btn primary block" type="submit">دخول</button>
      </form>
      <div class="btns"><button class="btn ghost sm" id="otpLogin">دخول برمز تحقق</button><button class="btn ghost sm" id="forgot">نسيت الرمز؟</button></div>
      <button class="btn block" data-go="#/register">ما عندي حساب — سجّل جديد</button>
      ${DEMO || (S.meta && S.meta.demo_accounts) ? `<details class="card tight small" ${DEMO ? 'open' : ''}><summary class="muted">حسابات تجريبية ${DEMO ? '— اضغط على أي واحد' : '(بعد تشغيل npm run seed)'}</summary>
        <div class="stack" style="margin-top:8px">
          ${[['طالبة', '07711111111'], ['طالبة جديدة', '07733333333'], ['دكتور', '07755500000'], ['ولي أمر', '07744444444'], ['سايق', '07801111111'], ['الإدارة', '07700000000', 'admin123']]
            .map(([l, p, pw]) => `<button type="button" class="btn sm ghost" data-demo="${p}" data-pw="${pw || '123456'}">${l}: <span class="num">${p}</span></button>`).join('')}
        </div></details>` : ''}
    </main>`;
  $$('[data-go]').forEach((b) => (b.onclick = () => go(b.dataset.go)));
  const f = $('#f');
  $$('[data-demo]').forEach((b) => (b.onclick = () => { f.phone.value = b.dataset.demo; f.password.value = b.dataset.pw; f.requestSubmit(); }));
  $('#otpLogin').onclick = () => otpLoginSheet('login', f.phone.value);
  $('#forgot').onclick = () => otpLoginSheet('reset', f.phone.value);
  f.onsubmit = (e) => {
    e.preventDefault();
    act(f.querySelector('button'), async () => {
      const r = await POST('/api/auth/login', { phone: f.phone.value, password: f.password.value });
      setSession(r.token, r.user); go(homeOf(r.user.role));
    });
  };
}

// رمز التحقق: دخول / نسيت الرمز
function otpLoginSheet(purpose, phone0 = '') {
  const reset = purpose === 'reset';
  openModal(`<h2>${reset ? 'نسيت الرمز' : 'دخول برمز تحقق'}</h2>
    <p class="small muted">نرسلك رمز من 6 أرقام على رقمك (واتساب أو SMS).</p>
    <form class="form" id="of">
      <label class="f">رقم الهاتف<input type="tel" name="phone" value="${esc(phone0)}" placeholder="07xxxxxxxxx" required></label>
      <div id="step2" hidden class="form">
        <label class="f">الرمز<input name="code" inputmode="numeric" maxlength="6" autocomplete="one-time-code" style="letter-spacing:6px;text-align:center;font-weight:800"></label>
        ${reset ? '<label class="f">الرمز السري الجديد<input type="password" name="np" minlength="6" autocomplete="new-password"></label>' : ''}
        <p class="small muted" id="hint"></p>
      </div>
      <button class="btn primary block" type="submit" id="ob">ارسل الرمز</button>
    </form>`, (m) => {
    const f = $('#of', m); let sent = false;
    f.onsubmit = (e) => {
      e.preventDefault();
      act($('#ob', m), async () => {
        if (!sent) {
          const r = await POST('/api/auth/otp/request', { phone: f.phone.value, purpose });
          sent = true; $('#step2', m).hidden = false; $('#ob', m).textContent = reset ? 'غيّر الرمز وادخل' : 'دخول';
          $('#hint', m).textContent = r.dev_code ? `وضع التجربة — الرمز: ${r.dev_code}` : (r.channel === 'whatsapp' ? 'دزيناه على الواتساب' : 'دزيناه برسالة');
          f.code.focus(); return;
        }
        const r = reset
          ? await POST('/api/auth/reset', { phone: f.phone.value, code: f.code.value, new_password: f.np.value })
          : await POST('/api/auth/otp/verify', { phone: f.phone.value, code: f.code.value, purpose: 'login' });
        closeModal(); setSession(r.token, r.user); go(homeOf(r.user.role)); toast(reset ? 'تغيّر الرمز ✓' : 'هلا بيك 👋');
      });
    };
  });
}
// تأكيد الرقم قبل التسجيل (إذا السيرفر يطلبه) — يرجع تذكرة
function otpFlow(phone, purpose) {
  return new Promise((resolve, reject) => {
    POST('/api/auth/otp/request', { phone, purpose }).then((r) => {
      openModal(`<h2>أكّد رقمك</h2><p class="small muted">دزينا رمز على <span class="num">${esc(phone)}</span>${r.dev_code ? ` — وضع التجربة: ${r.dev_code}` : ''}</p>
        <input id="oc" inputmode="numeric" maxlength="6" style="letter-spacing:6px;text-align:center;font-weight:800"><button class="btn primary block" id="ok">تأكيد</button>`, (m) => {
        $('#ok', m).onclick = (e) => act(e.target, async () => { const v = await POST('/api/auth/otp/verify', { phone, code: $('#oc', m).value, purpose }); resolve(v.otp_ticket); closeModal(); });
      });
      S.onClose = () => reject(new Error('لازم تأكد رقمك حتى يكمل التسجيل'));
    }).catch(reject);
  });
}

function screenRegister() {
  const st = { role: 'student', gender: null, home: null, photos: {} };
  const meta = S.meta;
  const draw = () => {
    shell('حساب جديد', `
      <div class="role-pick">
        ${[['student', '🎓', 'طالب / طالبة', 'دوّر على خط وتابع رحلتك'], ['staff', '👨‍🏫', 'دكتور / تدريسي', 'خط مريح للجامعة، بيه خطوط خاصة بالتدريسيين'], ['driver', '🚐', 'سايق خط', 'اعرض خطك واستقبل الركاب'], ['parent', '👨‍👧', 'ولي أمر', 'تابع وصول ابنك أو بنتك']]
          .map(([r, ic, t, d]) => `<button type="button" data-role="${r}" class="${st.role === r ? 'on' : ''}"><span class="ic">${ic}</span><span><h3>${t}</h3><span class="muted small">${d}</span></span></button>`).join('')}
      </div>
      <form class="card form" id="f">
        <label class="f">الاسم الكامل<input name="name" required maxlength="80"></label>
        <label class="f">رقم الهاتف<input type="tel" name="phone" placeholder="07xxxxxxxxx" required></label>
        <label class="f">الرمز (6 أحرف أو أكثر)<input type="password" name="password" minlength="6" required autocomplete="new-password"></label>
        ${st.role !== 'parent' ? `<div class="f"><span class="small" style="font-weight:500">الجنس</span><div class="seg" id="gender"><button type="button" data-g="male" class="${st.gender === 'male' ? 'on' : ''}">ذكر</button><button type="button" data-g="female" class="${st.gender === 'female' ? 'on' : ''}">أنثى</button></div></div>` : ''}
        ${isRider(st.role) ? `
          <label class="f">${st.role === 'staff' ? 'الجامعة (مكان عملك)' : 'الجامعة'}<select name="university" required><option value="">اختار…</option>${meta.universities.map((u) => `<option>${esc(u.name)}</option>`).join('')}</select></label>
          <label class="f">المنطقة<select name="area" required><option value="">اختار…</option>${meta.areas.map((a) => `<option>${esc(a.name)}</option>`).join('')}</select></label>
          <div class="f"><span class="small" style="font-weight:500">مكان بيتك (حتى نلگيلك أقرب خط) — اضغط على الخريطة</span>
            <div class="map" id="homeMap"></div><button type="button" class="btn sm ghost" id="myLoc">📍 استخدم موقعي الحالي</button></div>` : ''}
        ${st.role === 'driver' ? `
          <div class="grid2"><label class="f">نوع السيارة<input name="car_model" placeholder="كيا بونگو" required></label><label class="f">اللون<input name="car_color" placeholder="أبيض"></label></div>
          <div class="grid2"><label class="f">رقم اللوحة<input name="plate" required></label><label class="f">عدد المقاعد<input type="number" name="seats" min="1" max="30" value="7" required></label></div>
          <p class="small muted">التوثيق: هاي الصور تشوفها الإدارة بس. صورتك وصورة السيارة تبين للطلاب حتى يعرفونك.</p>
          ${[['id_photo', '🪪', 'صورة الهوية الوطنية'], ['face_photo', '🙂', 'صورتك الشخصية'], ['car_photo', '🚐', 'صورة السيارة']]
            .map(([k, ic, l]) => `<label class="photo-up">${st.photos[k] ? `<img src="${st.photos[k]}" alt="">` : `<span class="ph">${ic}</span>`}<span class="grow"><b>${l}</b><br><span class="small muted">${st.photos[k] ? 'تم ✓ — اضغط للتغيير' : 'اضغط حتى ترفع'}</span></span><input type="file" accept="image/*" data-photo="${k}"></label>`).join('')}` : ''}
        <label class="check small"><input type="checkbox" name="agree" required> أوافق على <a href="${esc(S.meta.legal.terms_url)}" target="_blank" rel="noopener">الشروط</a> و<a href="${esc(S.meta.legal.privacy_url)}" target="_blank" rel="noopener">سياسة الخصوصية</a></label>
        <button class="btn primary block" type="submit">إنشاء الحساب</button>
      </form>`, { back: '#/login', noTabs: true });
    const f = $('#f');
    // نحافظ على المكتوب عند إعادة الرسم
    Object.entries(st.vals || {}).forEach(([k, v]) => { if (!f[k] || f[k].type === 'file') return; if (f[k].type === 'checkbox') f[k].checked = true; else f[k].value = v; });
    const save = () => { st.vals = Object.fromEntries(new FormData(f)); };
    $$('[data-role]').forEach((b) => (b.onclick = () => { save(); st.role = b.dataset.role; draw(); }));
    $$('[data-g]').forEach((b) => (b.onclick = () => { st.gender = b.dataset.g; $$('[data-g]').forEach((x) => x.classList.toggle('on', x === b)); }));
    $$('[data-photo]').forEach((inp) => (inp.onchange = async () => {
      const file = inp.files[0]; if (!file) return;
      try { st.photos[inp.dataset.photo] = await fileToDataUrl(file); save(); draw(); } catch (e) { toast(e.message, true); }
    }));
    if (isRider(st.role)) {
      const picker = mapPicker($('#homeMap'), st.home, (p) => { st.home = p; st.homePicked = true; });
      if (f.area) f.area.onchange = () => { const a = meta.areas.find((x) => x.name === f.area.value); if (a && !st.homePicked) { st.home = { lat: a.lat, lng: a.lng }; picker.set(st.home); } };
      $('#myLoc').onclick = (e) => act(e.target, async () => { st.home = await getPos(); st.homePicked = true; picker.set(st.home); }, 'تم تحديد موقعك');
    }
    f.onsubmit = (e) => {
      e.preventDefault();
      if (st.role !== 'parent' && !st.gender) return toast('اختار الجنس', true);
      const v = Object.fromEntries(new FormData(f));
      const body = { role: isRider(st.role) ? 'student' : st.role, rider_type: st.role === 'staff' ? 'staff' : 'student', name: v.name, phone: v.phone, password: v.password, gender: st.gender };
      if (isRider(st.role)) {
        Object.assign(body, { university: v.university, area: v.area });
        const a = meta.areas.find((x) => x.name === v.area);
        const h = st.home || (a && { lat: a.lat, lng: a.lng });
        if (h) Object.assign(body, { home_lat: h.lat, home_lng: h.lng });
      }
      if (st.role === 'driver') body.driver = { car_model: v.car_model, car_color: v.car_color, plate: v.plate, seats: Number(v.seats), ...st.photos };
      act(f.querySelector('button[type=submit]'), async () => {
        if (S.meta.require_otp) body.otp_ticket = await otpFlow(body.phone, 'register');
        const r = await POST('/api/auth/register', body);
        setSession(r.token, r.user); go(homeOf(r.user.role));
      }, 'هلا بيك بالمسار 👋');
    };
  };
  draw();
}

// ───────────── مكونات ─────────────
function stars(r, count) {
  if (!r) return '<span class="muted small">بدون تقييم بعد</span>';
  return `<span class="stars">★ <span class="num">${r}</span></span>${count != null ? ` <span class="muted small">(${count})</span>` : ''}`;
}
function lineCard(l, opts = {}) {
  const d = l.driver || {};
  return `<article class="card line-card" data-line="${l.id}">
    <div class="head">
      ${d.face_photo ? `<img class="avatar" src="${imgUrl(d.face_photo)}" alt="" loading="lazy">` : '<div class="avatar"></div>'}
      <div class="grow">
        <h3>${esc(l.title)}</h3>
        <div class="row wrap small" style="gap:6px">
          <span>${esc(d.name)}</span>${d.verified ? '<span class="verified">✓ موثّق</span>' : ''}<span>·</span>${stars(d.rating, d.rating_count)}
        </div>
        <div class="muted small">${esc(d.car_model || '')} ${esc(d.car_color || '')}</div>
      </div>
      ${l.score != null && opts.score !== false ? `<div class="score">${l.score}<small>تطابق</small></div>` : ''}
    </div>
    <div class="meta">
      <span>🕗 <b class="num">${esc(l.depart_time)}</b>${l.return_time ? ` ← <b class="num">${esc(l.return_time)}</b>` : ''}</span>
      <span>💺 باقي <b>${l.seats_left}</b></span>
      ${l.pickup_km != null ? `<span>📍 يبعد <b class="num">${l.pickup_km}</b> كم</span>` : ''}
      ${l.gender_policy !== 'mixed' ? `<span class="tag amber">${GENDER_POLICY[l.gender_policy]}</span>` : ''}
      ${l.audience && l.audience !== 'all' ? `<span class="tag blue">${AUDIENCE[l.audience]}</span>` : ''}
    </div>
    <div class="row between">
      <div class="price">${l.price ? `${iqd(l.price)} <small>/ ${PLAN[l.plan] || ''}</small>` : (l.plans || []).map((p) => `<span class="small"><b>${p.label}</b> ${fmt(p.price)}</span>`).join(' · ')}</div>
      ${l.seats_left === 0 ? '<span class="tag red">ممتلئ</span>' : ''}
    </div>
    ${(l.plans || []).length > 1 ? `<div class="plans-row">${l.plans.map((p) => `<span class="tag ${p.plan === l.plan ? 'dark' : ''}">${p.label} <span class="num">${fmt(p.price)}</span></span>`).join('')}</div>` : ''}
    ${(l.reasons || []).length ? `<div class="row wrap" style="gap:6px">${l.reasons.map((r) => `<span class="tag green">${esc(r)}</span>`).join('')}</div>` : ''}
  </article>`;
}
function bindLineCards(root = document) { $$('[data-line]', root).forEach((c) => (c.onclick = () => go(`#/line/${c.dataset.line}`))); }

const SUB_STATUS = { pending: ['بانتظار موافقة السايق', 'amber'], active: ['فعّال', 'green'], waitlist: ['قائمة الانتظار', 'blue'], rejected: ['مرفوض', 'red'], cancelled: ['ملغي', 'red'], ended: ['منتهي', ''] };
const TRIP_TXT = { scheduled: 'ما تحرك بعد', started: 'بالطريق', completed: 'وصل', missed: 'ما اجه', cancelled: 'ملغية' };
const ATT_TXT = { absent: 'مسجل غياب', picked: 'صعد بالخط', arrived: 'وصل ✓', no_show: 'ما كان موجود' };

// ───────────── البطاقات والتسديد التلقائي ─────────────
const RENEW_TXT = { monthly: 'كل شهر', weekly: 'كل أسبوع', daily: 'كل يوم دوام' };
async function addCardFlow(after) {
  const sess = await POST('/api/payment-methods/session').catch((e) => { toast(e.message, true); return null; });
  if (!sess) return;
  if (sess.mode === 'redirect') { location.href = sess.url; return; }
  openModal(`<h2>إضافة بطاقة</h2>
    <div class="card warn small">نسخة تجربة: ما تنكتب أي بطاقة حقيقية، ولا ينسحب أي فلوس.</div>
    <p class="small muted">بالنسخة الحقيقية تنفتح صفحة الدفع الآمنة مال المصرف، تكتب بيها بطاقتك (ماستر أو فيزا). المسار ما يشوف رقم البطاقة، ويحفظ بس آخر 4 أرقام.</p>
    <button class="btn primary block" id="okc">💳 أضف بطاقة ماستر تجريبية •••• 4444</button>
    <button class="btn ghost block" id="badc">بطاقة تجريبية مرفوضة •••• 0002</button>`, (m) => {
    $('#okc', m).onclick = (e) => act(e.target, async () => { const c = await POST('/api/payment-methods/demo', {}); closeModal(); if (after) after(c); }, 'انضافت البطاقة ✓');
    $('#badc', m).onclick = (e) => act(e.target, async () => { const c = await POST('/api/payment-methods/demo', { kind: 'decline' }); closeModal(); if (after) after(c); }, 'انضافت البطاقة');
  });
}
// الدفع بالبطاقة فقط: أول بطاقة محفوظة، وإذا ماكو نفتح إضافة بطاقة
async function firstCardOrAsk() {
  const pm = await GET('/api/payment-methods');
  if (pm.methods.length) return pm.methods[0].id;
  addCardFlow();
  throw new Error('أضف بطاقة ماستر أو فيزا أولاً');
}
async function autopaySheet(sub, after) {
  const pm = await GET('/api/payment-methods');
  openModal(`<h2>التسديد التلقائي</h2>
    <p class="small muted">${esc(sub.line.title)} — ${PLAN[sub.plan]} ${fmt(sub.price)} د.ع. المبلغ ينسحب ${RENEW_TXT[sub.plan]} من البطاقة تلقائياً${sub.paid ? '' : '، وأول دفعة تنسحب هسه'}. وإذا عندك رصيد تعويض ينخصم أولاً. تكدر توقفه بأي وقت.</p>
    ${pm.methods.length ? `<div class="stack">${pm.methods.map((c, i) => `<label class="card tight row" style="cursor:pointer"><input type="radio" name="card" value="${c.id}" ${i === 0 ? 'checked' : ''} style="width:20px;height:20px"> <b>💳 ${esc(c.label)}</b> <span class="small muted num">${esc(c.exp)}</span></label>`).join('')}</div>` : '<p class="muted">ما عندك بطاقة بعد.</p>'}
    <button class="btn ghost block" id="addc">+ أضف بطاقة</button>
    ${pm.methods.length ? '<button class="btn primary block" id="okap">فعّل التسديد التلقائي</button>' : ''}`, (m) => {
    $('#addc', m).onclick = () => { closeModal(); addCardFlow(() => autopaySheet(sub, after)); };
    const ok = $('#okap', m);
    if (ok) ok.onclick = (e) => act(e.target, async () => {
      const id = Number(($('input[name=card]:checked', m) || {}).value);
      const r = await POST(`/api/subscriptions/${sub.id}/autopay`, { payment_method_id: id });
      closeModal();
      if (r.payment && !r.payment.ok) toast('انفعّل، بس البطاقة انرفضت: ' + r.payment.error, true);
      else toast(r.payment ? `انسحب ${fmt(r.payment.amount)} د.ع وانفعّل التجديد ✓` : 'انفعّل التسديد التلقائي ✓');
      if (after) after();
    });
  });
}
function autopayLine(s) {
  const a = s.autopay || {};
  if (S.meta && S.meta.payments === false && !a.enabled) return '';
  if (!['active', 'pending', 'waitlist'].includes(s.status)) return '';
  if (!a.enabled) return `<div class="autopay off"><span>⏸ التجديد التلقائي موقف${a.card ? ` — ${esc(a.card.label)}` : ''}</span><button class="btn sm" data-autopay="${s.id}">🔁 شغّل التجديد</button></div>`;
  return `<div class="autopay on"><span>🔁 ${a.renews_on ? `يتجدد تلقائياً بـ <b class="num">${a.renews_on}</b>` : 'التسديد التلقائي شغال'} — ${esc(a.card ? a.card.label : '')}${a.payer && a.payer.role === 'parent' ? ` (يدفع ${esc(a.payer.name)})` : ''}${a.fail_count ? ` <span class="tag red">انرفضت ${a.fail_count}</span>` : ''}</span><button class="btn sm ghost" data-autopay-off="${s.id}">وقّف</button></div>`;
}
function bindAutopay(subs, after) {
  $$('[data-autopay]').forEach((b) => (b.onclick = () => autopaySheet(subs.find((x) => x.id == b.dataset.autopay), after)));
  $$('[data-autopay-off]').forEach((b) => (b.onclick = async () => {
    if (await confirmBox('توقف التسديد التلقائي؟', 'الاشتراك يكمل لحد نهايته، وبعدها ما يتجدد.', 'وقّف')) act(b, () => POST(`/api/subscriptions/${b.dataset.autopayOff}/autopay`, { enabled: false }), 'توقف').then(after);
  }));
}
async function cardsCard() {
  if (S.meta && S.meta.payments === false) return '';
  const pm = await GET('/api/payment-methods').catch(() => ({ methods: [] }));
  return `<div class="card stack" id="cardsBox"><div class="row between"><h3>💳 البطاقات (التسديد التلقائي)</h3><button class="btn sm dark" id="addCard">+ أضف</button></div>
    ${pm.methods.length ? `<div class="list">${pm.methods.map((c) => `<div class="item"><div class="grow"><b>${esc(c.label)}</b> <span class="small muted num">${esc(c.exp)}</span></div><button class="btn sm danger" data-delcard="${c.id}">احذف</button></div>`).join('')}</div>`
      : '<p class="small muted">الدفع بالتطبيق بالبطاقة فقط. أضف بطاقة ماستر أو فيزا حتى تشترك، والاشتراك يتجدد تلقائياً كل شهر أو أسبوع أو يوم.</p>'}</div>`;
}
function bindCards(after) {
  const a = $('#addCard'); if (a) a.onclick = () => addCardFlow(after);
  $$('[data-delcard]').forEach((b) => (b.onclick = async () => { if (await confirmBox('حذف البطاقة؟', 'أي اشتراك مربوط بيها يوقف تجديده التلقائي.', 'احذف', true)) act(b, () => api('DELETE', `/api/payment-methods/${b.dataset.delcard}`), 'انحذفت').then(after); }));
}

// ───────────── الطالب ─────────────
async function screenStudentHome() {
  loading('الرئيسية');
  const [subs, match, wallet] = await Promise.all([GET('/api/student/subscriptions'), GET('/api/student/match'), GET('/api/wallet')]);
  const todays = subs.filter((s) => s.today);
  const pending = subs.filter((s) => s.status !== 'active');
  let tab = 'best';
  const cats = ['monthly', 'weekly', 'daily'].map((p) => {
    const ls = (match.best || []).filter((l) => (l.plans || []).some((x) => x.plan === p));
    return { p, count: ls.length, min: ls.length ? Math.min(...ls.map((l) => l.plans.find((x) => x.plan === p).price)) : null };
  });
  const todayCard = (s) => {
    const go_ = s.today_status.go, ret = s.today_status.return;
    const active = ret && go_.trip_status === 'completed' ? ret : go_;
    const dir = active === ret ? 'return' : 'go';
    const time = dir === 'go' ? s.line.depart_time : s.line.return_time;
    let status = `الخط يطلع الساعة <span class="num">${esc(time)}</span>`, cls = '';
    if (active.attendance === 'absent') status = 'مسجّل غياب اليوم';
    else if (active.trip_status === 'started') status = `<span class="pulse"></span> الخط بالطريق ${dir === 'go' ? 'إلك' : '(رجعة)'}`;
    else if (active.trip_status === 'cancelled') { status = 'السايق لغى الرحلة — انضافلك تعويض'; cls = 'bad'; }
    else if (active.trip_status === 'missed' || (active.missed_report && active.missed_report.status === 'approved')) { status = 'الخط ما اجه — انضافلك تعويض'; cls = 'bad'; }
    else if (active.trip_status === 'completed') status = 'الرحلة خلصت';
    if (active.attendance === 'picked') status = `<span class="pulse"></span> إنت بالخط ${dir === 'go' ? '— للجامعة' : '— للبيت'}`;
    if (active.attendance === 'no_show') status = 'السايق وصل وما لگاك — اتصل بيه';
    if (active.attendance === 'arrived') status = `وصلت ${dir === 'go' ? 'الجامعة' : 'البيت'} ✓`;
    const canArrive = ['picked'].includes(active.attendance) || (active.trip_status === 'started' && active.attendance !== 'arrived') || (active.trip_status === 'completed' && active.attendance !== 'arrived' && active.attendance !== 'absent');
    const broken = cls === 'bad';
    return `<section class="today">
      <div class="row between"><span class="muted small">رحلة اليوم · ${dir === 'go' ? 'ذهاب' : 'رجعة'}</span><span class="tag dark" style="background:#333">${esc(s.plan_label)}</span></div>
      <div><h2>${esc(s.line.title)}</h2><div class="muted small">${esc(s.line.driver.name)} · ${esc(s.line.driver.car_model || '')} ${esc(s.line.driver.car_color || '')} · ${esc(s.line.driver.plate || '')}</div></div>
      <div class="status-line">${status}</div>
      ${broken ? `<button class="btn primary" data-alt="${s.id}" data-dir="${dir}">شوف خط بديل لليوم</button>` : `
      <div class="btns">
        <button class="btn primary" data-track="${s.id}">تتبع الخط</button>
        ${canArrive ? `<button class="btn" data-arrive="${s.id}" data-dir="${dir}">✓ وصلت</button>` : active.attendance === 'absent'
          ? `<button class="btn" data-unabsent="${s.id}">رجّعني، رايح</button>` : active.trip_status === 'scheduled' ? `<button class="btn" data-absent="${s.id}">ما رايح اليوم</button>` : '<span></span>'}
      </div>
      <div class="row wrap" style="gap:6px">
        ${active.trip_status === 'scheduled' && active.attendance !== 'absent' && !active.missed_report ? `<button class="btn sm" style="border-color:#666" data-missed="${s.id}" data-dir="${dir}">الخط ما اجه؟</button>` : ''}
        ${active.trip_status !== 'completed' ? `<button class="btn sm" style="border-color:#666" data-alt="${s.id}" data-dir="${dir}">🔁 خط بديل لليوم</button>` : ''}
      </div>`}
    </section>`;
  };
  const draw = () => {
    const list = match[tab] || [];
    shell('', `
      <div class="row between"><div><h1>هلا ${esc(firstName(S.user.name))}</h1><p class="muted small">${esc(S.user.university || '')}</p></div>
        ${wallet.balance ? `<button class="tag green" data-go="#/wallet" style="border:0;font-family:inherit;font-size:13px;cursor:pointer">رصيدك ${iqd(wallet.balance)}</button>` : ''}</div>
      ${todays.map(todayCard).join('')}
      ${pending.map((s) => `<div class="card warn row between"><div><b>${esc(s.line.title)}</b><div class="small">${SUB_STATUS[s.status][0]}</div></div><button class="btn sm" data-go="#/s/subs">التفاصيل</button></div>`).join('')}
      ${!subs.length ? `<div class="card hl stack"><h2>ما عندك خط بعد</h2><p class="muted">اخترنالك خطوط حسب مكان بيتك وجامعتك. اختار واحد واشترك.</p></div>` : ''}
      ${subs.length && !todays.length && !pending.length ? '<div class="card"><p class="muted">ماكو رحلة إلك اليوم.</p></div>' : ''}
      <div class="section-title"><h2>أصناف الخطوط</h2></div>
      <div class="cats">${cats.map((c) => `<button class="cat" data-cat="${c.p}"><b>${PLAN[c.p]}</b><span>${c.count ? linesN(c.count) : 'ماكو خط'}</span><span class="small">${c.min ? `يبدي من <span class="num">${fmt(c.min)}</span>` : '—'}</span></button>`).join('')}</div>
      <div class="section-title"><h2>خطوط مقترحة إلك</h2><button class="btn sm ghost" data-go="#/s/search">الكل</button></div>
      <div class="chips">${[['best', 'الأفضل تطابقاً'], ['nearest', 'الأقرب'], ['cheapest', 'الأرخص'], ['available', 'المتوفر']].map(([k, l]) => `<button class="chip ${tab === k ? 'on' : ''}" data-tab="${k}">${l}</button>`).join('')}</div>
      ${list.length ? list.slice(0, 3).map((l) => lineCard(l)).join('') : empty('🚐', 'ماكو خطوط مناسبة حالياً')}
      <div class="card row between"><div><b>ما لگيت خط يناسبك؟</b><div class="small muted">اطلب خط، وإذا تجمعتوا يوصل للسواق</div></div><button class="btn dark sm" id="reqBtn">اطلب خط</button></div>
      <button class="sos" id="sos">🚨 طوارئ</button>`);
    $$('[data-tab]').forEach((b) => (b.onclick = () => { tab = b.dataset.tab; draw(); }));
    $$('[data-cat]').forEach((b) => (b.onclick = () => { S.searchPlan = b.dataset.cat; go('#/s/search'); }));
    bindLineCards();
    $$('[data-track]').forEach((b) => (b.onclick = () => go(`#/track/${b.dataset.track}`)));
    $$('[data-alt]').forEach((b) => (b.onclick = () => go(`#/alt/${b.dataset.alt}/${b.dataset.dir}`)));
    $$('[data-absent]').forEach((b) => (b.onclick = () => absentSheet(Number(b.dataset.absent), subs.find((s) => s.id == b.dataset.absent), screenStudentHome)));
    $$('[data-unabsent]').forEach((b) => (b.onclick = () => act(b, () => POST('/api/attendance/absent', { subscription_id: Number(b.dataset.unabsent), direction: 'both', undo: true }), 'تم — السايق يعرف إنك رايح').then(screenStudentHome)));
    $$('[data-arrive]').forEach((b) => (b.onclick = () => act(b, () => POST('/api/attendance/arrived', { subscription_id: Number(b.dataset.arrive), direction: b.dataset.dir }), 'وصلّنا الخبر لأهلك ✓').then(screenStudentHome)));
    $$('[data-missed]').forEach((b) => (b.onclick = () => missedFlow(b, Number(b.dataset.missed), b.dataset.dir)));
    $('#reqBtn').onclick = () => requestSheet();
    $('#sos').onclick = sosFlow;
  };
  draw();
}

async function missedFlow(btn, subId, dir) {
  if (!(await confirmBox('الخط ما اجه؟', 'إذا فات وقت الخط بـ 20 دقيقة والسايق ما تحرك، ينضافلك تعويض تلقائي وتطلعلك خطوط بديلة.', 'بلّغ'))) return;
  const r = await act(btn, () => POST('/api/missed', { subscription_id: subId, direction: dir }));
  if (!r) return;
  if (r.status === 'approved') toast(`انضافلك ${fmt(r.credit)} د.ع تعويض`);
  else toast('البلاغ وصل للإدارة، السايق يگول إنه تحرك');
  go(`#/alt/${subId}/${dir}`);
}

function absentSheet(subId, sub, after) {
  const t = S.meta.today;
  const hasRet = sub && sub.line && sub.line.return_time;
  openModal(`<h2>تسجيل غياب</h2>
    <label class="f">اليوم<input type="date" id="d" value="${t}" min="${t}"></label>
    ${hasRet ? `<div class="seg" id="dir"><button data-d="both" class="on">ذهاب ورجعة</button><button data-d="go">ذهاب بس</button><button data-d="return">رجعة بس</button></div>` : ''}
    <p class="small muted">السايق وأهلك يوصلهم إشعار.</p>
    <div class="btns"><button class="btn ghost" data-close>رجوع</button><button class="btn dark" id="ok">سجّل الغياب</button></div>`, (m) => {
    let dir = 'both';
    $$('[data-d]', m).forEach((b) => (b.onclick = () => { dir = b.dataset.d; $$('[data-d]', m).forEach((x) => x.classList.toggle('on', x === b)); }));
    $('#ok', m).onclick = (e) => act(e.target, async () => { await POST('/api/attendance/absent', { subscription_id: subId, date: $('#d', m).value, direction: dir }); closeModal(); after && after(); }, 'تم تسجيل الغياب');
  });
}

function requestSheet() {
  const u = S.user, meta = S.meta;
  openModal(`<h2>اطلب خط</h2><p class="small muted">نجمع الطلبات المتشابهة، ولما يصيرون 3 أو أكثر نبلغ السواق. وإذا انفتح خط يناسبك يوصلك إشعار.</p>
    <form class="form" id="rf">
      <label class="f">المنطقة<select name="area">${meta.areas.map((a) => `<option ${a.name === u.area ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select></label>
      <label class="f">الجامعة<select name="university">${meta.universities.map((x) => `<option ${x.name === u.university ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
      <div class="grid2"><label class="f">وقت الدوام<input type="time" name="depart_time" value="08:00" required></label>
      <label class="f">نوع الاشتراك<select name="plan"><option value="monthly">شهري</option><option value="weekly">أسبوعي</option><option value="daily">يومي</option></select></label></div>
      <label class="f">أعلى سعر تدفعه (اختياري)<input type="number" name="max_price" placeholder="100000"></label>
      ${u.gender === 'female' ? '<label class="check"><input type="checkbox" name="girls_only"> أريد خط بنات فقط</label>' : ''}
      <button class="btn primary block" type="submit">ارسل الطلب</button>
    </form>`, (m) => {
    const f = $('#rf', m);
    f.onsubmit = (e) => {
      e.preventDefault();
      const v = Object.fromEntries(new FormData(f));
      act(f.querySelector('button'), async () => {
        const r = await POST('/api/requests', { ...v, max_price: v.max_price ? Number(v.max_price) : null, girls_only: !!v.girls_only });
        closeModal(); toast(r.group_count > 1 ? `وصل طلبك — ${riders(r.group_count)} يريدون نفس الخط` : 'وصل طلبك، راح نبلغك أول ما ينفتح خط');
      });
    };
  });
}

async function sosFlow() {
  if (!(await confirmBox('نداء طوارئ', 'راح ندز موقعك ومعلومات السايق لأهلك ولإدارة المسار فوراً.', 'ارسل النداء', true))) return;
  let pos = {};
  try { pos = await getPos(6000); } catch (e) { /* نرسل بدون موقع */ }
  await act(null, () => POST('/api/sos', pos), 'وصل النداء لأهلك وللإدارة');
}

async function screenSearch() {
  loading('دوّر على خط');
  const meta = S.meta, u = S.user;
  const q = { university: u.university || '', time: '', plan: S.searchPlan || '', lat: '', lng: '', tab: 'best' };
  S.searchPlan = null;
  let data = null;
  const load = async () => {
    const p = new URLSearchParams({ university: q.university || 'all', time: q.time, plan: q.plan, lat: q.lat, lng: q.lng });
    data = await GET('/api/student/match?' + p);
  };
  const draw = () => {
    const list = data[q.tab] || [];
    shell('دوّر على خط', `
      <div class="card form">
        <label class="f">الجامعة<select id="uni"><option value="">كل الجامعات</option>${meta.universities.map((x) => `<option ${x.name === q.university ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
        <div class="grid2">
          <label class="f">وقت الدوام<input type="time" id="time" value="${q.time}"></label>
          <label class="f">من وين<select id="from"><option value="home" ${!q.lat ? 'selected' : ''}>من البيت</option><option value="here" ${q.lat ? 'selected' : ''}>موقعي الحالي</option></select></label>
        </div>
        <div class="seg" id="plan">${[['', 'الكل'], ['monthly', 'شهري'], ['weekly', 'أسبوعي'], ['daily', 'يومي']].map(([k, l]) => `<button data-p="${k}" class="${q.plan === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      </div>
      <div class="chips">${[['best', 'الأفضل تطابقاً'], ['nearest', 'الأقرب'], ['cheapest', 'الأرخص'], ['available', 'المتوفر']].map(([k, l]) => `<button class="chip ${q.tab === k ? 'on' : ''}" data-tab="${k}">${l} <span class="num">${(data[k] || []).length}</span></button>`).join('')}</div>
      ${list.length ? list.map((l) => lineCard(l)).join('') : empty('🔍', 'ماكو خط بهذي المواصفات', '<button class="btn dark" id="req2" style="margin-top:12px">اطلب خط</button>')}
      ${list.length ? '<div class="card row between"><b>ما لگيت المناسب؟</b><button class="btn dark sm" id="req1">اطلب خط</button></div>' : ''}`);
    const reload = async () => { await act(null, load); draw(); };
    $('#uni').onchange = (e) => { q.university = e.target.value; reload(); };
    $('#time').onchange = (e) => { q.time = e.target.value; reload(); };
    $('#from').onchange = async (e) => {
      if (e.target.value === 'here') { try { const p = await getPos(); q.lat = p.lat; q.lng = p.lng; } catch (er) { toast(er.message, true); e.target.value = 'home'; return; } }
      else { q.lat = ''; q.lng = ''; }
      reload();
    };
    $$('[data-p]').forEach((b) => (b.onclick = () => { q.plan = b.dataset.p; reload(); }));
    $$('[data-tab]').forEach((b) => (b.onclick = () => { q.tab = b.dataset.tab; draw(); }));
    bindLineCards();
    ['req1', 'req2'].forEach((id) => { const b = $('#' + id); if (b) b.onclick = requestSheet; });
  };
  await load(); draw();
}

async function screenLine(id) {
  loading('تفاصيل الخط');
  const l = await GET(`/api/lines/${id}`);
  const d = l.driver;
  const role = S.user.role;
  let plan = (l.plans[0] || {}).plan;
  let pickup = S.user.home_lat ? { lat: S.user.home_lat, lng: S.user.home_lng } : null;
  shell(l.title, `
    <div class="card stack">
      <div class="row">
        ${d.face_photo ? `<img class="avatar lg" src="${imgUrl(d.face_photo)}" alt="">` : '<div class="avatar lg"></div>'}
        <div class="grow"><h2>${esc(d.name)}</h2>
          <div class="row wrap small" style="gap:6px">${d.verified ? '<span class="verified">✓ سايق موثّق (هوية + صورة + سيارة)</span>' : '<span class="tag red">غير موثّق</span>'}</div>
          <div>${stars(d.rating, d.rating_count)}${d.missed_count ? ` <span class="tag red">فاتته ${d.missed_count} رحلة</span>` : ''}</div></div>
      </div>
      ${d.car_photo ? `<img src="${imgUrl(d.car_photo)}" alt="" style="width:100%;max-height:200px;object-fit:cover;border-radius:8px;border:1px solid var(--line)">` : ''}
      <div class="meta"><span>🚐 <b>${esc(d.car_model || '')}</b> ${esc(d.car_color || '')}</span><span>لوحة <b>${esc(d.plate || '')}</b></span></div>
    </div>
    <div class="card stack">
      <h3>${esc(l.area)} ← ${esc(l.university)}</h3>
      <div class="meta"><span>الانطلاق <b class="num">${esc(l.depart_time)}</b></span>${l.return_time ? `<span>الرجعة <b class="num">${esc(l.return_time)}</b></span>` : ''}<span>💺 باقي <b>${l.seats_left}</b> من ${l.seats}</span>
        <span>${GENDER_POLICY[l.gender_policy]}</span><span>${AUDIENCE[l.audience || 'all']}</span></div>
      <div class="small muted">الأيام: ${String(l.days).split(',').map((x) => DAYS[x]).join('، ')}</div>
      <div class="map" id="lmap"></div>
      ${role === 'student' ? '<p class="small muted">📍 نقطة صعودك: اضغط على الخريطة حتى تغيرها</p>' : ''}
    </div>
    ${role === 'student' ? `
    <div class="card form">
      <h3>اختار نوع الاشتراك</h3>
      <div class="stack" id="plans">${l.plans.map((p) => `<label class="card tight row between" style="cursor:pointer"><span class="row"><input type="radio" name="plan" value="${p.plan}" ${p.plan === plan ? 'checked' : ''} style="width:20px;height:20px"> <b>${p.label}</b></span><span class="price">${iqd(p.price)}</span></label>`).join('')}</div>
      <label class="f">يبدي من<input type="date" id="start" value="${S.meta.today}" min="${S.meta.today}"></label>
      <div class="f"><span class="small" style="font-weight:500">💳 الدفع بالبطاقة (ماستر أو فيزا)</span></div>
      ${S.meta.payments === false ? '<p class="small">الدفع بالبطاقة راح يتفعل قريباً، وبعدها تكدر تشترك.</p>' : `<div id="cardBox" class="stack"></div>
      <button class="btn primary block" id="sub">${l.seats_left ? 'اشترك' : 'سجّلني بقائمة الانتظار'}</button>
      <p class="small muted" id="payNote"></p>`}
    </div>` : ''}
    <div class="section-title"><h2>آراء الطلاب</h2></div>
    ${l.reviews.length ? `<div class="card list">${l.reviews.map((r) => `<div class="item"><div class="grow"><div class="row between"><b>${esc(r.name)}</b><span class="stars">${'★'.repeat(r.stars)}</span></div>${r.comment ? `<p class="small">${esc(r.comment)}</p>` : ''}</div></div>`).join('')}</div>` : '<p class="muted small">ماكو تقييمات بعد.</p>'}
    <button class="btn ghost sm" id="rep">بلّغ عن مشكلة بهذا الخط</button>`, { back: true });
  const m = makeMap($('#lmap'), [l.start_lat, l.start_lng], 12);
  if (m) {
    L.marker([l.start_lat, l.start_lng], { icon: pinIcon('stop', 'ب') }).addTo(m).bindTooltip('بداية الخط');
    L.marker([l.uni_lat, l.uni_lng], { icon: pinIcon('uni', '🎓') }).addTo(m).bindTooltip(l.university);
    roadLine(m, [{ lat: l.start_lat, lng: l.start_lng }, { lat: l.uni_lat, lng: l.uni_lng }], '#8a8577');
    const bounds = L.latLngBounds([[l.start_lat, l.start_lng], [l.uni_lat, l.uni_lng]]);
    let mk = null;
    const setP = (p) => { pickup = p; if (!mk) mk = L.marker([p.lat, p.lng], { icon: pinIcon('me', '') }).addTo(m).bindTooltip('نقطة صعودك'); else mk.setLatLng([p.lat, p.lng]); };
    if (pickup) { setP(pickup); bounds.extend([pickup.lat, pickup.lng]); }
    m.fitBounds(bounds, { padding: [30, 30], animate: false });
    if (role === 'student') m.on('click', (e) => setP({ lat: e.latlng.lat, lng: e.latlng.lng }));
  }
  let cardId = null;
  const drawPay = async () => {
    const box = $('#cardBox'); if (!box) return;
    $('#payNote').textContent = `المبلغ ينسحب من البطاقة لما يوافق السايق، وبعدها يتجدد ${RENEW_TXT[plan]} تلقائياً (تكدر توقف التجديد بأي وقت). إذا عندك رصيد تعويض ينخصم أولاً.`;
    const pm = await GET('/api/payment-methods');
    if (pm.methods.length && !pm.methods.some((c) => c.id === cardId)) cardId = pm.methods[0].id;
    box.innerHTML = (pm.methods.length ? pm.methods.map((c) => `<label class="card tight row" style="cursor:pointer"><input type="radio" name="card" value="${c.id}" ${c.id === cardId ? 'checked' : ''} style="width:20px;height:20px"> <b>💳 ${esc(c.label)}</b></label>`).join('') : '<p class="small muted">ما عندك بطاقة بعد — ضيف بطاقة حتى تشترك.</p>')
      + `<button type="button" class="btn ${pm.methods.length ? 'ghost sm' : 'dark'}" id="addCard2">+ أضف بطاقة</button>`;
    $$('input[name=card]', box).forEach((r) => (r.onchange = () => (cardId = Number(r.value))));
    $('#addCard2').onclick = () => addCardFlow((c) => { cardId = c.id; drawPay(); });
  };
  drawPay();
  $$('input[name=plan]').forEach((r) => (r.onchange = () => { plan = r.value; drawPay(); }));
  const sb = $('#sub');
  if (sb) sb.onclick = () => act(sb, async () => {
    if (!cardId) throw new Error('أضف بطاقة ماستر أو فيزا أولاً');
    const r = await POST('/api/subscriptions', { line_id: l.id, plan, start_date: $('#start').value, pickup_lat: pickup && pickup.lat, pickup_lng: pickup && pickup.lng, payment_method_id: cardId });
    toast(r.status === 'waitlist' ? 'الخط ممتلئ — انضفت لقائمة الانتظار' : 'وصل طلبك للسايق — أول ما يوافق ينسحب المبلغ من البطاقة');
    go('#/s/subs');
  });
  $('#rep').onclick = () => reportSheet(l.id);
}

function reportSheet(lineId) {
  openModal(`<h2>بلاغ</h2><form class="form" id="rf">
    <select name="kind"><option value="driver">مشكلة بالسايق</option><option value="student">مشكلة براكب</option><option value="app">مشكلة بالتطبيق</option><option value="other">غير شي</option></select>
    <textarea name="body" rows="4" placeholder="اكتب شنو صار" required></textarea>
    <button class="btn dark block">ارسل</button></form>`, (m) => {
    const f = $('#rf', m);
    f.onsubmit = (e) => { e.preventDefault(); act(f.querySelector('button'), async () => { await POST('/api/reports', { kind: f.kind.value, body: f.body.value, line_id: lineId }); closeModal(); }, 'وصل البلاغ للإدارة'); };
  });
}

async function screenSubs() {
  loading('خطوطي');
  const [subs, reqs] = await Promise.all([GET('/api/student/subscriptions'), GET('/api/student/requests')]);
  shell('خطوطي', `
    ${subs.length ? subs.map((s) => {
      const [st, c] = SUB_STATUS[s.status];
      return `<div class="card stack">
        <div class="row between"><h3>${esc(s.line.title)}</h3><span class="tag ${c}">${st}</span></div>
        <div class="meta"><span><b>${esc(s.plan_label)}</b> · ${iqd(s.price)}</span><span>من <b class="num">${s.start_date}</b> إلى <b class="num">${s.end_date}</b></span>
          ${s.status === 'active' ? (s.paid ? '<span class="tag green">مدفوع</span>' : '<span class="tag amber">بانتظار الدفع 💳</span>') : ''}${s.is_alternate ? '<span class="tag blue">خط بديل</span>' : ''}</div>
        <div class="small muted">${esc(s.line.driver.name)} · ${esc(s.line.driver.car_model || '')} · ${stars(s.line.driver.rating)}</div>
        ${autopayLine(s)}
        <div class="row wrap" style="gap:6px">
          ${s.status === 'active' ? `<button class="btn sm dark" data-track="${s.id}">تتبع</button><button class="btn sm" data-absent="${s.id}">غياب</button><button class="btn sm" data-alt="${s.id}" data-dir="go">🔁 خط بديل</button>` : ''}
          ${s.status === 'active' && !s.rated_this_week && s.start_date <= S.meta.today ? `<button class="btn sm" data-rate="${s.line.id}">قيّم السايق</button>` : ''}
          <button class="btn sm ghost" data-line="${s.line.id}">الخط</button>
          <button class="btn sm danger" data-cancel="${s.id}">إلغاء</button>
        </div></div>`;
    }).join('') : empty('🎟️', 'ما عندك اشتراكات', '<button class="btn primary" data-go="#/s/search" style="margin-top:12px">دوّر على خط</button>')}
    <div class="section-title"><h2>طلبات الخطوط</h2><button class="btn sm dark" id="req">طلب جديد</button></div>
    ${reqs.length ? reqs.map((r) => `<div class="card stack">
      <div class="row between"><b>${esc(r.area)} ← ${esc(r.university)}</b>${r.status === 'fulfilled' ? '<span class="tag green">انفتح خط</span>' : '<span class="tag amber">ينتظر</span>'}</div>
      <div class="meta"><span>الساعة <b class="num">${esc(r.depart_time)}</b></span><span>${PLAN[r.plan]}</span>${r.status === 'open' ? `<span>${r.waiting_with > 1 ? `وياك <b>${riders(r.waiting_with - 1)}</b>` : 'إنت أول واحد يطلبه'}</span>` : ''}</div>
      <div class="row" style="gap:6px">${r.line ? `<button class="btn sm primary" data-line="${r.line.id}">شوف الخط</button>` : ''}<button class="btn sm ghost" data-delreq="${r.id}">احذف</button></div>
    </div>`).join('') : '<p class="muted small">ما عندك طلبات.</p>'}`);
  bindLineCards();
  $$('[data-track]').forEach((b) => (b.onclick = () => go(`#/track/${b.dataset.track}`)));
  $$('[data-absent]').forEach((b) => (b.onclick = () => absentSheet(Number(b.dataset.absent), subs.find((s) => s.id == b.dataset.absent), screenSubs)));
  $$('[data-rate]').forEach((b) => (b.onclick = () => rateSheet(Number(b.dataset.rate), screenSubs)));
  $$('[data-alt]').forEach((b) => (b.onclick = () => go(`#/alt/${b.dataset.alt}/${b.dataset.dir}`)));
  bindAutopay(subs, screenSubs);
  $$('[data-cancel]').forEach((b) => (b.onclick = async () => { if (await confirmBox('إلغاء الاشتراك؟', (subs.find((x) => x.id == b.dataset.cancel) || {}).paid ? 'المقعد راح ينعطي لغيرك. المبلغ المدفوع ما يرجع تلقائياً، وأي استرجاع تقرره الإدارة.' : 'المقعد راح ينعطي لغيرك.', 'ألغي', true)) act(b, () => POST(`/api/subscriptions/${b.dataset.cancel}/cancel`), 'انلغى').then(screenSubs); }));
  $$('[data-delreq]').forEach((b) => (b.onclick = () => act(b, () => api('DELETE', `/api/requests/${b.dataset.delreq}`), 'انحذف').then(screenSubs)));
  $('#req').onclick = requestSheet;
}

function rateSheet(lineId, after) {
  const v = { stars: 0, punctuality: 0, safety: 0, cleanliness: 0 };
  const row = (k, l) => `<div class="row between"><span>${l}</span><div class="star-pick" data-k="${k}">${[1, 2, 3, 4, 5].map((i) => `<button type="button" data-v="${i}">★</button>`).join('')}</div></div>`;
  openModal(`<h2>قيّم السايق هذا الأسبوع</h2>
    ${row('stars', '<b>التقييم العام</b>')}${row('punctuality', 'الالتزام بالوقت')}${row('safety', 'السياقة والأمان')}${row('cleanliness', 'نظافة السيارة')}
    <textarea id="cm" rows="3" placeholder="ملاحظة (اختياري)"></textarea>
    <button class="btn primary block" id="ok">ارسل التقييم</button>`, (m) => {
    $$('.star-pick', m).forEach((g) => $$('button', g).forEach((b) => (b.onclick = () => {
      v[g.dataset.k] = Number(b.dataset.v);
      $$('button', g).forEach((x) => x.classList.toggle('on', Number(x.dataset.v) <= v[g.dataset.k]));
    })));
    $('#ok', m).onclick = (e) => {
      if (!v.stars) return toast('اختار التقييم العام', true);
      act(e.target, async () => { await POST('/api/ratings', { line_id: lineId, ...v, comment: $('#cm', m).value }); closeModal(); after && after(); }, 'شكراً على تقييمك');
    };
  });
}

// التتبع (للطالب وولي الأمر)
async function screenTrack(subId) {
  loading('تتبع الخط');
  const role = S.user.role;
  let data = await GET(`/api/track/${subId}`);
  shell('تتبع الخط', `<div class="map full" id="tmap"></div><main class="page" id="tinfo"></main>`, { back: true, raw: true });
  const m = makeMap($('#tmap'), [data.line.start_lat, data.line.start_lng], 13);
  const layers = { driver: null, me: null, live: null, uni: null, stops: [], route: null };
  let sharing = false, lastRouteKey = '', fitted = false;
  if (m) layers.uni = L.marker([data.line.uni_lat, data.line.uni_lng], { icon: pinIcon('uni', '🎓') }).addTo(m).bindTooltip(data.line.university);
  const drawMap = () => {
    if (!m) return;
    const d = data.driver.live, p = data.student.pickup, live = data.student.live;
    if (d) { if (!layers.driver) layers.driver = L.marker([d.lat, d.lng], { icon: pinIcon('car', '🚐'), zIndexOffset: 1000 }).addTo(m); else layers.driver.setLatLng([d.lat, d.lng]); }
    if (p && p.lat != null && !layers.me) layers.me = L.marker([p.lat, p.lng], { icon: pinIcon('mine', '★') }).addTo(m).bindTooltip('نقطة صعودك');
    if (live && sharing) { if (!layers.live) layers.live = L.circleMarker([live.lat, live.lng], { radius: 7, color: '#fff', weight: 3, fillColor: '#1f4e79', fillOpacity: 1 }).addTo(m); else layers.live.setLatLng([live.lat, live.lng]); }
    layers.stops.forEach((s) => s.remove()); layers.stops = [];
    if (data.route) data.route.stops.filter((s) => !s.me).forEach((s) => layers.stops.push(L.marker([s.lat, s.lng], { icon: pinIcon('stop', s.seq) }).addTo(m)));
    if (data.route && d) {
      const pts = [d, ...data.route.stops.map((s) => ({ lat: s.lat, lng: s.lng })), ...(data.route.end ? [data.route.end] : [])];
      const key = pts.map((x) => x.lat.toFixed(3) + x.lng.toFixed(3)).join();
      if (key !== lastRouteKey) { lastRouteKey = key; roadLine(m, pts).then((pl) => { if (layers.route) layers.route.remove(); layers.route = pl; }); }
    }
    if (!fitted) {
      const b = L.latLngBounds([[data.line.uni_lat, data.line.uni_lng]]);
      if (d) b.extend([d.lat, d.lng]); if (p && p.lat != null) b.extend([p.lat, p.lng]);
      m.fitBounds(b, { padding: [40, 40], maxZoom: 15, animate: false }); fitted = true;
    }
  };
  const drawInfo = () => {
    const t = data.trip, ms = data.my_stop;
    let head;
    if (data.attendance === 'arrived') head = `<div class="card good"><h2>وصل${role === 'parent' ? '/ت' : 'ت'} بالسلامة ✓</h2></div>`;
    else if (data.attendance === 'absent') head = `<div class="card"><h2>مسجّل غياب بهذي الرحلة</h2></div>`;
    else if (data.attendance === 'no_show') head = `<div class="card warn"><h2>السايق وصل وما لگى الراكب</h2><p>اتصل بالسايق حتى تتفاهمون.</p></div>`;
    else if (!t) head = `<div class="card"><h2>الخط ما تحرك بعد</h2><p class="muted">موعد ${data.direction === 'go' ? 'الذهاب' : 'الرجعة'}: <span class="num">${esc(data.direction === 'go' ? data.line.depart_time : data.line.return_time)}</span> — الصفحة تتحدث تلقائياً</p></div>`;
    else if (data.attendance === 'picked') head = `<div class="card hl"><div class="status-line"><span class="pulse"></span>${role === 'parent' ? 'صاعد/ة بالخط' : 'إنت بالخط'} — بالطريق ${data.direction === 'go' ? 'للجامعة' : 'للبيت'}</div></div>`;
    else if (ms) head = `<div class="card hl"><div class="row between"><div><div class="status-line"><span class="pulse"></span>الخط جاي</div><p class="muted small">${data.stops_before_me ? `${role === 'parent' ? 'قبله' : 'قبلك'} ${riders(data.stops_before_me)}` : role === 'parent' ? 'هو الجاي' : 'إنت الجاي'}</p></div><div style="text-align:center"><div style="font-size:30px;font-weight:800" class="num">${ms.eta_min}</div><div class="small muted">دقيقة تقريباً</div></div></div></div>`;
    else head = `<div class="card"><div class="status-line"><span class="pulse"></span>الرحلة بالطريق</div></div>`;
    const d = data.driver;
    $('#tinfo').innerHTML = `${head}
      <div class="card row">
        ${d.face_photo ? `<img class="avatar" src="${imgUrl(d.face_photo)}" alt="">` : '<div class="avatar"></div>'}
        <div class="grow"><b>${esc(d.name)}</b> ${d.verified ? '<span class="verified">✓</span>' : ''}<div class="small muted">${esc(d.car_model || '')} ${esc(d.car_color || '')} · <span>${esc(d.plate || '')}</span></div></div>
        <a class="btn sm" href="tel:${esc(d.phone)}">📞 اتصل</a>
      </div>
      ${role === 'student' ? `<div class="btns">
        <button class="btn ${sharing ? 'dark' : ''}" id="share">${sharing ? '📍 موقعك يتشارك' : '📍 شارك موقعي'}</button>
        ${data.trip && data.attendance !== 'arrived' ? `<button class="btn primary" id="arrive">✓ وصلت</button>` : '<span></span>'}
      </div>
      <button class="sos" id="sos">🚨 طوارئ</button>` : ''}
      ${data.driver.live ? `<p class="small muted">آخر تحديث لموقع السايق: ${ago(data.driver.live.at)}</p>` : ''}`;
    const sh = $('#share'); if (sh) sh.onclick = toggleShare;
    const ar = $('#arrive'); if (ar) ar.onclick = () => act(ar, async () => { await POST('/api/attendance/arrived', { subscription_id: Number(subId), direction: data.direction }); await refresh(); }, 'وصّلنا الخبر لأهلك ✓');
    const so = $('#sos'); if (so) so.onclick = sosFlow;
  };
  const toggleShare = () => {
    if (DEMO) {
      sharing = !sharing;
      if (sharing) { const p = DEMO.pos(S.user); POST('/api/location', p).catch(() => {}); data.student.live = p; drawMap(); toast('السايق يشوف موقعك هسه (موقع تجريبي)'); }
      drawInfo(); return;
    }
    if (sharing) { navigator.geolocation.clearWatch(S.watchId); S.watchId = null; sharing = false; drawInfo(); return; }
    if (!navigator.geolocation) return toast('الجهاز ما يدعم الموقع', true);
    let last = 0;
    S.watchId = navigator.geolocation.watchPosition((p) => {
      if (Date.now() - last < 8000) return; last = Date.now();
      POST('/api/location', { lat: p.coords.latitude, lng: p.coords.longitude }).catch(() => {});
      data.student.live = { lat: p.coords.latitude, lng: p.coords.longitude }; drawMap();
    }, () => { toast('ما گدرنا ناخذ موقعك', true); sharing = false; drawInfo(); }, { enableHighAccuracy: true });
    sharing = true; drawInfo(); toast('السايق يشوف موقعك هسه');
  };
  const refresh = async () => { try { data = await GET(`/api/track/${subId}`); drawMap(); drawInfo(); } catch (e) { /* شبكة ضعيفة */ } };
  drawMap(); drawInfo();
  every(5000, refresh);
}
function ago(at) {
  if (!at) return '';
  const s = Math.max(0, Math.round((Date.now() - Date.parse(String(at).replace(' ', 'T') + 'Z')) / 1000));
  if (s < 60) return 'هسه'; if (s < 3600) return `قبل ${plural(Math.floor(s / 60), 'دقيقة', 'دقيقتين', 'دقايق', 'دقيقة')}`; if (s < 86400) return `قبل ${plural(Math.floor(s / 3600), 'ساعة', 'ساعتين', 'ساعات', 'ساعة')}`; return `قبل ${plural(Math.floor(s / 86400), 'يوم', 'يومين', 'أيام', 'يوم')}`;
}

async function screenAlternates(subId, dir) {
  loading('خط بديل');
  const [alts, w] = await Promise.all([GET(`/api/subscriptions/${subId}/alternates?direction=${dir}`), GET('/api/wallet')]);
  const credit = w.balance;
  const toPay = (p) => Math.max(0, p - credit);
  shell('خط بديل لليوم', `
    <div class="card warn"><b>خط بديل ليوم واحد (${dir === 'go' ? 'الذهاب' : 'الرجعة'})</b><p class="small">الحجز لليوم بس وما يتجدد، واشتراكك بخطك الأصلي يبقى مثل ما هو${credit ? `. تعويضك <b>${fmt(credit)} د.ع</b> يروح للخط البديل وينخصم من سعره` : ''}.</p></div>
    ${alts.length ? alts.map((a) => `${lineCard({ ...a, price: a.day_price, plan: 'daily' }, { score: false })}
      <div class="row" style="gap:8px;margin-top:-6px"><span class="small muted grow">${a.time_diff_min > 0 ? `يطلع بعد خطك بـ ${a.time_diff_min} دقيقة` : a.time_diff_min < 0 ? `يطلع قبل خطك بـ ${-a.time_diff_min} دقيقة` : 'نفس الوقت'}</span>
      <button class="btn primary sm" data-book="${a.id}" data-price="${a.day_price}">${credit ? (toPay(a.day_price) ? `احجز اليوم — تدفع ${fmt(toPay(a.day_price))}` : 'احجز اليوم — مجاناً من التعويض') : `احجز اليوم بـ ${fmt(a.day_price)}`}</button></div>`).join('')
      : empty('😕', 'ماكو خط بديل متوفر هسه', '<button class="btn dark" id="req" style="margin-top:12px">اطلب خط</button>')}`, { back: true });
  bindLineCards();
  $$('[data-book]').forEach((b) => (b.onclick = async (e) => {
    e.stopPropagation();
    const price = Number(b.dataset.price);
    if (!(await confirmBox('حجز خط بديل لليوم', `مقعد لليوم بس، وخطك الأصلي يبقى.${credit ? ` ينخصم ${fmt(Math.min(credit, price))} من تعويضك` : ''}${toPay(price) ? ` وينسحب ${fmt(toPay(price))} من البطاقة.` : ' وما ينسحب شي من البطاقة.'}`, 'احجز'))) return;
    act(b, async () => POST('/api/subscriptions', { line_id: Number(b.dataset.book), plan: 'daily', is_alternate: true, payment_method_id: await firstCardOrAsk() }), 'انحجز الخط البديل لليوم ✓').then((r) => r && go('#/s/home'));
  }));
  const rq = $('#req'); if (rq) rq.onclick = requestSheet;
}

async function screenWallet() {
  loading('الرصيد');
  const w = await GET('/api/wallet');
  shell('رصيد التعويض', `
    <div class="stat brand"><div class="k">رصيدك</div><div class="v">${iqd(w.balance)}</div></div>
    <p class="small muted">إذا الخط ما اجه أو السايق لغى الرحلة، تنضاف قيمة الرحلة لرصيدك وتروح للخط البديل لليوم. إذا ما حجزت بديل، تنخصم من دفعتك الجاية.</p>
    <div class="card list">${w.tx.length ? w.tx.map((t) => `<div class="item"><div class="grow"><b>${esc(t.reason)}</b><div class="small muted num">${esc(localTime(t.created_at))}</div></div><b class="num" style="color:${t.amount > 0 ? 'var(--green)' : 'var(--red)'}">${t.amount > 0 ? '+' : ''}${fmt(t.amount)}</b></div>`).join('') : '<p class="muted">ماكو حركات.</p>'}</div>`, { back: true });
}

// ───────────── السايق ─────────────
function driverGate() {
  const d = S.user.driver;
  if (d.status === 'approved') return null;
  return d.status === 'pending'
    ? `<div class="card warn stack"><h2>حسابك بانتظار التوثيق</h2><p>الإدارة تراجع هويتك وصورتك وصورة السيارة. أول ما يتوثق يوصلك إشعار وتكدر تضيف خطوطك.</p></div>`
    : `<div class="card bad stack"><h2>ما انقبل التوثيق</h2><p>السبب: ${esc(d.reject_reason || '')}</p><button class="btn dark" data-go="#/account">ارفع الوثائق مرة ثانية</button></div>`;
}

async function screenDriverToday() {
  loading('اليوم');
  S.user = await GET('/api/me');
  const gate = driverGate();
  if (gate) { shell('اليوم', gate); return; }
  const t = await GET('/api/driver/today');
  const dirBlock = (line, dir, x) => {
    const trip = x.trip, st = trip ? trip.status : 'scheduled';
    const exp = x.passengers.filter((p) => p.status !== 'absent');
    const abs = x.passengers.filter((p) => p.status === 'absent');
    return `<div class="card tight stack">
      <div class="row between"><b>${dir === 'go' ? 'الذهاب' : 'الرجعة'} · <span class="num">${esc(x.time)}</span></b><span class="tag ${st === 'started' ? 'amber' : st === 'completed' ? 'green' : st === 'cancelled' || st === 'missed' ? 'red' : ''}">${TRIP_TXT[st]}</span></div>
      <div class="small">رايحين: <b>${exp.length}</b>${abs.length ? ` · غايبين: <b>${abs.length}</b> (${abs.map((p) => esc(p.name)).join('، ')})` : ''}</div>
      ${line.runs_today ? `<div class="btns">
        ${st === 'scheduled' || st === 'missed' ? `<button class="btn primary" data-start="${line.id}" data-dir="${dir}">ابدي الرحلة</button><button class="btn danger" data-cancel="${line.id}" data-dir="${dir}">ما اكدر اليوم</button>` : ''}
        ${st === 'started' ? `<button class="btn dark" data-trip="${trip.id}">افتح الرحلة</button>` : ''}
      </div>` : ''}
    </div>`;
  };
  shell('', `
    <div class="row between"><div><h1>هلا ${esc(firstName(S.user.name))}</h1><p class="muted small num">${t.date}</p></div><span class="verified">✓ موثّق</span></div>
    ${t.lines.length ? t.lines.map((l) => `<section class="card stack">
      <div class="row between"><h2>${esc(l.title)}</h2>${l.runs_today ? '' : '<span class="tag">ما يشتغل اليوم</span>'}</div>
      ${Object.entries(l.directions).map(([dir, x]) => dirBlock(l, dir, x)).join('')}
      <details><summary class="small muted">الركاب (${l.directions.go.passengers.length})</summary>
        <div class="list">${l.directions.go.passengers.map((p) => `<div class="item"><div class="grow"><b>${esc(p.name)}</b> ${p.is_alternate ? '<span class="tag blue">بديل</span>' : ''}<div class="small muted">${PLAN[p.plan]}</div></div><span class="tag">${ATT_TXT[p.status] || 'متوقع'}</span><a class="btn sm ghost" href="tel:${esc(p.phone)}">📞</a></div>`).join('') || '<p class="muted small">ماكو ركاب</p>'}</div>
      </details>
    </section>`).join('') : empty('🚐', 'ما عندك خطوط بعد', '<button class="btn primary" data-go="#/d/line-new" style="margin-top:12px">أضف خطك الأول</button>')}`);
  $$('[data-go]').forEach((b) => (b.onclick = () => go(b.dataset.go)));
  $$('[data-start]').forEach((b) => (b.onclick = () => act(b, async () => {
    let pos = {}; try { pos = await getPos(6000); } catch (e) { /* بدون موقع */ }
    const r = await POST('/api/trips/start', { line_id: Number(b.dataset.start), direction: b.dataset.dir, ...pos });
    go(`#/d/trip/${r.trip.id}`);
  }, 'بدت الرحلة — الطلاب وأهاليهم وصلهم إشعار')));
  $$('[data-trip]').forEach((b) => (b.onclick = () => go(`#/d/trip/${b.dataset.trip}`)));
  $$('[data-cancel]').forEach((b) => (b.onclick = () => openModal(`<h2>إلغاء رحلة اليوم</h2>
    <p class="small muted">الطلاب ياخذون تعويض تلقائي ينخصم من اشتراكهم الجاي، ويطلعلهم خط بديل. حاول تقلل الإلغاء لأن يأثر على ظهورك بالبحث.</p>
    <select id="rs"><option>السيارة عاطلة</option><option>ظرف صحي</option><option>ظرف عائلي</option><option>زحام / قطع طريق</option></select>
    <div class="btns"><button class="btn ghost" data-close>رجوع</button><button class="btn danger fill" id="ok">ألغي الرحلة</button></div>`, (m) => {
    $('#ok', m).onclick = (e) => act(e.target, async () => { const r = await POST('/api/trips/cancel', { line_id: Number(b.dataset.cancel), direction: b.dataset.dir, reason: $('#rs', m).value }); closeModal(); toast(`انلغت — ${r.affected ? `انعوّض ${riders(r.affected)}` : 'ماكو ركاب يتأثرون'}`); screenDriverToday(); });
  })));
}

async function screenDriverTrip(tripId) {
  loading('الرحلة');
  let data = await GET(`/api/trips/${tripId}/route`);
  shell('الرحلة', `<div class="map full" id="rmap"></div><main class="page" id="rinfo"></main>`, { back: '#/d/today', raw: true });
  const m = makeMap($('#rmap'), [data.route.start.lat, data.route.start.lng], 13);
  const layers = { me: null, stops: [], end: null, line: null };
  let key = '', fitted = false;
  const drawMap = () => {
    if (!m) return;
    const r = data.route;
    if (!layers.me) layers.me = L.marker([r.start.lat, r.start.lng], { icon: pinIcon('car', '🚐'), zIndexOffset: 1000 }).addTo(m); else layers.me.setLatLng([r.start.lat, r.start.lng]);
    layers.stops.forEach((s) => s.remove()); layers.stops = r.stops.map((s) => L.marker([s.lat, s.lng], { icon: pinIcon('stop', s.seq) }).addTo(m).bindTooltip(s.name));
    if (r.end && !layers.end) layers.end = L.marker([r.end.lat, r.end.lng], { icon: pinIcon('uni', '🎓') }).addTo(m);
    const pts = [r.start, ...r.stops, ...(r.end ? [r.end] : [])];
    const k = pts.map((p) => p.lat.toFixed(3) + p.lng.toFixed(3)).join();
    if (k !== key) { key = k; roadLine(m, pts).then((pl) => { if (layers.line) layers.line.remove(); layers.line = pl; }); }
    if (!fitted && pts.length > 1) { m.fitBounds(L.latLngBounds(pts.map((p) => [p.lat, p.lng])), { padding: [40, 40], animate: false }); fitted = true; }
  };
  const drawInfo = () => {
    const r = data.route, t = data.trip;
    $('#rinfo').innerHTML = `
      <div class="card hl row between"><div><b>أقصر طريق</b><div class="small muted">${r.stops.length ? stopsN(r.stops.length) : 'ماكو وقفات'} · <span class="num">${r.total_km}</span> كم · ~<span class="num">${r.total_eta_min}</span> دقيقة</div></div>
        ${r.stops.length || r.end ? `<a class="btn sm dark" target="_blank" rel="noopener" href="${gmapsLink(r.start, r.stops, r.end)}">افتح بالخرائط</a>` : ''}</div>
      ${r.stops.length ? `<div class="card list">${r.stops.map((s) => `<div class="item">
        <span class="seq">${s.seq}</span>
        <div class="grow"><b>${esc(s.name)}</b><div class="small muted">~<span class="num">${s.eta_min}</span> دقيقة · ${s.src === 'live' ? '📍 موقعه المباشر' : 'نقطة الصعود'}</div></div>
        <a class="btn sm ghost" href="tel:${esc(s.phone)}">📞</a>
        <button class="btn sm primary" data-picked="${s.student_id}">صعد</button>
        <button class="btn sm ghost" data-noshow="${s.student_id}" title="ما موجود">✕</button></div>`).join('')}</div>` : `<div class="card good">${r.picked.length ? 'جمعت كل الطلاب 👍' : 'ماكو أحد ينتظرك بهذي الرحلة'}</div>`}
      ${r.picked.length ? `<p class="small muted">بالسيارة: ${r.picked.map((p) => esc(p.name)).join('، ')}</p>` : ''}
      <button class="btn dark block" id="done">${t.direction === 'go' ? 'وصلنا الجامعة — انهي الرحلة' : 'وصلت الكل — انهي الرحلة'}</button>
      <p class="small muted">${DEMO ? 'بالتجربة: السيارة تتحرك لحالها على الطريق (من لوحة التجربة تكدر توقفها).' : 'موقعك يتشارك مع الطلاب وأهاليهم طول الرحلة.'}</p>`;
    $$('[data-picked]').forEach((b) => (b.onclick = () => act(b, async () => { const x = await POST(`/api/trips/${tripId}/picked`, { student_id: Number(b.dataset.picked) }); data.route = x.route; drawMap(); drawInfo(); })));
    $$('[data-noshow]').forEach((b) => (b.onclick = () => act(b, async () => { const x = await POST(`/api/trips/${tripId}/noshow`, { student_id: Number(b.dataset.noshow) }); data.route = x.route; drawMap(); drawInfo(); }, 'وصله إشعار إنك ما لگيته')));
    $('#done').onclick = async (e) => { if (await confirmBox('انهاء الرحلة؟', 'الأهالي يوصلهم إشعار بالوصول.', 'انهي')) act(e.target, async () => { await POST(`/api/trips/${tripId}/complete`); go('#/d/today'); }, 'الحمد لله على السلامة ✓'); };
  };
  drawMap(); drawInfo();
  // مشاركة موقع السايق
  if (DEMO) DEMO.onDriverTrip && DEMO.onDriverTrip(Number(tripId));
  else if (navigator.geolocation) {
    let last = 0;
    S.watchId = navigator.geolocation.watchPosition((p) => {
      if (Date.now() - last < 7000) return; last = Date.now();
      POST('/api/location', { lat: p.coords.latitude, lng: p.coords.longitude }).catch(() => {});
    }, () => toast('فعّل الموقع حتى الطلاب يتابعونك', true), { enableHighAccuracy: true });
  }
  every(15000, async () => { try { data = await GET(`/api/trips/${tripId}/route`); drawMap(); drawInfo(); } catch (e) {} });
}

async function screenDriverLines() {
  loading('خطوطي');
  S.user = await GET('/api/me');
  const gate = driverGate(); if (gate) { shell('خطوطي', gate); return; }
  const lines = await GET('/api/driver/lines');
  shell('خطوطي', `
    <button class="btn primary block" data-go="#/d/line-new">+ أضف خط جديد</button>
    ${lines.length ? lines.map((l) => {
      const pend = l.members.filter((x) => x.status === 'pending'), wait = l.members.filter((x) => x.status === 'waitlist'), act_ = l.members.filter((x) => x.status === 'active');
      return `<section class="card stack">
        <div class="row between"><h2>${esc(l.title)}</h2><button class="btn sm ghost" data-edit="${l.id}">تعديل</button></div>
        <div class="meta"><span><b class="num">${esc(l.depart_time)}</b>${l.return_time ? ` ← <b class="num">${esc(l.return_time)}</b>` : ''}</span><span>💺 <b>${l.seats - l.seats_left}</b>/${l.seats}</span><span>${GENDER_POLICY[l.gender_policy]}</span></div>
        <div class="row wrap small" style="gap:6px">${l.plans.map((p) => `<span class="tag">${p.label}: ${fmt(p.price)}</span>`).join('')}</div>
        ${pend.length ? `<div class="card warn tight stack"><b>طلبات انضمام (${pend.length})</b>${pend.map((x) => `<div class="row between"><div><b>${esc(x.name)}</b> <span class="small">${PLAN[x.plan]} · ${fmt(x.price)} · من <span class="num">${x.start_date}</span></span></div><div class="row" style="gap:6px"><button class="btn sm dark" data-acc="${x.id}">قبول</button><button class="btn sm ghost" data-rej="${x.id}">رفض</button></div></div>`).join('')}</div>` : ''}
        ${wait.length ? `<div class="card tight stack"><b>قائمة الانتظار (${wait.length})</b>${wait.map((x) => `<div class="row between"><span>${esc(x.name)} · ${PLAN[x.plan]}</span><button class="btn sm" data-acc="${x.id}">قبول</button></div>`).join('')}</div>` : ''}
        <div class="list">${act_.map((x) => `<div class="item"><div class="grow"><b>${esc(x.name)}</b> ${x.is_alternate ? '<span class="tag blue">بديل</span>' : ''}<div class="small muted">${PLAN[x.plan]} · ${fmt(x.price)} د.ع · لحد <span class="num">${x.end_date}</span></div></div>
          ${x.paid ? `<span class="tag green">${x.auto_renew ? 'مدفوع 💳🔁' : 'مدفوع 💳'}</span>` : '<span class="tag amber">بانتظار الدفع 💳</span>'}<a class="btn sm ghost" href="tel:${esc(x.phone)}">📞</a></div>`).join('') || '<p class="small muted">ماكو مشتركين بعد.</p>'}</div>
        <button class="btn sm danger" data-close-line="${l.id}">سكّر الخط</button>
      </section>`;
    }).join('') : empty('🛣️', 'ما عندك خطوط')}`);
  $$('[data-go]').forEach((b) => (b.onclick = () => go(b.dataset.go)));
  $$('[data-edit]').forEach((b) => (b.onclick = () => go(`#/d/line-edit/${b.dataset.edit}`)));
  $$('[data-acc]').forEach((b) => (b.onclick = () => act(b, async () => { const x = await POST(`/api/subscriptions/${b.dataset.acc}/accept`); if (x.payment && !x.payment.ok) toast('انقبل، بس بطاقة الراكب انرفضت — نعيد المحاولة باچر', true); else toast('انقبل ✓'); }).then(screenDriverLines)));
  $$('[data-rej]').forEach((b) => (b.onclick = () => act(b, () => POST(`/api/subscriptions/${b.dataset.rej}/reject`), 'انرفض').then(screenDriverLines)));
  $$('[data-close-line]').forEach((b) => (b.onclick = async () => { if (await confirmBox('تسكير الخط؟', 'كل الاشتراكات راح تنلغي والطلاب يوصلهم إشعار.', 'سكّر', true)) act(b, () => api('DELETE', `/api/lines/${b.dataset.closeLine}`), 'انسكر').then(screenDriverLines); }));
}

async function screenLineForm(editId, preset = {}) {
  loading(editId ? 'تعديل الخط' : 'خط جديد');
  const meta = S.meta;
  const me = await GET('/api/me'); S.user = me;
  const gate = driverGate(); if (gate) { shell('خط جديد', gate, { back: true }); return; }
  let l = { days: '0,1,2,3,4', seats: me.driver.seats, gender_policy: 'mixed', depart_time: '07:30', return_time: '14:00', ...preset };
  if (editId) l = await GET(`/api/lines/${editId}`);
  const days = new Set(String(l.days).split(',').map(Number));
  let gp = l.gender_policy;
  let start = l.start_lat ? { lat: l.start_lat, lng: l.start_lng } : null;
  shell(editId ? 'تعديل الخط' : 'خط جديد', `
    <form class="card form" id="lf">
      <label class="f">من (المنطقة)<select name="area" required><option value="">اختار…</option>${meta.areas.map((a) => `<option ${a.name === l.area ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select></label>
      <label class="f">إلى (الجامعة)<select name="university" required><option value="">اختار…</option>${meta.universities.map((u) => `<option ${u.name === l.university ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}</select></label>
      <div class="f"><span class="small" style="font-weight:500">نقطة بداية الخط — اضغط على الخريطة</span><div class="map" id="smap"></div></div>
      <label class="f">اسم الخط (اختياري)<input name="title" value="${esc(editId ? l.title : '')}" placeholder="مثلاً: الدورة ← التكنولوجية (الصبح)"></label>
      <div class="grid2"><label class="f">وقت الانطلاق<input type="time" name="depart_time" value="${esc(l.depart_time)}" required></label><label class="f">وقت الرجعة<input type="time" name="return_time" value="${esc(l.return_time || '')}"></label></div>
      <div class="f"><span class="small" style="font-weight:500">أيام الدوام</span><div class="chips" style="flex-wrap:wrap">${DAYS.map((d, i) => `<button type="button" class="chip ${days.has(i) ? 'on' : ''}" data-day="${i}">${d}</button>`).join('')}</div></div>
      <div class="grid2"><label class="f">عدد المقاعد<input type="number" name="seats" min="1" max="${me.driver.seats}" value="${l.seats}" required></label>
        <div class="f"><span class="small" style="font-weight:500">نوع الخط</span><select id="gp"><option value="mixed" ${gp === 'mixed' ? 'selected' : ''}>مختلط</option><option value="female" ${gp === 'female' ? 'selected' : ''}>بنات فقط</option><option value="male" ${gp === 'male' ? 'selected' : ''}>أولاد فقط</option></select></div></div>
      <label class="f">منو يركب<select id="aud">${Object.entries(AUDIENCE).map(([k, v]) => `<option value="${k}" ${(l.audience || 'all') === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <div class="divider"></div>
      <h3>الأسعار <span class="small muted">(حط واحد على الأقل)</span></h3>
      <div class="grid2"><label class="f">شهري<input type="number" name="price_monthly" value="${l.price_monthly ?? ''}" placeholder="100000"></label><label class="f">أسبوعي<input type="number" name="price_weekly" value="${l.price_weekly ?? ''}" placeholder="27000"></label></div>
      <label class="f">يومي<input type="number" name="price_daily" value="${l.price_daily ?? ''}" placeholder="6000"></label>
      <p class="small muted">عمولة المسار 5% من كل اشتراك تدفعه للتطبيق. مثلاً اشتراك 100,000 → العمولة 5,000.</p>
      <button class="btn primary block" type="submit">${editId ? 'احفظ التعديل' : 'انشر الخط'}</button>
    </form>`, { back: true });
  const f = $('#lf');
  const picker = mapPicker($('#smap'), start, (p) => (start = p), 'stop', 'ب');
  f.area.onchange = () => { const a = meta.areas.find((x) => x.name === f.area.value); if (a) { start = { lat: a.lat, lng: a.lng }; picker.set(start); } };
  if (!start && f.area.value) f.area.onchange();
  $$('[data-day]').forEach((b) => (b.onclick = () => { const i = Number(b.dataset.day); days.has(i) ? days.delete(i) : days.add(i); b.classList.toggle('on'); }));
  f.onsubmit = (e) => {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(f));
    const n = (x) => (x === '' ? null : Number(x));
    const body = { ...v, seats: Number(v.seats), gender_policy: $('#gp').value, audience: $('#aud').value, days: [...days].sort(), price_monthly: n(v.price_monthly), price_weekly: n(v.price_weekly), price_daily: n(v.price_daily),
      start_lat: start && start.lat, start_lng: start && start.lng, return_time: v.return_time || null };
    const uni = meta.universities.find((u) => u.name === v.university); if (uni) { body.uni_lat = uni.lat; body.uni_lng = uni.lng; }
    act(f.querySelector('button[type=submit]'), async () => {
      if (editId) await api('PUT', `/api/lines/${editId}`, body);
      else { const r = await POST('/api/lines', body); if (r.matched_requests) toast(`🎉 بلغنا ${r.matched_requests} طلاب كانوا ينتظرون خط مثل خطك`); }
      go('#/d/lines');
    }, editId ? 'انحفظ' : 'انتشر الخط ✓');
  };
}

async function screenDemand() {
  loading('الطلب');
  const groups = await GET('/api/driver/demand');
  shell('طلبات الطلاب', `
    <p class="muted small">هاي خطوط يطلبها طلاب وماكو أحد مغطيها. افتح خط وراح يوصلهم إشعار مباشرة.</p>
    ${groups.length ? groups.map((g) => `<div class="card stack ${g.count >= 3 ? 'hl' : ''}">
      <div class="row between"><h3>${esc(g.area)} ← ${esc(g.university)}</h3><span class="tag ${g.count >= 3 ? 'amber' : ''}">${g.count >= 3 ? '🔥 ' : ''}${riders(g.count)}</span></div>
      <div class="meta"><span>الساعة <b class="num">${esc(g.time)}</b></span>${g.gender === 'female' ? '<span class="tag amber">بنات فقط</span>' : ''}${g.audience === 'staff' ? '<span class="tag blue">تدريسيين</span>' : ''}${g.budget ? `<span>ميزانيتهم لحد <b>${fmt(g.budget)}</b></span>` : ''}
        <span>${Object.entries(g.plans).map(([p, c]) => `${PLAN[p]}: ${c}`).join(' · ')}</span></div>
      <button class="btn primary sm" data-open='${esc(JSON.stringify({ area: g.area, university: g.university, depart_time: g.time, gender_policy: g.gender, audience: g.audience === 'staff' ? 'staff' : 'all', price_monthly: g.budget || null }))}'>افتح خط لهم</button>
    </div>`).join('') : empty('📭', 'ماكو طلبات مفتوحة حالياً')}`);
  $$('[data-open]').forEach((b) => (b.onclick = () => { S.linePreset = JSON.parse(b.dataset.open); go('#/d/line-new'); }));
}

async function screenEarnings() {
  loading('الأرباح');
  const e = await GET('/api/driver/earnings');
  shell('الأرباح', `
    <div class="stats">
      <div class="stat brand"><div class="k">💰 يوصلك من المسار</div><div class="v">${iqd(e.payout_due)}</div></div>
      <div class="stat"><div class="k">💳 دفعات الطلاب بالبطاقة</div><div class="v">${iqd(e.card_total)}</div></div>
      <div class="stat"><div class="k">حصتك (بعد 5%)</div><div class="v">${iqd(e.card_net)}</div></div>
      <div class="stat"><div class="k">انحوّل لك</div><div class="v">${iqd(e.paid_out)}</div></div>
      ${e.deductions ? `<div class="stat"><div class="k">تعويض رحلات فاتتك</div><div class="v" style="color:var(--red)">−${iqd(e.deductions)}</div></div>` : ''}
    </div>
    <p class="small muted">الطلاب يدفعون بالبطاقة للمسار، والمسار يحوّلك حصتك بعد خصم عمولة 5%. إذا فاتتك رحلة، تعويض الطالب ينخصم من حصتك ويروح للخط البديل.</p>
    ${e.unpaid.length ? `<div class="section-title"><h2>بانتظار الدفع 💳</h2></div><div class="card list">${e.unpaid.map((u) => `<div class="item"><div class="grow"><b>${esc(u.name)}</b><div class="small muted">${esc(u.title)} · ${PLAN[u.plan]}</div></div><b>${fmt(u.price)}</b></div>`).join('')}</div><p class="small muted">البطاقة انرفضت، ونعيد المحاولة كل يوم. بعد 3 مرات ينلغي الاشتراك ويفرغ المقعد.</p>` : ''}
    <div class="section-title"><h2>آخر الدفعات</h2></div>
    <div class="card list">${e.payments.length ? e.payments.map((p) => `<div class="item"><div class="grow"><b>${esc(p.name)}</b><div class="small muted">${esc(p.title)} · ${PLAN[p.plan]} · <span class="num">${esc(localTime(p.created_at).slice(0, 10))}</span></div></div><div style="text-align:left"><b>${fmt(p.amount)}</b><div class="small muted">${p.method === 'cash' ? '💵 كاش' : p.method === 'wallet' ? '🎁 رصيد تعويض' : '💳 بطاقة'} · عمولة ${fmt(p.commission)}</div></div></div>`).join('') : '<p class="muted">ماكو دفعات بعد.</p>'}</div>`);
  $$('[data-go]').forEach((b) => (b.onclick = () => go(b.dataset.go)));
}

// ───────────── ولي الأمر ─────────────
async function screenParent() {
  loading('أولادي');
  const kids = await GET('/api/parent/children');
  const cardsHtml = await cardsCard();
  const dirTxt = (x) => (x.attendance ? ATT_TXT[x.attendance] : TRIP_TXT[x.trip_status]);
  shell('أولادي', `
    ${kids.map((k) => `<section class="card stack">
      <div class="row between"><div><h2>${esc(k.name)}</h2><div class="small muted">${esc(k.university || '')}</div></div><a class="btn sm ghost" href="tel:${esc(k.phone)}">📞</a></div>
      ${k.subscriptions.filter((s) => s.status === 'active').map((s) => `<div class="card tight stack">
        <b>${esc(s.line.title)}</b>
        <div class="small muted">${esc(s.line.driver.name)} ${s.line.driver.verified ? '<span class="verified">✓ موثّق</span>' : ''} · ${esc(s.line.driver.car_model || '')} ${esc(s.line.driver.car_color || '')} · ${esc(s.line.driver.plate || '')}</div>
        ${s.today ? `<div class="meta"><span>الذهاب: <b>${dirTxt(s.today_status.go)}</b></span>${s.today_status.return ? `<span>الرجعة: <b>${dirTxt(s.today_status.return)}</b></span>` : ''}</div>` : '<p class="small muted">ماكو رحلة اليوم</p>'}
        ${autopayLine(s)}
        <div class="btns"><button class="btn dark sm" data-track="${s.id}">تتبع</button><button class="btn sm" data-absent="${s.id}">سجّل غياب</button></div>
      </div>`).join('') || '<p class="small muted">ما عنده خط فعّال.</p>'}
    </section>`).join('')}
    ${kids.length ? cardsHtml : ''}
    <form class="card form" id="lf">
      <h3>${kids.length ? 'اربط ابن أو بنت ثانية' : 'اربط حساب ابنك أو بنتك'}</h3>
      <p class="small muted">الكود موجود بصفحة "حسابي" عند الطالب.</p>
      <input name="code" placeholder="مثلاً ZAHRA1" required style="text-transform:uppercase;direction:ltr;text-align:center;letter-spacing:3px;font-weight:700">
      <button class="btn primary block">اربط</button>
    </form>`);
  $$('[data-track]').forEach((b) => (b.onclick = () => go(`#/track/${b.dataset.track}`)));
  $$('[data-absent]').forEach((b) => { const s = kids.flatMap((k) => k.subscriptions).find((x) => x.id == b.dataset.absent); b.onclick = () => absentSheet(s.id, s, screenParent); });
  bindAutopay(kids.flatMap((k) => k.subscriptions), screenParent);
  bindCards(screenParent);
  const f = $('#lf');
  f.onsubmit = (e) => { e.preventDefault(); act(f.querySelector('button'), async () => { const r = await POST('/api/parent/link', { code: f.code.value }); toast(`انربط حساب ${r.student.name} ✓`); screenParent(); }); };
}

// ───────────── الإدارة ─────────────
async function screenAdminDash() {
  loading('اللوحة');
  const s = await GET('/api/admin/stats');
  shell('لوحة الإدارة', `
    <div class="stats">
      <div class="stat brand"><div class="k">أرباح العمولة (5%)</div><div class="v">${iqd(s.commission_earned)}</div></div>
      <div class="stat"><div class="k">عمولة متوقعة (غير مدفوع)</div><div class="v">${iqd(s.commission_expected)}</div></div>
      <div class="stat"><div class="k">قيمة الاشتراكات الفعالة</div><div class="v">${iqd(s.subscriptions_value)}</div></div>
      <div class="stat"><div class="k">💳 مدفوع بالبطاقة</div><div class="v">${iqd(s.card_collected)}</div></div>
      <div class="stat"><div class="k">مستحق للسواق (تحويل)</div><div class="v">${iqd(s.payouts_due)}</div></div>
      <div class="stat"><div class="k">طلاب</div><div class="v">${s.students}</div></div>
      <div class="stat"><div class="k">سواق موثقين</div><div class="v">${s.drivers}</div></div>
      <div class="stat"><div class="k">خطوط فعالة</div><div class="v">${s.lines}</div></div>
      <div class="stat"><div class="k">اشتراكات فعالة</div><div class="v">${s.subscriptions} <span class="small muted">(🔁 ${s.autopay_subs} تلقائي)</span></div></div>
    </div>
    ${s.drivers_pending ? `<div class="card warn row between"><b>${plural(s.drivers_pending, 'سايق واحد', 'سايقين', 'سواق', 'سايق')} بانتظار التوثيق</b><button class="btn sm dark" data-go="#/a/drivers">راجع</button></div>` : ''}
    ${s.open_reports || s.open_missed ? `<div class="card bad row between"><b>${s.open_reports} بلاغ · ${s.open_missed} "ما اجه" للمراجعة</b><button class="btn sm dark" data-go="#/a/reports">راجع</button></div>` : ''}
    <button class="btn block" data-go="#/a/users">👥 المستخدمين والإيقاف</button>
    <div class="section-title"><h2>أكثر خطوط مطلوبة (${s.open_requests} طلب)</h2></div>
    <div class="card list">${s.demand.length ? s.demand.map((g) => `<div class="item"><div class="grow"><b>${esc(g.area)} ← ${esc(g.university)}</b><div class="small muted">الساعة <span class="num">${esc(g.time)}</span></div></div><span class="tag ${g.count >= 3 ? 'amber' : ''}">${g.count}</span></div>`).join('') : '<p class="muted">ماكو طلبات.</p>'}</div>`);
  $$('[data-go]').forEach((b) => (b.onclick = () => go(b.dataset.go)));
}

async function screenAdminUsers() {
  loading('المستخدمين');
  const q = { q: '', role: '' };
  const ROLE = { student: 'راكب', driver: 'سايق', parent: 'ولي أمر', admin: 'إدارة' };
  const draw = async () => {
    const list = await GET(`/api/admin/users?q=${encodeURIComponent(q.q)}&role=${q.role}`);
    shell('المستخدمين', `
      <input id="uq" placeholder="ابحث بالاسم أو الرقم" value="${esc(q.q)}">
      <div class="chips">${[['', 'الكل'], ['student', 'ركاب'], ['driver', 'سواق'], ['parent', 'أولياء أمور']].map(([k, l]) => `<button class="chip ${q.role === k ? 'on' : ''}" data-r="${k}">${l}</button>`).join('')}</div>
      <div class="card list">${list.map((u) => `<div class="item"><div class="grow"><b>${esc(u.name)}</b> ${u.blocked ? '<span class="tag red">موقوف</span>' : ''}
        <div class="small muted"><span class="num">${esc(u.phone)}</span> · ${u.role === 'student' && u.rider_type === 'staff' ? 'تدريسي' : u.role === 'student' ? 'طالب' : ROLE[u.role]}${u.university ? ' · ' + esc(u.university) : ''}</div></div>
        ${u.role !== 'admin' ? `<button class="btn sm ${u.blocked ? '' : 'danger'}" data-block="${u.id}" data-v="${u.blocked ? 0 : 1}">${u.blocked ? 'رفع الإيقاف' : 'إيقاف'}</button>` : ''}</div>`).join('') || '<p class="muted">ماكو نتائج</p>'}</div>`, { back: '#/a/dash' });
    const inp = $('#uq'); let t;
    inp.oninput = () => { clearTimeout(t); t = setTimeout(() => { q.q = inp.value; draw().then(() => { const i = $('#uq'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }); }, 350); };
    $$('[data-r]').forEach((b) => (b.onclick = () => { q.role = b.dataset.r; draw(); }));
    $$('[data-block]').forEach((b) => (b.onclick = async () => {
      const block = b.dataset.v === '1';
      if (block && !(await confirmBox('إيقاف الحساب؟', 'راح ينطرد من التطبيق وما يكدر يدخل لحد ما ترفع الإيقاف.', 'أوقف', true))) return;
      act(b, () => POST(`/api/admin/users/${b.dataset.block}/block`, { blocked: block }), block ? 'انوقف' : 'انرفع الإيقاف').then(draw);
    }));
  };
  await draw();
}

async function screenAdminDrivers(status = 'pending') {
  loading('التوثيق');
  const list = await GET(`/api/admin/drivers?status=${status}`);
  shell('توثيق السواق', `
    <div class="seg">${[['pending', 'بالانتظار'], ['approved', 'موثقين'], ['rejected', 'مرفوضين']].map(([k, l]) => `<button data-st="${k}" class="${status === k ? 'on' : ''}">${l}</button>`).join('')}</div>
    ${list.length ? list.map((d) => `<div class="card stack">
      <div class="row between"><div><h3>${esc(d.name)}</h3><div class="small"><a href="tel:${esc(d.phone)}" class="num">${esc(d.phone)}</a> · ${d.gender === 'female' ? 'أنثى' : 'ذكر'}</div></div>${d.rating ? stars(d.rating, d.rating_count) : ''}</div>
      <div class="meta"><span>🚐 <b>${esc(d.car_model)}</b> ${esc(d.car_color || '')}</span><span>لوحة <b>${esc(d.plate)}</b></span><span>${d.seats} مقاعد</span>${d.missed_count ? `<span class="tag red">فاتته ${d.missed_count}</span>` : ''}</div>
      <div class="docs">${[['id_photo', 'الهوية'], ['face_photo', 'الصورة'], ['car_photo', 'السيارة']].map(([k, l]) => `<a href="${imgUrl(d[k])}" target="_blank" rel="noopener"><img src="${imgUrl(d[k])}" alt="${l}"><span>${l}</span></a>`).join('')}</div>
      ${d.reject_reason ? `<p class="small">سبب الرفض: ${esc(d.reject_reason)}</p>` : ''}
      <div class="btns">${status !== 'approved' ? `<button class="btn primary" data-ok="${d.id}">✓ وثّق</button>` : '<span></span>'}${status !== 'rejected' ? `<button class="btn danger" data-no="${d.id}">رفض</button>` : ''}</div>
    </div>`).join('') : empty('✅', 'ماكو أحد هنا')}`);
  $$('[data-st]').forEach((b) => (b.onclick = () => screenAdminDrivers(b.dataset.st)));
  $$('[data-ok]').forEach((b) => (b.onclick = () => act(b, () => POST(`/api/admin/drivers/${b.dataset.ok}/approve`), 'انوثّق ✓').then(() => screenAdminDrivers(status))));
  $$('[data-no]').forEach((b) => (b.onclick = () => openModal(`<h2>سبب الرفض</h2><select id="rs"><option>صورة الهوية غير واضحة</option><option>الصورة الشخصية غير واضحة</option><option>صورة السيارة ما تطابق المعلومات</option><option>المعلومات ناقصة</option></select>
    <div class="btns"><button class="btn ghost" data-close>رجوع</button><button class="btn danger fill" id="ok">ارفض</button></div>`, (m) => {
    $('#ok', m).onclick = (e) => act(e.target, async () => { await POST(`/api/admin/drivers/${b.dataset.no}/reject`, { reason: $('#rs', m).value }); closeModal(); screenAdminDrivers(status); }, 'انرفض');
  })));
}

async function screenAdminReports() {
  loading('البلاغات');
  const [reports, missed] = await Promise.all([GET('/api/admin/reports'), GET('/api/admin/missed')]);
  const KIND = { sos: '🚨 طوارئ', driver: 'سايق', student: 'راكب', app: 'التطبيق', other: 'غير شي' };
  shell('البلاغات', `
    <div class="section-title"><h2>"الخط ما اجه"</h2></div>
    ${missed.filter((m) => m.status === 'open').map((m) => `<div class="card warn stack"><b>${esc(m.student)} ← ${esc(m.title)}</b><div class="small">السايق: ${esc(m.driver)} · <span class="num">${m.date}</span> · ${m.direction === 'go' ? 'ذهاب' : 'رجعة'}</div><p class="small">السايق بدا الرحلة، والطالب يگول ما وصله.</p>
      <div class="btns"><button class="btn dark sm" data-mok="${m.id}">عوّض الطالب</button><button class="btn sm" data-mno="${m.id}">ارفض</button></div></div>`).join('') || '<p class="muted small">ماكو شي للمراجعة.</p>'}
    <details class="card tight"><summary class="small muted">السجل (${missed.length})</summary><div class="list">${missed.map((m) => `<div class="item small"><div class="grow">${esc(m.student)} · ${esc(m.title)} · <span class="num">${m.date}</span></div><span class="tag ${m.status === 'approved' ? 'green' : m.status === 'rejected' ? 'red' : 'amber'}">${m.status === 'approved' ? `عُوّض ${fmt(m.credit)}` : m.status === 'rejected' ? 'مرفوض' : 'مفتوح'}</span></div>`).join('')}</div></details>
    <div class="section-title"><h2>البلاغات</h2></div>
    ${reports.map((r) => `<div class="card stack ${r.status === 'open' ? (r.kind === 'sos' ? 'bad' : 'hl') : ''}">
      <div class="row between"><b>${KIND[r.kind] || r.kind}</b><span class="small muted num">${esc(localTime(r.created_at))}</span></div>
      <p class="small">${esc(r.body)}</p><div class="small muted">من: ${esc(r.reporter)} · <span class="num">${esc(r.reporter_phone)}</span></div>
      <div class="row" style="gap:6px">${r.lat ? `<a class="btn sm" target="_blank" rel="noopener" href="https://maps.google.com/?q=${r.lat},${r.lng}">الموقع</a>` : ''}${r.status === 'open' ? `<button class="btn sm dark" data-res="${r.id}">تم الحل</button>` : '<span class="tag green">محلول</span>'}</div>
    </div>`).join('') || '<p class="muted small">ماكو بلاغات.</p>'}`);
  $$('[data-mok]').forEach((b) => (b.onclick = () => act(b, () => POST(`/api/admin/missed/${b.dataset.mok}/approve`), 'انعوّض').then(screenAdminReports)));
  $$('[data-mno]').forEach((b) => (b.onclick = () => act(b, () => POST(`/api/admin/missed/${b.dataset.mno}/reject`), 'انرفض').then(screenAdminReports)));
  $$('[data-res]').forEach((b) => (b.onclick = () => act(b, () => POST(`/api/admin/reports/${b.dataset.res}/resolve`)).then(screenAdminReports)));
}

async function screenAdminMoney() {
  loading('العمولات');
  const [rows, hol] = await Promise.all([GET('/api/admin/commissions'), GET('/api/admin/holidays')]);
  shell('العمولات والعطل', `
    <div class="section-title"><h2>💳 تحويلات للسواق (الدفع بالبطاقة)</h2></div>
    <p class="small muted">المسار يستلم فلوس البطاقة، ويحوّل للسايق حصته بعد خصم 5%.</p>
    <div class="card list">${rows.map((r) => `<div class="item"><div class="grow"><b>${esc(r.name)}</b><div class="small muted">صافي البطاقة ${fmt(r.card_net)}${r.deductions ? ` · تعويضات −${fmt(r.deductions)}` : ""} · محوّل ${fmt(r.paid_out)}</div></div>
      <b class="num" style="color:${r.payout_due > 0 ? 'var(--red)' : 'var(--green)'}">${fmt(r.payout_due)}</b>${r.payout_due > 0 ? `<button class="btn sm primary" data-payout="${r.id}" data-due="${r.payout_due}" data-name="${esc(r.name)}">حوّلت</button>` : ''}</div>`).join('') || '<p class="muted">ماكو سواق.</p>'}</div>
    <div class="section-title"><h2>العطل الرسمية</h2></div>
    <p class="small muted">بأيام العطل ما تطلع رحلات وما ينحجز يومي.</p>
    <form class="card row" id="hf" style="gap:8px"><input type="date" name="date" required style="flex:1"><input name="title" placeholder="المناسبة" style="flex:1"><button class="btn dark sm">أضف</button></form>
    <div class="card list">${hol.map((h) => `<div class="item"><div class="grow"><b class="num">${h.date}</b> · ${esc(h.title)}</div><button class="btn sm ghost" data-delh="${h.date}">✕</button></div>`).join('') || '<p class="muted small">ماكو عطل مضافة.</p>'}</div>`);
  $$('[data-payout]').forEach((b) => (b.onclick = () => openModal(`<h2>تحويل لـ ${esc(b.dataset.name)}</h2><label class="f">المبلغ<input type="number" id="am" value="${b.dataset.due}"></label>
    <div class="btns"><button class="btn ghost" data-close>رجوع</button><button class="btn primary" id="ok">سجّل التحويل</button></div>`, (m) => {
    $('#ok', m).onclick = (e) => act(e.target, async () => { await POST('/api/admin/payouts', { driver_id: Number(b.dataset.payout), amount: Number($('#am', m).value) }); closeModal(); screenAdminMoney(); }, 'انسجل التحويل ✓');
  })));
  const hf = $('#hf');
  hf.onsubmit = (e) => { e.preventDefault(); act(hf.querySelector('button'), () => POST('/api/admin/holidays', { date: hf.date.value, title: hf.title.value }), 'انضافت').then(screenAdminMoney); };
  $$('[data-delh]').forEach((b) => (b.onclick = () => act(b, () => api('DELETE', `/api/admin/holidays/${b.dataset.delh}`)).then(screenAdminMoney)));
}

// ───────────── مشترك ─────────────
async function screenNotifs() {
  loading('الإشعارات');
  const n = await GET('/api/notifications');
  if (n.unread) { POST('/api/notifications/read').catch(() => {}); S.unread = 0; }
  shell('الإشعارات', n.items.length ? `<div class="card" style="padding:0 14px">${n.items.map((x) => `<div class="notif ${x.read ? '' : 'unread'}" data-kind="${esc(x.kind || '')}" style="cursor:pointer">
    <span class="dot ${x.read ? 'off' : ''}"></span><div class="grow"><b>${esc(x.title)}</b>${x.body ? `<p class="small muted">${esc(x.body)}</p>` : ''}<p class="small muted">${ago(x.created_at)}</p></div></div>`).join('')}</div>`
    : empty('🔔', 'ماكو إشعارات'), { back: true });
  $$('[data-kind]').forEach((el) => (el.onclick = () => openKind(el.dataset.kind)));
}

async function screenAccount() {
  loading('حسابي');
  const me = await GET('/api/me'); S.user = me;
  const cardsHtml = me.role === 'student' || me.role === 'parent' ? await cardsCard() : '';
  const meta = S.meta;
  let home = me.home_lat ? { lat: me.home_lat, lng: me.home_lng } : null;
  const dPhotos = {};
  const roleName = { student: 'طالب', driver: 'سايق', parent: 'ولي أمر', admin: 'إدارة' }[me.role];
  shell('حسابي', `
    <div class="card row"><div class="grow"><h2>${esc(me.name)}</h2><div class="small muted"><span class="num">${esc(me.phone)}</span> · ${roleName}</div></div>${me.role === 'driver' && me.driver.verified ? '<span class="verified">✓ موثّق</span>' : ''}</div>
    ${me.role === 'student' ? `
      ${me.rider_type !== 'staff' ? `<div class="card stack"><h3>كود ربط ولي الأمر</h3><p class="small muted">انطي هذا الكود لأبوك أو أمك حتى يتابعون وصولك.</p><div class="code-box">${esc(me.link_code)}</div>
        ${me.parents.length ? `<div class="list">${me.parents.map((p) => `<div class="item"><div class="grow"><b>${esc(p.name)}</b> <span class="small muted num">${esc(p.phone)}</span></div><button class="btn sm danger" data-unlink="${p.id}">فك الربط</button></div>`).join('')}</div>` : ''}</div>` : ''}
      ${cardsHtml}
      <button class="card row between" data-go="#/wallet" style="cursor:pointer;font-family:inherit;text-align:right;width:100%"><b>رصيد التعويض</b><span>${iqd(me.wallet)} ←</span></button>
      <form class="card form" id="pf"><h3>معلوماتي</h3>
        <label class="f">الجامعة<select name="university">${meta.universities.map((u) => `<option ${u.name === me.university ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}</select></label>
        <label class="f">المنطقة<select name="area">${meta.areas.map((a) => `<option ${a.name === me.area ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select></label>
        <div class="f"><span class="small" style="font-weight:500">مكان البيت</span><div class="map" id="hmap"></div><button type="button" class="btn sm ghost" id="myLoc">📍 موقعي الحالي</button></div>
        <button class="btn dark block">احفظ</button></form>` : ''}
    ${me.role === 'driver' ? `
      <div class="card stack"><div class="row between"><h3>التوثيق</h3><span class="tag ${me.driver.status === 'approved' ? 'green' : me.driver.status === 'pending' ? 'amber' : 'red'}">${{ approved: 'موثّق', pending: 'بالانتظار', rejected: 'مرفوض' }[me.driver.status]}</span></div>
        ${me.driver.reject_reason ? `<p class="small">السبب: ${esc(me.driver.reject_reason)}</p>` : ''}
        <div class="docs">${[['id_photo', 'الهوية', me.driver.id_photo], ['face_photo', 'صورتي', me.driver.face_photo], ['car_photo', 'السيارة', me.driver.car_photo]].map(([k, l, u]) => `<a>${u ? `<img src="${imgUrl(u)}" alt="">` : ''}<span>${l}</span></a>`).join('')}</div>
        <div class="meta"><span>${esc(me.driver.car_model || '')} ${esc(me.driver.car_color || '')}</span><span>${esc(me.driver.plate || '')}</span><span>${me.driver.seats} مقاعد</span><span>${stars(me.driver.rating, me.driver.rating_count)}</span></div>
        <details><summary class="small">تحديث الوثائق والسيارة</summary><form class="form" id="df" style="margin-top:10px">
          <div class="grid2"><input name="car_model" value="${esc(me.driver.car_model || '')}" placeholder="نوع السيارة"><input name="car_color" value="${esc(me.driver.car_color || '')}" placeholder="اللون"></div>
          <div class="grid2"><input name="plate" value="${esc(me.driver.plate || '')}" placeholder="اللوحة"><input type="number" name="seats" value="${me.driver.seats}" min="1" max="30"></div>
          ${[['id_photo', 'هوية جديدة'], ['face_photo', 'صورة جديدة'], ['car_photo', 'صورة سيارة جديدة']].map(([k, l]) => `<label class="photo-up"><span class="ph">📷</span><span class="grow small" id="lbl_${k}">${l}</span><input type="file" accept="image/*" data-dphoto="${k}"></label>`).join('')}
          <p class="small muted">أي تحديث يرجع الحساب لمراجعة الإدارة.</p>
          <button class="btn dark block">ارسل للمراجعة</button></form></details></div>` : ''}
    ${me.role === 'parent' ? cardsHtml : ''}
    <form class="card form" id="pw"><h3>تغيير الرمز</h3><input type="password" name="old_password" placeholder="الرمز الحالي" required><input type="password" name="new_password" placeholder="الرمز الجديد" minlength="6" required><button class="btn block">غيّر</button></form>
    <button class="btn danger block" id="out">تسجيل خروج</button>
    <div class="row wrap small" style="justify-content:center;gap:14px">
      <a href="${esc(S.meta.legal.privacy_url)}" target="_blank" rel="noopener">سياسة الخصوصية</a>
      <a href="${esc(S.meta.legal.terms_url)}" target="_blank" rel="noopener">الشروط</a>
      <button class="linkish" id="report">تواصل ويانه</button>
    </div>
    ${me.role !== 'admin' ? '<button class="btn ghost block small" id="delAcc" style="color:var(--red)">حذف حسابي نهائياً</button>' : ''}
    <p class="small muted" style="text-align:center">المسار${DEMO ? ' · نسخة تجربة' : ''}</p>`);
  $('#report').onclick = () => reportSheet(null);
  const da = $('#delAcc');
  if (da) da.onclick = () => openModal(`<h2>حذف الحساب</h2>
    <p>راح ينحذف حسابك ومعلوماتك: الاسم، والرقم، والموقع، والبطاقات${me.role === 'driver' ? '، وصور التوثيق، وخطوطك' : ''}، وتنلغي اشتراكاتك. ما تكدر ترجعه.</p>
    <p class="small muted">سجلات الدفع تبقى بدون اسمك لأغراض المحاسبة.</p>
    <label class="f">اكتب رمزك حتى نتأكد<input type="password" id="dp" autocomplete="current-password"></label>
    <div class="btns"><button class="btn ghost" data-close>رجوع</button><button class="btn danger fill" id="ok">احذف نهائياً</button></div>`, (m) => {
    $('#ok', m).onclick = (e) => act(e.target, async () => { await api('DELETE', '/api/me', { password: $('#dp', m).value }); closeModal(); logout(true); toast('انحذف حسابك'); });
  });
  $$('[data-go]').forEach((b) => (b.onclick = () => go(b.dataset.go)));
  $('#out').onclick = () => logout();
  const pw = $('#pw');
  pw.onsubmit = (e) => { e.preventDefault(); act(pw.querySelector('button'), async () => { await api('PUT', '/api/me', { old_password: pw.old_password.value, new_password: pw.new_password.value }); pw.reset(); }, 'تغيّر الرمز ✓'); };
  if (cardsHtml) bindCards(screenAccount);
  if (me.role === 'student') {
    const picker = mapPicker($('#hmap'), home, (p) => (home = p));
    $('#myLoc').onclick = (e) => act(e.target, async () => { home = await getPos(); picker.set(home); });
    const pf = $('#pf');
    pf.onsubmit = (e) => { e.preventDefault(); act(pf.querySelector('button'), async () => { S.user = await api('PUT', '/api/me', { university: pf.university.value, area: pf.area.value, home_lat: home && home.lat, home_lng: home && home.lng }); }, 'انحفظ ✓'); };
    $$('[data-unlink]').forEach((b) => (b.onclick = async () => { if (await confirmBox('فك ربط ولي الأمر؟', 'راح يتغير الكود مالتك.', 'فك الربط', true)) act(b, () => api('DELETE', `/api/student/parents/${b.dataset.unlink}`)).then(screenAccount); }));
  }
  if (me.role === 'driver') {
    $$('[data-dphoto]').forEach((inp) => (inp.onchange = async () => { const fl = inp.files[0]; if (!fl) return; dPhotos[inp.dataset.dphoto] = await fileToDataUrl(fl); $(`#lbl_${inp.dataset.dphoto}`).textContent = 'تم اختيار الصورة ✓'; }));
    const df = $('#df');
    df.onsubmit = (e) => { e.preventDefault(); const v = Object.fromEntries(new FormData(df)); act(df.querySelector('button'), async () => { await POST('/api/driver/docs', { car_model: v.car_model, car_color: v.car_color, plate: v.plate, seats: Number(v.seats), ...dPhotos }); screenAccount(); }, 'انرسل للمراجعة'); };
  }
}

// ───────────── الراوتر ─────────────
const ROUTES = [
  [/^#\/login$/, () => screenLogin(), null],
  [/^#\/register$/, () => screenRegister(), null],
  [/^#\/s\/home$/, () => screenStudentHome(), 'student'],
  [/^#\/s\/search$/, () => screenSearch(), 'student'],
  [/^#\/s\/subs$/, () => screenSubs(), 'student'],
  [/^#\/wallet$/, () => screenWallet(), 'student'],
  [/^#\/line\/(\d+)$/, (m) => screenLine(m[1]), 'any'],
  [/^#\/track\/(\d+)$/, (m) => screenTrack(m[1]), 'any'],
  [/^#\/alt\/(\d+)\/(go|return)$/, (m) => screenAlternates(m[1], m[2]), 'student'],
  [/^#\/d\/today$/, () => screenDriverToday(), 'driver'],
  [/^#\/d\/lines$/, () => screenDriverLines(), 'driver'],
  [/^#\/d\/line-new$/, () => { const p = S.linePreset || {}; S.linePreset = null; return screenLineForm(null, p); }, 'driver'],
  [/^#\/d\/line-edit\/(\d+)$/, (m) => screenLineForm(m[1]), 'driver'],
  [/^#\/d\/trip\/(\d+)$/, (m) => screenDriverTrip(m[1]), 'driver'],
  [/^#\/d\/demand$/, () => screenDemand(), 'driver'],
  [/^#\/d\/earnings$/, () => screenEarnings(), 'driver'],
  [/^#\/p\/kids$/, () => screenParent(), 'parent'],
  [/^#\/a\/dash$/, () => screenAdminDash(), 'admin'],
  [/^#\/a\/drivers$/, () => screenAdminDrivers(), 'admin'],
  [/^#\/a\/reports$/, () => screenAdminReports(), 'admin'],
  [/^#\/a\/money$/, () => screenAdminMoney(), 'admin'],
  [/^#\/a\/users$/, () => screenAdminUsers(), 'admin'],
  [/^#\/notifs$/, () => screenNotifs(), 'any'],
  [/^#\/account$/, () => screenAccount(), 'any'],
];

function offline() {
  app.innerHTML = `<main class="page">${empty('📡', 'ما گدرنا نوصل للمسار — تأكد من الإنترنت', '<button class="btn primary" id="retry" style="margin-top:12px">حاول مرة ثانية</button>')}</main>`;
  $('#retry').onclick = render;
}
// زر الرجوع مال الأندرويد: يسكّر النافذة، أو يرجع صفحة، أو يرجع للرئيسية. يرجع false إذا لازم يطلع من التطبيق
window.__almasarBack = () => {
  const dp = $('#dp'); if (dp && !dp.hidden) { dp.click(); return true; }
  const m = $('#modal'); if (m && !m.hidden) { closeModal(); return true; }
  const h = curHash(), home = S.user ? homeOf(S.user.role) : '#/login';
  if (!h || h === home) return false;
  if (S.user && TABS[S.user.role].some(([r]) => r === h)) go(home); else if (!S.user) go('#/login'); else back();
  return true;
};
async function render() {
  S.nav++;
  stopAll();
  const h = curHash();
  // إذا صار يوم جديد والتطبيق مفتوح، نجدد التاريخ
  if (!DEMO && S.meta && Date.now() - S.metaAt > 60000 && new Date(Date.now() + 180 * 60000).toISOString().slice(0, 10) !== S.meta.today) S.meta = null;
  if (!S.meta) { try { S.meta = await GET('/api/meta'); S.metaAt = Date.now(); } catch (e) { return offline(); } }
  if (S.token && !S.user) {
    try { S.user = await GET('/api/me'); }
    catch (e) {
      if (e.status !== 403) { if (S.token) offline(); return; } // انقطاع مؤقت: الحساب يبقى مسجل
      S.token = null; store.del('almasar_token'); toast(e.message, true);
    }
  }
  if (!S.user && !/^#\/(login|register)$/.test(h)) return go('#/login');
  if (S.user && (/^#\/(login|register)$/.test(h) || !h || h === '#/')) return go(homeOf(S.user.role));
  for (const [re, fn, role] of ROUTES) {
    const m = h.match(re);
    if (!m) continue;
    if (role && role !== 'any' && S.user.role !== role) return go(homeOf(S.user.role));
    try { await fn(m); } catch (e) { shell('خطأ', `<div class="card bad stack"><b>${esc(e.message)}</b><button class="btn" id="retry">حاول مرة ثانية</button></div>`, { back: true }); const r = $('#retry'); if (r) r.onclick = render; }
    if (S.user) { refreshUnread(); startStream(); setupPush(); }
    return;
  }
  go(S.user ? homeOf(S.user.role) : '#/login');
}

if (!DEMO) window.addEventListener('hashchange', render);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(); });
window.addEventListener('online', () => { if (!S.meta || (S.token && !S.user)) render(); });
setInterval(refreshUnread, DEMO ? 4000 : 20000);
if (DEMO) { window.__almasarApp = { S, go, render, setSession, logout: () => logout(true), refreshUnread }; }
render();
