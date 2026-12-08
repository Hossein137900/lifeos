import Link from "next/link";
import { Compass, ArrowUpLeft } from "lucide-react";
import { modules } from "@/src/core/modules/registry";
import { text, type Locale } from "@/src/i18n/text";

export default async function MorePage({ params }: { params: Promise<{ locale: Locale }> }) {
  const { locale } = await params;
  const t = text[locale];
  return <div className="page-stack"><div className="page-heading"><div><span className="eyebrow"><Compass size={14}/>{t.overview}</span><h1>{t.more}</h1><p>{t.tagline}</p></div></div><div className="module-grid">{modules.map((module) => <div className="module-card glass-panel" key={module.id}><span className="module-number">{module.id}</span><strong>{module[locale]}</strong>{module.route !== null ? <Link className="text-link" href={`/${locale}${module.route ? `/${module.route}` : ""}`}>{t.viewAll}<ArrowUpLeft size={15}/></Link> : <small>{t.planned}</small>}</div>)}</div></div>;
}
