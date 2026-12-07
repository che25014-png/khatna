# اختبار الواجهة بالمتصفح: يدخل بكل الأدوار ويجرب الشاشات ويصور
import sys, os, re
from playwright.sync_api import sync_playwright

BASE = os.environ.get('BASE', 'http://localhost:3000')
OUT = os.environ.get('OUT', '/tmp/shots')
os.makedirs(OUT, exist_ok=True)
errors = []
steps = []

def run():
    with sync_playwright() as p:
        b = p.chromium.launch()
        ctx = b.new_context(viewport={'width': 390, 'height': 844}, locale='ar', geolocation={'latitude': 33.2450, 'longitude': 44.3800}, permissions=['geolocation'])
        # نمنع الإنترنت الخارجي (خطوط/خرائط) حتى ما يعلگ الاختبار
        ctx.route(re.compile(r'^https?://(?!localhost).*'), lambda r: r.abort())
        page = ctx.new_page()
        page.on('pageerror', lambda e: errors.append(f'PAGEERROR {page.url}: {e}'))
        page.on('console', lambda m: errors.append(f'CONSOLE {page.url}: {m.text}') if m.type == 'error' and 'net::' not in m.text and 'Failed to load resource' not in m.text else None)
        page.on('dialog', lambda d: (errors.append('DIALOG ' + d.message), d.dismiss()))

        def shot(name):
            page.wait_for_timeout(500)
            page.screenshot(path=f'{OUT}/{name}.png', full_page=True)
            steps.append(name)

        def wait_text(t, timeout=6000):
            page.get_by_text(t, exact=False).first.wait_for(timeout=timeout)

        n = [0]
        def fresh(h):
            page.evaluate('localStorage.clear()'); n[0] += 1
            page.goto(f'{BASE}/?n={n[0]}{h}')

        def login(phone, pw='123456'):
            fresh('#/login'); page.wait_for_selector('#f')
            page.fill('input[name=phone]', phone); page.fill('input[name=password]', pw)
            page.click('#f button[type=submit]')
            page.wait_for_timeout(900)

        page.goto(BASE + '/#/login'); page.wait_for_selector('#f'); shot('01_login')

        # تسجيل طالب جديد
        page.click('text=سجّل جديد'); page.wait_for_selector('#f')
        shot('02_register')
        page.fill('input[name=name]', 'علي جديد'); page.fill('input[name=phone]', '07755555555'); page.fill('input[name=password]', '123456')
        page.click('[data-g=male]')
        page.select_option('select[name=university]', 'الجامعة التكنولوجية'); page.select_option('select[name=area]', 'الدورة')
        page.check('input[name=agree]'); page.click('#f button[type=submit]'); wait_text('خطوط مقترحة إلك'); shot('03_new_student_home')

        # تسجيل سايق (يتأكد من شاشة الرفع)
        fresh('#/register'); page.wait_for_selector('#f')
        page.click('[data-role=driver]'); page.wait_for_selector('[data-photo=id_photo]', state='attached'); shot('04_register_driver')

        # دخول برمز تحقق
        fresh('#/login'); page.wait_for_selector('#f'); page.click('#otpLogin'); page.wait_for_selector('#of')
        page.fill('#of input[name=phone]', '07755500000'); page.click('#ob'); page.wait_for_selector('#step2:not([hidden])')
        code = page.inner_text('#hint').split(':')[-1].strip(); page.fill('#of input[name=code]', code); shot('05_otp_login')
        page.click('#ob'); wait_text('خطوط مقترحة'); shot('06_doctor_home')
        if 'خط التدريسيين' not in page.inner_text('#app'): errors.append('doctor does not see staff line')

        # الطالبة المشتركة
        login('07711111111'); wait_text('رحلة اليوم'); shot('10_student_home')
        page.click('[data-tab=cheapest]'); shot('11_student_home_cheapest')
        page.goto(BASE + '/#/s/search'); wait_text('الأفضل تطابقاً'); shot('12_search')
        page.click('[data-p=daily]'); page.wait_for_timeout(600); shot('13_search_daily')
        page.locator('[data-line]').first.click(); wait_text('اختار نوع الاشتراك'); shot('14_line_detail')
        page.goto(BASE + '/#/s/subs'); wait_text('طلبات الخطوط'); shot('15_subs')
        page.click('#req'); page.wait_for_selector('#rf'); shot('16_request_sheet'); page.click('#rf button'); page.wait_for_timeout(700)
        page.goto(BASE + '/#/account'); wait_text('كود ربط'); shot('17_account_student')
        page.goto(BASE + '/#/s/home'); wait_text('رحلة اليوم')
        page.click('[data-absent]'); page.wait_for_selector('#ok'); shot('18_absent_sheet'); page.click('[data-close]')
        page.click('[data-track]'); wait_text('تتبع الخط'); page.wait_for_timeout(800); shot('19_track_before')

        # السايق يبدي الرحلة
        login('07801111111'); wait_text('صباح الخير'); shot('20_driver_today')
        page.locator('[data-start][data-dir=go]').first.click(); wait_text('أقصر طريق', 8000); shot('21_driver_trip')
        trip_url = page.url
        page.goto(BASE + '/#/d/lines'); wait_text('أضف خط جديد'); shot('22_driver_lines')
        page.goto(BASE + '/#/d/line-new'); page.wait_for_selector('#lf'); shot('23_line_form')
        page.goto(BASE + '/#/d/demand'); wait_text('طلبات الطلاب'); shot('24_demand')
        page.goto(BASE + '/#/d/earnings'); wait_text('عمولة المسار'); shot('25_earnings')

        # الطالبة تتبع والخط بالطريق
        login('07711111111'); wait_text('الخط بالطريق'); shot('30_student_home_trip_started')
        page.wait_for_timeout(1500)
        page.evaluate("""async () => { const r = await fetch('/api/auth/login', {method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({phone:'07801111111', password:'123456'})}); const j = await r.json();
          await fetch('/api/location', {method:'POST', headers:{'content-type':'application/json', authorization:'Bearer '+j.token}, body: JSON.stringify({lat:33.2585, lng:44.4045})}); }""")
        page.wait_for_selector('#alertbar.show', timeout=8000); shot('33_alert_banner')
        if 'وصل عندك' not in page.inner_text('#alertbar'): errors.append('alert banner text: ' + page.inner_text('#alertbar'))
        page.click('#alertbar'); wait_text('تتبع الخط'); page.wait_for_timeout(800); shot('31_track_live')
        page.click('#share'); page.wait_for_timeout(600); shot('32_track_sharing')

        # ولي الأمر
        login('07744444444'); wait_text('زهراء'); shot('40_parent_kids')
        page.click('[data-track]'); wait_text('تتبع الخط'); page.wait_for_timeout(700); shot('41_parent_track')
        page.goto(BASE + '/#/notifs'); page.wait_for_timeout(700); shot('42_parent_notifs')

        # السايق يصعد الطلاب وينهي
        login('07801111111'); page.goto(trip_url); wait_text('أقصر طريق')
        while page.locator('[data-picked]').count():
            page.locator('[data-picked]').first.click(); page.wait_for_timeout(700)
        shot('26_trip_all_picked')
        page.click('#done'); page.click('#ok'); wait_text('صباح الخير'); shot('27_driver_after_trip')

        # الإدارة
        login('07700000000', 'admin123'); wait_text('لوحة الإدارة'); shot('50_admin_dash')
        page.goto(BASE + '/#/a/users'); wait_text('المستخدمين'); shot('54_admin_users')
        page.goto(BASE + '/#/a/drivers'); wait_text('توثيق السواق'); shot('51_admin_drivers')
        page.locator('[data-ok]').first.click(); page.wait_for_timeout(700)
        page.goto(BASE + '/#/a/reports'); wait_text('البلاغات'); shot('52_admin_reports')
        page.goto(BASE + '/#/a/money'); wait_text('العطل'); shot('53_admin_money')

        # طالبة جديدة: اشتراك بخط البنات + طلب
        login('07733333333'); wait_text('خطوط مقترحة'); shot('60_new_girl_home')
        page.goto(BASE + '/#/s/search'); wait_text('الأفضل تطابقاً')
        page.locator('[data-line]', has_text='بنات').first.click(); wait_text('اختار نوع الاشتراك')
        page.click('#sub'); wait_text('طلبات الخطوط'); shot('61_after_subscribe')

        # السايقة توافق
        login('07802222222'); page.goto(BASE + '/#/d/lines'); wait_text('طلبات انضمام'); shot('70_driver2_requests')
        page.locator('[data-acc]').first.click(); page.wait_for_timeout(800); shot('71_driver2_accepted')
        page.locator('[data-pay]').first.click(); page.click('#ok'); page.wait_for_timeout(800); shot('72_driver2_paid')

        # الطالبة تقيم
        login('07733333333'); page.goto(BASE + '/#/s/subs'); wait_text('فعّال')
        page.locator('[data-rate]').first.click(); page.wait_for_selector('.star-pick')
        for k in ['stars', 'punctuality', 'safety', 'cleanliness']:
            page.locator(f'.star-pick[data-k={k}] button[data-v="5"]').click()
        shot('62_rate'); page.click('#ok'); page.wait_for_timeout(700)
        page.goto(BASE + '/#/notifs'); page.wait_for_timeout(600); shot('63_notifs')
        b.close()

try:
    run()
except Exception as e:
    errors.append('EXCEPTION: ' + str(e)[:800])
print('screens:', len(steps), ' '.join(steps))
print('errors:', len(errors))
for e in errors: print(' -', e[:400])
sys.exit(1 if errors else 0)
