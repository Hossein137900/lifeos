import { requireUser } from "@/src/core/auth/session";
import { financeOverview } from "@/src/modules/finance/service";
import { fileCollection, fileDto } from "@/src/modules/files/service";
import { shoppingOverview } from "@/src/modules/shopping/service";
import { ShoppingBoard } from "@/src/components/ui/ShoppingBoard";
import type { Locale } from "@/src/i18n/text";

export default async function ShoppingPage({ params }: { params: Promise<{ locale: Locale }> }) {
  const { locale } = await params;
  const user = await requireUser(locale);
  const [shopping, finance, receiptFiles] = await Promise.all([shoppingOverview(user.id), financeOverview(user.id),
    fileCollection().find({ ownerId: user.id, uploadStatus: "ready",
      mime: { $in: ["application/pdf", "image/png", "image/jpeg"] }, deletedAt: { $exists: false } })
      .sort({ _id: -1 }).limit(50).toArray()]);
  return <div className="narrow-page page-stack"><div className="page-heading" data-art="finance">
    <h1>{locale === "fa" ? "خرید و خواسته‌ها" : "Shopping and wishes"}</h1></div>
    <ShoppingBoard locale={locale} initial={shopping} accounts={finance.accounts.map((item) =>
      ({ id: item.id, name: item.name, currency: item.currency }))} receiptFiles={receiptFiles.map(fileDto)} />
  </div>;
}
