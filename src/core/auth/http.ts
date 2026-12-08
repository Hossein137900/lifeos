export function privateJson(value: unknown, init?: ResponseInit): Response {
  return Response.json(value, { ...init, headers: { "Cache-Control": "private, no-store", ...init?.headers } });
}

export function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  const expected = process.env.BETTER_AUTH_URL || new URL(request.url).origin;
  return origin === expected;
}

export function denied(): Response {
  return privateJson({ error: "UNAUTHORIZED" }, { status: 401 });
}
