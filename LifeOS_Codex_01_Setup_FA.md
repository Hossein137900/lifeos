# پرامپت ۱ از ۳ — ساخت زیرساخت و قرارداد کامل LifeOS

## هدف و شیوهٔ اجرا

در ریپوی فعلی، زیرساخت واقعی و قابل اجرای LifeOS را بساز: یک اپلیکیشن شخصی چندکاربره با ۲۵ قابلیت مرتبط، رابط فارسی و RTL، طراحی Mobile First، دارک گلس، حداقل ۱۰ تم آماده، تم‌ساز و جداسازی دادهٔ کاربران. خروجی این مرحله کد اجرایی، قراردادهای دقیق و یک جریان کامل نمونه است. به ارائهٔ طرح، نصب پکیج یا ساخت پوشه‌های خالی اکتفا نکن.

ابتدا AGENTS.md، وضعیت Git، فایل‌های پروژه، پکیج‌منیجر، نسخه‌ها، تنظیمات و تست‌های موجود را بررسی کن. تغییرات کاربر را حفظ کن. معماری و وابستگی‌های سالم موجود را بی‌دلیل جایگزین نکن. اگر پروژه خالی است، از مبنای پیشنهادی زیر استفاده کن. تصمیم‌های جزئی را خودت حل و ثبت کن؛ فقط ابهام واقعاً مسدودکننده، دسترسی لازم یا اقدام برگشت‌ناپذیر را مطرح کن.

این مرحله فقط ستاپ و زیربنای اجرایی را تکمیل می‌کند. پیاده‌سازی همهٔ امکانات در پرامپت دوم و بررسی نهایی در پرامپت سوم انجام می‌شود. هیچ قابلیت ناتمام را کامل گزارش نکن.

## مبنای فنی برای ریپوی تازه

- Next.js App Router، React سازگار، TypeScript strict، Tailwind CSS و اجزای دسترس‌پذیر با منطق تعاملی معتبر. نسخه‌های پایدار و سازگار را هنگام نصب از مستندات رسمی بررسی و lockfile را حفظ کن؛ نسخهٔ آزمایشی یا ارتقای عمدهٔ نامرتبط وارد نکن.
- یک Modular Monolith و یک ریپو؛ منطق مشترک در سرویس‌های دامنه، دسترسی دیتابیس در repositoryها و اتصال سرویس بیرونی در adapterها. UI، Route Handler، Server Action و worker باید همین سرویس‌ها را مصرف کنند.
- MongoDB با driver رسمی و schemaهای Zod؛ برای محیط محلی replica set قابل راه‌اندازی و برای میزبانی سازگاری با MongoDB Atlas. تست transaction را با دیتابیس standalone یا mock کامل جایگزین نکن.
- احراز هویت با کتابخانهٔ معتبر. مبنای پروژهٔ تازه Better Auth با MongoDB adapter رسمیِ نسخهٔ نصب‌شده است؛ مسیر import و schema آن را از مستندات همان نسخه بگیر. اگر پروژه راهکار سالمی دارد، همان را نگه دار.
- ورود/ثبت‌نام email+password با تأیید ایمیل، خروج، مدیریت session و بازیابی رمز را پیاده کن؛ توسعه همین جریان را با mail sink محلی واقعی اجرا کند. در production بدون transport معتبر، ثبت‌نام عمومی و بازیابی رمز وضعیت «پیکربندی‌نشده» داشته باشند و پیام ارسال موفق جعلی ندهند. پاسخ‌های auth وجود حساب را افشا نکنند. db:setup/doctor پیش از پذیرش ثبت‌نام، ایجاد موفق indexهای یکتای auth را بررسی کند.
- state محلی در پایین‌ترین سطح لازم؛ برای server state تعاملی از راهکار موجود یا TanStack Query استفاده کن. یک store بزرگ شامل تمام داده‌های همهٔ ماژول‌ها نساز.
- ذخیرهٔ فایل پشت StorageAdapter: فضای خصوصی محلی برای توسعه، خارج از public؛ object storage سازگار با S3 برای production. filesystem موقت میزبان serverless، محل دائمی فایل نیست.
- jobs پایدار در MongoDB و worker کوچک از همین ریپو؛ اجرای محلی واقعی، recovery و shutdown سالم. برای استقرار serverless، worker یا scheduler بیرونی باید واقعاً پیکربندی شود.
- PWA، service worker و IndexedDB برای آفلاین منتخب؛ Dexie انتخاب پیشنهادی است. service worker را با نسخهٔ فریم‌ورک و build واقعاً سازگار کن.
- Vitest برای منطق و integration، Playwright برای جریان کاربر و ابزار معتبر accessibility. وابستگی سنگین PDF، editor و chart فقط در مسیر موردنیاز بارگذاری شود.
- اجرای پایه به سرویس پولی، AI پولی یا کاتالوگ جهانی رسانه وابسته نباشد. هزینه و محدودیت هر سرویس انتخاب‌شده را مستند کن و سرویس پولی یا حساب خارجی نساز.

