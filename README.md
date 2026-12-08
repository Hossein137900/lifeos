# LifeOS

اپلیکیشن شخصی چندکاربره با رابط فارسی/انگلیسی و چیدمان راست‌به‌چپ/چپ‌به‌راست. این ریپو خروجی **پرامپت ۱ از ۳** است: زیرساخت اجرایی و یک جریان کامل نمونه. وضعیت دقیق هر قابلیت در [ماتریس قابلیت‌ها](docs/FEATURE_MATRIX.json) ثبت شده است.

## اجرای محلی

پس از نصب، دستورهای سرویس را در ترمینال‌های جدا اجرا کنید.

```powershell
npm ci
# اگر .env.local ندارید، .env.example را کپی کنید و BETTER_AUTH_SECRET تصادفی بسازید.
npm run db:local
npm run mail:sink
npm run db:setup
npm run worker:dev
npm run dev
```

سپس `http://localhost:3000/fa` یا `http://localhost:3000/en` را باز کنید. راهنمای کامل محیط، ایمیل محلی، تست‌ها و استقرار در [RUNBOOK.md](docs/RUNBOOK.md) است.

## اسناد

- [دامنهٔ محصول](docs/PRODUCT_SPEC.md)
- [معماری](docs/ARCHITECTURE.md)
- [مدل داده](docs/DATA_MODEL.md)
- [ماتریس قابلیت‌ها](docs/FEATURE_MATRIX.json)
- [تحویل مرحله و ادامهٔ کار](docs/HANDOFF.md)

English: LifeOS supports `/en` (LTR) and `/fa` (RTL). This is the phase-one foundation with a verified goal → task → event → worker → notification flow. Follow the runbook for local setup.
