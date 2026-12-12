"use client";

import { toastFetch } from "@/src/components/ui/toast";


import { GlassSelect } from "@/src/components/ui/GlassSelect";
import { newOperationId } from "@/src/core/ids/operation-id";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Palette, RotateCcw } from "lucide-react";
import {
  contrastRatio,
  themes,
  themeIds,
  themeVariables,
  validateThemeTokens,
  type ThemeTokens,
} from "@/src/design/themes";
import { text, type Locale } from "@/src/i18n/text";
import { useHydrated } from "@/src/components/ui/useHydrated";
import { GlassColorInput } from "@/src/components/ui/GlassColorInput";

type Saved = { id: string; name: string; baseThemeId: (typeof themeIds)[number];
  tokens: ThemeTokens; backgroundFileId: string | null };

function preview(tokens: ThemeTokens, backgroundFileId: string | null) {
  const shell = document.querySelector<HTMLElement>(".app-shell");
  if (!shell) return;
  for (const [key, value] of Object.entries(themeVariables(tokens)))
    shell.style.setProperty(key, value);
  shell.style.setProperty("--app-wallpaper", backgroundFileId
    ? `url("/api/files/${backgroundFileId}/thumbnail")` : "none");
}

export function ThemeEditor({
  locale,
  activeId,
  activeTokens,
  activeBackgroundFileId,
  images,
  saved,
}: {
  locale: Locale;
  activeId: string;
  activeTokens: ThemeTokens;
  activeBackgroundFileId: string | null;
  images: { id: string; filename: string }[];
  saved: Saved[];
}) {
  const router = useRouter();
  const t = text[locale];
  const ready = useHydrated();
  const [baseId, setBaseId] = useState<(typeof themeIds)[number]>("obsidian");
  const [tokens, setTokens] = useState<ThemeTokens>({
    ...themes.obsidian.tokens,
  });
  const [name, setName] = useState("");
  const [backgroundFileId, setBackgroundFileId] = useState<string | null>(null);
  const [savedItems, setSavedItems] = useState(saved);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function activate(themeId: string, values: ThemeTokens, imageId: string | null = null) {
    setBusy(true);
    setError("");
    preview(values, imageId);
    try {
      const response = await toastFetch("/api/preferences", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ themeId, operationId: newOperationId() }),
      });
      if (!response.ok) throw new Error("THEME_SAVE_FAILED");
      router.refresh();
    } catch {
      preview(activeTokens, activeBackgroundFileId);
      setError(t.authError);
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    try {
      validateThemeTokens(tokens);
    } catch {
      setError(t.contrastError);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const response = await toastFetch("/api/themes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, baseThemeId: baseId, tokens, backgroundFileId,
          operationId: newOperationId() }),
      });
      if (!response.ok) throw new Error("THEME_SAVE_FAILED");
      const created: { id: string } = await response.json();
      setSavedItems((current) => [{ id: created.id, name, baseThemeId: baseId, tokens,
        backgroundFileId }, ...current]);
      await activate(created.id, tokens, backgroundFileId);
    } catch {
      setError(t.authError);
      setBusy(false);
    }
  }

  function chooseBase(id: (typeof themeIds)[number]) {
    setBaseId(id);
    setTokens({ ...themes[id].tokens });
    setError("");
  }
  async function removeTheme(theme: Saved) {
    if (!window.confirm(locale === "fa" ? `تم «${theme.name}» حذف شود؟` : `Delete theme “${theme.name}”?`)) return;
    setBusy(true); setError("");
    try {
      const response = await toastFetch(`/api/themes/${theme.id}`, { method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ operationId: newOperationId() }) });
      if (!response.ok) throw new Error();
      setSavedItems((current) => current.filter((value) => value.id !== theme.id));
      if (activeId === theme.id) preview(themes.obsidian.tokens, null);
      router.refresh();
    } catch { setError(t.authError); }
    finally { setBusy(false); }
  }
  const colors: { key: keyof ThemeTokens; label: string }[] = [
    { key: "background", label: t.colorBackground },
    { key: "surface", label: t.colorSurface },
    { key: "text", label: t.colorText },
    { key: "muted", label: t.colorMuted },
    { key: "accent", label: t.colorAccent },
    { key: "border", label: t.colorBorder },
  ];
  const contrast = Math.min(
    contrastRatio(tokens.text, tokens.background),
    contrastRatio(tokens.text, tokens.surface),
  );
  return (
    <div className="page-stack">
      <section className="content-card glass-panel">
        <div className="section-heading">
          <div>
            <span className="section-kicker">01 / {t.appearance}</span>
            <h2>{t.language}</h2>
          </div>
        </div>
        <div className="language-switch">
          <button
            type="button"
            className={locale === "fa" ? "selected" : ""}
            disabled={!ready}
            onClick={() => void changeLocale("fa")}
          >
            فارسی <span>RTL</span>
          </button>
          <button
            type="button"
            className={locale === "en" ? "selected" : ""}
            disabled={!ready}
            onClick={() => void changeLocale("en")}
          >
            English <span>LTR</span>
          </button>
        </div>
      </section>
      <section className="content-card glass-panel">
        <div className="section-heading">
          <div>
            <span className="section-kicker">02 / {t.appearance}</span>
            <h2>{t.themes}</h2>
          </div>
          <Palette size={20} />
        </div>
        <div className="theme-grid">
          {themeIds.map((id) => (
            <button
              type="button"
              className={`theme-option ${activeId === id ? "is-active" : ""}`}
              disabled={!ready || busy}
              onClick={() => void activate(id, themes[id].tokens, null)}
              key={id}
            >
              <span
                className="theme-swatch"
                style={{
                  background: `radial-gradient(circle at 77% 12%, ${themes[id].tokens.accent}55, transparent 63%), ${themes[id].tokens.background}`,
                  borderColor: themes[id].tokens.border,
                  color: themes[id].tokens.surface,
                }}
              >
                <i style={{ background: themes[id].tokens.accent, color: themes[id].tokens.accent }} />
              </span>
              <span>{themes[id].name}</span>
              {activeId === id && <Check size={16} />}
            </button>
          ))}
        </div>
        {savedItems.length > 0 && (
          <div className="saved-themes">
            {savedItems.map((theme) => <div className="module-actions" key={theme.id}>
              <button type="button" className="saved-theme-button" disabled={!ready || busy}
                onClick={() => void activate(theme.id, theme.tokens, theme.backgroundFileId)}>{theme.name}
                {activeId === theme.id ? ` · ${t.active}` : ` · ${t.apply}`}</button>
              <button type="button" className="secondary-button" disabled={!ready || busy} onClick={() => {
                setName(`${theme.name} copy`); setBaseId(theme.baseThemeId); setTokens({ ...theme.tokens });
                setBackgroundFileId(theme.backgroundFileId);
              }}>{locale === "fa" ? "کپی" : "Copy"}</button>
              <button type="button" className="secondary-button" disabled={!ready || busy}
                onClick={() => void removeTheme(theme)}>{locale === "fa" ? "حذف" : "Delete"}</button>
            </div>)}
          </div>
        )}
      </section>
      <section className="content-card glass-panel">
        <div className="section-heading">
          <div>
            <span className="section-kicker">03 / {t.appearance}</span>
            <h2>{t.customTheme}</h2>
          </div>
        </div>
        <div className="theme-editor">
          <label className="field-label" htmlFor="theme-name">
            {t.themeName}
          </label>
          <input
            id="theme-name"
            disabled={!ready}
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={40}
          />
          <label className="field-label" htmlFor="base-theme">
            {t.baseTheme}
          </label>
          <GlassSelect
            id="base-theme"
            value={baseId}
            onChange={(event) =>
              chooseBase(event.target.value as (typeof themeIds)[number])
            }
          >
            {themeIds.map((id) => (
              <option value={id} key={id}>
                {themes[id].name}
              </option>
            ))}
          </GlassSelect>
          <label className="field-label" htmlFor="theme-background-file">
            {locale === "fa" ? "تصویر پس‌زمینهٔ شخصی" : "Personal background image"}
          </label>
          <GlassSelect id="theme-background-file" value={backgroundFileId ?? ""} disabled={!ready || busy}
            onChange={(event) => setBackgroundFileId(event.target.value || null)}>
            <option value="">{locale === "fa" ? "بدون تصویر" : "No image"}</option>
            {images.map((image) => <option value={image.id} key={image.id}>{image.filename}</option>)}
          </GlassSelect>
          <div className="color-grid">
            {colors.map(({ key, label }) => (
              <div className="color-field" key={key}>
                <span>{label}</span>
                <GlassColorInput value={tokens[key]} label={label} disabled={!ready || busy}
                  onChange={(color) => setTokens((old) => ({ ...old, [key]: color }))} />
                <code dir="ltr">{tokens[key]}</code>
              </div>
            ))}
          </div>
          <p className="contrast-note">
            {t.preview}: {contrast.toFixed(1)}:1
          </p>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <div className="button-row">
            <button
              type="button"
              className="secondary-button"
              onClick={() => {
                preview(tokens, backgroundFileId);
                setError("");
              }}
            >
              {t.preview}
            </button>
            <button
              type="button"
              className="secondary-button"
              onClick={() => {
                preview(activeTokens, activeBackgroundFileId);
                setError("");
              }}
            >
              {t.cancel}
            </button>
            <button
              type="button"
              className="secondary-button"
              onClick={() => {
                chooseBase("obsidian");
                setBackgroundFileId(null);
                preview(themes.obsidian.tokens, null);
              }}
            >
              <RotateCcw size={15} />
              {t.resetTheme}
            </button>
            <button
              type="button"
              disabled={!ready || busy || name.trim().length < 2}
              className="primary-button"
              onClick={() => void save()}
            >
              {t.saveTheme}
            </button>
          </div>
        </div>
      </section>
    </div>
  );

  async function changeLocale(next: Locale) {
    const response = await toastFetch("/api/preferences", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ locale: next, operationId: newOperationId() }),
    });
    if (!response.ok) {
      setError(t.authError);
      return;
    }
    document.cookie = `lifeos_locale=${next}; Path=/; Max-Age=31536000; SameSite=Lax`;
    router.push(`/${next}/settings`);
    router.refresh();
  }
}
