"use client";

import { useEffect, useState } from "react";
import { type Locale } from "@/src/i18n/text";
import { GlassSelect } from "@/src/components/ui/GlassSelect";

type Quality = "lite" | "balanced" | "full";

export function applyDeviceAppearance(quality: Quality, reduceTransparency: boolean, reduceMotion: boolean) {
  const shell = document.querySelector<HTMLElement>(".app-shell");
  if (!shell) return;
  shell.dataset.quality = quality;
  shell.dataset.reduceTransparency = String(reduceTransparency);
  shell.dataset.reduceMotion = String(reduceMotion);
}

export function QualityBoot() {
  useEffect(() => {
    const quality = (localStorage.getItem("lifeos-quality") || "balanced") as Quality;
    applyDeviceAppearance(quality, localStorage.getItem("lifeos-reduce-transparency") === "true", localStorage.getItem("lifeos-reduce-motion") === "true");
  }, []);
  return null;
}

export function QualityControls({ locale }: { locale: Locale }) {
  const [ready, setReady] = useState(false);
  const [quality, setQuality] = useState<Quality>("balanced");
  const [reduceTransparency, setReduceTransparency] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const savedQuality = (localStorage.getItem("lifeos-quality") || "balanced") as Quality;
      const savedTransparency = localStorage.getItem("lifeos-reduce-transparency") === "true";
      const savedMotion = localStorage.getItem("lifeos-reduce-motion") === "true";
      setQuality(["lite", "balanced", "full"].includes(savedQuality) ? savedQuality : "balanced");
      setReduceTransparency(savedTransparency);
      setReduceMotion(savedMotion);
      setReady(true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);
  function update(nextQuality: Quality, nextTransparency: boolean, nextMotion: boolean) {
    setQuality(nextQuality);
    setReduceTransparency(nextTransparency);
    setReduceMotion(nextMotion);
    localStorage.setItem("lifeos-quality", nextQuality);
    localStorage.setItem("lifeos-reduce-transparency", String(nextTransparency));
    localStorage.setItem("lifeos-reduce-motion", String(nextMotion));
    applyDeviceAppearance(nextQuality, nextTransparency, nextMotion);
  }
  return <section className="content-card glass-panel"><div className="section-heading"><div><span className="section-kicker">05 / {locale === "fa" ? "دستگاه" : "DEVICE"}</span><h2>{locale === "fa" ? "کیفیت نمایش" : "Display quality"}</h2></div></div><label className="field-label" htmlFor="quality">{locale === "fa" ? "کیفیت شیشه" : "Glass quality"}</label><GlassSelect id="quality" value={quality} disabled={!ready} onChange={(event) => update(event.target.value as Quality, reduceTransparency, reduceMotion)}><option value="lite">Lite</option><option value="balanced">Balanced</option><option value="full">Full</option></GlassSelect><label className="quality-check"><input type="checkbox" checked={reduceTransparency} disabled={!ready} onChange={(event) => update(quality, event.target.checked, reduceMotion)}/>{locale === "fa" ? "شفافیت کمتر" : "Reduce transparency"}</label><label className="quality-check"><input type="checkbox" checked={reduceMotion} disabled={!ready} onChange={(event) => update(quality, reduceTransparency, event.target.checked)}/>{locale === "fa" ? "حرکت کمتر" : "Reduce motion"}</label></section>;
}
