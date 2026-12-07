# اختبار نسخة التجربة (ملف واحد) تحت نفس قيود الـ Artifact
import sys, os, re, time
from playwright.sync_api import sync_playwright

BASE = os.environ.get('BASE', 'http://localhost:4000')
OUT = os.environ.get('OUT', '/tmp/demo_shots')
os.makedirs(OUT, exist_ok=True)
errors, steps = [], []

def run():
    with sync_playwright() as p:
        b = p.chromium.launch()
        ctx = b.new_context(viewport={'width': 390, 'height': 844}, locale='ar')
        ctx.route(re.compile(r'^https?://(?!localhost).*'), lambda r: r.abort())
        page = ctx.new_page()
        page.on('pageerror', lambda e: errors.append(f'PAGEERROR: {e}'))
        def on_console(m):
            t = m.text
            if m.type == 'error' and 'net::ERR_FAILED' not in t and 'Failed to load resource' not in t and 'fonts.googleapis' not in t:
                errors.append('CONSOLE: ' + t[:300])
        page.on('console', on_console)

        def shot(name):
            page.wait_for_timeout(500); page.screenshot(path=f'{OUT}/{name}.png'); steps.append(name)
        def wait_text(t, timeout=8000):
            page.get_by_text(t, exact=False).first.wait_for(timeout=timeout)
        def panel():
            page.click('#dpFab'); page.wait_for_selector('.dp-sheet')
        def acc(phone):
            panel(); page.click(f'[data-acc="{phone}"]'); page.wait_for_timeout(900)
        def clock(v):
            panel(); page.click(f'[data-clock="{v}"]'); page.wait_for_timeout(700); page.click('[data-dp=close]')

        t0 = time.time()
        page.goto(BASE); page.wait_for_selector('#dpWelcome', timeout=20000)
        steps.append(f'loaded in {time.time()-t0:.1f}s')
        shot('00_welcome')
        page.click('#dpGo'); page.wait_for_selector('.dp-sheet'); shot('01_panel')
        page.click('[data-dp=close]'); wait_text('تسجيل الدخول'); shot('02_login')

        # الخط ما اجه
        acc('07722222222'); wait_text('رحلة اليوم'); clock('07:55')
        page.click('[data-missed]'); page.click('#ok'); wait_text('خط بديل لليوم'); shot('10_missed_alternates')
        panel(); page.click('[data-dp=real]'); page.wait_for_timeout(600); page.click('[data-dp=close]')

        # مريم: مطابقة + اشتراك
        acc('07755500000'); wait_text('خطوط مقترحة'); shot('15_doctor_home')
        if 'خط التدريسيين' not in page.inner_text('#app'): errors.append('doctor home missing staff line')
        acc('07733333333'); wait_text('خطوط مقترحة'); shot('20_maryam_home')
        if 'خط التدريسيين' in page.inner_text('#app'): errors.append('student sees staff line')
        page.locator('[data-line]', has_text='بنات').first.click(); wait_text('اختار نوع الاشتراك'); shot('21_line')
        page.click('#sub'); wait_text('طلبات الخطوط'); shot('22_after_sub')
        page.click('#req'); page.wait_for_selector('#rf'); page.select_option('#rf select[name=university]', 'جامعة دجلة'); page.click('#rf button'); page.wait_for_timeout(700)
        acc('07802222222'); page.click('[data-go="#/d/lines"]'); wait_text('طلبات انضمام'); page.locator('[data-acc]').first.click(); page.wait_for_timeout(800)
        page.locator('[data-pay]').first.click(); page.click('#ok'); page.wait_for_timeout(800); shot('23_driver2_paid')

        # رحلة مباشرة
        acc('07711111111'); wait_text('رحلة اليوم')
        panel(); page.click('[data-dp=trip]'); page.wait_for_timeout(1200)
        wait_text('الخط بالطريق'); shot('30_zahra_trip')
        page.click('[data-track]'); wait_text('تتبع الخط')
        page.wait_for_selector('#alertbar.show', timeout=30000); shot('31_track_alert')
        seen = set()
        for i in range(25):
            if page.is_visible('#alertbar.show'): seen.add(page.inner_text('#alertbar').split('\n')[0])
            page.wait_for_timeout(1000)
        steps.append('alerts seen: ' + ' / '.join(seen))
        if not any('قريب' in x or 'وصل عندك' in x for x in seen): errors.append('no proximity alert in demo: ' + str(seen))
        shot('31b_track_moving')
        acc('07744444444'); wait_text('أولادي'); shot('40_parent')
        page.click('[data-track]'); page.wait_for_timeout(4000); shot('41_parent_track')
        # ننتظر السيارة توصل
        acc('07801111111'); wait_text('صباح الخير'); shot('50_driver_today')
        ok = False
        for i in range(40):
            page.wait_for_timeout(2500)
            done = page.evaluate("window.AlmasarServer.db.get(\"SELECT status FROM trips WHERE direction='go' ORDER BY id DESC LIMIT 1\").status")
            if done == 'completed': ok = True; break
        if not ok: errors.append('AUTO-DRIVE did not complete trip')
        acc('07744444444'); page.click('#bellBtn'); page.wait_for_timeout(800); shot('42_parent_notifs')
        txt = page.inner_text('#app')
        if 'وصل' not in txt: errors.append('parent has no arrival notification')

        # السايق: إلغاء الرجعة + الطلب
        acc('07801111111'); wait_text('صباح الخير')
        page.locator('[data-cancel][data-dir=return]').first.click(); page.click('#ok'); page.wait_for_timeout(900); shot('51_driver_cancel_return')
        page.click('[data-go="#/d/demand"]'); wait_text('طلبات الطلاب'); shot('52_demand')
        page.locator('[data-open]').first.click(); page.wait_for_selector('#lf'); page.wait_for_timeout(500)
        page.fill('input[name=price_monthly]', '95000'); page.click('#lf button[type=submit]'); wait_text('أضف خط جديد'); shot('53_new_line')

        # أصناف الخطوط + التسديد التلقائي
        acc('07711111111'); wait_text('أصناف الخطوط'); shot('55_home_categories')
        if 'خط بديل لليوم' not in page.inner_text('#app'): errors.append('alternate button missing on home')
        page.locator('[data-cat=daily]').click(); wait_text('دوّر على خط'); page.wait_for_timeout(600); shot('56_search_daily_cat')
        page.click('[data-go="#/account"]'); wait_text('البطاقات'); page.click('#addCard'); page.wait_for_selector('#okc'); shot('57_add_card'); page.click('#okc'); page.wait_for_timeout(800)
        if '4444' not in page.inner_text('#app'): errors.append('card not listed')
        page.click('[data-go="#/s/subs"]'); wait_text('فعّل التسديد التلقائي'); page.locator('[data-autopay]').first.click(); page.wait_for_selector('#okap'); page.click('#okap'); page.wait_for_timeout(1000)
        wait_text('يتجدد تلقائياً'); shot('58_autopay_on')
        panel(); page.click('[data-add="43200"]'); page.wait_for_timeout(4500); page.click('[data-dp=close]')
        page.click('#bellBtn'); page.wait_for_timeout(800); shot('59_renewed_notif')
        if 'تجدد اشتراكك' not in page.inner_text('#app'): errors.append('no renewal notification: ' + page.inner_text('#app')[:300])
        acc('07744444444'); wait_text('أولادي'); shot('59b_parent_autopay')
        panel(); page.click('[data-dp=real]'); page.wait_for_timeout(600); page.click('[data-dp=close]')

        # تسجيل سايق جديد بالصور
        panel(); page.click('[data-dp=new]'); page.wait_for_selector('#f')
        page.click('[data-role=driver]'); page.wait_for_selector('[data-photo=id_photo]', state='attached')
        page.fill('input[name=name]', 'سايق تجربة'); page.fill('input[name=phone]', '07809999999'); page.fill('input[name=password]', '123456')
        page.click('[data-g=male]'); page.fill('input[name=car_model]', 'كيا'); page.fill('input[name=plate]', '999')
        for k in ['id_photo', 'face_photo', 'car_photo']:
            page.set_input_files(f'[data-photo={k}]', '/tmp/photo.png'); page.wait_for_timeout(500)
        page.fill('input[name=name]', 'سايق تجربة'); page.fill('input[name=phone]', '07809999999'); page.fill('input[name=password]', '123456')
        page.click('[data-g=male]'); page.fill('input[name=car_model]', 'كيا'); page.fill('input[name=plate]', '999')
        page.check('input[name=agree]'); page.click('#f button[type=submit]'); wait_text('بانتظار التوثيق'); shot('60_new_driver_pending')

        # الإدارة
        acc('07700000000'); wait_text('لوحة الإدارة'); shot('70_admin')
        page.click('[data-go="#/a/drivers"]'); wait_text('سايق تجربة'); shot('71_admin_verify')
        page.locator('[data-ok]').first.click(); page.wait_for_timeout(700)
        page.click('[data-go="#/a/money"]'); wait_text('العمولات'); shot('72_admin_money')

        # حفظ بعد إعادة التحميل
        page.reload(); page.wait_for_selector('#dpFab', timeout=20000); page.wait_for_timeout(1500)
        if 'لوحة الإدارة' not in page.inner_text('#app'): errors.append('session/data not kept after reload: ' + page.inner_text('#app')[:120])
        shot('80_after_reload')
        panel(); page.click('[data-dp=reset]'); wait_text('تسجيل الدخول'); shot('81_after_reset')
        b.close()

try:
    run()
except Exception as e:
    errors.append('EXCEPTION: ' + str(e)[:700])
print('steps:', ' | '.join(steps))
print('errors:', len(errors))
for e in errors: print(' -', e[:400])
sys.exit(1 if errors else 0)
