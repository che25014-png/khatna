# المسار — دليل Claude Code

منصة تربط طلاب الجامعات والتدريسيين (الدكاترة) بسواق الخطوط ببغداد. الواجهة عربية RTL، والمستخدم صاحب المشروع (محمد) يحچي باللهجة العراقية، فاكتب له بنفس اللهجة.

## الأوامر
```bash
npm install
npm run seed          # بيانات تجريبية (npm run seed -- --force حتى تمسح وتعيد)
npm start             # http://localhost:3000
npm test              # 185 اختبار للباك إند — لازم تبقى كلها ناجحة
npm run build:demo    # dist/almasar-mvp.html (نسخة التجربة، ملف واحد)
npm run build:pwa     # dist/pwa (نسخة الويب اللي تنزل على الموبايل)
python3 test/ui_test.py        # اختبار الواجهة (يحتاج السيرفر شغال على 3000 وبيانات seed جديدة)
python3 test/ui_demo_test.py   # اختبار نسخة التجربة (node test/serve-demo.js على 4000)
```

## الهيكل
- `server/app.js` — كل الـ API والمنطق (Express). `server/db.js` قاعدة SQLite عن طريق sql.js (ملف `data/almasar.sqlite`)، والترحيلات بـ `MIGRATIONS`.
- `server/gateway.js` بوابة الدفع بالبطاقة (demo أو hosted)، والتسديد التلقائي (`runBilling` بـ app.js يشتغل كل 10 دقايق).
- `server/geo.js` المسافات وأقصر طريق، `server/otp.js` رمز التحقق (console/greenapi/webhook)، `server/push.js` إشعارات FCM.
- `server/seed-data.js` البيانات التجريبية (يستخدمها السيرفر ونسخة التجربة).
- `public/` الواجهة: `app.js` (بدون أطر، راوتر بالـ hash)، `styles.css`.
- `demo/` يبني نفس كود السيرفر للمتصفح: shims لـ express/fs/crypto/path + `demo.js` (لوحة التجربة 🧪، ساعة التجربة، السواقة التلقائية).
- `mobile/` تطبيق Capacitor 8 (android API 36 + ios SPM، Xcode 26). `node mobile/prepare.js demo` نسخة العرض، و`ALMASAR_API=https://... node mobile/prepare.js live` نسخة المتاجر (الواجهة داخل التطبيق والـ API من السيرفر، ويه CORS).
- `legal/` صفحات الخصوصية والشروط وحذف الحساب (تنبني ويه `build:pwa`). `docs/STORE.md` خطوات النشر، و`docs/store/` النصوص والصور.
- `server/review-accounts.js` حسابات مراجعة المتاجر (`npm run review-accounts` على السيرفر).
- `.github/workflows/mobile.yml` يبني APK العرض، والآيفون للمحاكي، وينشر PWA. ونسخ المتاجر (AAB موقّع + رفع TestFlight) تشتغل لما تنحط الأسرار.
- `render.yaml` رفع السيرفر على Render.

## قواعد مهمة
- أي تعديل على `public/app.js` لازم يشتغل بالوضعين: السيرفر العادي، و`DEMO` (نسخة المتصفح). استخدم `go()` و`curHash()` و`store` بدل `location.hash` و`localStorage` مباشرة.
- كل نص يدخل HTML يمر على `esc()`.
- العمولة 5% من `COMMISSION_RATE` بـ `server/constants.js`.
- الأدوار: `student` (وبيه `rider_type`: `student` أو `staff` للدكاترة)، `driver`، `parent`، `admin`. الخط عنده `audience`: `all`/`students`/`staff`.
- التنبيهات حسب الموقع بـ `checkProximity()` (قريب ≤ 1 كم، وصل ≤ 150 م، الجامعة ≤ 300 م) ويمنع التكرار جدول `trip_alerts`.
- الدفع بالبطاقة: السيرفر ما يخزن رقم بطاقة أبداً، بس توكن البوابة وآخر 4 أرقام. **الدفع بالبطاقة (ماستر/فيزا) فقط**، ماكو كاش: `POST /api/subscriptions` يطلب `payment_method_id`. المبلغ ينسحب لما يوافق السايق (أو فوراً للخط البديل)، والفلوس تروح للمسار، والسايق ياخذ حصته بـ `driver_payouts` بعد 5%. اشتراك ما انسدد بعد 3 محاولات (`runBilling`) ينلغي. جدول `commission_settlements` باقي بس للبيانات القديمة.
- الخط البديل (`is_alternate`): يوم واحد بس (اليوم)، ما يتجدد، والاشتراك الأصلي يبقى. تعويض "الخط ما اجه" ينضاف لرصيد الطالب وينخصم أول شي من سعر البديل، وينخصم من حصة السايق اللي فاتته الرحلة (`driverMoney()`)، وسايق البديل ياخذ السعر كامل بعد 5%.
- التجديد التلقائي: شهري/أسبوعي يبدي اليوم اللي بعد الانتهاء، اليومي ليوم الدوام الجاي. 3 مرات رفض ← يوقف التجديد.
- بالإنتاج بدون `PAYMENT_PROVIDER` الدفع مطفي (`gateway.enabled()`) فالاشتراك الجديد يرجع 503، والواجهة تكتب "يتفعل قريباً" حسب `meta.payments`.
- حذف الحساب `DELETE /api/me` (شرط المتاجر): يمسح البيانات الشخصية ويبقي سجلات الدفع بدون اسم.
- بالاختبارات الوقت يتثبت بهيدر `x-test-now` (بس لما `NODE_ENV=test`).
- بعد أي تعديل: `npm test`، وبعدها `npm run build:demo` إذا تغيرت الواجهة.

## الشغل الجاي (مقترح)
1. ربط Firebase: `google-services.json` للأندرويد + `@capacitor/push-notifications` بالتطبيق + `FCM_SERVICE_ACCOUNT` بالسيرفر.
2. تتبع موقع السايق بالخلفية (الشاشة مطفية): plugin مثل background-geolocation.
3. ربط بوابة دفع حقيقية (عقد تاجر مع مصرف أو شركة دفع عراقية) وتعبئة `charge()` و`createCardSession()` بـ `server/gateway.js` حسب الـ API مالتها.
4. إذا كثر المستخدمين: نقل قاعدة البيانات لـ PostgreSQL (الاستعلامات SQL عادية).
5. تتبع موقع السايق بالخلفية يحتاج تصريح خاص من Google Play وآبل — مو موجود حالياً عن قصد.

## الأمان
- الجلسات تنخزن كبصمة `sessionKey()` (sha256) مو التوكن نفسه. أي جلسة جديدة تنعمل بـ `issueSession()` بس.
- الدخول: بعد 10 محاولات غلط لنفس الرقم ينقفل 15 دقيقة (`loginFailed`/`loginLocked`).
- حد حجم الطلب 256KB، إلا `BIG_BODY_PATHS` (التسجيل ووثائق السايق) 12MB. الصور تنفحص من أول بايتات الملف.
- هيدر CSP يمنع أي سكربت خارجي أو inline. لا تضيف `<script>` inline ولا `onclick=` بالـ HTML، ولو تحتاج دومين جديد (خرائط، API) ضيفه بـ `CSP` بـ `server/app.js`.
- بالإنتاج السيرفر يرفض يشتغل إذا `OTP_SECRET` أقصر من 16، أو أول تشغيل بدون `ADMIN_PHONE` و`ADMIN_PASSWORD` (12+).
- الإحداثيات تمر على `latOf()`/`lngOf()`.

