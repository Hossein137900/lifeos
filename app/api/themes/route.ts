import { getActiveTheme, listThemes, saveTheme } from "@/src/design/preferences";
import { requestOwner } from "@/src/core/auth/session";
import { denied, privateJson, sameOrigin } from "@/src/core/auth/http";

export async function GET(request: Request) {
  const ownerId = await requestOwner(request);
  if (!ownerId) return denied();
  const [active, saved] = await Promise.all([getActiveTheme(ownerId), listThemes(ownerId)]);
  return privateJson({ active, saved: saved.map((theme) => ({
    id: theme._id.toHexString(), name: theme.name, baseThemeId: theme.baseThemeId, tokens: theme.tokens,
  })) });
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return privateJson({ error: "INVALID_ORIGIN" }, { status: 403 });
  const ownerId = await requestOwner(request);
  if (!ownerId) return denied();
  try {
    const theme = await saveTheme(ownerId, await request.json());
    return privateJson({ id: theme._id.toHexString(), name: theme.name }, { status: 201 });
  } catch {
    return privateJson({ error: "INVALID_THEME_OR_CONTRAST" }, { status: 400 });
  }
}
