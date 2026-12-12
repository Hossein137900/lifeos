import Link from "next/link";
import { Compass, ArrowUpLeft } from "lucide-react";
import { modules } from "@/src/core/modules/registry";
import { text, type Locale } from "@/src/i18n/text";
import { visualForRoute } from "@/src/design/visuals";

export default async function MorePage({ params }: { params: Promise<{ locale: Locale }> }) {
  const { locale } = await params;
  const t = text[locale];
  return <div className="page-stack">
    <div className="page-heading" data-art="mountain"><div><span className="eyebrow"><Compass size={14}/>{t.overview}</span><h1>{t.more}</h1><p>{t.tagline}</p></div></div>
    <div className="module-grid">{modules.map((module) => module.route !== null
      ? <Link className="module-card glass-panel" data-art={visualForRoute(module.route)} key={module.id}
          href={`/${locale}${module.route ? `/${module.route}` : ""}`}>
          <span className="module-number">{module.id}</span><strong>{module[locale]}</strong>
          <span className="text-link">{t.viewAll}<ArrowUpLeft size={15}/></span>
        </Link>
      : <div className="module-card glass-panel" key={module.id}>
          <span className="module-number">{module.id}</span><strong>{module[locale]}</strong>
          <small>{t.planned}</small>
        </div>)}</div>
  </div>;
}
