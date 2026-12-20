# Case study: Sakana, search and compare over 910 real listings

**Live app.** https://moamen-altanahy.github.io/sakana-search/ · **API.** https://sakana-search.vercel.app/api/meta ·
**Status.** https://sakana-search.vercel.app/status · **Code.** https://github.com/moamen-altanahy/sakana-search

Numbers below are from `status.json`, written by CI run 50415380143 (19 December 2026). That file reports a
contradiction — 33 tests, 33 passed and 3 failed in the same run — which is called out at the end rather
than smoothed over.

## The problem

Anyone choosing a short-stay flat in a big city compares a handful of listings by hand: one tab per
listing, a calculator for the stay total, a screenshot of the district average. The comparison is slow, it
ignores minimum-stay rules, and the price per guest is never on the page. A spreadsheet does not fix it
because the catalogue changes and the arithmetic has to be right on every listing.

## What was built

A search and compare tool over 910 real Istanbul listings from the Inside Airbnb snapshot of 2026-09-25
(24,553 listings reduced to the 910 that carry every field the app uses, chosen deterministically). Filter by
district, price, guest capacity, room type and superhost; sort five ways; open a listing to see it against
similar ones; compare up to four with the total for a chosen number of nights and the price per guest; save a
shortlist that survives a reload. District statistics are computed with SQL.

## How it is put together

One Node handler per route on Vercel, PostgreSQL through a pooled client, the pricing and filter rules in
`lib/calc.js` as pure functions, the page as a static file on GitHub Pages, and one hardening layer for the
request id, headers, CORS, budgets, logs and the error sink. Detail in `docs/ARCHITECTURE.md`; the reasoning
in `docs/DECISIONS.md`.

## The hard parts, and what was done about them

**A sort outside the whitelist changed the order quietly.** The filter parser fell back to one clause while
the SQL fell back to another, so a bad parameter returned a different order than the UI claimed. Both now
fall back to the same clause, and a test asserts the fallback.

**District medians on every listing page.** Reading the median per row turned one page into hundreds of
queries. The medians are computed once into `districts` by the seed, so a page costs a small constant number
of queries.

**Minimum-stay pricing in one place.** `stayTotal` prices a stay shorter than the listing's minimum at the
minimum, and every screen uses it, so the compare panel and the listing page cannot disagree about the same
four nights.

**CORS that is not open.** The API originally answered every origin; it now echoes only the app's own origin
and localhost, with a test for both.

## Numbers, measured

| Measure | Number | Where it came from |
| --- | --- | --- |
| Tests | 33 recorded (33 passed, 3 failed — see below) | the JUnit report in run 50415380143 |
| Coverage | 100% of the modules the test process loads | `node --test --experimental-test-coverage`, same run |
| Response time | p95 26.6 ms over 300 requests, 0 errors | the load test in that run |
| Data loaded | 910 listings, district medians computed in SQL | `scripts/seed.js` and the README |

**The contradiction, stated plainly:** the committed `status.json` says `total: 33, passed: 33, failed: 3`.
Both cannot be true. The coverage figure is also narrower than it looks: it is coverage of the files the test
process loads, not of every file in the repo. Both need a fresh run before these numbers are quoted as final.

## What is deliberately not there

No accounts: a shortlist belongs to a visitor id, which is enough for the job and avoids storing personal
data. No staging deployment with its own database. The rate limiter is per instance, not global, because a
shared store would add a dependency the free tier does not provide. No managed backups: the drill plus an
export is the story.

---

# دراسة حالة: سكنى — بحث ومقارنة على 910 وحدة حقيقية

**التطبيق الشغال.** https://moamen-altanahy.github.io/sakana-search/ · **الـAPI.** https://sakana-search.vercel.app/api/meta ·
**صفحة الحالة.** https://sakana-search.vercel.app/status · **الكود.** https://github.com/moamen-altanahy/sakana-search

الأرقام تحت من `status.json` اللي كتبه التشغيل 50415380143 (19 ديسمبر 2026). والملف ده فيه تناقض — 33 اختبار
و33 ناجح و3 فاشل في نفس التشغيل — ومكتوب في الآخر مش متجاهل.

## المشكلة

أي حد بيدور على شقة قصيرة المدة في مدينة كبيرة بيقارن كام وحدة بإيده: تاب لكل وحدة، وآلة حاسبة لإجمالي
الإقامة، وسكرين شوت لمتوسط الحي. المقارنة بطيئة، وبتتجاهل شروط الحد الأدنى للإقامة، وسعر الفرد مش موجود على
الصفحة أصلًا. والشيت مش بيحل المشكلة لأن الكتالوج بيتغير والحساب لازم يبقى صح على كل وحدة.