## دامنهٔ ثابت محصول

همین شناسه‌ها را در کد، مستندات، برنامهٔ اجرا و گزارش تست نگه دار:

F01 ارتباط میان اطلاعات؛ F02 داشبورد و ویجت؛ F03 ثبت سریع و Inbox؛ F04 جست‌وجوی سراسری؛ F05 اتوماسیون؛ F06 کارها و پروژه‌ها؛ F07 اهداف و برنامهٔ اقدام؛ F08 تقویم و امروز؛ F09 اعلان و یادآوری؛ F10 عادت و روتین؛ F11 تمرکز و ثبت زمان؛ F12 یادداشت و دفتر روزانه؛ F13 بازار دلار و طلا؛ F14 معاملات و دارایی؛ F15 دخل‌وخرج و بودجه؛ F16 اقساط و تمدیدها؛ F17 آب‌وهوا؛ F18 کتابخانه و PDF؛ F19 صوت شخصی؛ F20 فایل و عکس؛ F21 لینک و مطالعهٔ بعدی؛ F22 خرید و خواسته‌ها؛ F23 مجموعه‌ساز و ویجت API؛ F24 حالت‌های برنامه؛ F25 تم‌ساز و ۱۰ تم.

موارد خارج از این نسخه: شبکهٔ اجتماعی، فضای تیمی، اتصال مستقیم بانکی، اجرای خودکار معامله، OCR پیشرفته، AI اجباری، ویرایش ویدئو، بازار افزونهٔ اجرایی و پخش کاتالوگ جهانی موسیقی.

## قرارداد مالکیت و امنیت

هر حساب شناسهٔ یکتا داشته باشد. در درخواست‌های کاربر، ownerId از session معتبر سرور تعیین شود؛ ownerId داخل body، query، فایل import یا header کاربر مرجع اعتماد نیست. worker از ownerId و context معتبرِ job/event ثبت‌شده توسط سرور استفاده کند؛ فعال‌بودن حساب و مالکیت منابع را هنگام اجرا دوباره بررسی کند و پس از حذف حساب کار تازه‌ای برای آن اجرا نکند.

تمام مسیرهای خواندن، نوشتن، حذف، جست‌وجو، گزارش، دانلود، export، روابط، jobs و اعلان‌ها باید کنترل مالکیت یکسان داشته باشند. حفاظت layout یا مخفی‌کردن دکمه کافی نیست. وجود و مالکیت هر دو طرف رابطه را بررسی کن. دادهٔ خصوصی را در cache عمومی response قرار نده.

Auth از cookie امن و HttpOnly، کنترل origin/CSRF مناسب، rate limit پایدار، خروج معتبر و لغو session استفاده کند. رمزنگاری و password hashing دست‌ساز ننویس. کلیدهای API کاربر فقط سمت سرور و رمزگذاری‌شده نگهداری شوند؛ secret وارد bundle، log، export عادی یا پیام خطا نشود. ادعای رمزگذاری سرتاسری نکن.

فایل اصلی، thumbnail، صوت و PDF خصوصی باشند؛ دانلود پس از بررسی مالکیت و با لینک کوتاه‌عمر یا مسیر مجاز انجام شود. نام تصادفی فایل جایگزین authorization نیست. اعتبارسنجی نوع واقعی، اندازه، quota، نام امن، حذف orphan و streaming/range مناسب را طراحی کن.

## مدل دادهٔ الزامی

