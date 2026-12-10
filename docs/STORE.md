# رفع المسار على Google Play و App Store — خطوة بخطوة

كلشي بالكود جاهز. الباقي حسابات وموافقات لازم تسويها إنت لأنها باسمك وبفلوسك. الترتيب مهم:

| الخطوة | الكلفة | المدة |
|---|---|---|
| 1. رفع السيرفر | حوالي 7.25 دولار بالشهر (Render) | 15 دقيقة |
| 2. Google Play | 25 دولار مرة وحدة | ساعة شغل + 14 يوم اختبار مغلق (للحسابات الشخصية الجديدة) |
| 3. App Store | 99 دولار بالسنة | ساعة شغل + 1 إلى 3 أيام مراجعة |

---

## 1) رفع السيرفر (لازم قبل المتاجر)
تطبيق المتجر يحتاج سيرفر حقيقي حتى الطلاب والسواق يشوفون بعض.

1. سوّي حساب على **render.com** (دخول بـ GitHub أسهل).
2. **New ← Blueprint** ← اختار مستودع `khatna` ← يقرا ملف `render.yaml` لحاله.
3. يطلب منك قيم:
   - `ADMIN_PHONE`: رقمك (حساب الإدارة)
   - `ADMIN_PASSWORD`: رمز قوي
   - الباقي اتركه فارغ هسه (تكدر تعبيه بعدين)
4. دوس **Apply**، وادفع خطة Starter. بعد دقايق يطلعلك رابط مثل `https://almasar.onrender.com`.
5. تأكد يشتغل: افتح `https://almasar.onrender.com/api/health` ويطلع `"ok":true`.
6. سوّي حسابات مراجعة المتاجر: Render ← السيرفر ← **Shell** ← اكتب:
   ```
   npm run review-accounts
   ```
   احفظ الأرقام والرمز اللي يطلعن.
7. بـ GitHub: المستودع ← **Settings ← Secrets and variables ← Actions ← Variables** ← أضف:
   - `ALMASAR_API` = رابط السيرفر (مثل `https://almasar.onrender.com`)
   - `SUPPORT_EMAIL` = إيميل الدعم (يطلع بصفحة الخصوصية، والمتاجر تطلبه)

---

## 2) Google Play
1. سوّي حساب مطوّر على **play.google.com/console** (25 دولار + توثيق هوية).
2. ضيف **أسرار التوقيع** الأربعة بـ GitHub (**Secrets**، مو Variables). الأسماء والقيم بالملف `مفتاح-جوجل-بلي.txt` اللي دزيته إلك.
3. سوّي أي push، أو من Actions دوس **Run workflow**. يطلع ملف `almasar-play-store.aab` بـ Actions ← آخر تشغيل ← Artifacts.
4. بـ Play Console: **Create app** ← الاسم «المسار - خطوط الجامعات» ← تطبيق ← مجاني.
5. **Testing ← Closed testing** ← أنشئ مسار ← ارفع ملف الـ AAB (أول مرة لازم يدوي).
6. عبّي صفحة المتجر من `docs/store/listing.md`، والصور من `docs/store/screenshots/android-phone` و`play-feature-graphic.png`.
7. عبّي **App content**:
   - Privacy policy ← رابط الخصوصية
   - App access ← حسابات المراجعة
   - Data safety ← من `docs/store/privacy-answers.md`
   - Data deletion ← رابط حذف الحساب
   - Content rating و Target audience ← من نفس الملف
8. **شرط جوجل للحسابات الشخصية الجديدة:** 12 مختبِر على الأقل يبقون مشتركين بالاختبار المغلق 14 يوم متواصلة. ضيف إيميلات أصدقائك (أحسن 15 أو أكثر)، وكل واحد يفتح الرابط ويسوي "Become a tester" وينزّل التطبيق.
9. بعد 14 يوم: **Apply for production** ← بعد الموافقة تنشره.

**اختياري (رفع تلقائي):** سوّي Service Account بـ Google Cloud واربطه بـ Play Console، وحط ملفه بسر اسمه `PLAY_SERVICE_ACCOUNT_JSON`. بعدها كل push يرفع نسخة للمسار الداخلي لحاله.