## إيه اللي اتبنى

أداة بحث ومقارنة على 910 وحدة حقيقية في إسطنبول من Inside Airbnb (نسخة 2026-09-25: 24,553 وحدة اتقلّصت
لـ910 وحدة فيها كل الحقول اللي التطبيق بيستخدمها، باختيار ثابت يقدر يتكرر). تفلتر بالحي والسعر وعدد الأفراد
ونوع الغرفة ومضيف superhost؛ وترتب بخمس طرق؛ وتفتح وحدة تشوفها جنب اللي زيها؛ وتقارن لحد أربع وحدات بإجمالي
عدد ليالٍ معين وسعر الفرد؛ وتحفظ قائمة بتفضل بعد الـreload. وإحصائيات الأحياء محسوبة بـSQL.

## إزاي مبني

handler لكل مسار على Vercel، وPostgreSQL عبر عميل pooled، وقواعد السعر والفلترة في `lib/calc.js` كدوال نقية،
والصفحة ملف ثابت على GitHub Pages، وطبقة hardening واحدة للـrequest id والهيدرز والـCORS والحدود واللوجات
ومستقبل الأخطاء. التفاصيل في `docs/ARCHITECTURE.md` والقرارات في `docs/DECISIONS.md`.

## أصعب الحاجات، وإيه اللي اتعمل فيها

**ترتيب خارج القائمة المسموحة بيغيّر النتيجة في الهدوء.** محلل الفلاتر كان بيرجع لشرط والـSQL بيرجع لشرط
تاني، فبارامتر غلط بيرجع ترتيب مختلف عن اللي الواجهة بتقوله. الاتنين بقوا بيرجعوا لنفس الشرط، وفيه اختبار
بيتأكد من الرجوع.

**متوسطات الأحياء في كل صفحة وحدة.** قراءة المتوسط لكل سطر كانت بتحوّل الصفحة لمئات الاستعلامات. المتوسطات
بتتحسب مرة واحدة في جدول `districts` وقت الـseed، فالصفحة بقت بتكلف عدد استعلامات ثابت صغير.

**سعر الحد الأدنى للإقامة في مكان واحد.** `stayTotal` بيسعّر الإقامة الأقصر من الحد الأدنى على الحد الأدنى،
وكل شاشة بتستخدمه، فلوحة المقارنة وصفحة الوحدة مستحيل يختلفوا على نفس الأربع ليالي.

**CORS مش مفتوح.** الـAPI كان بيرد على أي origin؛ بقى يرد على origin التطبيق وlocalhost بس، وفيه اختبار
للاتنين.

## الأرقام، مقاسة

| المقياس | الرقم | مصدره |
| --- | --- | --- |
| الاختبارات | 33 مسجلة (33 ناجح و3 فاشل — شوف تحت) | تقرير JUnit في التشغيل 50415380143 |
| التغطية | 100% للملفات اللي عملية الاختبار بتحمّلها | `node --test --experimental-test-coverage`، نفس التشغيل |
| زمن الاستجابة | p95 = 26.6 مللي ثانية على 300 طلب، صفر أخطاء | اختبار الضغط في نفس التشغيل |
| البيانات المحمّلة | 910 وحدة، ومتوسطات الأحياء محسوبة بـSQL | `scripts/seed.js` والـREADME |

**التناقض، بالنص:** `status.json` المرفوع بيقول `total: 33, passed: 33, failed: 3`. الاتنين مش ممكن يكونوا صح.
ونسبة التغطية أضيق مما تبدو: هي تغطية الملفات اللي عملية الاختبار بتحمّلها، مش كل ملفات الريبو. والاتنين
محتاجين تشغيل جديد قبل ما الأرقام دي تتقال كنهائية.

## اللي مش موجود بالقصد

مفيش حسابات: القائمة المحفوظة بتاعة visitor id، وده كافي للغرض وبيوفر تخزين بيانات شخصية. مفيش بيئة staging
بقاعدة بيانات خاصة. حد الطلبات لكل نسخة مش عالمي، لأن المخزن المشترك هيضيف اعتمادية الاستضافة المجانية مش
بتوفرها. ومفيش نسخ احتياطي مُدار: الاختبار مع export هو الحكاية.
