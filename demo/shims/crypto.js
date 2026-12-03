// بدائل crypto للمتصفح (نسخة تجربة فقط — مو للإنتاج)
const { Buffer } = require('buffer');
const rnd = (n) => { const a = new Uint8Array(n); (globalThis.crypto || window.crypto).getRandomValues(a); return a; };
function hash32(str, len) {
  // خلط بسيط ثابت (FNV + xorshift) يطلع len بايت
  const out = new Uint8Array(len);
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  for (let i = 0; i < len; i++) { h ^= h << 13; h >>>= 0; h ^= h >>> 17; h ^= h << 5; h >>>= 0; h = (h + str.charCodeAt(i % str.length) * 31 + i) >>> 0; out[i] = h & 255; }
  return out;
}
function createHash() {
  let data = '';
  const h = { update(x) { data += String(x); return h; }, digest() { return Array.from(hash32(data, 32)).map((b) => b.toString(16).padStart(2, '0')).join(''); } };
  return h;
}
module.exports = {
  createHash,
  randomBytes: (n) => Buffer.from(rnd(n)),
  randomInt: (n) => Math.floor((rnd(4).reduce((a, b) => a * 256 + b, 0) / 4294967296) * n),
  scryptSync: (pw, salt, len) => Buffer.from(hash32(String(pw) + '|' + String(salt), len)),
  timingSafeEqual: (a, b) => a.length === b.length && a.every((x, i) => x === b[i]),
};
