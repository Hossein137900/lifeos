import { z } from "zod";

export const themeIds = [
  "obsidian", "midnight-blue", "aurora", "deep-ocean", "emerald",
  "graphite", "bordeaux", "copper", "indigo", "rose-glass",
] as const;

export const colorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/);
export const themeTokenSchema = z.object({
  background: colorSchema, surface: colorSchema, text: colorSchema,
  muted: colorSchema, accent: colorSchema, border: colorSchema,
});
export type ThemeTokens = z.infer<typeof themeTokenSchema>;

export const themes: Record<(typeof themeIds)[number], { name: string; tokens: ThemeTokens }> = {
  obsidian: { name: "Obsidian", tokens: { background: "#080d1e", surface: "#17213b", text: "#f6f7ff", muted: "#bdc7df", accent: "#aaa1ff", border: "#495478" } },
  "midnight-blue": { name: "Midnight Blue", tokens: { background: "#071226", surface: "#142440", text: "#f5f8ff", muted: "#afc1dd", accent: "#80baff", border: "#385070" } },
  aurora: { name: "Aurora", tokens: { background: "#101220", surface: "#23273c", text: "#f9f8ff", muted: "#c2bbd4", accent: "#b59bff", border: "#4a4565" } },
  "deep-ocean": { name: "Deep Ocean", tokens: { background: "#061c28", surface: "#16323e", text: "#f2fcff", muted: "#b2d0d8", accent: "#70d9ec", border: "#3b5b67" } },
  emerald: { name: "Emerald", tokens: { background: "#091c19", surface: "#1b342e", text: "#f4fff8", muted: "#b6d2c4", accent: "#7ce4ae", border: "#3b5f51" } },
  graphite: { name: "Graphite", tokens: { background: "#111215", surface: "#25262c", text: "#fafafa", muted: "#c0c1c8", accent: "#c5d0e9", border: "#4b4d57" } },
  bordeaux: { name: "Bordeaux", tokens: { background: "#1d0d19", surface: "#37202f", text: "#fff7fb", muted: "#dbc1d0", accent: "#f2a4c7", border: "#70485f" } },
  copper: { name: "Copper", tokens: { background: "#1c130e", surface: "#35261e", text: "#fff9f3", muted: "#dbc8b8", accent: "#f3bb84", border: "#715342" } },
  indigo: { name: "Indigo", tokens: { background: "#10102a", surface: "#242444", text: "#f8f8ff", muted: "#c3c4e3", accent: "#a9aaff", border: "#4e4e77" } },
  "rose-glass": { name: "Rose Glass", tokens: { background: "#20131e", surface: "#3a2738", text: "#fff7fc", muted: "#e0c3d5", accent: "#ffc0dc", border: "#745368" } },
};

function luminance(hex: string): number {
  const channel = [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16) / 255)
    .map((value) => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
  return channel[0] * 0.2126 + channel[1] * 0.7152 + channel[2] * 0.0722;
}

export function contrastRatio(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

export function validateThemeTokens(raw: unknown): ThemeTokens {
  const tokens = themeTokenSchema.parse(raw);
  for (const surface of [tokens.background, tokens.surface]) {
    if (contrastRatio(tokens.text, surface) < 4.5 || contrastRatio(tokens.muted, surface) < 4.5) {
      throw new Error("THEME_CONTRAST_TOO_LOW");
    }
  }
  return tokens;
}

export function themeVariables(tokens: ThemeTokens): Record<string, string> {
  return {
    "--app-background": tokens.background,
    "--app-surface": tokens.surface,
    "--app-text": tokens.text,
    "--app-muted": tokens.muted,
    "--app-accent": tokens.accent,
    "--app-border": tokens.border,
  };
}
