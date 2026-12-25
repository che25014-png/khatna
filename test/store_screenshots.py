# يصوّر لقطات المتاجر من نسخة التجربة: python3 test/store_screenshots.py
# آيفون 6.9" (1320×2868) + أندرويد (1080×1920) + صورة الواجهة لجوجل (1024×500)
import os, re
from playwright.sync_api import sync_playwright

BASE = os.environ.get('BASE', 'http://localhost:4000')
OUT = os.path.join(os.path.dirname(__file__), '..', 'docs', 'store', 'screenshots')
HIDE = '#dpFab,#dpWelcome,#dp{display:none!important}'

def run(device, vw, vh, scale):
    out = os.path.join(OUT, device); os.makedirs(out, exist_ok=True)
    with sync_playwright() as p:
        b = p.chromium.launch()
        ctx = b.new_context(viewport={'width': vw, 'height': vh}, device_scale_factor=scale, locale='ar')
        ctx.route(re.compile(r'^https?://(?!localhost).*'), lambda r: r.abort())
        pg = ctx.new_page()
        pg.goto(BASE); pg.wait_for_selector('#dpFab', timeout=20000)
        pg.evaluate("localStorage.clear()"); pg.reload(); pg.wait_for_selector('#dpFab', timeout=20000)
        pg.add_style_tag(content=HIDE)
        n = [0]
        def shot(name):
            pg.wait_for_timeout(700); n[0] += 1
            pg.screenshot(path=os.path.join(out, f'{n[0]:02d}-{name}.png'))
        def acc(phone):
            pg.evaluate(f"""async () => {{ const r = await fetch('/api/auth/login', {{method:'POST', headers:{{'content-type':'application/json'}}, body: JSON.stringify({{phone:'{phone}', password:'123456'}})}}); const j = await r.json();
              const a = window.__almasarApp; a.setSession(j.token, j.user); a.S.hist = []; a.go(''); }}""")
            pg.wait_for_timeout(1200)
        acc('07711111111'); pg.wait_for_selector('text=رحلة اليوم'); shot('home')
        pg.click('[data-go="#/s/search"]'); pg.wait_for_selector('text=الأفضل تطابقاً'); shot('smart-match')
        pg.locator('[data-line]').first.click(); pg.wait_for_selector('text=اختار نوع الاشتراك')
        pg.wait_for_selector('input[name=card]'); pg.evaluate("document.querySelector('input[name=plan]').closest('.card').scrollIntoView({block:'start'}); window.scrollBy(0,-70)"); pg.wait_for_timeout(400); shot('line-plans')
        # رحلة مباشرة مع تنبيه
        pg.evaluate("""async () => { const r = await fetch('/api/auth/login', {method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({phone:'07801111111', password:'123456'})}); const j = await r.json();
          await fetch('/api/trips/start', {method:'POST', headers:{'content-type':'application/json', authorization:'Bearer '+j.token}, body: JSON.stringify({line_id:1, direction:'go', lat:33.2470, lng:44.3890})}); }""")
        pg.wait_for_timeout(800)
        pg.click('[data-go="#/s/home"]'); pg.wait_for_selector('[data-track]'); pg.click('[data-track]')
        pg.wait_for_selector('#alertbar.show', timeout=30000); pg.wait_for_timeout(1500); shot('live-tracking')
        acc('07744444444'); pg.wait_for_selector('text=أولادي'); shot('parent')
        acc('07801111111'); pg.wait_for_selector('text=هلا أبو محمد')
        tr = pg.locator('[data-trip]')
        if tr.count(): tr.first.click(); pg.wait_for_selector('text=أقصر طريق'); shot('driver-route')
        acc('07755500000'); pg.wait_for_selector('text=خطوط مقترحة'); shot('staff')
        b.close()

def feature_graphic():
    out = os.path.join(OUT, '..'); os.makedirs(out, exist_ok=True)
    html = """<html dir=rtl><body style="margin:0;width:1024px;height:500px;background:#1b1b1b;font-family:Tahoma,sans-serif;color:#fff;display:flex;align-items:center;justify-content:space-between;padding:0 70px;box-sizing:border-box;overflow:hidden">
      <div><div style="font-size:84px;font-weight:800;line-height:1">المسار</div>
      <div style="font-size:32px;color:#d6d2c6;margin-top:18px">خطك للجامعة — سايق موثّق وتتبع مباشر</div>
      <div style="height:10px;width:360px;margin-top:30px;background:repeating-linear-gradient(90deg,#f5b700 0 40px,transparent 40px 64px);border-radius:5px"></div></div>
      <svg width="260" height="260" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#262626"/><path d="M14 44 C 24 44, 22 20, 32 20 S 40 44, 50 44" fill="none" stroke="#f5b700" stroke-width="6" stroke-linecap="round"/><circle cx="14" cy="44" r="4" fill="#fff"/><circle cx="50" cy="44" r="4" fill="#fff"/></svg>
    </body></html>"""
    with sync_playwright() as p:
        b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1024, 'height': 500})
        pg.set_content(html); pg.screenshot(path=os.path.join(out, 'play-feature-graphic.png')); b.close()

run('iphone-6.9', 440, 956, 3)
run('android-phone', 360, 640, 3)
feature_graphic()
print('done')
