"use client";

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

type Saved = { id: string; name: string; tokens: ThemeTokens };

function preview(tokens: ThemeTokens) {
  const shell = document.querySelector<HTMLElement>(".app-shell");
  if (!shell) return;
  for (const [key, value] of Object.entries(themeVariables(tokens)))
    shell.style.setProperty(key, value);
}

export function ThemeEditor({
  locale,
  activeId,
  activeTokens,
  saved,
}: {
  locale: Locale;
  activeId: string;
  activeTokens: ThemeTokens;
  saved: Saved[];
}) {
  const router = useRouter();
  const t = text[locale];
  const [baseId, setBaseId] = useState<(typeof themeIds)[number]>("obsidian");
  const [tokens, setTokens] = useState<ThemeTokens>({
    ...themes.obsidian.tokens,
  });
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function activate(themeId: string, values: ThemeTokens) {
    setBusy(true);
    setError("");
    preview(values);
    try {
      const response = await fetch("/api/preferences", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ themeId }),
      });
      if (!response.ok) throw new Error("THEME_SAVE_FAILED");
      router.refresh();
    } catch {
      preview(activeTokens);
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
      const response = await fetch("/api/themes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, baseThemeId: baseId, tokens }),
      });
      if (!response.ok) throw new Error("THEME_SAVE_FAILED");
      const created: { id: string } = await response.json();
      await activate(created.id, tokens);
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
            onClick={() => void changeLocale("fa")}
          >
            فارسی <span>RTL</span>
          </button>
          <button
            type="button"
            className={locale === "en" ? "selected" : ""}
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
              disabled={busy}
              onClick={() => void activate(id, themes[id].tokens)}
              key={id}
            >
              <span
                className="theme-swatch"
                style={{
                  background: themes[id].tokens.background,
                  borderColor: themes[id].tokens.border,
                }}
              >
                <i style={{ background: themes[id].tokens.accent }} />
              </span>
              <span>{themes[id].name}</span>
              {activeId === id && <Check size={16} />}
            </button>
          ))}
        </div>
        {saved.length > 0 && (
          <div className="saved-themes">
            {saved.map((theme) => (
              <button
                type="button"
                className="saved-theme-button"
                key={theme.id}
                onClick={() => void activate(theme.id, theme.tokens)}
              >
                {theme.name}
                {activeId === theme.id ? ` · ${t.active}` : ` · ${t.apply}`}
              </button>
            ))}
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
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={40}
          />
          <label className="field-label" htmlFor="base-theme">
            {t.baseTheme}
          </label>
          <select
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
          </select>
          <div className="color-grid">
            {colors.map(({ key, label }) => (
              <label className="color-field" key={key}>
                <span>{label}</span>
                <input
                  type="color"
                  value={tokens[key]}
                  onChange={(event) =>
                    setTokens((old) => ({ ...old, [key]: event.target.value }))
                  }
                />
                <code dir="ltr">{tokens[key]}</code>
              </label>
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
                preview(tokens);
                setError("");
              }}
            >
              {t.preview}
            </button>
            <button
              type="button"
              className="secondary-button"
              onClick={() => {
                preview(activeTokens);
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
                preview(themes.obsidian.tokens);
              }}
            >
              <RotateCcw size={15} />
              {t.resetTheme}
            </button>
            <button
              type="button"
              disabled={busy || name.trim().length < 2}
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
    const response = await fetch("/api/preferences", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ locale: next }),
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
