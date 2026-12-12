import { ObjectId } from "mongodb";
import { z } from "zod";
import { getDb } from "@/src/core/db/client";
import { withMutationReceipt } from "@/src/core/db/mutation";
import { themes, themeIds, type ThemeTokens, validateThemeTokens } from "./themes";
import { defaultEnabledModules } from "@/src/core/modules/registry";

export const localeSchema = z.enum(["fa", "en"]);
export type Locale = z.infer<typeof localeSchema>;
export type Preferences = {
  ownerId: string; locale: Locale; timezone: string; currencyDisplay: "IRR" | "IRT";
  enabledModules: string[]; activeThemeId: string; activeModeId: string;
  createdAt: Date; updatedAt: Date; version: number; schemaVersion: number;
};
export type SavedTheme = {
  _id: ObjectId; ownerId: string; name: string; baseThemeId: (typeof themeIds)[number];
  tokens: ThemeTokens; backgroundFileId?: ObjectId; createdAt: Date; updatedAt: Date;
  version: number; schemaVersion: number; deletedAt?: Date;
};

export const saveThemeSchema = z.object({
  name: z.string().trim().min(2).max(40),
  baseThemeId: z.enum(themeIds),
  tokens: z.object({
    background: z.string(), surface: z.string(), text: z.string(),
    muted: z.string(), accent: z.string(), border: z.string(),
  }),
  backgroundFileId: z.string().regex(/^[0-9a-f]{24}$/i).nullable().optional(),
  operationId: z.uuid(),
});

export const defaultPreferences = (ownerId: string): Preferences => ({
  ownerId, locale: "fa", timezone: "Asia/Tehran", currencyDisplay: "IRT",
  enabledModules: defaultEnabledModules,
  activeThemeId: "obsidian", activeModeId: "default",
  createdAt: new Date(), updatedAt: new Date(), version: 1, schemaVersion: 1,
});

export async function getPreferences(ownerId: string): Promise<Preferences> {
  return await getDb().collection<Preferences>("userPreferences").findOne({ ownerId }) ?? defaultPreferences(ownerId);
}

export async function getActiveAppearance(ownerId: string): Promise<{ tokens: ThemeTokens; backgroundFileId: string | null }> {
  const preferences = await getPreferences(ownerId);
  const { activeMode } = await import("@/src/modules/modes/service");
  const mode = await activeMode(ownerId);
  const themeId = mode.id === "default" ? preferences.activeThemeId : mode.themeId;
  if (Object.hasOwn(themes, themeId)) {
    return { tokens: themes[themeId as keyof typeof themes].tokens, backgroundFileId: null };
  }
  if (ObjectId.isValid(themeId)) {
    const saved = await getDb().collection<SavedTheme>("themes")
      .findOne({ _id: new ObjectId(themeId), ownerId, deletedAt: { $exists: false } });
    if (saved) return { tokens: saved.tokens, backgroundFileId: saved.backgroundFileId?.toHexString() ?? null };
  }
  return { tokens: themes.obsidian.tokens, backgroundFileId: null };
}

export async function getActiveTheme(ownerId: string): Promise<ThemeTokens> {
  return (await getActiveAppearance(ownerId)).tokens;
}

export async function setLocale(ownerId: string, locale: Locale, operationId: string): Promise<void> {
  await withMutationReceipt(ownerId, operationId, "preferences.locale", async (session) => {
    const now = new Date();
    await getDb().collection<Preferences>("userPreferences").updateOne({ ownerId },
      { $set: { locale, updatedAt: now }, $setOnInsert: {
        ownerId, timezone: "Asia/Tehran", currencyDisplay: "IRT", enabledModules: defaultEnabledModules,
        activeThemeId: "obsidian", activeModeId: "default", createdAt: now, schemaVersion: 1,
      }, $inc: { version: 1 } }, { upsert: true, session });
    return { locale };
  });
}

export async function activateTheme(ownerId: string, themeId: string, operationId: string): Promise<void> {
  await withMutationReceipt(ownerId, operationId, "preferences.theme", async (session) => {
    if (!Object.hasOwn(themes, themeId)) {
      if (!ObjectId.isValid(themeId) || !await getDb().collection<SavedTheme>("themes")
        .findOne({ _id: new ObjectId(themeId), ownerId, deletedAt: { $exists: false } }, { session }))
        throw new Error("THEME_NOT_FOUND");
    }
    const now = new Date();
    await getDb().collection<Preferences>("userPreferences").updateOne({ ownerId },
      { $set: { activeThemeId: themeId, updatedAt: now }, $setOnInsert: {
        ownerId, locale: "fa", timezone: "Asia/Tehran", currencyDisplay: "IRT", enabledModules: defaultEnabledModules,
        activeModeId: "default", createdAt: now, schemaVersion: 1,
      }, $inc: { version: 1 } }, { upsert: true, session });
    return { themeId };
  });
}

export async function saveTheme(ownerId: string, raw: unknown) {
  const input = saveThemeSchema.parse(raw);
  const tokens = validateThemeTokens(input.tokens);
  return withMutationReceipt(ownerId, input.operationId, "theme.save", async (session) => {
    const backgroundFileId = input.backgroundFileId ? new ObjectId(input.backgroundFileId) : undefined;
    if (backgroundFileId && !await getDb().collection("fileAssets").findOne({ _id: backgroundFileId,
      ownerId, uploadStatus: "ready", mime: { $in: ["image/png", "image/jpeg"] },
      deletedAt: { $exists: false } }, { session })) throw new Error("BACKGROUND_FILE_NOT_FOUND");
    const now = new Date();
    const theme: SavedTheme = { _id: new ObjectId(), ownerId, name: input.name,
      baseThemeId: input.baseThemeId, tokens, ...(backgroundFileId ? { backgroundFileId } : {}),
      createdAt: now, updatedAt: now, version: 1, schemaVersion: 1 };
    await getDb().collection<SavedTheme>("themes").insertOne(theme, { session });
    return { id: theme._id.toHexString(), name: theme.name };
  });
}

export async function listThemes(ownerId: string): Promise<SavedTheme[]> {
  return getDb().collection<SavedTheme>("themes").find({ ownerId, deletedAt: { $exists: false } })
    .sort({ createdAt: -1 }).limit(50).toArray();
}

export async function deleteTheme(ownerId: string, id: string, operationId: string) {
  if (!ObjectId.isValid(id)) throw new Error("THEME_NOT_FOUND");
  return withMutationReceipt(ownerId, operationId, "theme.delete", async (session) => {
    const item = await getDb().collection<SavedTheme>("themes").findOne({ _id: new ObjectId(id), ownerId,
      deletedAt: { $exists: false } }, { session });
    if (!item) throw new Error("THEME_NOT_FOUND");
    const now = new Date();
    await getDb().collection<SavedTheme>("themes").updateOne({ _id: item._id, ownerId },
      { $set: { deletedAt: now, updatedAt: now }, $inc: { version: 1 } }, { session });
    await getDb().collection<Preferences>("userPreferences").updateOne({ ownerId, activeThemeId: id },
      { $set: { activeThemeId: "obsidian", updatedAt: now }, $inc: { version: 1 } }, { session });
    return { deleted: true, activeThemeId: "obsidian" };
  });
}
