import { z } from "zod";
import { getPreferences, setLocale, activateTheme, localeSchema } from "@/src/design/preferences";
import { requestOwner } from "@/src/core/auth/session";
import { denied, privateJson, sameOrigin } from "@/src/core/auth/http";

const patchSchema = z.union([
  z.object({ locale: localeSchema, operationId: z.uuid() }),
  z.object({ themeId: z.string().min(1).max(64), operationId: z.uuid() }),
]);

export async function GET(request: Request) {
  const ownerId = await requestOwner(request);
  if (!ownerId) return denied();
  const preferences = await getPreferences(ownerId);
  return privateJson({ locale: preferences.locale, timezone: preferences.timezone, activeThemeId: preferences.activeThemeId });
}

export async function PATCH(request: Request) {
  if (!sameOrigin(request)) return privateJson({ error: "INVALID_ORIGIN" }, { status: 403 });
  const ownerId = await requestOwner(request);
  if (!ownerId) return denied();
  const parsed = patchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return privateJson({ error: "INVALID_INPUT" }, { status: 400 });
  try {
    if ("locale" in parsed.data) await setLocale(ownerId, parsed.data.locale, parsed.data.operationId);
    else await activateTheme(ownerId, parsed.data.themeId, parsed.data.operationId);
    return privateJson({ ok: true });
  } catch {
    return privateJson({ error: "INVALID_THEME" }, { status: 400 });
  }
}
