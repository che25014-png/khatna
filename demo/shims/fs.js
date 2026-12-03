// نظام ملفات بالذاكرة + حفظ بـ localStorage (قاعدة البيانات والصور)
const files = new Map();
const KEY = 'almasar_demo_fs_v3';
const enc = (v) => {
  if (typeof v === 'string') return { t: 's', d: v };
  const bytes = v instanceof Uint8Array ? v : new Uint8Array(v);
  let bin = ''; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return { t: 'b', d: btoa(bin) };
};
const dec = (o) => {
  if (o.t === 's') return o.d;
  const bin = atob(o.d); const u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u;
};
try {
  const raw = localStorage.getItem(KEY);
  if (raw) Object.entries(JSON.parse(raw)).forEach(([k, v]) => files.set(k, dec(v)));
} catch (e) { /* التخزين مو متاح — نشتغل بالذاكرة */ }

let t = null;
function persist() {
  clearTimeout(t);
  t = setTimeout(() => {
    try { const o = {}; files.forEach((v, k) => (o[k] = enc(v))); localStorage.setItem(KEY, JSON.stringify(o)); } catch (e) { /* ممتلئ أو ممنوع */ }
  }, 400);
}
const norm = (p) => String(p).replace(/\\/g, '/');
module.exports = {
  existsSync: (p) => files.has(norm(p)),
  readFileSync: (p) => { if (!files.has(norm(p))) throw new Error('ENOENT ' + p); return files.get(norm(p)); },
  writeFileSync: (p, d) => { files.set(norm(p), typeof d === 'string' ? d : new Uint8Array(d)); persist(); },
  renameSync: (a, b) => { files.set(norm(b), files.get(norm(a))); files.delete(norm(a)); persist(); },
  unlinkSync: (p) => { files.delete(norm(p)); persist(); },
  mkdirSync: () => {},
  mkdtempSync: (p) => p + Math.random().toString(36).slice(2),
  rmSync: () => {},
  statSync: (p) => ({ size: (files.get(norm(p)) || '').length }),
  __files: files,
  __reset: () => { files.clear(); try { localStorage.removeItem(KEY); } catch (e) {} },
  __flush: () => { clearTimeout(t); try { const o = {}; files.forEach((v, k) => (o[k] = enc(v))); localStorage.setItem(KEY, JSON.stringify(o)); } catch (e) {} },
};
