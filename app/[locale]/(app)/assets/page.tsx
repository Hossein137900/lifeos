import { requireUser } from "@/src/core/auth/session";
import { financeOverview } from "@/src/modules/finance/service";
import { tradesOverview } from "@/src/modules/trades/service";
import { fileCollection, fileDto } from "@/src/modules/files/service";
import { AssetsBoard } from "@/src/components/ui/AssetsBoard";
import type { Locale } from "@/src/i18n/text";

export default async function AssetsPage({ params }: { params: Promise<{ locale: Locale }> }) {
  const { locale } = await params;
  const user = await requireUser(locale);
  const [assets, finance, receiptFiles] = await Promise.all([tradesOverview(user.id), financeOverview(user.id),
    fileCollection().find({ ownerId: user.id, uploadStatus: "ready",
      mime: { $in: ["application/pdf", "image/png", "image/jpeg"] }, deletedAt: { $exists: false } })
      .sort({ _id: -1 }).limit(50).toArray()]);
  return <div className="narrow-page page-stack"><div className="page-heading" data-art="finance">
    <h1>{locale === "fa" ? "دارایی و معامله" : "Assets and trades"}</h1></div>
    <AssetsBoard locale={locale} initial={assets} accounts={finance.accounts.map((item) =>
      ({ id: item.id, name: item.name, currency: item.currency }))} receiptFiles={receiptFiles.map(fileDto)} />
  </div>;
}
