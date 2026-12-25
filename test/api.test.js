// اختبار شامل للباك إند: يشغل سيرفر على قاعدة بيانات مؤقتة ويجرب كل الميزات
process.env.NODE_ENV = 'test';
process.env.DISABLE_RATE_LIMIT = '1'; // نفحص التحديد بقسم خاص تحت
const os = require('os');
const fs = require('fs');
const path = require('path');
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'almasar-test-'));

const db = require('../server/db');
const { createApp, hashPassword } = require('../server/app');

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
let BASE, NOW = '2026-12-06T03:00:00Z'; // الأحد 6 الصبح بتوقيت بغداد
let passed = 0, failed = 0;
const results = [];

async function call(method, url, token, body) {
  const res = await fetch(BASE + url, {
    method, headers: { 'content-type': 'application/json', 'x-test-now': NOW, ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null; try { data = await res.json(); } catch (e) {}
  return { status: res.status, data };
}
const api = {
  get: (u, t) => call('GET', u, t), post: (u, t, b) => call('POST', u, t, b || {}),
  put: (u, t, b) => call('PUT', u, t, b || {}), del: (u, t) => call('DELETE', u, t),
};
function check(name, cond, extra) {
  if (cond) { passed++; results.push(`  ✓ ${name}`); }
  else { failed++; results.push(`  ✗ ${name}${extra !== undefined ? '  → ' + JSON.stringify(extra).slice(0, 300) : ''}`); }
}
const notifs = async (t) => (await api.get('/api/notifications', t)).data.items;

(async () => {
  await db.init();
  db.run("INSERT INTO users (role,name,phone,pass_hash) VALUES ('admin','Admin','07700000000',?)", [hashPassword('admin123')]);
  const server = createApp().listen(0);
  BASE = `http://127.0.0.1:${server.address().port}`;

  try {
    // ── التسجيل ──
    const reg = (b) => api.post('/api/auth/register', null, { password: '123456', ...b });
    let r = await reg({ role: 'student', name: 'زهراء', phone: '07711111111', gender: 'female', university: 'الجامعة التكنولوجية', area: 'الدورة', home_lat: 33.2585, home_lng: 44.4045 });
    check('تسجيل طالبة', r.status === 201 && r.data.token && r.data.user.link_code, r.data);
    const A = r.data.token, codeA = r.data.user.link_code, idA = r.data.user.id;
    r = await reg({ role: 'student', name: 'حسين', phone: '+964 772 222 2222', gender: 'male', university: 'الجامعة التكنولوجية', home_lat: 33.2530, home_lng: 44.3975 });
    check('تسجيل طالب برقم دولي يتحول لـ 07', r.status === 201 && r.data.user.phone === '07722222222', r.data);
    const B = r.data.token, idB = r.data.user.id;
    r = await reg({ role: 'student', name: 'مريم', phone: '07733333333', gender: 'female', university: 'الجامعة التكنولوجية', home_lat: 33.2610, home_lng: 44.4080 });
    const C = r.data.token;
    // الدفع بالبطاقة فقط: كل راكب يضيف بطاقة ماستر قبل الاشتراك
    const cardOf = async (t) => (await api.post('/api/payment-methods/demo', t, {})).data.id;
    const cA = await cardOf(A), cB = await cardOf(B), cC = await cardOf(C);
    check('رقم مكرر مرفوض', (await reg({ role: 'student', name: 'xx', phone: '07711111111', gender: 'male' })).status === 409);
    check('رقم غلط مرفوض', (await reg({ role: 'student', name: 'xx', phone: '0123', gender: 'male' })).status === 400);
    check('ما يكدر يسجل أدمن', (await reg({ role: 'admin', name: 'xx', phone: '07799999999' })).status === 400);
    check('سايق بدون صور مرفوض', (await reg({ role: 'driver', name: 'سايق', phone: '07800000001', gender: 'male', driver: { car_model: 'كيا', plate: '1', seats: 4 } })).status === 400);
    r = await reg({ role: 'parent', name: 'أبو زهراء', phone: '07744444444' });
    const P = r.data.token;
    const drv = (name, phone, gender, seats) => reg({ role: 'driver', name, phone, gender, driver: { car_model: 'كيا', car_color: 'أبيض', plate: 'بغداد 1', seats, id_photo: PNG, face_photo: PNG, car_photo: PNG } });
    r = await drv('أبو محمد', '07801111111', 'male', 11); const D1 = r.data.token, idD1 = r.data.user.id;
    check('تسجيل سايق مع الوثائق → بانتظار التوثيق', r.status === 201 && r.data.user.driver.status === 'pending', r.data);
    r = await drv('أم علي', '07802222222', 'female', 8); const D2 = r.data.token, idD2 = r.data.user.id;
    r = await drv('كرار', '07803333333', 'male', 7); const D3 = r.data.token, idD3 = r.data.user.id;

    r = await api.post('/api/auth/login', null, { phone: '07700000000', password: 'admin123' });
    const AD = r.data.token;
    check('دخول الإدارة', r.status === 200 && r.data.user.role === 'admin');
    check('دخول برمز غلط مرفوض', (await api.post('/api/auth/login', null, { phone: '07700000000', password: 'x' })).status === 401);

    // ── التوثيق ──
    const lineBody = { area: 'الدورة', university: 'الجامعة التكنولوجية', depart_time: '07:30', return_time: '14:00', seats: 2, price_monthly: 100000, price_weekly: 27000, price_daily: 6000, days: [0, 1, 2, 3, 4] };
    check('سايق غير موثق ما يكدر يضيف خط', (await api.post('/api/lines', D1, lineBody)).status === 403);
    check('الإدارة تشوف السواق بالانتظار', (await api.get('/api/admin/drivers?status=pending', AD)).data.length === 3);
    check('الطالب ما يدخل للإدارة', (await api.get('/api/admin/stats', A)).status === 403);
    check('صورة الهوية ممنوعة على الطالب', (await api.get(`/api/files/id/${idD1}`, A)).status === 403);
    check('الإدارة تشوف صورة الهوية', (await fetch(`${BASE}/api/files/id/${idD1}`, { headers: { authorization: `Bearer ${AD}` } })).status === 200);
    await api.post(`/api/admin/drivers/${idD1}/approve`, AD);
    await api.post(`/api/admin/drivers/${idD2}/approve`, AD);
    await api.post(`/api/admin/drivers/${idD3}/reject`, AD, { reason: 'الهوية غير واضحة' });
    r = await api.get('/api/me', D3);
    check('الرفض يوصل للسايق مع السبب', r.data.driver.status === 'rejected' && r.data.driver.reject_reason === 'الهوية غير واضحة');
    await api.post('/api/driver/docs', D3, { id_photo: PNG });
    check('إعادة رفع الوثائق ترجعه للانتظار', (await api.get('/api/me', D3)).data.driver.status === 'pending');
    await api.post(`/api/admin/drivers/${idD3}/approve`, AD);

    // ── الخطوط ──
    check('خط بدون سعر مرفوض', (await api.post('/api/lines', D1, { ...lineBody, price_monthly: null, price_weekly: null, price_daily: null })).status === 400);
    check('مقاعد أكثر من السيارة مرفوض', (await api.post('/api/lines', D1, { ...lineBody, seats: 50 })).status === 400);
    r = await api.post('/api/lines', D1, lineBody);
    check('إنشاء خط بثلاث أنواع اشتراك', r.status === 201 && r.data.plans.length === 3 && r.data.uni_lat > 33, r.data);
    const L1 = r.data.id;
    r = await api.post('/api/lines', D2, { ...lineBody, title: 'خط بنات', depart_time: '07:45', seats: 6, gender_policy: 'female', price_monthly: 110000, price_daily: 7000, price_weekly: null });
    const L2 = r.data.id;
    check('خط بنات بنوعين اشتراك', r.status === 201 && r.data.plans.length === 2);
    r = await api.post('/api/lines', D3, { ...lineBody, area: 'السيدية', depart_time: '09:00', seats: 7, price_monthly: 80000 });
    const L3 = r.data.id;

    // ── المطابقة الذكية ──
    r = await api.get('/api/student/match?time=07:30', A);
    check('الطالبة تشوف كل الخطوط المناسبة', r.data.total === 3, r.data.total);
    check('الأفضل تطابقاً أول واحد خط أبو محمد', r.data.best[0].id === L1, r.data.best.map((x) => [x.id, x.score]));
    check('الأرخص مرتب بالسعر', r.data.cheapest.map((x) => x.price).join() === [...r.data.cheapest.map((x) => x.price)].sort((a, b) => a - b).join() && r.data.cheapest[0].id === L3);
    check('الأقرب مرتب بالمسافة', r.data.nearest.length && r.data.nearest[0].pickup_km <= r.data.nearest[r.data.nearest.length - 1].pickup_km);
    check('كل نتيجة بيها سبب وتوثيق السايق', r.data.best[0].reasons.length > 0 && r.data.best[0].driver.verified === true);
    r = await api.get('/api/student/match', B);
    check('الولد ما يطلعله خط البنات', !r.data.best.some((x) => x.id === L2) && r.data.total === 2);
    r = await api.get('/api/student/match?plan=weekly', A);
    check('فلتر الاشتراك الأسبوعي', r.data.best.every((x) => x.price && x.plan === 'weekly') && !r.data.best.some((x) => x.id === L2));

    // ── طلب خط ──
    r = await api.post('/api/requests', A, { area: 'الدورة', university: 'جامعة النهرين', depart_time: '08:00' });
    check('طلب خط جديد', r.status === 201);
    check('طلب مكرر مرفوض', (await api.post('/api/requests', A, { area: 'الدورة', university: 'جامعة النهرين', depart_time: '08:00' })).status === 409);
    await api.post('/api/requests', B, { area: 'الدورة', university: 'جامعة النهرين', depart_time: '08:15' });
    r = await api.post('/api/requests', C, { area: 'الدورة', university: 'جامعة النهرين', depart_time: '07:50' });
    check('3 طلاب بنفس المجموعة', r.data.group_count === 3, r.data);
    check('السواق يوصلهم إشعار طلب', (await notifs(D1)).some((n) => n.kind === 'demand'));
    r = await api.get('/api/driver/demand', D1);
    check('السايق يشوف الطلب المجمع', r.data[0].count === 3 && r.data[0].university === 'جامعة النهرين');
    r = await api.post('/api/lines', D3, { ...lineBody, university: 'جامعة النهرين', depart_time: '08:00', seats: 7 });
    check('خط جديد يلبي الطلبات تلقائياً', r.data.matched_requests === 3, r.data.matched_requests);
    const L4 = r.data.id;
    check('الطالب يوصله إشعار انفتح خط', (await notifs(A)).some((n) => n.kind === `line:${L4}`));

    // ── الاشتراك والعمولة 5% ──
    r = await api.post('/api/subscriptions', B, { line_id: L2, plan: 'monthly', payment_method_id: cB });
    check('الولد ما يشترك بخط البنات', r.status === 403);
    check('الاشتراك بدون بطاقة مرفوض (الدفع بالبطاقة فقط)', (await api.post('/api/subscriptions', A, { line_id: L1, plan: 'monthly' })).status === 400);
    r = await api.post('/api/subscriptions', A, { line_id: L1, plan: 'monthly', payment_method_id: cA });
    check('اشتراك شهري → بانتظار السايق', r.status === 201 && r.data.status === 'pending' && r.data.end_date === '2027-01-04', r.data);
    check('عمولة المسار 5% من سعر الاشتراك', r.data.commission === 5000);
    const S_A = r.data.id;
    check('اشتراك مكرر مرفوض', (await api.post('/api/subscriptions', A, { line_id: L1, plan: 'weekly', payment_method_id: cA })).status === 409);
    check('السايق يوصله طلب الانضمام', (await notifs(D1)).some((n) => n.kind === `sub:${S_A}`));
    check('سايق ثاني ما يكدر يوافق', (await api.post(`/api/subscriptions/${S_A}/accept`, D2)).status === 404);
    r = await api.post(`/api/subscriptions/${S_A}/accept`, D1);
    check('السايق يوافق والمبلغ ينسحب من البطاقة', r.status === 200 && r.data.payment && r.data.payment.ok && r.data.payment.amount === 100000, r.data);
    r = await api.post('/api/subscriptions', B, { line_id: L1, plan: 'weekly', pickup_lat: 33.2530, pickup_lng: 44.3975, payment_method_id: cB });
    const S_B = r.data.id;
    check('اشتراك أسبوعي 7 أيام وعمولته 5%', r.data.end_date === '2026-12-12' && r.data.commission === 1350, r.data);
    await api.post(`/api/subscriptions/${S_B}/accept`, D1);
    r = await api.post('/api/subscriptions', C, { line_id: L1, plan: 'monthly', payment_method_id: cC });
    check('الخط ممتلئ → قائمة انتظار', r.data.status === 'waitlist', r.data);
    const S_C = r.data.id;
    check('الموافقة على قائمة الانتظار والخط ممتلئ مرفوضة', (await api.post(`/api/subscriptions/${S_C}/accept`, D1)).status === 409);
    r = await api.get('/api/student/match', C);
    check('الخط الممتلئ ما يطلع بالمتوفر', !r.data.available.some((x) => x.id === L1));

    // ── ولي الأمر ──
    check('كود غلط مرفوض', (await api.post('/api/parent/link', P, { code: 'XXXXXX' })).status === 404);
    r = await api.post('/api/parent/link', P, { code: codeA });
    check('ربط ولي الأمر بالطالبة', r.status === 200 && r.data.student.id === idA);
    r = await api.get('/api/parent/children', P);
    check('ولي الأمر يشوف اشتراك بنته', r.data[0].subscriptions[0].id === S_A);
    check('ولي الأمر ما يشوف تتبع طالب ثاني', (await api.get(`/api/track/${S_B}`, P)).status === 404);
    check('طالب ما يشوف تتبع طالب ثاني', (await api.get(`/api/track/${S_A}`, B)).status === 404);

    // ── الغياب ──
    r = await api.post('/api/attendance/absent', A, { subscription_id: S_A, date: '2026-12-07', direction: 'both' });
    check('غياب مسبق ليوم باچر', r.status === 200);
    check('السايق يوصله الغياب', (await notifs(D1)).some((n) => n.kind === 'absent'));
    check('ولي الأمر يوصله الغياب', (await notifs(P)).some((n) => n.kind === 'absent'));
    await api.post('/api/attendance/absent', A, { subscription_id: S_A, date: '2026-12-07', direction: 'both', undo: true });
    r = await api.post('/api/attendance/absent', P, { subscription_id: S_A, date: '2026-12-08', direction: 'go' });
    check('ولي الأمر يكدر يسجل غياب', r.status === 200);

    // ── الرحلة: تتبع + أقصر طريق + زر الوصول ──
    await api.post('/api/location', A, { lat: 33.2585, lng: 44.4045 });
    r = await api.post('/api/trips/start', D1, { line_id: L1, direction: 'go', lat: 33.2500, lng: 44.3900 });
    check('السايق يبدي الرحلة ويطلع أقصر طريق', r.status === 200 && r.data.route.stops.length === 2, r.data);
    const T1 = r.data.trip.id;
    const route = r.data.route;
    check('الطريق يبدي بالأقرب للسايق (حسين)', route.stops[0].student_id === idB && route.stops[1].eta_min >= route.stops[0].eta_min, route.stops.map((s) => s.name));
    check('الطالب يوصله إشعار الخط تحرك', (await notifs(A)).some((n) => n.kind === `track:${S_A}`));
    check('بداية الرحلة مرتين مرفوضة', (await api.post('/api/trips/start', D1, { line_id: L1, direction: 'go' })).status === 400);
    check('الغياب بعد ما بدت الرحلة مرفوض', (await api.post('/api/attendance/absent', A, { subscription_id: S_A, direction: 'go' })).status === 400);
    r = await api.get(`/api/track/${S_A}`, A);
    check('الطالبة تتبع السايق وتشوف ترتيبها', r.data.driver.live && r.data.my_stop && r.data.stops_before_me === 1, r.data);
    r = await api.get(`/api/track/${S_A}`, P);
    check('ولي الأمر يتبع نفس الرحلة', r.status === 200 && r.data.driver.live);
    await api.post('/api/location', D1, { lat: 33.2531, lng: 44.3976 });
    r = await api.post(`/api/trips/${T1}/picked`, D1, { student_id: idB });
    check('السايق يأشر صعد الطالب والطريق يتحدث', r.data.route.stops.length === 1 && r.data.route.picked.length === 1);
    r = await api.post(`/api/trips/${T1}/picked`, D1, { student_id: idA });
    check('ولي الأمر يوصله صعدت بالخط', (await notifs(P)).some((n) => n.kind === 'picked'));
    r = await api.post('/api/attendance/arrived', A, { subscription_id: S_A, direction: 'go' });
    check('زر الوصول يشتغل', r.status === 200);
    check('ولي الأمر يوصله وصلت بالسلامة', (await notifs(P)).some((n) => n.kind === 'arrived'));
    r = await api.post(`/api/trips/${T1}/complete`, D1);
    check('إنهاء الرحلة', r.status === 200);
    r = await api.get('/api/driver/today', D1);
    const goP = r.data.lines.find((l) => l.id === L1).directions.go.passengers;
    check('الحضور مسجل: الاثنين وصلوا', goP.every((p) => p.status === 'arrived'), goP);

    // ── السايق يلغي رحلة الرجعة → تعويض تلقائي ──
    NOW = '2026-12-06T09:00:00Z'; // 12 الظهر
    r = await api.post('/api/trips/cancel', D1, { line_id: L1, direction: 'return', reason: 'السيارة عاطلة' });
    check('إلغاء الرجعة يعوض الطلاب', r.status === 200 && r.data.affected === 2, r.data);
    r = await api.get('/api/wallet', A);
    const creditCancel = Math.round(Math.round(100000 / 22) / 2);
    check(`تعويض الطالبة الشهرية = ${creditCancel}`, r.data.balance === creditCancel, r.data.balance);
    r = await api.get('/api/wallet', B);
    check('تعويض الطالب الأسبوعي محسوب حسب سعره', r.data.balance === Math.round(Math.round(27000 / 5) / 2), r.data.balance);
    r = await api.get(`/api/subscriptions/${S_A}/alternates?direction=return`, A);
    check('خط بديل للطالبة (خط البنات)', r.status === 200 && r.data.some((x) => x.id === L2), r.data.map((x) => x.id));
    r = await api.get(`/api/subscriptions/${S_B}/alternates?direction=return`, B);
    check('البديل للولد ما بيه خط بنات', !r.data.some((x) => x.id === L2));
    r = await api.post('/api/subscriptions', A, { line_id: L2, plan: 'monthly', is_alternate: true, payment_method_id: cA });
    check('الخط البديل ليوم واحد بس حتى لو طلب شهري، وما يتجدد', r.status === 201 && r.data.status === 'active' && r.data.plan === 'daily' && r.data.start_date === r.data.end_date && r.data.auto_renew === 0 && r.data.price === 7000 && r.data.commission === 350, r.data);
    check('الاشتراك الأصلي يبقى مثل ما هو', db.get('SELECT status, line_id FROM subscriptions WHERE id=?', [S_A]).status === 'active');
    const altPay = db.get('SELECT * FROM payments WHERE subscription_id=?', [r.data.id]);
    check('البديل انسدد بالبطاقة وانخصم رصيد التعويض أولاً', altPay && altPay.method === 'card' && altPay.wallet_used === creditCancel && altPay.amount === 7000 - creditCancel, altPay);
    check('رصيد التعويض انصرف', (await api.get('/api/wallet', A)).data.balance === 0);
    r = await api.get('/api/driver/earnings', D2);
    check('سايق الخط البديل ياخذ السعر كامل (بطاقة + تعويض) بعد 5%', r.data.card_net === 7000 - 350, r.data);

    // ── الخط ما اجه (بلاغ من الطالب) ──
    NOW = '2026-12-07T04:35:00Z'; // الاثنين 7:35 — قبل الموعد + 20 دقيقة
    r = await api.post('/api/missed', A, { subscription_id: S_A, direction: 'go' });
    check('البلاغ مبكر مرفوض (انتظر)', r.status === 400, r.data);
    NOW = '2026-12-07T04:55:00Z'; // 7:55
    r = await api.post('/api/missed', A, { subscription_id: S_A, direction: 'go' });
    check('الخط ما اجه → خصم تلقائي + بدائل', r.status === 200 && r.data.status === 'approved' && r.data.credit === creditCancel && Array.isArray(r.data.alternates), r.data);
    check('البلاغ المكرر مرفوض', (await api.post('/api/missed', A, { subscription_id: S_A, direction: 'go' })).status === 409);
    check('رصيد تعويض جديد ينضاف (ينخصم من التجديد الجاي)', (await api.get('/api/wallet', A)).data.balance === creditCancel);
    r = await api.get('/api/me', D1);
    check('عدد الرحلات الفايتة للسايق انحسب', r.data.driver.missed_count === 2, r.data.driver.missed_count);
    // بلاغ والسايق بادي الرحلة → يروح للإدارة
    NOW = '2026-12-07T11:30:00Z'; // 14:30
    r = await api.post('/api/trips/start', D1, { line_id: L1, direction: 'return' });
    r = await api.post('/api/missed', B, { subscription_id: S_B, direction: 'return' });
    check('بلاغ والرحلة بادية → مراجعة الإدارة', r.data.status === 'open', r.data);
    r = await api.get('/api/admin/missed', AD);
    const openM = r.data.find((m) => m.status === 'open');
    await api.post(`/api/admin/missed/${openM.id}/approve`, AD);
    check('الإدارة توافق والطالب ياخذ تعويض', (await api.get('/api/wallet', B)).data.balance > Math.round(Math.round(27000 / 5) / 2));

    // ── الدفع والعمولة (بطاقة فقط) ──
    check('ماكو تسجيل دفع كاش من السايق', (await api.post(`/api/subscriptions/${S_A}/pay`, D1)).status === 404);
    r = await api.get('/api/driver/earnings', D1);
    const missedL1 = db.get("SELECT SUM(credit) AS c FROM missed_reports WHERE line_id=? AND status='approved'", [L1]).c;
    check('السايق يشوف حصته عند المسار بعد 5% وماكو عمولة كاش', r.data.card_net === 95000 + 25650 && r.data.commission_due === 0 && r.data.unpaid.length === 0, r.data);
    check('تعويض الرحلات اللي فاتته ينخصم من حصته', missedL1 > 0 && r.data.deductions === missedL1 && r.data.payout_due === 120650 - missedL1, r.data);
    r = await api.get('/api/admin/stats', AD);
    check('الإدارة تشوف أرباح العمولة من البطاقة', r.data.commission_earned === 5000 + 1350 + 350 && r.data.card_collected > 0, r.data);

    // ── التقييم ──
    r = await api.post('/api/ratings', A, { line_id: L1, stars: 5, punctuality: 5, safety: 5, cleanliness: 4, comment: 'ممتاز' });
    check('تقييم السايق', r.status === 201);
    check('تقييم مرتين بنفس الأسبوع مرفوض', (await api.post('/api/ratings', A, { line_id: L1, stars: 4 })).status === 409);
    check('تقييم خط ما ركبت بيه مرفوض', (await api.post('/api/ratings', A, { line_id: L3, stars: 1 })).status === 403);
    r = await api.get(`/api/lines/${L1}`, C);
    check('التقييم يبين بصفحة الخط', r.data.driver.rating === 5 && r.data.reviews.length === 1);

    // ── قائمة الانتظار بعد إلغاء ──
    await api.post(`/api/subscriptions/${S_B}/cancel`, B);
    check('السايق يتبلغ بالانتظار لما ينفتح مقعد', (await notifs(D1)).some((n) => n.title.includes('انفتح مقعد')));
    check('الطالب بالانتظار يتبلغ', (await notifs(C)).some((n) => n.title.includes('انفتح مقعد')));
    check('هسه الموافقة تنجح', (await api.post(`/api/subscriptions/${S_C}/accept`, D1)).status === 200);

    // ── الطوارئ والبلاغات ──
    r = await api.post('/api/sos', A, { lat: 33.27, lng: 44.41 });
    check('زر الطوارئ', r.status === 200);
    check('الطوارئ توصل لولي الأمر', (await notifs(P)).some((n) => n.kind === 'sos'));
    check('الطوارئ توصل للإدارة', (await notifs(AD)).some((n) => n.kind === 'sos'));
    check('بلاغ عام', (await api.post('/api/reports', B, { kind: 'driver', body: 'السايق يسوق بسرعة' })).status === 201);

    // ── العطل ──
    await api.post('/api/admin/holidays', AD, { date: '2026-12-10', title: 'عطلة رسمية' });
    check('حجز يومي بيوم عطلة مرفوض', (await api.post('/api/subscriptions', B, { line_id: L3, plan: 'daily', start_date: '2026-12-10', payment_method_id: cB })).status === 400);

    // ── تعديل وإغلاق الخط ──
    check('تقليل المقاعد أقل من المشتركين مرفوض', (await api.put(`/api/lines/${L1}`, D1, { seats: 1 })).status === 400);
    r = await api.put(`/api/lines/${L1}`, D1, { price_daily: 6500 });
    check('تعديل سعر الخط', r.status === 200 && r.data.price_daily === 6500);
    r = await api.del(`/api/lines/${L3}`, D3);
    check('إغلاق خط', r.status === 200);
    check('الخط المغلق ما يطلع بالبحث', !(await api.get('/api/student/match', B)).data.best.some((x) => x.id === L3));

    // ── التنبيهات حسب الموقع: طلع / قريب / وصل عندك / وصل الجامعة / وصل البيت ──
    NOW = '2026-12-14T04:00:00Z'; // الاثنين 7:00
    await api.post('/api/location', A, { lat: 33.2585, lng: 44.4045 }); // الطالبة واقفة بنقطة الصعود
    r = await api.post('/api/trips/start', D1, { line_id: L1, direction: 'go', lat: 33.2400, lng: 44.3700 });
    const T2 = r.data.trip.id;
    check('تنبيه طلوع الخط يوصل للطالب', (await notifs(A)).some((n) => n.kind === `track:${S_A}` && n.title.includes('طلع')));
    check('تنبيه طلوع الخط يوصل لولي الأمر', (await notifs(P)).some((n) => n.title.includes('طلع هسه')));
    r = await api.post('/api/location', D1, { lat: 33.2515, lng: 44.4045 });
    check('تنبيه "الخط قريب منك" (أقل من 1 كم)', r.data.alerts.some((x) => x.kind === 'near' && x.student_id === idA) && (await notifs(A)).some((n) => n.kind === `near:${S_A}`), r.data);
    r = await api.post('/api/location', D1, { lat: 33.2585, lng: 44.4045 });
    check('تنبيه "الخط وصل عندك"', r.data.alerts.some((x) => x.kind === 'at' && x.student_id === idA) && (await notifs(A)).some((n) => n.kind === `at:${S_A}`), r.data);
    check('ولي الأمر يوصله "الخط وصل عند بنته"', (await notifs(P)).some((n) => n.kind === `at:${S_A}`));
    r = await api.post('/api/location', D1, { lat: 33.2585, lng: 44.4045 });
    check('التنبيه ما يتكرر', r.data.alerts.length === 0 && (await notifs(A)).filter((n) => n.kind === `at:${S_A}`).length === 1, r.data);
    await api.post(`/api/trips/${T2}/picked`, D1, { student_id: idA });
    r = await api.post('/api/location', D1, { lat: 33.3125, lng: 44.4465 });
    check('تنبيه الوصول للجامعة', r.data.alerts.some((x) => x.kind === 'uni'), r.data);
    r = await api.get('/api/driver/today', D1);
    check('الوصول للجامعة يسجل الطالب "وصل" تلقائياً', r.data.lines.find((l) => l.id === L1).directions.go.passengers.find((x) => x.student_id === idA).status === 'arrived');
    check('ولي الأمر يوصله وصلت الجامعة', (await notifs(P)).some((n) => n.kind === 'arrived' && n.title.includes('الجامعة التكنولوجية')));
    check('السايق يوصله "وصلت الجامعة"', (await notifs(D1)).some((n) => n.kind === `trip:${T2}`));
    await api.post(`/api/trips/${T2}/complete`, D1);
    NOW = '2026-12-14T11:00:00Z';
    r = await api.post('/api/trips/start', D1, { line_id: L1, direction: 'return', lat: 33.3127, lng: 44.4467 });
    const T3 = r.data.trip.id;
    await api.post(`/api/trips/${T3}/picked`, D1, { student_id: idA });
    r = await api.post('/api/location', D1, { lat: 33.2585, lng: 44.4046 });
    check('بالرجعة: تنبيه وصل البيت لولي الأمر', r.data.alerts.some((x) => x.kind === 'home') && (await notifs(P)).some((n) => n.title.includes('البيت')), r.data);

    // ── التدريسيين (الدكاترة) والطلاب ──
    r = await reg({ role: 'student', rider_type: 'staff', name: 'د. أحمد', phone: '07766666666', gender: 'male', university: 'الجامعة التكنولوجية', home_lat: 33.2560, home_lng: 44.4000 });
    check('تسجيل دكتور/تدريسي', r.status === 201 && r.data.user.rider_type === 'staff', r.data);
    const DR = r.data.token, cDR = await cardOf(DR);
    r = await api.post('/api/lines', D3, { ...lineBody, depart_time: '08:00', seats: 7, audience: 'staff', price_monthly: 150000 });
    check('خط للتدريسيين فقط', r.status === 201 && r.data.audience === 'staff', r.data);
    const LS = r.data.id;
    check('فئة ركاب غلط مرفوضة', (await api.post('/api/lines', D3, { ...lineBody, audience: 'xx' })).status === 400);
    r = await api.get('/api/student/match', DR);
    check('الدكتور يشوف خط التدريسيين', r.data.best.some((x) => x.id === LS));
    r = await api.get('/api/student/match', B);
    check('الطالب ما يشوف خط التدريسيين', !r.data.best.some((x) => x.id === LS));
    check('الطالب ما يكدر يشترك بخط التدريسيين', (await api.post('/api/subscriptions', B, { line_id: LS, plan: 'monthly', payment_method_id: cB })).status === 403);
    check('الدكتور يشترك بخط التدريسيين', (await api.post('/api/subscriptions', DR, { line_id: LS, plan: 'monthly', payment_method_id: cDR })).status === 201);

    // ── رمز التحقق OTP ──
    r = await api.post('/api/auth/otp/request', null, { phone: '07711111111', purpose: 'login' });
    check('طلب رمز OTP (وضع التجربة يرجع الرمز)', r.status === 200 && /^\d{6}$/.test(r.data.dev_code), r.data);
    const code = r.data.dev_code;
    check('رمز غلط مرفوض', (await api.post('/api/auth/otp/verify', null, { phone: '07711111111', code: '000000' === code ? '111111' : '000000' })).status === 400);
    r = await api.post('/api/auth/otp/verify', null, { phone: '07711111111', code });
    check('دخول بالرمز', r.status === 200 && r.data.token && r.data.user.id === idA, r.data);
    check('الرمز ما ينستخدم مرتين', (await api.post('/api/auth/otp/verify', null, { phone: '07711111111', code })).status === 400);
    check('طلب رمز ثاني فوراً مرفوض (انتظر دقيقة)', (await api.post('/api/auth/otp/request', null, { phone: '07711111111', purpose: 'login' })).status === 429);
    check('رمز تسجيل لرقم مسجل مرفوض', (await api.post('/api/auth/otp/request', null, { phone: '07711111111', purpose: 'register' })).status === 409);
    r = await api.post('/api/auth/otp/request', null, { phone: '07788888888', purpose: 'register' });
    r = await api.post('/api/auth/otp/verify', null, { phone: '07788888888', code: r.data.dev_code, purpose: 'register' });
    check('تأكيد رقم جديد للتسجيل يطلع تذكرة', r.status === 200 && r.data.otp_ticket);
    // قفل الدخول: 10 محاولات غلط تقفل الرقم، وتغيير الرمز بالـ OTP يفتحه
    process.env.DISABLE_RATE_LIMIT = '0';
    for (let i = 0; i < 10; i++) await api.post('/api/auth/login', null, { phone: '07722222222', password: 'wrong' });
    check('10 محاولات غلط تقفل الدخول حتى بالرمز الصحيح', (await api.post('/api/auth/login', null, { phone: '07722222222', password: '123456' })).status === 429);
    r = await api.post('/api/auth/otp/request', null, { phone: '07722222222', purpose: 'reset' });
    r = await api.post('/api/auth/reset', null, { phone: '07722222222', code: r.data.dev_code, new_password: 'newpass1' });
    check('نسيت الرمز: تغيير بالـ OTP', r.status === 200 && r.data.token);
    check('الدخول بالرمز الجديد يفتح القفل', (await api.post('/api/auth/login', null, { phone: '07722222222', password: 'newpass1' })).status === 200);
    process.env.DISABLE_RATE_LIMIT = '1';
    const B2 = (await api.post('/api/auth/login', null, { phone: '07722222222', password: 'newpass1' })).data.token;

    // ── إيقاف الحسابات ──
    r = await api.get('/api/admin/users?q=حسين', AD);
    check('الإدارة تبحث بالمستخدمين', r.data.length === 1 && r.data[0].id === idB, r.data);
    await api.post(`/api/admin/users/${idB}/block`, AD, { blocked: true });
    check('الحساب الموقوف ينطرد', (await api.get('/api/me', B2)).status === 401);
    check('الحساب الموقوف ما يدخل', (await api.post('/api/auth/login', null, { phone: '07722222222', password: 'newpass1' })).status === 403);
    check('ما تكدر توقف الإدارة', (await api.post(`/api/admin/users/1/block`, AD, {})).status === 400);
    await api.post(`/api/admin/users/${idB}/block`, AD, { blocked: false });
    check('رفع الإيقاف', (await api.post('/api/auth/login', null, { phone: '07722222222', password: 'newpass1' })).status === 200);

    // ── أجهزة + صحة السيرفر + بث مباشر ──
    check('تسجيل جهاز للإشعارات', (await api.post('/api/devices', A, { token: 'x'.repeat(40), platform: 'android' })).status === 200);
    check('فحص صحة السيرفر', (await api.get('/api/health')).data.ok === true);
    {
      const ctl = new AbortController();
      const resp = await fetch(`${BASE}/api/stream?t=${AD}`, { signal: ctl.signal, headers: { 'x-test-now': NOW } });
      const reader = resp.body.getReader(); const dec = new TextDecoder();
      const first = dec.decode((await reader.read()).value);
      await api.post('/api/reports', A, { kind: 'app', body: 'تجربة البث المباشر' });
      let got = '';
      for (let i = 0; i < 5 && !got.includes('event: notification'); i++) got += dec.decode((await reader.read()).value);
      ctl.abort();
      check('البث المباشر (SSE) يوصل الإشعار فوراً', first.includes('hello') && got.includes('تجربة البث المباشر') === false ? got.includes('بلاغ جديد') : got.includes('event: notification'), got.slice(0, 200));
    }


    // ── التسديد التلقائي بالبطاقة (ماستر) ──
    NOW = '2026-12-15T05:00:00Z';
    r = await reg({ role: 'student', name: 'علي بطاقة', phone: '07790000001', gender: 'male', university: 'جامعة النهرين', home_lat: 33.2560, home_lng: 44.4010 });
    const E = r.data.token, idE = r.data.user.id;
    r = await api.post('/api/payment-methods/demo', E, {});
    check('إضافة بطاقة ماستر تجريبية', r.status === 201 && r.data.last4 === '4444' && r.data.brand === 'mastercard', r.data);
    const cardE = r.data.id;
    check('البطاقة تطلع بالقائمة (بدون رقم كامل)', (await api.get('/api/payment-methods', E)).data.methods.length === 1 && !JSON.stringify((await api.get('/api/payment-methods', E)).data).includes('demo_ok'));
    r = await api.post('/api/subscriptions', E, { line_id: L4, plan: 'monthly', payment_method_id: cardE });
    check('اشتراك شهري ويه تسديد تلقائي', r.status === 201 && r.data.auto_renew === 1 && r.data.status === 'pending', r.data);
    const S_E = r.data.id;
    check('بطاقة شخص ثاني مرفوضة', (await api.post('/api/subscriptions', C, { line_id: L4, plan: 'weekly', payment_method_id: cardE })).status === 400);
    r = await api.post(`/api/subscriptions/${S_E}/accept`, D3);
    check('موافقة السايق تسحب أول دفعة من البطاقة', r.data.payment && r.data.payment.ok && r.data.payment.amount === 100000, r.data);
    check('الطالب يوصله إشعار السحب', (await notifs(E)).some((n) => n.title.includes('انسدد اشتراكك بالبطاقة')));
    r = await api.get('/api/driver/earnings', D3);
    check('السايق يشوف فلوس البطاقة عند المسار بعد 5%', r.data.card_net === 95000 && r.data.payout_due === 95000, r.data);
    await api.post('/api/admin/payouts', AD, { driver_id: idD3, amount: 95000 });
    check('تحويل الإدارة للسايق', (await api.get('/api/driver/earnings', D3)).data.payout_due === 0);
    r = await api.get('/api/student/subscriptions', E);
    const subE = r.data.find((x) => x.id === S_E);
    check('الاشتراك يبين "يتجدد تلقائياً" والبطاقة', subE.paid === 1 && subE.autopay.enabled && subE.autopay.card.label.includes('4444') && subE.autopay.renews_on === '2027-01-13', subE.autopay);

    NOW = '2027-01-13T06:00:00Z'; // آخر يوم بالاشتراك
    r = await api.post('/api/admin/billing/run', AD);
    check('التجديد الشهري التلقائي', r.data.renewed >= 1, r.data);
    const renewedE = db.get('SELECT * FROM subscriptions WHERE renewed_from=?', [S_E]);
    check('الفترة الجاية تبدي من بعد الانتهاء ومدفوعة', renewedE && renewedE.start_date === '2027-01-14' && renewedE.end_date === '2027-02-12' && renewedE.paid === 1 && renewedE.auto_renew === 1, renewedE);
    check('ما يتجدد مرتين بنفس اليوم', (await api.post('/api/admin/billing/run', AD)).data.renewed === 0);
    check('إشعار التجديد', (await notifs(E)).some((n) => n.title.includes('تجدد اشتراكك')));

    r = await reg({ role: 'student', name: 'يومي بطاقة', phone: '07790000002', gender: 'male', university: 'جامعة النهرين', home_lat: 33.2560, home_lng: 44.4010 });
    const F = r.data.token;
    const cardF = (await api.post('/api/payment-methods/demo', F, {})).data.id;
    r = await api.post('/api/subscriptions', F, { line_id: L4, plan: 'daily', payment_method_id: cardF });
    const S_F = r.data.id;
    await api.post(`/api/subscriptions/${S_F}/accept`, D3);
    check('اشتراك يومي بالبطاقة ينسحب لما يوافق السايق', db.get('SELECT paid, auto_renew FROM subscriptions WHERE id=?', [S_F]).paid === 1, r.data);
    await api.post('/api/admin/billing/run', AD);
    let nf = db.get('SELECT * FROM subscriptions WHERE renewed_from=?', [S_F]);
    check('اليومي يتجدد لليوم الجاي (الخميس)', nf && nf.start_date === '2027-01-14' && nf.end_date === '2027-01-14' && nf.paid === 1, nf);
    NOW = '2027-01-14T06:00:00Z';
    await api.post('/api/admin/billing/run', AD);
    nf = db.get('SELECT * FROM subscriptions WHERE renewed_from=?', [nf.id]);
    check('اليومي يعبر الجمعة والسبت (الخط ما يشتغل) ويجدد للأحد', nf && nf.start_date === '2027-01-17', nf);

    r = await reg({ role: 'student', name: 'بطاقة مرفوضة', phone: '07790000003', gender: 'male', university: 'جامعة النهرين', home_lat: 33.2560, home_lng: 44.4010 });
    const G = r.data.token;
    const cardG = (await api.post('/api/payment-methods/demo', G, { kind: 'decline' })).data.id;
    r = await api.post('/api/subscriptions', G, { line_id: L4, plan: 'weekly', payment_method_id: cardG });
    await api.post(`/api/subscriptions/${r.data.id}/accept`, D3);
    check('البطاقة المرفوضة: الاشتراك يبقى غير مدفوع', db.get('SELECT paid FROM subscriptions WHERE id=?', [r.data.id]).paid === 0);
    check('إشعار فشل السحب', (await notifs(G)).some((n) => n.title.includes('ما گدرنا نسحب')));

    // ولي الأمر يسدد اشتراك بنته ببطاقته
    r = await api.post('/api/subscriptions', A, { line_id: L2, plan: 'daily', payment_method_id: cA });
    const S_A2 = r.data.id;
    const cardP = (await api.post('/api/payment-methods/demo', P, {})).data.id;
    r = await api.post(`/api/subscriptions/${S_A2}/autopay`, P, { payment_method_id: cardP });
    check('ولي الأمر يخلي بطاقته هي اللي تدفع', r.data.enabled && db.get('SELECT payer_id FROM subscriptions WHERE id=?', [S_A2]).payer_id !== idA, r.data);
    r = await api.post(`/api/subscriptions/${S_A2}/accept`, D2);
    check('الموافقة تسحب من بطاقة ولي الأمر', r.data.payment && r.data.payment.ok && (await notifs(P)).some((n) => n.title.includes('انسدد اشتراك')), r.data);
    check('البنت تتبلغ إن أبوها فعّل التسديد', (await notifs(A)).some((n) => n.title.includes('ولي أمرك فعّل')));
    check('ولي الأمر ما يكدر يستخدم بطاقة غيره', (await api.post(`/api/subscriptions/${S_A2}/autopay`, P, { payment_method_id: cardE })).status === 400);
    check('إيقاف التسديد التلقائي', (await api.post(`/api/subscriptions/${S_A2}/autopay`, A, { enabled: false })).data.enabled === false);
    r = await api.del(`/api/payment-methods/${cardE}`, E);
    check('حذف البطاقة يوقف التجديد المربوط بيها', r.data.stopped >= 1 && db.get('SELECT auto_renew FROM subscriptions WHERE id=?', [renewedE.id]).auto_renew === 0, r.data);
    r = await api.get('/api/admin/stats', AD);
    check('الإدارة تشوف مدفوعات البطاقة', r.data.card_collected > 0, r.data);
    // البطاقة المرفوضة: 3 محاولات بأيام مختلفة وبعدها الاشتراك ينلغي ويفرغ المقعد
    const S_G = db.get('SELECT id FROM subscriptions WHERE student_id=(SELECT id FROM users WHERE phone=?) ORDER BY id DESC', ['07790000003']).id;
    for (const d of ['2027-01-14T07:00:00Z', '2027-01-15T07:00:00Z', '2027-01-16T07:00:00Z']) { NOW = d; await api.post('/api/admin/billing/run', AD); }
    check('بعد 3 رفضات الاشتراك غير المدفوع ينلغي', db.get('SELECT status FROM subscriptions WHERE id=?', [S_G]).status === 'cancelled');
    check('الطالب يتبلغ بالإلغاء', (await notifs(G)).some((n) => n.title.includes('انلغى اشتراكك')));
    NOW = '2027-01-14T06:00:00Z';


    // ── تصليحات الفحص الشامل ──
    {
      r = await api.post('/api/lines', D3, { area: 'الدورة', university: 'جامعة النهرين', depart_time: '09:00', days: [0, 1, 2, 3, 4], seats: 3, price_monthly: 90000, price_daily: 5000 });
      const LX = r.data.id;
      r = await reg({ role: 'student', name: 'فحص', phone: '07790000050', gender: 'male', university: 'جامعة النهرين', home_lat: 33.2560, home_lng: 44.4010 });
      const X = r.data.token, idX = r.data.user.id;
      const bad = (await api.post('/api/payment-methods/demo', X, { kind: 'decline' })).data.id;
      r = await api.post('/api/subscriptions', X, { line_id: LX, is_alternate: true, payment_method_id: bad });
      check('الخط البديل ببطاقة مرفوضة ما ينحجز', r.status === 402 && (await api.get('/api/student/subscriptions', X)).data.length === 0, r.data);
      const good = await cardOf(X);
      const sx = (await api.post('/api/subscriptions', X, { line_id: LX, plan: 'monthly', payment_method_id: good })).data.id;
      NOW = '2027-01-17T04:00:00Z'; // السايق وافق بعد 3 أيام
      await api.post(`/api/subscriptions/${sx}/accept`, D3);
      const row = db.get('SELECT * FROM subscriptions WHERE id=?', [sx]);
      check('الموافقة المتأخرة ما تضيّع أيام الطالب', row.start_date === '2027-01-17' && row.end_date === '2027-02-15' && row.paid === 1, row);
      db.run("UPDATE users SET live_lat=33.5, live_lng=44.9, live_at='2020-01-01 00:00:00' WHERE id=?", [idD3]);
      r = await api.post('/api/trips/start', D3, { line_id: LX, direction: 'go' });
      check('موقع السايق القديم ما ينحسب', r.data.route.start.lat !== 33.5 && (await api.get(`/api/track/${sx}`, X)).data.driver.live === null, r.data.route.start);
      r = await api.post(`/api/trips/${r.data.trip.id}/noshow`, D3, { student_id: idX });
      check('اللي ما موجود ينشال من الوقفات', r.data.route.stops.length === 0, r.data);
      const due = (await api.get('/api/driver/earnings', D3)).data.payout_due;
      check('تحويل أكثر من المستحق مرفوض', (await api.post('/api/admin/payouts', AD, { driver_id: idD3, amount: due + 1 })).status === 400);
      NOW = '2027-01-14T06:00:00Z';
    }

    // ── حذف الحساب ──
    r = await reg({ role: 'student', name: 'حذف تجربة', phone: '07790000099', gender: 'male', university: 'جامعة النهرين', home_lat: 33.2560, home_lng: 44.4010 });
    const DEL = r.data.token, idDEL = r.data.user.id;
    const cDEL = await cardOf(DEL);
    await api.post('/api/subscriptions', DEL, { line_id: L4, plan: 'daily', is_alternate: true, payment_method_id: cDEL });
    check('حذف الحساب يحتاج الرمز', (await api.del('/api/me', DEL)).status === 400);
    r = await call('DELETE', '/api/me', DEL, { password: '123456' });
    check('حذف الحساب', r.status === 200, r.data);
    check('بعد الحذف الجلسة تنتهي', (await api.get('/api/me', DEL)).status === 401);
    check('الحساب المحذوف ما يطلع بقائمة الإدارة', !(await api.get('/api/admin/users', AD)).data.some((u) => u.id === idDEL));
    check('الرقم يتحرر ويكدر يسجل من جديد', (await reg({ role: 'student', name: 'رجع', phone: '07790000099', gender: 'male' })).status === 201);
    const delRow = db.get('SELECT name, phone, home_lat FROM users WHERE id=?', [idDEL]);
    check('البيانات الشخصية انمسحت', delRow.name === 'حساب محذوف' && delRow.phone.startsWith('deleted-') && delRow.home_lat === null, delRow);
    check('اشتراكاته انلغت والبطاقة انحذفت', db.get("SELECT COUNT(*) AS c FROM subscriptions WHERE student_id=? AND status='active'", [idDEL]).c === 0 && db.get('SELECT COUNT(*) AS c FROM payment_methods WHERE user_id=? AND active=1', [idDEL]).c === 0);
    check('حساب الإدارة ما ينحذف', (await call('DELETE', '/api/me', AD, { password: 'admin123' })).status === 400);
    // السايق الموقوف يختفي من البحث
    await api.post(`/api/admin/users/${idD3}/block`, AD, { blocked: true });
    check('خطوط السايق الموقوف ما تطلع بالبحث', !(await api.get('/api/student/match?university=all', A)).data.best.some((x) => x.driver.id === idD3));
    await api.post(`/api/admin/users/${idD3}/block`, AD, { blocked: false });


    // ── تحديد عدد الطلبات ──
    process.env.DISABLE_RATE_LIMIT = '0';
    let limited = false;
    for (let i = 0; i < 25 && !limited; i++) limited = (await api.post('/api/parent/link', P, { code: 'ZZZZZZ' })).status === 429;
    check('تحديد المحاولات يوقف تخمين كود ولي الأمر', limited);
    process.env.DISABLE_RATE_LIMIT = '1';


    // ── CORS لتطبيق الموبايل ──
    {
      const pre = await fetch(BASE + '/api/me', { method: 'OPTIONS', headers: { origin: 'https://localhost', 'access-control-request-method': 'GET' } });
      check('طلب CORS من التطبيق مسموح', pre.status === 204 && pre.headers.get('access-control-allow-origin') === 'https://localhost');
      const bad = await fetch(BASE + '/api/meta', { headers: { origin: 'https://evil.example' } });
      check('موقع غريب ما ياخذ إذن CORS', !bad.headers.get('access-control-allow-origin'));
    }


    // ── بالإنتاج بدون بوابة: الدفع بالبطاقة مطفي ──
    process.env.NODE_ENV = 'production';
    check('بالإنتاج البطاقات التجريبية مقفولة', (await api.post('/api/payment-methods/demo', A, {})).status === 404 && (await api.post('/api/payment-methods/session', A)).status === 503);
    check('بالإنتاج بدون بوابة الاشتراك مقفول', (await api.post('/api/subscriptions', C, { line_id: L1, plan: 'daily', payment_method_id: cC })).status === 503);
    process.env.NODE_ENV = 'test';

    // ── انتهاء الاشتراك ──
    NOW = '2027-01-10T05:00:00Z';
    r = await api.get('/api/student/subscriptions', A);
    check('الاشتراك الشهري ينتهي تلقائياً', !r.data.some((s) => s.id === S_A));


    // ── عام ──
    check('مسار API غير موجود يرجع 404', (await api.get('/api/nothing', A)).status === 404);
    check('بدون توكن 401', (await api.get('/api/me')).status === 401);
    r = await fetch(BASE + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{bad json' });
    check('JSON خربان يرجع 400', r.status === 400);
    db.saveNow();
    check('قاعدة البيانات انحفظت على الملف', fs.statSync(db.DB_FILE).size > 10000);
  } catch (e) {
    failed++; results.push('  ✗ استثناء: ' + e.stack);
  }
  server.close();
  console.log(results.join('\n'));
  console.log(`\nالنتيجة: ${passed} نجح، ${failed} فشل`);
  fs.rmSync(process.env.DATA_DIR, { recursive: true, force: true });
  process.exit(failed ? 1 : 0);
})();
