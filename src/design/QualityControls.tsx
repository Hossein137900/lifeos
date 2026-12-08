"use client";

import { useEffect, useRef } from "react";
import { type Locale } from "@/src/i18n/text";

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
  const qualityRef = useRef<HTMLSelectElement>(null);
  const transparencyRef = useRef<HTMLInputElement>(null);
  const motionRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const savedQuality = (localStorage.getItem("lifeos-quality") || "balanced") as Quality;
    const savedTransparency = localStorage.getItem("lifeos-reduce-transparency") === "true";
    const savedMotion = localStorage.getItem("lifeos-reduce-motion") === "true";
    if (qualityRef.current) qualityRef.current.value = savedQuality;
    if (transparencyRef.current) transparencyRef.current.checked = savedTransparency;
    if (motionRef.current) motionRef.current.checked = savedMotion;
  }, []);
  function update() {
    const nextQuality = (qualityRef.current?.value || "balanced") as Quality;
    const nextTransparency = transparencyRef.current?.checked || false;
    const nextMotion = motionRef.current?.checked || false;
    localStorage.setItem("lifeos-quality", nextQuality);
    localStorage.setItem("lifeos-reduce-transparency", String(nextTransparency));
    localStorage.setItem("lifeos-reduce-motion", String(nextMotion));
    applyDeviceAppearance(nextQuality, nextTransparency, nextMotion);
  }
  return <section className="content-card glass-panel"><div className="section-heading"><div><span className="section-kicker">05 / {locale === "fa" ? "دستگاه" : "DEVICE"}</span><h2>{locale === "fa" ? "کیفیت نمایش" : "Display quality"}</h2></div></div><label className="field-label" htmlFor="quality">{locale === "fa" ? "کیفیت شیشه" : "Glass quality"}</label><select id="quality" defaultValue="balanced" ref={qualityRef} onChange={update}><option value="lite">Lite</option><option value="balanced">Balanced</option><option value="full">Full</option></select><label className="quality-check"><input type="checkbox" ref={transparencyRef} onChange={update}/>{locale === "fa" ? "شفافیت کمتر" : "Reduce transparency"}</label><label className="quality-check"><input type="checkbox" ref={motionRef} onChange={update}/>{locale === "fa" ? "حرکت کمتر" : "Reduce motion"}</label></section>;
}