برای هر مدل، schema اجرایی، فیلدهای لازم/اختیاری، validation، روابط، index، سیاست حذف، نسخه‌بندی و DTO تعریف کن. داده‌های کوچک و محدود می‌توانند با دلیل embed شوند؛ آرایهٔ نامحدود داخل سند user نساز.

قرارداد مشترک دادهٔ خصوصی: id، ownerId، createdAt، updatedAt، version برای ویرایش هم‌زمان و در موجودیت‌های لازم deletedAt برای tombstone. schemaVersion با version رکورد متفاوت است. زمان‌های لحظه‌ای در دیتابیس UTC و در API به‌صورت ISO؛ مبالغ و مقدار دقیق در DTO به‌صورت decimal string منتقل شوند.

| گروه              | مدل‌های منطقی و اطلاعات مهم                                                                                                                                                                     |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| هویت و تنظیمات    | مدل‌های auth مطابق کتابخانه؛ userPreferences با locale، timezone، currencyDisplay، enabledModules، activeThemeId و activeModeId؛ devices با تنظیمات مخصوص دستگاه                                |
| ارتباط و داشبورد  | entityLinks با sourceType/sourceId، targetType/targetId و relationType؛ inboxItems با نوع، محتوا، پیوست و convertedTo؛ dashboardLayouts و widgetInstances با kind، config، اندازه و ترتیب       |
| کار و هدف         | projects؛ tasks با وضعیت، اولویت، dueAt یا dueDate، parentId، projectId، goalId، checklist و recurrenceId؛ goals با واحد، target، بازه و برنامه؛ goalProgress با delta و sourceRef یکتا         |
| تقویم و عادت      | calendarEvents با زمان‌دار/تمام‌روز، timezone و مکان اختیاری؛ recurrenceSeries و occurrenceها؛ habits و habitEntries؛ routines و مرحله‌ها؛ focusSessions با زمان‌های شروع، مکث و پایان          |
| نوشتار و منابع    | notes با محتوای نسخه‌دار و متن قابل جست‌وجو؛ journalDate اختیاری؛ tags؛ bookmarks با URL، عنوان، توضیح و readStatus                                                                             |
| مالی              | financialAccounts با ارز و ماندهٔ آغازین؛ financialTransactions با kind، مبلغ، ارز، حساب، حساب مقصد، دسته، occurredAt، sourceRef و reversalRef؛ budgets با دوره و دسته                          |
| معاملات و تعهدات  | instruments؛ trades با سمت، مقدار، قیمت واقعی، قیمت مرجع، کارمزد، طرف معامله، زمان و تسویه؛ obligations، paymentOccurrences و payments با موعد، مبلغ و ارتباط مالی یکتا                         |
| بازار و هوا       | cache عمومی quotes/weather با منبع، واحد، sourceTimestamp، fetchedAt و expiresAt؛ marketWatchlists، priceAlerts و savedLocations خصوصی با مختصات و timezone                                     |
| فایل و مطالعه     | fileAssets با storageKey، MIME، size، checksum، وضعیت upload و quota؛ books با fileId؛ readingProgress، readingSessions و annotations با صفحه، نوع و sourceRef                                  |
| صوت و خرید        | audioTracks، playlists، playbackProgress؛ shoppingLists و shoppingItems با مقدار، واحد، برآورد، مبلغ واقعی، وضعیت و transactionId                                                               |
| ساخت ابزار و ظاهر | customCollections با fieldSchema نسخه‌دار؛ customRecords با values؛ integrationConnections با endpoint و secretRef؛ themes با baseThemeId و tokenهای مجاز؛ modes با layout، theme و سیاست اعلان |
| اجرا و همگام‌سازی | automationRules، outboxEvents، jobs، automationRuns/effects، notifications، pushSubscriptions، mutationReceipts و syncChanges؛ activity history حداقلی و بدون secret                            |

برای فیلدهای ارجاعی، مالکیت و وجود مرجع را در سرویس کنترل کن. جست‌وجو از فیلدهای مجاز همین داده‌ها یا index مشتق‌شدهٔ مالک‌دار استفاده کند؛ دانلود کل دادهٔ کاربران به مرورگر یا regex نامحدود راهکار جست‌وجو نیست. حروف ی/ي و ک/ك و ارقام فارسی را برای جست‌وجو normalize کن و متن اصلی را حفظ کن.

Indexها را از queryهای واقعی استخراج کن، از جمله:

