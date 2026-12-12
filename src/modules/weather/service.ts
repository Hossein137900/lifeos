import { ObjectId } from "mongodb";
import { z } from "zod";
import { getDb } from "@/src/core/db/client";
import { withMutationReceipt } from "@/src/core/db/mutation";

const locationSchema = z.object({ name: z.string().trim().min(2).max(100), country: z.string().trim().min(2).max(100),
  countryCode: z.string().regex(/^[A-Z]{2}$/), latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180), timezone: z.string().min(3).max(80),
  operationId: z.uuid() });
export const locationActionSchema = z.object({ action: z.enum(["up", "down", "delete"]),
  expectedVersion: z.int().positive(), operationId: z.uuid() });
const geoItem = z.object({ id: z.number(), name: z.string(), country: z.string(),
  country_code: z.string(), latitude: z.number(), longitude: z.number(), timezone: z.string() });
const geoResponse = z.object({ results: z.array(geoItem).optional() });
const weatherData = z.object({ timezone: z.string(), current: z.object({ time: z.number(),
  temperature_2m: z.number().nullable().optional(), relative_humidity_2m: z.number().nullable().optional(),
  weather_code: z.number().nullable().optional(), wind_speed_10m: z.number().nullable().optional() }),
  hourly: z.object({ time: z.array(z.number()), temperature_2m: z.array(z.number().nullable()),
    precipitation_probability: z.array(z.number().nullable()) }),
  daily: z.object({ time: z.array(z.number()), temperature_2m_max: z.array(z.number().nullable()),
    temperature_2m_min: z.array(z.number().nullable()), weather_code: z.array(z.number().nullable()),
    precipitation_probability_max: z.array(z.number().nullable()) }) });
const airData = z.object({ timezone: z.string(), current: z.object({ time: z.number(),
  us_aqi: z.number().nullable().optional(), pm2_5: z.number().nullable().optional() }) });
type Location = { _id: ObjectId; ownerId: string; name: string; country: string; countryCode: string;
  latitude: number; longitude: number; timezone: string; order: number; createdAt: Date; updatedAt: Date;
  version: number; schemaVersion: number; deletedAt?: Date };
type Cache = { _id: ObjectId; provider: string; geohash: string; units: string; payload: unknown;
  sourceTimestamp: Date; fetchedAt: Date; expiresAt: Date; createdAt: Date; updatedAt: Date; schemaVersion: number };
type WeatherPreference = { _id: ObjectId; ownerId: string; defaultLocationId: string;
  createdAt: Date; updatedAt: Date; version: number; schemaVersion: number };
export const defaultLocationSchema = z.object({ locationId: z.string().min(1).max(24), operationId: z.uuid() });
export const defaultLocation = { id: "tehran", name: "Tehran", country: "Iran", countryCode: "IR",
  latitude: 35.6892, longitude: 51.3890, timezone: "Asia/Tehran", order: -1, version: 1 };
export const locationCollection = () => getDb().collection<Location>("savedLocations");
const cacheCollection = () => getDb().collection<Cache>("weatherCache");
const preferenceCollection = () => getDb().collection<WeatherPreference>("weatherPreferences");
export const locationDto = (item: Location) => ({ id: item._id.toHexString(), name: item.name,
  country: item.country, countryCode: item.countryCode, latitude: item.latitude,
  longitude: item.longitude, timezone: item.timezone, order: item.order, version: item.version });

