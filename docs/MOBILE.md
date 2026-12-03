# تطبيقات الموبايل — شلون تنزلها وتنشرها

## الطريقة السريعة (تلقائي من GitHub)
1. ارفع المشروع على GitHub (فرع `main`).
2. كل `push` يشغّل الـ workflow اسمه **"تطبيقات المسار"** (تبويب Actions). يخلص بحدود 10 إلى 15 دقيقة.
3. **أندرويد:** من صفحة المستودع افتح **Releases** واختار **"المسار — آخر نسخة"**، ونزّل `almasar-android.apk`. على الموبايل: افتحه ← اسمح بالتثبيت من هذا المصدر ← تثبيت.
4. **آيفون:** آبل ما تسمح تنصيب تطبيق بدون حساب Apple Developer (99 دولار بالسنة). لحد ذاك الوقت:
   - فعّل GitHub Pages مرة وحدة: Settings ← Pages ← Source: **GitHub Actions**.
   - بعد البناء ينطيك رابط مثل `https://USERNAME.github.io/almasar/`.
   - على الآيفون: افتح الرابط بـ **Safari** ← زر المشاركة ← **إضافة إلى الشاشة الرئيسية**. يطلع أيقونة المسار ويفتح بشاشة كاملة مثل التطبيق، ويشتغل حتى بدون إنترنت.
   - نفس الرابط يشتغل على الأندرويد من Chrome ← "تثبيت التطبيق".

## نسخة العرض والنسخة الحقيقية
- **demo** (الافتراضي): التطبيق يشتغل بدون سيرفر، بيه بيانات تجريبية ولوحة 🧪. هذا اللي تراويه للناس.
- **live**: التطبيق يفتح السيرفر الحقيقي. بعد ما ترفع السيرفر على دومين بـ https:
  1. Settings ← Secrets and variables ← Actions ← **Variables** ← أضف `APP_URL` = رابط السيرفر.
  2. Actions ← "تطبيقات المسار" ← **Run workflow** ← اختار `live`.

## نشر على Google Play
1. سوّي keystore مرة وحدة (واحفظه زين، إذا ضاع ما تكدر تحدّث التطبيق):
   `keytool -genkey -v -keystore almasar.jks -alias almasar -keyalg RSA -keysize 2048 -validity 10000`
2. بأسرار GitHub (Secrets) أضف:
   `ANDROID_KEYSTORE_BASE64` (ناتج `base64 -w0 almasar.jks`)، `ANDROID_KEYSTORE_PASSWORD`، `ANDROID_KEY_ALIAS`، `ANDROID_KEY_PASSWORD`.
3. البناء الجاي يطلع `almasar-play-store.aab`، وهذا اللي ترفعه على Google Play Console (حساب مطوّر بـ 25 دولار مرة وحدة).

## نشر على App Store
يحتاج: حساب Apple Developer وجهاز ماك أو بناء بـ GitHub Actions بشهادات التوقيع.
افتح `mobile/ios/App/App.xcworkspace` بـ Xcode ← Signing ← اختار فريقك ← Product ← Archive ← TestFlight.

## بناء محلي (إذا عندك Android Studio)
```bash
npm install && npm run build:demo
cd mobile && npm install && node prepare.js demo && npx cap sync
npx cap open android   # أو: cd android && ./gradlew assembleDebug
npx cap open ios       # على ماك
```