- ownerId + status + dueAt برای کارها؛ ownerId + occurredAt + id برای مالی؛ ownerId + updatedAt + id برای sync.
- قید یکتا برای رابطه، ثبت عادت هر occurrence و sourceRef پیشرفت.
- ownerId + idempotencyKey برای mutation؛ ownerId + eventId + ruleVersion + actionId برای اثر اتوماسیون.
- status + runAt و leaseUntil برای jobs.
- unique فیلد اختیاری با partial index مناسب؛ TTL فقط برای پاکسازی دادهٔ موقت، نه اجرای دقیق یادآوری.
  pagination پایدار، سقف page size و migrations/index setup تکرارپذیر بساز.

## قواعد مالی، تاریخ و همگام‌سازی

محاسبات مبلغ و مقدار را با Decimal128 و محاسبات decimal سازگار، یا integer scaled مستند اجرا کن. تبدیل از JS float به decimal پس از محاسبه قابل قبول نیست. واحد، ارز، precision و rounding روشن باشند؛ ریال/تومان صریح تبدیل شوند و ارقام فارسی/عربی/لاتین پذیرفته شوند.

برای نسخهٔ تازه، روش بهای تمام‌شدهٔ معاملات را میانگین موزون با سیاست مشخص کارمزد قرار بده؛ سود تحقق‌یافته و تحقق‌نیافته جدا باشند. فروش بیش از موجودی رد شود. اصلاح معاملهٔ گذشته باید با بازسازی معتبر مانده‌ها یا reversal مستند انجام شود.

بودجهٔ مصرفی نسخهٔ اول نقدی باشد. نوع تعهد مشخص شود: خرید اقساطی، قرض دریافتی/پرداختی، قبض یا اشتراک. قسط خرید مصرفی هنگام پرداخت هزینه است؛ بازپرداخت اصل قرض و وصول اصل طلب، درآمد/هزینهٔ مصرفی محسوب نشوند. بهره، کارمزد و جریمه جدا ثبت شوند. ثبت اولیهٔ خرید و پرداخت اقساط، یک هزینه را دو بار ایجاد نکنند. انتقال حساب و خرید دارایی از خرج مصرفی جدا باشند. معامله، پرداخت و هزینهٔ مربوط از طریق sourceRef و transaction به یک منبع حقیقت متصل شوند. ارزهای مختلف بدون نرخ و زمان تبدیل مشخص جمع نشوند.

timezone اولیه Asia/Tehran و قابل تغییر باشد. instant، تاریخ تمام‌روز و recurrence را جدا مدل کن. تقویم مبنای تکرار، ساعت محلی، timezone، روزهای هفته و سیاست آخر ماه صریح باشند؛ ماه شمسی را ماه میلادی فرض نکن. occurrence یکتا و بازهٔ تولید محدود داشته باش؛ ویرایش/حذف سری، اعلان‌های آینده را نیز سازگار کند.

آفلاین نسخهٔ اول: کارها، یادداشت‌ها، ثبت عادت، لینک‌ها و فایل‌های انتخابی؛ عملیات مالی تا پیاده‌سازی و آزمون معتبر conflict/idempotency آنلاین بمانند و وضعیت UI روشن باشد. صف هر حساب جدا با operationId و expectedVersion؛ حالت‌های local/pending/synced/conflict/failed قابل مشاهده. تعارض متن بی‌صدا بازنویسی نشود. حذف با tombstone همگام شود. sync با بازگشت برنامه و آنلاین‌شدن هم اجرا شود.

خروج و تعویض حساب باید cache، IndexedDB، فایل آفلاین، object URL، پلیر، درخواست‌های در جریان و subscription اعلان را پوشش دهد. تغییرات ارسال‌نشده پیش از پاکسازی تعیین تکلیف شوند؛ پاسخ دیررس حساب A وارد UI حساب B نشود.

## هستهٔ رویداد و اجرای پس‌زمینه

Registry ماژول‌ها شامل id، route، entity types، widgets، commands، events و قابلیت‌های فعال باشد. خاموش‌کردن ماژول داده را حذف نکند و وضعیت قواعد وابسته مشخص شود.

تغییر دامنه و درج outboxEvent در یک transaction ثبت شوند. رویداد شامل eventId، ownerId، type، entityRef، entityVersion، occurredAt، correlationId، causationId و payload حداقلی باشد. Clock، provider، storage و notification transport قابل تزریق و آزمون باشند.