export function weatherConfiguration() {
  const usage = process.env.OPEN_METEO_USAGE;
  if (usage === "noncommercial") return { weatherHost: "https://api.open-meteo.com",
    airHost: "https://air-quality-api.open-meteo.com", geoHost: "https://geocoding-api.open-meteo.com", key: null };
  if (usage === "commercial" && process.env.OPEN_METEO_API_KEY) return {
    weatherHost: "https://customer-api.open-meteo.com", geoHost: "https://customer-geocoding-api.open-meteo.com",
    airHost: "https://customer-air-quality-api.open-meteo.com", key: process.env.OPEN_METEO_API_KEY };
  return null;
}
async function providerJson(url: URL) {
  const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(6000), redirect: "error" });
  if (!response.ok) throw new Error("WEATHER_PROVIDER_ERROR");
  const length = Number(response.headers.get("content-length"));
  if (length > 512000) throw new Error("WEATHER_RESPONSE_TOO_LARGE");
  const raw = await response.text();
  if (raw.length > 512000) throw new Error("WEATHER_RESPONSE_TOO_LARGE");
  return JSON.parse(raw);
}
export async function searchLocations(query: string, locale: "fa" | "en") {
  const config = weatherConfiguration();
  if (!config) throw new Error("WEATHER_NOT_CONFIGURED");
  const q = query.trim();
  if (q.length < 2 || q.length > 80) throw new Error("INVALID_QUERY");
  const url = new URL("/v1/search", config.geoHost);
  url.searchParams.set("name", q); url.searchParams.set("count", "8"); url.searchParams.set("language", locale);
  if (config.key) url.searchParams.set("apikey", config.key);
  const result = geoResponse.parse(await providerJson(url));
  return (result.results ?? []).map((item) => ({ name: item.name, country: item.country,
    countryCode: item.country_code, latitude: item.latitude, longitude: item.longitude,
    timezone: item.timezone }));
}
export async function saveLocation(ownerId: string, raw: unknown) {
  const input = locationSchema.parse(raw);
  try { new Intl.DateTimeFormat("en-US", { timeZone: input.timezone }); }
  catch { throw new Error("INVALID_TIMEZONE"); }
  return withMutationReceipt(ownerId, input.operationId, "weather.location.save", async (session) => {
    const count = await locationCollection().countDocuments({ ownerId, deletedAt: { $exists: false } }, { session });
    if (count >= 10) throw new Error("LOCATION_LIMIT");
    const now = new Date();
    const item: Location = { _id: new ObjectId(), ownerId, name: input.name, country: input.country,
      countryCode: input.countryCode, latitude: input.latitude, longitude: input.longitude,
      timezone: input.timezone, order: count, createdAt: now, updatedAt: now, version: 1, schemaVersion: 1 };
    await locationCollection().insertOne(item, { session });
    return locationDto(item);
  });
}
export async function changeLocation(ownerId: string, id: string, raw: unknown) {
  const input = locationActionSchema.parse(raw);
  if (!ObjectId.isValid(id)) throw new Error("LOCATION_NOT_FOUND");
  return withMutationReceipt(ownerId, input.operationId, "weather.location.change", async (session) => {
    const item = await locationCollection().findOne({ _id: new ObjectId(id), ownerId,
      version: input.expectedVersion, deletedAt: { $exists: false } }, { session });
    if (!item) throw new Error("LOCATION_NOT_FOUND_OR_CONFLICT");
    const now = new Date();
    if (input.action === "delete") {
      await locationCollection().updateOne({ _id: item._id, ownerId, version: item.version },
        { $set: { deletedAt: now, updatedAt: now }, $inc: { version: 1 } }, { session });
      await preferenceCollection().updateOne({ ownerId, defaultLocationId: id },
        { $set: { defaultLocationId: "tehran", updatedAt: now }, $inc: { version: 1 } }, { session });
      return { deleted: true };
    }
    const neighbor = await locationCollection().find({ ownerId, deletedAt: { $exists: false },
      ...(input.action === "up" ? { order: { $lt: item.order } } : { order: { $gt: item.order } }) })
      .sort({ order: input.action === "up" ? -1 : 1 }).limit(1).next();
    if (!neighbor) return locationDto(item);
    await locationCollection().updateOne({ _id: item._id, ownerId }, { $set: { order: neighbor.order,
      updatedAt: now }, $inc: { version: 1 } }, { session });
    await locationCollection().updateOne({ _id: neighbor._id, ownerId }, { $set: { order: item.order,
      updatedAt: now }, $inc: { version: 1 } }, { session });
    return { moved: true };
  });
}
export async function savedLocations(ownerId: string) {
  const items = await locationCollection().find({ ownerId, deletedAt: { $exists: false } }).sort({ order: 1 }).limit(10).toArray();
  return [defaultLocation, ...items.map(locationDto)];
}
export async function defaultWeatherLocationId(ownerId: string, locations?: Awaited<ReturnType<typeof savedLocations>>) {
  const items = locations ?? await savedLocations(ownerId);
  const preference = await preferenceCollection().findOne({ ownerId });
  return items.some((item) => item.id === preference?.defaultLocationId)
    ? preference!.defaultLocationId : defaultLocation.id;
}
export async function setDefaultWeatherLocation(ownerId: string, raw: unknown) {
  const input = defaultLocationSchema.parse(raw);
  return withMutationReceipt(ownerId, input.operationId, "weather.location.default", async (session) => {
    if (input.locationId !== defaultLocation.id && (!ObjectId.isValid(input.locationId) ||
      !await locationCollection().findOne({ _id: new ObjectId(input.locationId), ownerId,
        deletedAt: { $exists: false } }, { session }))) throw new Error("LOCATION_NOT_FOUND");
    const now = new Date();
    await preferenceCollection().updateOne({ ownerId }, {
      $set: { defaultLocationId: input.locationId, updatedAt: now },
      $setOnInsert: { _id: new ObjectId(), ownerId, createdAt: now, schemaVersion: 1 },
      $inc: { version: 1 },
    }, { upsert: true, session });
    return { defaultLocationId: input.locationId };
  });
}
type ForecastKind = "weather" | "air";
export type ForecastResult = { status: "live" | "cached" | "stale" | "blocked" | "error";
  data: unknown; fetchedAt: string | null; sourceTimestamp: string | null };
