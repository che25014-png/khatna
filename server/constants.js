// ثوابت مشتركة: الجامعات والمناطق ببغداد (إحداثيات تقريبية — تكدر تعدلها)
const UNIVERSITIES = [
  { name: 'الجامعة التكنولوجية', lat: 33.3127, lng: 44.4467 },
  { name: 'جامعة بغداد - الجادرية', lat: 33.2716, lng: 44.3780 },
  { name: 'جامعة بغداد - باب المعظم', lat: 33.3560, lng: 44.3870 },
  { name: 'الجامعة المستنصرية', lat: 33.3640, lng: 44.4000 },
  { name: 'جامعة النهرين', lat: 33.2797, lng: 44.3786 },
  { name: 'الجامعة العراقية', lat: 33.3520, lng: 44.3420 },
  { name: 'جامعة دجلة', lat: 33.2600, lng: 44.3760 },
  { name: 'كلية المنصور الجامعة', lat: 33.3190, lng: 44.3370 },
];

const AREAS = [
  { name: 'الدورة', lat: 33.2550, lng: 44.4010 },
  { name: 'السيدية', lat: 33.2610, lng: 44.3490 },
  { name: 'البياع', lat: 33.2840, lng: 44.3410 },
  { name: 'الكرادة', lat: 33.3030, lng: 44.4220 },
  { name: 'المنصور', lat: 33.3150, lng: 44.3480 },
  { name: 'اليرموك', lat: 33.3000, lng: 44.3330 },
  { name: 'الأعظمية', lat: 33.3700, lng: 44.3800 },
  { name: 'الكاظمية', lat: 33.3800, lng: 44.3400 },
  { name: 'زيونة', lat: 33.3270, lng: 44.4520 },
  { name: 'بغداد الجديدة', lat: 33.3100, lng: 44.4900 },
  { name: 'الشعب', lat: 33.4020, lng: 44.4200 },
  { name: 'العامرية', lat: 33.2950, lng: 44.2870 },
];

const PLAN_DAYS = { monthly: 30, weekly: 7, daily: 1 };
const PLAN_LABEL = { monthly: 'شهري', weekly: 'أسبوعي', daily: 'يومي' };
const COMMISSION_RATE = 0.05; // نسبة المسار من كل اشتراك

// صفحات سياسة الخصوصية والشروط وحذف الحساب (مطلوبة للمتاجر)
const LEGAL_BASE = (typeof process !== 'undefined' && process.env && process.env.LEGAL_BASE_URL) || 'https://che25014-png.github.io/khatna';
const LEGAL = { privacy_url: `${LEGAL_BASE}/privacy.html`, terms_url: `${LEGAL_BASE}/terms.html`, delete_url: `${LEGAL_BASE}/delete-account.html` };

module.exports = { LEGAL, UNIVERSITIES, AREAS, PLAN_DAYS, PLAN_LABEL, COMMISSION_RATE };
