# بناء تطبيق الأندرويد وويندوز 64 و 32

## الخطوات
1. أنشئ مستودع **خاص (Private)** على GitHub.
2. ارفع محتويات المشروع بالكامل باستخدام GitHub Desktop (الرفع من المتصفح قد يتجاهل مجلد `.github` المخفي).
3. من `Settings > Secrets and variables > Actions > Variables` أضف `VITE_APP_URL` بقيمة رابط نسخة الويب المنشورة.
4. من تبويب `Actions` اختر **Build Android & Windows** ثم **Run workflow**.
5. بعد انتهاء البناء نزّل الملفات من قسم `Artifacts`:
   - `AlMakhzan-Android`: ملف APK (يعمل على أندرويد 32 و 64).
   - `AlMakhzan-Windows-x64` و `AlMakhzan-Windows-ia32`: ملف تثبيت (Setup) ونسخة محمولة (Portable).

## توقيع الأندرويد (مهم قبل التوزيع)
بدون مفتاح توقيع يخرج ملف تجريبي، ولن تستطيع تثبيت تحديث فوقه (يلزم حذف التطبيق أولاً).
أنشئ المفتاح مرة واحدة واحتفظ به:

    keytool -genkeypair -v -keystore release.jks -alias almakhzan -keyalg RSA -keysize 2048 -validity 10000
    base64 -w0 release.jks > release.txt

(على ويندوز PowerShell: `[Convert]::ToBase64String([IO.File]::ReadAllBytes("release.jks")) > release.txt`)

ثم أضف في `Secrets`:
- `ANDROID_KEYSTORE_BASE64` (محتوى release.txt)
- `ANDROID_KEYSTORE_PASSWORD`
- `ANDROID_KEY_ALIAS` (مثلاً almakhzan)

مع المفتاح ينتج أيضاً ملف AAB لمتجر Google Play.

## ملاحظات
- تسجيل الدخول بـ Google غير متاح داخل أندرويد؛ استخدم البريد وكلمة المرور.
- ماسح الباركود بالكاميرا قد لا يتعرف تلقائياً داخل التطبيق؛ استخدم قارئ USB أو الإدخال اليدوي.
- Electron 43 آخر إصدار يدعم ويندوز 32 بت، وينتهي دعمه في يناير 2027.
- ملفات ويندوز غير موقعة رقمياً، فقد يظهر تحذير SmartScreen.

## اختبار بعد أول بناء
الدخول، الطباعة، تصدير Excel، النسخ الاحتياطي، واتساب، زر الرجوع، والعمل بدون إنترنت.
