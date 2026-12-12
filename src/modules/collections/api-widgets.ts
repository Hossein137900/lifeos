import { ObjectId } from "mongodb";
import { z } from "zod";
import { getDb } from "@/src/core/db/client";
import { withMutationReceipt } from "@/src/core/db/mutation";
import { defaultWeatherLocationId, forecast, savedLocations } from "@/src/modules/weather/service";
import { marketOverview } from "@/src/modules/market/service";
import { adapterPaths } from "./api-widget-config";

// Only these server-owned adapters may make outbound requests. User supplied URLs remain disabled.
export const apiWidgetSchema = z.object({ name: z.string().trim().min(2).max(80),
  adapter: z.enum(["weather", "air", "market"]), path: z.string().trim().min(3).max(80),
  display: z.enum(["number", "status", "list", "chart"]), refreshMinutes: z.int().min(15).max(1440),
  operationId: z.uuid() }).refine((value) => (adapterPaths[value.adapter] as readonly string[]).includes(value.path),
    "UNAPPROVED_MAPPING").refine((value) => {
      const series = value.adapter === "weather" && value.path === "daily.temperature_2m_max";
      return series ? value.display === "list" || value.display === "chart"
        : value.display === "number" || value.display === "status";
    }, "DISPLAY_PATH_MISMATCH");
type ApiWidget = { _id: ObjectId; ownerId: string; name: string; adapter: keyof typeof adapterPaths;
  path: string; display: "number" | "status" | "list" | "chart"; refreshMinutes: number;
  cachedValue: string | string[] | null; cachedStatus: "live" | "cached" | "stale" | "blocked" | "error" | null;
  cachedProviderId?: "nerkhara" | "arzhaam" | null; cachedSourceTimestamp?: Date | null;
  cachedUnit?: string | null;
  lastFetchedAt: Date | null; createdAt: Date; updatedAt: Date; deletedAt?: Date; version: number; schemaVersion: number };
const widgets = () => getDb().collection<ApiWidget>("apiWidgets");
const dto = (item: ApiWidget) => ({ id: item._id.toHexString(), name: item.name, adapter: item.adapter,
  path: item.path, display: item.display, refreshMinutes: item.refreshMinutes,
  cachedValue: item.cachedValue, cachedStatus: item.cachedStatus,
  cachedProviderId: item.cachedProviderId ?? null,
  cachedSourceTimestamp: item.cachedSourceTimestamp?.toISOString() ?? null,
  cachedUnit: item.cachedUnit ?? null,
  lastFetchedAt: item.lastFetchedAt?.toISOString() ?? null, version: item.version });
export async function listApiWidgets(ownerId: string) {
  return (await widgets().find({ ownerId, deletedAt: { $exists: false } }).sort({ createdAt: -1 }).limit(20).toArray())
    .map(dto);
}
export async function createApiWidget(ownerId: string, raw: unknown) {
  const input = apiWidgetSchema.parse(raw);
  return withMutationReceipt(ownerId, input.operationId, "apiWidget.create", async (session) => {
    const now = new Date();
    const item: ApiWidget = { _id: new ObjectId(), ownerId, name: input.name, adapter: input.adapter,
      path: input.path, display: input.display, refreshMinutes: input.refreshMinutes,
      cachedValue: null, cachedStatus: null, cachedProviderId: null,
      cachedSourceTimestamp: null, cachedUnit: null, lastFetchedAt: null, createdAt: now,
      updatedAt: now, version: 1, schemaVersion: 1 };
    await widgets().insertOne(item, { session });
    return dto(item);
  });
}
function safePath(value: unknown, path: string): unknown {
  if (!/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)*$/i.test(path)) throw new Error("INVALID_PATH");
  let current = value;
  for (const segment of path.split(".")) {
    if (["__proto__", "prototype", "constructor"].includes(segment) || !current || typeof current !== "object")
      return null;
    current = (current as Record<string, unknown>)[segment];
  }
  return current;
}
export async function readApiWidget(ownerId: string, idString: string) {
  if (!ObjectId.isValid(idString)) return null;
  const item = await widgets().findOne({ _id: new ObjectId(idString), ownerId, deletedAt: { $exists: false } });
  if (!item) return null;
  if (item.lastFetchedAt && (item.adapter !== "market" || item.cachedProviderId) &&
      Date.now() - item.lastFetchedAt.getTime() < item.refreshMinutes * 60000)
    return { ...dto(item), status: item.adapter === "market" && item.cachedSourceTimestamp &&
      Date.now() - item.cachedSourceTimestamp.getTime() > 15 * 60000 ? "stale"
      : item.cachedStatus === "live" ? "cached" : item.cachedStatus, value: item.cachedValue };
  let status: ApiWidget["cachedStatus"] = "error";
  let value: string | string[] | null = null;
  let providerId: ApiWidget["cachedProviderId"] = null;
  let sourceTimestamp: Date | null = null;
  let unit: string | null = null;
  try {
    if (item.adapter === "weather" || item.adapter === "air") {
      const locations = await savedLocations(ownerId);
      const selectedId = await defaultWeatherLocationId(ownerId, locations);
      const location = locations.find((candidate) => candidate.id === selectedId) ?? locations[0];
      const response = await forecast(location, item.adapter === "weather" ? "weather" : "air");
      status = response.status;
      const raw = safePath(response.data, item.path);
      if (typeof raw === "number" || typeof raw === "string") value = String(raw);
      else if (Array.isArray(raw)) value = raw.slice(0, 10).map((part) => String(part));
    } else {
      const response = await marketOverview(ownerId);
      status = response.state === "live" ? "live" : response.state;
      const [asset] = item.path.split(".").slice(1);
      const quote = response.quotes.find((entry) => entry.symbol === asset);
      value = quote?.value ?? null;
      providerId = quote ? response.provider : null;
      sourceTimestamp = quote ? new Date(quote.sourceTimestamp) : null;
      unit = quote?.unit ?? null;
    }
    if (item.display === "number" && value !== null && !Array.isArray(value) && !Number.isFinite(Number(value)))
      throw new Error("NOT_NUMERIC");
    if (item.display === "chart" && (!Array.isArray(value) || !value.length ||
      value.some((part) => !Number.isFinite(Number(part))))) throw new Error("INVALID_CHART_DATA");
  } catch { status = "error"; }
  if (status === "blocked" || status === "error") {
    if (item.cachedValue !== null && (item.adapter !== "market" || item.cachedProviderId))
      return { ...dto(item), status: "stale", value: item.cachedValue };
    return { ...dto(item), status, value: null };
  }
  const now = new Date();
  await widgets().updateOne({ _id: item._id, ownerId }, { $set: { cachedValue: value, cachedStatus: status,
    cachedProviderId: providerId, cachedSourceTimestamp: sourceTimestamp, cachedUnit: unit,
    lastFetchedAt: now, updatedAt: now }, $inc: { version: 1 } });
  return { ...dto(item), cachedProviderId: providerId,
    cachedSourceTimestamp: sourceTimestamp?.toISOString() ?? null, cachedUnit: unit,
    lastFetchedAt: now.toISOString(), status, value };
}
