import { ObjectId } from "mongodb";
import { z } from "zod";
import { getDb } from "@/src/core/db/client";
import { themes, themeIds, type ThemeTokens, validateThemeTokens } from "./themes";

export const localeSchema = z.enum(["fa", "en"]);
export type Locale = z.infer<typeof localeSchema>;
export type Preferences = {
  ownerId: string; locale: Locale; timezone: string; currencyDisplay: "IRR" | "IRT";
  enabledModules: string[]; activeThemeId: string; activeModeId: string;
  createdAt: Date; updatedAt: Date; version: number; schemaVersion: number;
};
export type SavedTheme = {
  _id: ObjectId; ownerId: string; name: string; baseThemeId: (typeof themeIds)[number];
  tokens: ThemeTokens; createdAt: Date; updatedAt: Date; version: number; schemaVersion: number;
};

export const saveThemeSchema = z.object({
  name: z.string().trim().min(2).max(40),
  baseThemeId: z.enum(themeIds),
  tokens: z.object({
    background: z.string(), surface: z.string(), text: z.string(),
    muted: z.string(), accent: z.string(), border: z.string(),
  }),
});

export const defaultPreferences = (ownerId: string): Preferences => ({
  ownerId, locale: "fa", timezone: "Asia/Tehran", currencyDisplay: "IRT",
  enabledModules: ["F02", "F06", "F07", "F09", "F25"],
  activeThemeId: "obsidian", activeModeId: "default",
  createdAt: new Date(), updatedAt: new Date(), version: 1, schemaVersion: 1,
});

export async function getPreferences(ownerId: string): Promise<Preferences> {
  return await getDb().collection<Preferences>("userPreferences").findOne({ ownerId }) ?? defaultPreferences(ownerId);
}

export async function getActiveTheme(ownerId: string): Promise<ThemeTokens> {
  const preferences = await getPreferences(ownerId);
  if (Object.hasOwn(themes, preferences.activeThemeId)) {
    return themes[preferences.activeThemeId as keyof typeof themes].tokens;
  }
  if (ObjectId.isValid(preferences.activeThemeId)) {
    const saved = await getDb().collection<SavedTheme>("themes")
      .findOne({ _id: new ObjectId(preferences.activeThemeId), ownerId });
    if (saved) return saved.tokens;
  }
  return themes.obsidian.tokens;
}

export async function setLocale(ownerId: string, locale: Locale): Promise<void> {
  const now = new Date();
  await getDb().collection<Preferences>("userPreferences").updateOne({ ownerId },
    { $set: { locale, updatedAt: now }, $setOnInsert: {
      ownerId, timezone: "Asia/Tehran", currencyDisplay: "IRT", enabledModules: ["F02", "F06", "F07", "F09", "F25"],
      activeThemeId: "obsidian", activeModeId: "default", createdAt: now, schemaVersion: 1,
    }, $inc: { version: 1 } }, { upsert: true });
}

export async function activateTheme(ownerId: string, themeId: string): Promise<void> {
  if (!Object.hasOwn(themes, themeId)) {
    if (!ObjectId.isValid(themeId) || !await getDb().collection<SavedTheme>("themes").findOne({ _id: new ObjectId(themeId), ownerId })) {
      throw new Error("THEME_NOT_FOUND");
    }
  }
  const now = new Date();
  await getDb().collection<Preferences>("userPreferences").updateOne({ ownerId },
    { $set: { activeThemeId: themeId, updatedAt: now }, $setOnInsert: {
      ownerId, locale: "fa", timezone: "Asia/Tehran", currencyDisplay: "IRT", enabledModules: ["F02", "F06", "F07", "F09", "F25"],
      activeModeId: "default", createdAt: now, schemaVersion: 1,
    }, $inc: { version: 1 } }, { upsert: true });
}

export async function saveTheme(ownerId: string, raw: unknown): Promise<SavedTheme> {
  const input = saveThemeSchema.parse(raw);
  const tokens = validateThemeTokens(input.tokens);
  const now = new Date();
  const theme: SavedTheme = { _id: new ObjectId(), ownerId, name: input.name,
    baseThemeId: input.baseThemeId, tokens, createdAt: now, updatedAt: now, version: 1, schemaVersion: 1 };
  await getDb().collection<SavedTheme>("themes").insertOne(theme);
  return theme;
}

export async function listThemes(ownerId: string): Promise<SavedTheme[]> {
  return getDb().collection<SavedTheme>("themes").find({ ownerId }).sort({ createdAt: -1 }).limit(50).toArray();
}
