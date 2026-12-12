import { requireUser } from "@/src/core/auth/session";
import { obligationsOverview } from "@/src/modules/obligations/service";
import { financeOverview } from "@/src/modules/finance/service";
import { fileCollection, fileDto } from "@/src/modules/files/service";
import { ObligationsBoard } from "@/src/components/ui/ObligationsBoard";
import type { Locale } from "@/src/i18n/text";

export default async function ObligationsPage({ params }: { params: Promise<{ locale: Locale }> }) {
  const { locale } = await params;
  const user = await requireUser(locale);
  const [overview, finance, receiptFiles] = await Promise.all([obligationsOverview(user.id), financeOverview(user.id),
    fileCollection().find({ ownerId: user.id, uploadStatus: "ready",
      mime: { $in: ["application/pdf", "image/png", "image/jpeg"] }, deletedAt: { $exists: false } })
      .sort({ _id: -1 }).limit(50).toArray()]);
  return <div className="narrow-page page-stack"><div className="page-heading" data-art="finance">
    <h1>{locale === "fa" ? "تعهدات، اقساط و تمدیدها" : "Obligations and renewals"}</h1></div>
    <ObligationsBoard locale={locale} initial={overview} accounts={finance.accounts.map((item) =>
      ({ id: item.id, name: item.name, currency: item.currency }))} receiptFiles={receiptFiles.map(fileDto)} />
  </div>;
}