---

## 3) App Store
1. سجّل بـ **developer.apple.com/programs** ← Individual ← 99 دولار. انتظر التفعيل.
2. **Certificates, Identifiers & Profiles ← Identifiers ← +** ← App IDs ← App ← Bundle ID: `iq.almasar.app`.
3. **App Store Connect ← Apps ← +** ← New App ← iOS ← الاسم «المسار - خطوط الجامعات» ← اللغة Arabic ← Bundle ID `iq.almasar.app` ← SKU: `almasar`.
4. **مفتاح الرفع:** App Store Connect ← **Users and Access ← Integrations ← App Store Connect API ← Team Keys ← +** ← الاسم `GitHub` ← الصلاحية **App Manager** ← Generate.
   - نزّل ملف `.p8`. **ينزل مرة وحدة بس، احفظه.**
   - انسخ **Key ID** و **Issuer ID** (فوك الجدول).
5. **Team ID:** developer.apple.com ← Account ← Membership details.
6. ضيف 4 أسرار بـ GitHub (Secrets):
   - `ASC_KEY_P8` = افتح ملف الـ `.p8` بالمفكرة وانسخ كل محتواه
   - `ASC_KEY_ID`
   - `ASC_ISSUER_ID`
   - `APPLE_TEAM_ID`
7. سوّي push. شغلة "App Store — رفع لـ TestFlight" تبني وتوقّع وترفع لحالها بدون ماك. بعد 10 إلى 30 دقيقة تطلع النسخة بـ **TestFlight**.
8. جرّبها بـ TestFlight على آيفونك وآيفون أصدقائك.
9. بصفحة التطبيق بـ App Store Connect:
   - النصوص من `listing.md`، والصور من `docs/store/screenshots/iphone-6.9`
   - **App Privacy** من `privacy-answers.md`
   - **App Review Information**: حسابات المراجعة والملاحظات
   - اختار النسخة ← **Submit for Review**

---

## قبل الإطلاق (مهم)
- **رمز التحقق:** حالياً يطبع بالسيرفر بس. للإطلاق خلي `OTP_PROVIDER=greenapi` وحط `GREEN_API_INSTANCE` و`GREEN_API_TOKEN` بإعدادات Render، حتى الرمز يوصل على الواتساب.
- **الخرائط:** سيرفرات OpenStreetMap العامة ما تسمح بالاستخدام الكثيف. سوّي حساب مجاني على **maptiler.com** وحط بمتغيرات GitHub:
  - `TILE_URL` = `https://api.maptiler.com/maps/streets-v2/{z}/{x}/{y}.png?key=مفتاحك`
  - `TILE_ATTR` = `© MapTiler © OpenStreetMap`
- **الدفع بالبطاقة (ماستر/فيزا) فقط:** بالنسخة الحقيقية لازم تربط بوابة دفع (عقد تاجر) قبل الإطلاق، لأن بدونها ماكو اشتراكات جديدة. حسابات المراجعة عندها اشتراك مدفوع جاهز.
- **إشعارات الموبايل (اختياري):** سوّي مشروع Firebase ← أضف تطبيق أندرويد `iq.almasar.app` ← نزّل `google-services.json` وحطه بسر `GOOGLE_SERVICES_JSON`. ومن Firebase ← Service accounts ← Generate key، وحط الملف بإعدادات Render باسم `FCM_SERVICE_ACCOUNT`.

## شنو تنبني تلقائياً بكل push
| الشغلة | تحتاج | الناتج |
|---|---|---|
| اختبارات الباك إند | — | 182 اختبار |
| أندرويد — APK للتجربة | — | Releases ← `almasar-android.apk` (نسخة العرض) |
| Google Play | أسرار التوقيع + `ALMASAR_API` | `almasar-play-store.aab` |
| آيفون — محاكي | — | فحص إن المشروع ينبني |
| App Store | أسرار آبل + `ALMASAR_API` | نسخة بـ TestFlight |
| نسخة الويب | — | الرابط + صفحات الخصوصية والشروط وحذف الحساب |
