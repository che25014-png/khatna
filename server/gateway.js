// بوابة الدفع بالبطاقة (ماستر كارد / فيزا)
// PAYMENT_PROVIDER = demo (تجربة، بدون فلوس حقيقية) | hosted (بوابة حقيقية بعد عقد تاجر مع مصرف/شركة دفع)
//
// مهم: السيرفر ما يستلم ولا يخزن رقم البطاقة أبداً. البطاقة تنكتب بصفحة البوابة الآمنة،
// والبوابة ترجعلنا "توكن" + آخر 4 أرقام بس. هذا اللي نخزنه ونسحب بيه.
const crypto = require('crypto');

// بالإنتاج بدون بوابة مضبوطة: الدفع بالبطاقة مطفي (حتى ما تنقبل بطاقات تجريبية بالنسخة الحقيقية)
const provider = () => process.env.PAYMENT_PROVIDER || (process.env.NODE_ENV === 'production' ? 'none' : 'demo');
const enabled = () => provider() !== 'none';
const isDemo = () => provider() === 'demo';

function demoCard(kind) {
  const decline = kind === 'decline';
  const y = new Date().getUTCFullYear() + 3;
  return {
    provider: 'demo',
    token: `demo_${decline ? 'decline' : 'ok'}_${crypto.randomBytes(8).toString('hex')}`,
    brand: 'mastercard',
    last4: decline ? '0002' : '4444',
    exp_month: 12, exp_year: y,
  };
}

// يرجع { url } لصفحة البوابة حتى يضيف المستخدم بطاقته
function createCardSession(userId, returnUrl) {
  if (!enabled()) throw Object.assign(new Error('الدفع بالبطاقة مو متوفر حالياً — ادفع كاش للسايق'), { status: 503 });
  if (isDemo()) return { mode: 'demo' };
  const base = process.env.PAYMENT_CHECKOUT_URL;
  if (!base) throw Object.assign(new Error('بوابة الدفع مو مضبوطة بعد'), { status: 503 });
  const u = new URL(base);
  u.searchParams.set('merchant', process.env.PAYMENT_MERCHANT_ID || '');
  u.searchParams.set('customer', String(userId));
  u.searchParams.set('return_url', returnUrl);
  return { mode: 'redirect', url: u.toString() };
}

// تحقق توقيع إشعار البوابة (webhook)
function verifyWebhook(rawBody, signature) {
  const secret = process.env.PAYMENT_WEBHOOK_SECRET;
  if (!secret || !signature) return false;
  const expect = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  try { return crypto.timingSafeEqual(Buffer.from(expect), Buffer.from(String(signature))); } catch (e) { return false; }
}

// سحب مبلغ من بطاقة محفوظة. يرجع { ok, ref } أو { ok:false, error }
async function charge(method, amount, reference) {
  if (method.provider === 'demo') {
    if (String(method.token).startsWith('demo_decline')) return { ok: false, error: 'البطاقة مرفوضة — الرصيد غير كافي' };
    return { ok: true, ref: `demo_${crypto.randomBytes(6).toString('hex')}` };
  }
  try {
    const r = await fetch(`${process.env.PAYMENT_API_URL}/charges`, {
      method: 'POST',
      headers: { authorization: `Bearer ${process.env.PAYMENT_API_KEY}`, 'content-type': 'application/json', 'idempotency-key': reference },
      body: JSON.stringify({ token: method.token, amount, currency: 'IQD', reference }),
    });
    const j = await r.json().catch(() => ({}));
    if (r.ok && (j.status === 'succeeded' || j.status === 'paid')) return { ok: true, ref: j.id || reference };
    return { ok: false, error: j.message || 'فشل الدفع' };
  } catch (e) {
    return { ok: false, error: 'ما گدرنا نوصل لبوابة الدفع' };
  }
}

module.exports = { provider, enabled, isDemo, demoCard, createCardSession, verifyWebhook, charge };