export async function forecast(location: Pick<Location, "latitude" | "longitude" | "timezone">,
  kind: ForecastKind): Promise<ForecastResult> {
  const config = weatherConfiguration();
  const geohash = `${location.latitude.toFixed(3)},${location.longitude.toFixed(3)},${location.timezone}`;
  const key = { provider: "open-meteo", geohash, units: kind };
  const cached = await cacheCollection().findOne(key);
  const now = new Date();
  const freshMs = kind === "weather" ? 15 * 60000 : 60 * 60000;
  if (cached && now.getTime() - cached.fetchedAt.getTime() < freshMs)
    return { status: "cached", data: cached.payload, fetchedAt: cached.fetchedAt.toISOString(),
      sourceTimestamp: cached.sourceTimestamp.toISOString() };
  if (!config) return { status: "blocked", data: cached?.payload ?? null,
    fetchedAt: cached?.fetchedAt.toISOString() ?? null, sourceTimestamp: cached?.sourceTimestamp.toISOString() ?? null };
  try {
    const url = new URL(kind === "weather" ? "/v1/forecast" : "/v1/air-quality",
      kind === "weather" ? config.weatherHost : config.airHost);
    url.searchParams.set("latitude", String(location.latitude));
    url.searchParams.set("longitude", String(location.longitude));
    url.searchParams.set("timezone", location.timezone);
    url.searchParams.set("timeformat", "unixtime");
    if (kind === "weather") {
      url.searchParams.set("current", "temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m");
      url.searchParams.set("hourly", "temperature_2m,precipitation_probability");
      url.searchParams.set("daily", "temperature_2m_max,temperature_2m_min,weather_code,precipitation_probability_max");
      url.searchParams.set("forecast_days", "5");
    } else url.searchParams.set("current", "us_aqi,pm2_5");
    if (config.key) url.searchParams.set("apikey", config.key);
    const data = (kind === "weather" ? weatherData : airData).parse(await providerJson(url));
    const sourceTimestamp = new Date(data.current.time * 1000);
    await cacheCollection().updateOne(key, { $set: { payload: data, sourceTimestamp, fetchedAt: now,
      expiresAt: new Date(now.getTime() + 3 * 3600000), updatedAt: now },
      $setOnInsert: { _id: new ObjectId(), ...key, createdAt: now, schemaVersion: 1 } }, { upsert: true });
    return { status: "live", data, fetchedAt: now.toISOString(), sourceTimestamp: sourceTimestamp.toISOString() };
  } catch {
    return { status: cached ? "stale" : "error", data: cached?.payload ?? null,
      fetchedAt: cached?.fetchedAt.toISOString() ?? null, sourceTimestamp: cached?.sourceTimestamp.toISOString() ?? null };
  }
}
