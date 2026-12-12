import { requireUser } from "@/src/core/auth/session";
import { audioOverview } from "@/src/modules/audio/service";
import { fileCollection, fileDto } from "@/src/modules/files/service";
import { AudioBoard } from "@/src/components/ui/AudioBoard";
import type { Locale } from "@/src/i18n/text";

export default async function AudioPage({ params }: { params: Promise<{ locale: Locale }> }) {
  const { locale } = await params;
  const user = await requireUser(locale);
  const [overview, files] = await Promise.all([audioOverview(user.id), fileCollection().find({ ownerId: user.id,
    mime: { $in: ["audio/mpeg", "audio/ogg", "audio/wav", "audio/mp4"] },
    uploadStatus: "ready", deletedAt: { $exists: false } }).sort({ createdAt: -1 }).limit(50).toArray()]);
  return <div className="narrow-page page-stack"><div className="page-heading" data-art="library"><h1>
    {locale === "fa" ? "صوت شخصی" : "Personal audio"}</h1></div>
    <AudioBoard locale={locale} initial={overview} initialFiles={files.map(fileDto)} />
  </div>;
}
