// أدوات الموقع: المسافة، أقصر طريق لجمع الطلاب، وتقدير الوقت
const R = 6371; // نصف قطر الأرض كم

function toRad(d) { return (d * Math.PI) / 180; }

function distanceKm(a, b) {
  if (!a || !b || a.lat == null || b.lat == null) return Infinity;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

// مسافة نقطة عن خط مستقيم (من بداية الخط للجامعة) — حتى نعرف الطالب قريب من مسار الخط لو لا
function distanceToSegmentKm(p, a, b) {
  // نحول لإحداثيات مسطحة تقريبية (كافية داخل مدينة)
  const kx = 111.32 * Math.cos(toRad((a.lat + b.lat) / 2));
  const ky = 110.57;
  const P = { x: p.lng * kx, y: p.lat * ky };
  const A = { x: a.lng * kx, y: a.lat * ky };
  const B = { x: b.lng * kx, y: b.lat * ky };
  const ABx = B.x - A.x, ABy = B.y - A.y;
  const len2 = ABx * ABx + ABy * ABy;
  let t = len2 === 0 ? 0 : ((P.x - A.x) * ABx + (P.y - A.y) * ABy) / len2;
  t = Math.max(0, Math.min(1, t));
  const cx = A.x + t * ABx, cy = A.y + t * ABy;
  return Math.hypot(P.x - cx, P.y - cy);
}

function pathLength(points) {
  let d = 0;
  for (let i = 1; i < points.length; i++) d += distanceKm(points[i - 1], points[i]);
  return d;
}

// أقصر طريق: نبدي من موقع السايق، نمر على كل الطلاب، وننتهي بالجامعة
// أقرب جار + تحسين 2-opt (ممتاز لعدد ركاب الخط 4-14)
function optimizeRoute(start, stops, end) {
  if (!stops.length) return { order: [], distanceKm: distanceKm(start, end) };
  const remaining = stops.slice();
  const order = [];
  let cur = start;
  while (remaining.length) {
    let bi = 0, bd = Infinity;
    remaining.forEach((s, i) => { const d = distanceKm(cur, s); if (d < bd) { bd = d; bi = i; } });
    cur = remaining.splice(bi, 1)[0];
    order.push(cur);
  }
  const full = () => [start, ...order, ...(end ? [end] : [])];
  let improved = true, guard = 0;
  while (improved && guard++ < 200) {
    improved = false;
    for (let i = 0; i < order.length - 1; i++) {
      for (let k = i + 1; k < order.length; k++) {
        const before = pathLength(full());
        const rev = order.slice(i, k + 1).reverse();
        const old = order.splice(i, k - i + 1, ...rev);
        const after = pathLength(full());
        if (after + 1e-9 < before) { improved = true; }
        else { order.splice(i, k - i + 1, ...old); }
      }
    }
  }
  return { order, distanceKm: pathLength(full()) };
}

// سرعة تقديرية داخل بغداد مع الزحام
const CITY_KMH = 22;
function etaMinutes(km) { return Math.max(1, Math.round((km * 1.3 / CITY_KMH) * 60)); }

function timeToMin(t) {
  if (!t) return null;
  const [h, m] = String(t).split(':').map(Number);
  return h * 60 + (m || 0);
}

module.exports = { distanceKm, distanceToSegmentKm, optimizeRoute, etaMinutes, timeToMin };