Worker با claim اتمیک، lease، retry/backoff، سقف تلاش، dead-letter قابل مشاهده و recovery بساز. ثبت اثر محلی و receipt حذف تکرار، اتمیک باشند. اتوماسیون فقط از trigger/condition/actionهای ثبت‌شده استفاده کند؛ eval و JavaScript کاربر ممنوع. عمق زنجیره، recursion، نرخ اجرا و cooldown محدود شوند.

زمان‌بندی به بازماندن مرورگر، setTimeout بلندمدت یا حافظهٔ فرایند serverless وابسته نباشد. تحویل خارجی Push را exactly-once فرض نکن. مسیر اجرای واقعی worker و محدودیت محیط استقرار را ثبت کن.

## ساختار کد و اجزای مشترک

اگر ساختار موجود معادل دارد، همان را حفظ کن؛ در پروژهٔ تازه این مرزها را ایجاد کن:

| مسیر                      | مسئولیت                                                                                      |
| ------------------------- | -------------------------------------------------------------------------------------------- |
| src/app                   | routeها، layout، loading/error، manifest و transportهای سرور                                 |
| src/modules/<module>      | schemas، services، repositories، event handlers، components و hooks همان دامنه               |
| src/core                  | auth، ownership، db، relations، events، jobs، modules، search، notifications، storage و sync |
| src/components/ui و shell | اجزای پایه، ناوبری، پنجره‌ها و پوستهٔ مشترک                                                  |
| src/design                | tokenها، ۱۰ تم آماده، validation تم و کیفیت گرافیکی                                          |
| src/integrations          | قرارداد و adapter قیمت، هوا، API سفارشی، ایمیل و object storage                              |
| src/workers و src/pwa     | workerهای اجرایی، همگام‌سازی و service worker با خروجی build صحیح                            |
| tests و scripts           | fixture، seed، migrations، doctor و آزمون‌های قابل تکرار                                     |

اجزای اصلی: AppShell، BottomNav، QuickAddSheet، GlobalSearch، WidgetFrame، EntityHeader، RelatedItems، MoneyInput، DateTimeField، FilePicker، AsyncState، VirtualList، NotificationCenter، SyncStatus، ThemePreview و GlobalAudioPlayer.

کامپوننت‌ها قرارداد props مشخص داشته باشند. پول، مالکیت و recurrence داخل UI محاسبه نشوند. فقط نقاط تعاملی client component شوند. routeهای خصوصی خانه، امروز، Inbox، جست‌وجو، کارها/پروژه‌ها، اهداف، تقویم، عادت‌ها، تمرکز، یادداشت‌ها، بازار، دارایی، مالی، تعهدات، هوا، کتابخانه، رسانه، فایل‌ها، لینک‌ها، خرید، مجموعه‌ها، اتوماسیون و تنظیمات در registry پیش‌بینی شوند؛ مسیر جعلی با دکمهٔ بی‌عمل نساز.

## طراحی دارک گلس و تم‌ها

رابط فارسی RTL، اعداد و تاریخ محلی، فونت دارای مجوز و ترجیحاً self-hosted؛ متن و URLهای لاتین با جهت درست نمایش داده شوند. mobile از عرض ۳۲۰ پیکسل کار کند و تبلت/دسکتاپ هم قابل استفاده باشند. ناوبری اصلی فقط خانه، امروز، افزودن، جست‌وجو و امکانات باشد. کنترل لمسی راحت، safe area، کیبورد، focus، screen reader و بزرگ‌شدن فونت رعایت شوند.

یک design system با CSS variables بساز؛ ۱۰ UI جدا نساز. تم‌ها:
Obsidian، Midnight Blue، Aurora، Deep Ocean، Emerald، Graphite، Bordeaux، Copper، Indigo و Rose Glass.

Tokenها شامل background/surface/text/muted/accent/border، status colors، radius، spacing، font scale، opacity، shadow و motion باشند. رنگ موفقیت/هشدار/خطا معنای ثابت و نشانهٔ غیررنگی داشته باشد. تم‌ساز از قالب کپی کند، preview، cancel، نام‌گذاری، save و reset داشته باشد؛ فقط tokenهای معتبر، بدون CSS/JS دلخواه. خوانایی متن پس از تغییرات اعتبارسنجی شود.

