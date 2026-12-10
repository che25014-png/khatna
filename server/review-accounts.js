// حسابات مراجعة المتاجر (آبل وجوجل يطلبون حساب يدخلون بيه حتى يراجعون التطبيق)
// يشتغل مرة وحدة على السيرفر الحقيقي:  node server/review-accounts.js
// يسوي: راكب + سايق موثّق بخط + ولي أمر مربوط، ويطبع الأرقام والرمز
const crypto = require('crypto');
const db = require('./db');
const { hashPassword } = require('./app');
const { placeholderSvg } = require('./seed-data');
const fs = require('fs');
const path = require('path');

(async () => {
  await db.init();
  const pw = process.env.REVIEW_PASSWORD || crypto.randomBytes(6).toString('base64url');
  const h = hashPassword(pw);
  const UP = path.join(process.env.DATA_DIR || path.join(__dirname, '..', 'data'), 'uploads');
  fs.mkdirSync(UP, { recursive: true });
  const phones = { rider: '07000000001', driver: '07000000002', parent: '07000000003' };
  const upsert = (role, name, phone, extra = {}) => {
    const ex = db.get('SELECT id FROM users WHERE phone=?', [phone]);
    if (ex) { db.run('UPDATE users SET pass_hash=?, blocked=0 WHERE id=?', [h, ex.id]); return ex.id; }
    return db.run('INSERT INTO users (role,name,phone,pass_hash,gender,university,area,home_lat,home_lng,link_code) VALUES (?,?,?,?,?,?,?,?,?,?)',
      [role, name, phone, h, extra.gender || null, extra.university || null, extra.area || null, extra.lat ?? null, extra.lng ?? null, extra.code || null]).id;
  };
  const rider = upsert('student', 'حساب مراجعة (راكب)', phones.rider, { gender: 'male', university: 'الجامعة التكنولوجية', area: 'الدورة', lat: 33.2585, lng: 44.4045, code: 'REVIEW' });
  const driver = upsert('driver', 'حساب مراجعة (سايق)', phones.driver, { gender: 'male' });
  const parent = upsert('parent', 'حساب مراجعة (ولي أمر)', phones.parent);
  if (!db.get('SELECT user_id FROM drivers WHERE user_id=?', [driver])) {
    for (const [k, l, c] of [['id', 'ID', '#555'], ['face', 'Driver', '#1f3a5f'], ['car', 'Car', '#3d6b4f']]) fs.writeFileSync(path.join(UP, `${k}_${driver}.svg`), placeholderSvg(l, c));
    db.run("INSERT INTO drivers (user_id,car_model,car_color,plate,seats,id_photo,face_photo,car_photo,status) VALUES (?,?,?,?,?,?,?,?,'approved')",
      [driver, 'Kia Bongo', 'White', 'REVIEW 1', 11, `id_${driver}.svg`, `face_${driver}.svg`, `car_${driver}.svg`]);
  }
  let line = db.get('SELECT id FROM lines WHERE driver_id=? AND active=1', [driver]);
  if (!line) {
    line = { id: db.run(`INSERT INTO lines (driver_id,title,area,start_lat,start_lng,university,uni_lat,uni_lng,depart_time,return_time,days,seats,gender_policy,price_monthly,price_weekly,price_daily)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, [driver, 'الدورة ← التكنولوجية (مراجعة)', 'الدورة', 33.2550, 44.4010, 'الجامعة التكنولوجية', 33.3127, 44.4467, '07:30', '14:00', '0,1,2,3,4,5,6', 11, 'mixed', 100000, 27000, 6000]).id };
  }
  const today = new Date(Date.now() + 180 * 60000).toISOString().slice(0, 10);
  const end = new Date(Date.now() + 180 * 60000 + 364 * 86400000).toISOString().slice(0, 10);
  if (!db.get("SELECT id FROM subscriptions WHERE student_id=? AND line_id=? AND status='active'", [rider, line.id])) {
    db.run("INSERT INTO subscriptions (line_id,student_id,plan,price,commission,start_date,end_date,pickup_lat,pickup_lng,status,paid) VALUES (?,?,?,?,?,?,?,?,?,'active',1)", // اشتراك مجاني للمراجعة (مدفوع)
      [line.id, rider, 'monthly', 100000, 5000, today, end, 33.2585, 44.4045]);
  }
  db.run('INSERT OR IGNORE INTO parent_links (parent_id,student_id) VALUES (?,?)', [parent, rider]);
  db.saveNow();
  console.log(`
حسابات المراجعة جاهزة (الرمز لكل الحسابات: ${pw})
  راكب:     ${phones.rider}
  سايق:     ${phones.driver}
  ولي أمر:  ${phones.parent}
انسخها بخانة "App Review Information" بآبل، و"App access" بجوجل.`);
  process.exit(0);
})();
