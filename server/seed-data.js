// البيانات التجريبية كدالة — يستخدمها seed.js (السيرفر) ونسخة التجربة بالمتصفح
const path = require('path');

function placeholderSvg(label, color) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="220" viewBox="0 0 320 220"><rect width="320" height="220" fill="${color}"/><text x="160" y="118" font-family="Tahoma,Arial" font-size="26" fill="#fff" text-anchor="middle">${label}</text></svg>`;
}

// db: وحدة قاعدة البيانات، hashPassword: دالة التشفير، writeFile(name, content): حفظ صورة
function seedData(db, hashPassword, writeFile) {
  const placeholder = (file, label, color) => { writeFile(file, placeholderSvg(label, color)); return file; };
  const pw = hashPassword('123456');
  const user = (role, name, phone, extra = {}) => db.run(
    'INSERT INTO users (role,name,phone,pass_hash,gender,university,area,home_lat,home_lng,link_code) VALUES (?,?,?,?,?,?,?,?,?,?)',
    [role, name, phone, role === 'admin' ? hashPassword('admin123') : pw, extra.gender || null, extra.university || null, extra.area || null, extra.lat ?? null, extra.lng ?? null, extra.code || null]
  ).id;

  user('admin', 'إدارة المسار', '07700000000');
  const st1 = user('student', 'زهراء علي', '07711111111', { gender: 'female', university: 'الجامعة التكنولوجية', area: 'الدورة', lat: 33.2585, lng: 44.4045, code: 'ZAHRA1' });
  const st2 = user('student', 'حسين كريم', '07722222222', { gender: 'male', university: 'الجامعة التكنولوجية', area: 'الدورة', lat: 33.2530, lng: 44.3975, code: 'HUSS22' });
  const st3 = user('student', 'مريم سعد', '07733333333', { gender: 'female', university: 'الجامعة التكنولوجية', area: 'الدورة', lat: 33.2610, lng: 44.4080, code: 'MARY33' });
  const staff = db.run(
    "INSERT INTO users (role,rider_type,name,phone,pass_hash,gender,university,area,home_lat,home_lng,link_code) VALUES ('student','staff',?,?,?,?,?,?,?,?,?)",
    ['د. علي الربيعي', '07755500000', pw, 'male', 'الجامعة التكنولوجية', 'الدورة', 33.2570, 44.3990, 'DRALI1']
  ).id;
  const parent = user('parent', 'علي حسن (أبو زهراء)', '07744444444');
  db.run('INSERT INTO parent_links (parent_id,student_id) VALUES (?,?)', [parent, st1]);
  // بطاقة ماستر تجريبية لولي الأمر (حتى يجرب يسدد اشتراك بنته تلقائياً)
  db.run("INSERT INTO payment_methods (user_id,provider,token,brand,last4,exp_month,exp_year) VALUES (?,'demo','demo_ok_seed_parent','mastercard','4444',12,2029)", [parent]);

  const drivers = [
    { name: 'أبو محمد', phone: '07801111111', gender: 'male', car: 'كيا بونگو', color: 'أبيض', plate: 'بغداد 12345 أ', seats: 11 },
    { name: 'أم علي', phone: '07802222222', gender: 'female', car: 'هيونداي H1', color: 'فضي', plate: 'بغداد 67890 ب', seats: 8 },
    { name: 'سيف جبار', phone: '07803333333', gender: 'male', car: 'تويوتا هايس', color: 'أبيض', plate: 'بغداد 24680 ج', seats: 12 },
  ];
  const colors = ['#1f3a5f', '#5a3d6b', '#3d5a3d'];
  const dIds = drivers.map((d, i) => {
    const id = user('driver', d.name, d.phone, { gender: d.gender });
    db.run("INSERT INTO drivers (user_id,car_model,car_color,plate,seats,id_photo,face_photo,car_photo,status,rating_sum,rating_count) VALUES (?,?,?,?,?,?,?,?,'approved',?,?)",
      [id, d.car, d.color, d.plate, d.seats, placeholder(`id_${id}.svg`, 'هوية', '#555'), placeholder(`face_${id}.svg`, d.name, colors[i]), placeholder(`car_${id}.svg`, d.car, '#3d6b4f'), [46, 39, 21][i], [10, 8, 6][i]]);
    return id;
  });
  const pend = user('driver', 'كرار ناصر', '07804444444', { gender: 'male' });
  db.run('INSERT INTO drivers (user_id,car_model,car_color,plate,seats,id_photo,face_photo,car_photo) VALUES (?,?,?,?,?,?,?,?)',
    [pend, 'كيا كرنفال', 'أسود', 'بغداد 11223 د', 7, placeholder(`id_${pend}.svg`, 'هوية', '#555'), placeholder(`face_${pend}.svg`, 'كرار', '#1f3a5f'), placeholder(`car_${pend}.svg`, 'كرنفال', '#3d6b4f')]);

  const line = (driver, o) => db.run(
    `INSERT INTO lines (driver_id,title,area,start_lat,start_lng,university,uni_lat,uni_lng,depart_time,return_time,days,seats,gender_policy,price_monthly,price_weekly,price_daily)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [driver, o.title, o.area, o.slat, o.slng, o.uni, o.ulat, o.ulng, o.dep, o.ret, '0,1,2,3,4,5,6', o.seats, o.gender, o.m, o.w, o.d]
  ).id;
  const L1 = line(dIds[0], { title: 'الدورة ← التكنولوجية (الصبح)', area: 'الدورة', slat: 33.2550, slng: 44.4010, uni: 'الجامعة التكنولوجية', ulat: 33.3127, ulng: 44.4467, dep: '07:30', ret: '14:00', seats: 11, gender: 'mixed', m: 100000, w: 27000, d: 6000 });
  line(dIds[1], { title: 'خط بنات: الدورة ← التكنولوجية', area: 'الدورة', slat: 33.2600, slng: 44.4060, uni: 'الجامعة التكنولوجية', ulat: 33.3127, ulng: 44.4467, dep: '07:45', ret: '13:30', seats: 8, gender: 'female', m: 110000, w: 30000, d: 7000 });
  line(dIds[2], { title: 'السيدية ← التكنولوجية', area: 'السيدية', slat: 33.2610, slng: 44.3490, uni: 'الجامعة التكنولوجية', ulat: 33.3127, ulng: 44.4467, dep: '07:15', ret: '14:30', seats: 12, gender: 'mixed', m: 90000, w: 25000, d: 5000 });
  db.run(
    `INSERT INTO lines (driver_id,title,area,start_lat,start_lng,university,uni_lat,uni_lng,depart_time,return_time,days,seats,gender_policy,price_monthly,price_weekly,price_daily,audience)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'staff')`,
    [dIds[0], 'خط التدريسيين: الدورة ← التكنولوجية', 'الدورة', 33.2560, 44.4000, 'الجامعة التكنولوجية', 33.3127, 44.4467, '08:00', '14:30', '0,1,2,3,4,5,6', 4, 'mixed', 150000, null, 8000]
  );
  line(dIds[2], { title: 'الدورة ← جامعة بغداد الجادرية', area: 'الدورة', slat: 33.2550, slng: 44.4010, uni: 'جامعة بغداد - الجادرية', ulat: 33.2716, ulng: 44.3780, dep: '07:40', ret: '13:00', seats: 12, gender: 'mixed', m: 75000, w: 20000, d: 4000 });

  const today = new Date(Date.now() + 180 * 60000).toISOString().slice(0, 10);
  const end = new Date(Date.now() + 180 * 60000 + 29 * 86400000).toISOString().slice(0, 10);
  // الدفع بالبطاقة فقط: كل طالب عنده بطاقة تجريبية، والاشتراكات مدفوعة بالبطاقة وتتجدد تلقائياً
  const card = (uid, last4) => db.run("INSERT INTO payment_methods (user_id,provider,token,brand,last4,exp_month,exp_year) VALUES (?,'demo',?,'mastercard',?,12,2029)", [uid, `demo_ok_seed_${uid}`, last4]).id;
  const c1 = card(st1, '4444'), c2 = card(st2, '5100');
  card(st3, '5200'); card(staff, '5300');
  const sub = (sid, cid, lat, lng) => {
    const id = db.run("INSERT INTO subscriptions (line_id,student_id,plan,price,commission,start_date,end_date,pickup_lat,pickup_lng,status,paid,auto_renew,payment_method_id,payer_id) VALUES (?,?,?,?,?,?,?,?,?,'active',1,1,?,?)", [L1, sid, 'monthly', 100000, 5000, today, end, lat, lng, cid, sid]).id;
    db.run("INSERT INTO payments (subscription_id,amount,commission,method,provider_ref) VALUES (?,100000,5000,'card',?)", [id, `demo_seed_${id}`]);
  };
  sub(st1, c1, 33.2585, 44.4045);
  sub(st2, c2, 33.2530, 44.3975);
  db.run('INSERT INTO line_requests (student_id,area,lat,lng,university,depart_time,plan) VALUES (?,?,?,?,?,?,?)', [st3, 'الدورة', 33.2610, 44.4080, 'جامعة النهرين', '08:00', 'monthly']);
  return { L1, staff, students: [st1, st2, st3], parent, drivers: dIds, pending: pend };
}

module.exports = { seedData, placeholderSvg };
