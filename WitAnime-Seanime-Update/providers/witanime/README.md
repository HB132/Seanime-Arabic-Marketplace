# WitAnime — Seanime online-stream provider

مزوّد مشاهدة عربي لموقع [witanime.site](https://witanime.site) داخل [Seanime](https://seanime.app).

## ما الذي يتضمنه هذا الإصدار؟

- محددات البحث والحلقات محدثة لتخطيط الموقع الحالي.
- دعم روابط `/anime/` و`/movie/` والحلقات ذات الأرقام الكسرية.
- طلب قائمة السيرفرات باستخدام CSRF وChromium client hints متوافقة مع إصدار User-Agent.
- فتح بوابة `stream-gate` و`download-gate` من دون Referer وقراءة التحويل يدوياً.
- عدم إرسال كوكيز WitAnime إلى نطاقات مستضيفي الفيديو الخارجية.
- تجربة عدد محدود من السيرفرات لتقليل احتمالية الوصول إلى حد الطلبات.
- استخراج روابط HLS/MP4 الشائعة، مع معالجة خاصة لـ Videa وMail.ru وYonaplay.

## التثبيت

أضف عنوان المتجر التالي في Seanime:

```text
https://raw.githubusercontent.com/VoltNR7/Seanime-Arabic-Marketplace/main/marketplace.json
```

ثم ثبّت **WitAnime** من المتجر. ويمكن استخدام رابط الـ manifest مباشرة:

```text
https://raw.githubusercontent.com/VoltNR7/Seanime-Arabic-Marketplace/main/providers/witanime/manifest.json
```

## حدود معروفة

استخراج الفيديو يعتمد على استجابة الموقع ومضيف الفيديو لكل حلقة. لا يحتوي هذا الإصدار على مستخرجات مخصصة لكل مضيف في قائمة الموقع؛ لذلك قد تظهر السيرفرات بينما يفشل بعضها في إرجاع رابط مباشر. خصوصاً Mega وبعض صفحات الحماية/التحقق. كما أن الموقع قد يغيّر آلية الحماية أو يفرض حدّاً مؤقتاً للطلبات.

تمت مراجعة الكود ومقارنته بتحديث WitAnime المدمج في مشروع `yuzono/anime-extensions` بتاريخ 23 ديسمبر 2026، لكن لم يُختبر من داخل تطبيق Seanime على جهاز فعلي في هذه البيئة.