هر تم در سه کیفیت کار کند:

- lite: سطح و گرادیان ثابت، حاشیه و سایهٔ محدود؛ بدون backdrop blur زنده.
- balanced: blur محدود روی ناوبری و کنترل‌های مهم؛ پیش‌فرض اولیه.
- full: جزئیات بیشتر در بودجهٔ اندازه‌گیری‌شده.
  تم به حساب وابسته و کیفیت به دستگاه وابسته باشد. reduced motion و reduced transparency تنظیم داخلی هم داشته باشند. افکت متحرک دائمی، blur سراسری تو‌در‌تو و scroll hijacking وارد نکن.

تغییر تم فرم، اسکرول، تایمر و پلیر را remount نکند. تغییر یک ویجت کل داشبورد را به‌روز نکند. بودجهٔ bundle و baseline عملکرد را ثبت کن؛ PDF/editor/chart وارد bundle اولیهٔ همهٔ صفحات نشوند. هدف INP میدانی صدک ۷۵ موبایل حداکثر ۲۰۰ms و اسکرول نزدیک ۶۰fps روی دستگاه مرجع ۶۰Hz است؛ این‌ها هدف‌اند، نه ادعای آزمایش انجام‌شده.

## خروجی لازم این مرحله

اسناد ماندگار زیر را با محتوا بساز:

- docs/PRODUCT_SPEC.md: F01 تا F25، مرزها و نیازهای مشترک.
- docs/ARCHITECTURE.md و docs/DATA_MODEL.md: تصمیم‌ها، قراردادها، مسیرها، schemaها، indexها و اجرای worker.
- docs/FEATURE_MATRIX.json: برای هر F، acceptance، codePaths، tests، evidence، blockers، implementationStatus و verificationStatus.
- docs/HANDOFF.md: کار تمام‌شده، باقی‌مانده، تصمیم‌ها، دستورات و نقطهٔ ادامه.
- docs/RUNBOOK.md و .env.example بدون secret واقعی.

وضعیت پیاده‌سازی: not_started/partial/implemented؛ وضعیت آزمون: not_run/passed/failed/blocked/skipped. وضعیت‌ها را مستقل نگه دار.

اسکریپت‌های واقعی و سازگار با محیط پروژه برای dev، build، start، lint، typecheck، test:unit، test:integration، test:e2e، db:setup، db:seed، worker:dev، worker:start، doctor و verify بساز. seed فقط برای دیتابیس توسعه/تست و با دو حساب مستقل باشد؛ روی دادهٔ واقعی reset اجرا نکن. environment doctor تنظیمات MongoDB، auth، storage، mail، VAPID و worker را بدون نمایش secret بررسی کند.

یک مسیر اجرایی کامل تحویل بده: ورود کاربر → ساخت هدف و کار مرتبط → ثبت اتمیک event → اجرای worker → ایجاد اعلان درون برنامه → نمایش در داشبورد. ذخیره و بازیابی تم و ممنوع‌بودن دسترسی کاربر دوم نیز واقعی باشند.

پس از اجرای checkهای مربوط و build، ایرادهای قابل رفع را اصلاح کن. نبود credential خارجی را دقیق ثبت کن و باقی کار مستقل را ادامه بده. اگر محدودیت محیط مانع آزمون شد، نتیجه را blocked ثبت کن؛ خروجی mock را اتصال واقعی معرفی نکن.

در پایان، دستور اجرای محلی، فایل‌های اصلی، نتیجهٔ بررسی‌ها و موارد باقی‌مانده برای پرامپت دوم را گزارش کن. انتشار عمومی، push به remote و ایجاد سرویس پولی جزو این مرحله نیستند.

## مراجع رسمی برای بررسی قرارداد نسخه‌ها

- https://nextjs.org/docs/app/guides/authentication
- https://better-auth.com/docs/installation
- https://better-auth.com/docs/adapters/mongo
- https://www.mongodb.com/docs/manual/core/transactions/
- https://www.mongodb.com/docs/manual/tutorial/model-monetary-data/
- https://nextjs.org/docs/app/guides/progressive-web-apps
- https://developer.apple.com/design/human-interface-guidelines/materials
