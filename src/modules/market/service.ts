import { Decimal128, ObjectId } from "mongodb";
import { z } from "zod";
import { getDb } from "@/src/core/db/client";
import { withMutationReceipt } from "@/src/core/db/mutation";
import { parseDecimal } from "@/src/core/finance/decimal";
import { notificationCollection } from "@/src/modules/notifications/service";
import { emitAutomationEvent } from "@/src/modules/automations/service";

export const marketAssets = {
  usd: { fa: "دلار آزاد", en: "Free-market USD", unit: "IRT / USD", market: "free-market" },
  gold_18: { fa: "طلای ۱۸ عیار", en: "18K gold", unit: "IRT / gram", market: "gold-18k" },
  usdt: { fa: "تتر", en: "Tether", unit: "IRT / USDT", market: "crypto" },
  coin_emami: { fa: "سکه امامی", en: "Emami coin", unit: "IRT / coin", market: "coin" },
} as const;
export const assetSchema = z.enum(["usd", "gold_18", "usdt", "coin_emami"]);
export type MarketAsset = z.infer<typeof assetSchema>;
const providerResponse = z.object({ rates: z.array(z.object({ assetId: assetSchema,
  price: z.number().safe().positive().max(1e15), updatedAt: z.iso.datetime() })),
  meta: z.object({ currency: z.literal("toman"), source: z.enum(["live", "stale"]) }) });
export const watchlistSchema = z.object({ symbols: z.array(assetSchema).min(1).max(4), operationId: z.uuid() });
export const alertSchema = z.object({ symbol: assetSchema, direction: z.enum(["above", "below"]),
  threshold: z.string().trim().min(1).max(40).refine((value) => {
    try { return parseDecimal(value).greaterThan(0) && parseDecimal(value).decimalPlaces() === 0; }
    catch { return false; }
  }), operationId: z.uuid() });
export const alertActionSchema = z.object({ active: z.boolean(), expectedVersion: z.int().positive(), operationId: z.uuid() });
type Quote = { _id: ObjectId; provider: string; symbol: MarketAsset; unit: string; value: Decimal128;
  sourceTimestamp: Date; fetchedAt: Date; expiresAt: Date; providerStatus: "live" | "stale";
  createdAt: Date; updatedAt: Date; schemaVersion: number };
type History = { _id: ObjectId; provider: string; symbol: MarketAsset; unit: string; value: Decimal128;
  sourceTimestamp: Date; fetchedAt: Date };
type Watchlist = { ownerId: string; symbols: MarketAsset[]; updatedAt: Date; version: number };
type Alert = { _id: ObjectId; ownerId: string; symbol: MarketAsset; direction: "above" | "below";
  threshold: Decimal128; currency: "IRT"; active: boolean; lastSide: "above" | "below" | null;
  lastTriggeredAt: Date | null; createdAt: Date; updatedAt: Date; version: number; schemaVersion: number };
const quotes = () => getDb().collection<Quote>("quoteCache");
const history = () => getDb().collection<History>("quoteHistory");
const watchlists = () => getDb().collection<Watchlist>("marketWatchlists");
const alerts = () => getDb().collection<Alert>("priceAlerts");
export const quoteDto = (item: Quote) => ({ symbol: item.symbol, value: item.value.toString(),
  unit: item.unit, market: marketAssets[item.symbol].market, provider: item.provider,
  providerStatus: item.providerStatus, sourceTimestamp: item.sourceTimestamp.toISOString(),
  fetchedAt: item.fetchedAt.toISOString() });
export const alertDto = (item: Alert) => ({ id: item._id.toHexString(), symbol: item.symbol,
  direction: item.direction, threshold: item.threshold.toString(), currency: item.currency,
  active: item.active, lastTriggeredAt: item.lastTriggeredAt?.toISOString() ?? null, version: item.version });

export interface MarketProvider { id: "nerkhara" | "arzhaam";
  latest(symbols: MarketAsset[]): Promise<z.output<typeof providerResponse>> }
const nerkharaIds: Record<MarketAsset, string> = {
  usd: "usd", gold_18: "gold-18k", usdt: "usdt", coin_emami: "coin-emami",
};
const nerkharaItem = z.object({ id: z.string(), unit: z.string(),
  price: z.number().finite().positive().max(1e15), updated_utc: z.string(), stale: z.boolean() });
const nerkharaResponse = z.object({ api: z.literal("nerkhara/v1"),
  items: z.array(z.unknown()).max(500) });
export class NerkhAraProvider implements MarketProvider {
  readonly id = "nerkhara";
  async latest(symbols: MarketAsset[]) {
    const response = await fetch("https://nerkhara.com/api/v1/latest.json", {
      cache: "no-store", signal: AbortSignal.timeout(6000), redirect: "error",
    });
    if (!response.ok) throw new Error(response.status === 429 ? "MARKET_RATE_LIMITED" : "MARKET_PROVIDER_ERROR");
    if (Number(response.headers.get("content-length")) > 128000) throw new Error("MARKET_RESPONSE_TOO_LARGE");
    const body = await response.text();
    if (body.length > 128000) throw new Error("MARKET_RESPONSE_TOO_LARGE");
    const payload = nerkharaResponse.parse(JSON.parse(body));
    const items = payload.items.flatMap((raw) => {
      const parsed = nerkharaItem.safeParse(raw);
      return parsed.success ? [parsed.data] : [];
    });
    const now = Date.now();
    const rates = symbols.flatMap((assetId) => {
      const item = items.find((row) => row.id === nerkharaIds[assetId]);
      if (!item || item.unit !== "IRT") return [];
      const timestamp = Date.parse(/(?:Z|[+-]\d\d:\d\d)$/.test(item.updated_utc)
        ? item.updated_utc : `${item.updated_utc}Z`);
      if (!Number.isFinite(timestamp)) return [];
      return [{ assetId, price: item.price, updatedAt: new Date(timestamp).toISOString(), stale: item.stale }];
    });
    return { rates, meta: { currency: "toman" as const,
      source: rates.length === symbols.length && rates.every((row) => !row.stale &&
        now - Date.parse(row.updatedAt) <= 15 * 60000 && Date.parse(row.updatedAt) <= now + 60000)
        ? "live" as const : "stale" as const } };
  }
}
export class ArzhaamProvider implements MarketProvider {
  readonly id = "arzhaam";
  constructor(private readonly key: string) {}
  async latest(symbols: MarketAsset[]) {
    const url = new URL("https://arzhaam.ir/api/rates/latest");
    url.searchParams.set("assets", symbols.join(","));
    for (let attempt = 0; attempt < 2; attempt++) {
      const response = await fetch(url, { headers: { "X-App-Key": this.key }, cache: "no-store",
        signal: AbortSignal.timeout(6000), redirect: "error" });
      if (response.status === 503 && attempt === 0) continue;
      if (!response.ok) throw new Error(response.status === 429 ? "MARKET_RATE_LIMITED" : "MARKET_PROVIDER_ERROR");
      const length = Number(response.headers.get("content-length"));
      if (length > 128000) throw new Error("MARKET_RESPONSE_TOO_LARGE");
      const body = await response.text();
      if (body.length > 128000) throw new Error("MARKET_RESPONSE_TOO_LARGE");
      return providerResponse.parse(JSON.parse(body));
    }
    throw new Error("MARKET_PROVIDER_ERROR");
  }
}
export function marketProvider(): MarketProvider {
  const key = process.env.ARZHAAM_APP_KEY;
  return key ? new ArzhaamProvider(key) : new NerkhAraProvider();
}
export async function getWatchlist(ownerId: string) {
  return await watchlists().findOne({ ownerId }) ?? { ownerId, symbols: ["usd", "gold_18", "usdt"] as MarketAsset[],
    updatedAt: new Date(), version: 1 };
}
export async function setWatchlist(ownerId: string, raw: unknown) {
  const input = watchlistSchema.parse(raw);
  return withMutationReceipt(ownerId, input.operationId, "market.watchlist", async (session) => {
    const symbols = [...new Set(input.symbols)];
    await watchlists().updateOne({ ownerId }, { $set: { symbols, updatedAt: new Date() },
      $setOnInsert: { ownerId }, $inc: { version: 1 } }, { upsert: true, session });
    return { symbols };
  });
}
export async function createAlert(ownerId: string, raw: unknown) {
  const input = alertSchema.parse(raw);
  return withMutationReceipt(ownerId, input.operationId, "market.alert.create", async (session) => {
    const now = new Date();
    const item: Alert = { _id: new ObjectId(), ownerId, symbol: input.symbol, direction: input.direction,
      threshold: Decimal128.fromString(parseDecimal(input.threshold).toString()), currency: "IRT", active: true,
      lastSide: null, lastTriggeredAt: null, createdAt: now, updatedAt: now, version: 1, schemaVersion: 1 };
    await alerts().insertOne(item, { session });
    return alertDto(item);
  });
}
export async function changeAlert(ownerId: string, id: string, raw: unknown) {
  const input = alertActionSchema.parse(raw);
  if (!ObjectId.isValid(id)) throw new Error("ALERT_NOT_FOUND");
  return withMutationReceipt(ownerId, input.operationId, "market.alert.change", async (session) => {
    const item = await alerts().findOneAndUpdate({ _id: new ObjectId(id), ownerId, version: input.expectedVersion },
      { $set: { active: input.active, updatedAt: new Date() }, $inc: { version: 1 } },
      { session, returnDocument: "after" });
    if (!item) throw new Error("ALERT_NOT_FOUND_OR_CONFLICT");
    return alertDto(item);
  });
}
async function evaluateAlerts(ownerId: string, quote: Quote) {
  if (quote.providerStatus !== "live" || Date.now() - quote.sourceTimestamp.getTime() > 15 * 60000) return;
  const items = await alerts().find({ ownerId, symbol: quote.symbol, active: true }).toArray();
  for (const alert of items) {
    const side = parseDecimal(quote.value.toString()).greaterThanOrEqualTo(alert.threshold.toString()) ? "above" : "below";
    const crossed = alert.lastSide !== null && alert.lastSide !== side && side === alert.direction;
    const cooled = !alert.lastTriggeredAt || Date.now() - alert.lastTriggeredAt.getTime() > 60 * 60000;
    const now = new Date();
    if (crossed && cooled) {
      const eventId = `market:${alert._id.toHexString()}:${quote.sourceTimestamp.getTime()}`;
      await notificationCollection().updateOne({ ownerId, eventId }, { $setOnInsert: { _id: new ObjectId(),
        ownerId, eventId, kind: "market.alert", title: marketAssets[quote.symbol].en,
        message: `${quote.value.toString()} ${quote.unit}`, readAt: null, createdAt: now, updatedAt: now,
        version: 1, schemaVersion: 1 } }, { upsert: true });
      await emitAutomationEvent(ownerId, "market.alert", `priceAlert:${alert._id.toHexString()}`,
        Math.max(1, quote.sourceTimestamp.getTime()), null, { amount: quote.value.toString() });
    }
    await alerts().updateOne({ _id: alert._id, ownerId, version: alert.version },
      { $set: { lastSide: side, ...(crossed && cooled ? { lastTriggeredAt: now } : {}), updatedAt: now },
        $inc: { version: 1 } });
  }
}
export async function marketOverview(ownerId: string) {
  const watchlist = await getWatchlist(ownerId);
  const symbols = watchlist.symbols;
  const provider = marketProvider();
  const old = await quotes().find({ provider: provider.id, symbol: { $in: symbols } }).toArray();
  const fresh = old.length === symbols.length && old.every((item) => Date.now() - item.fetchedAt.getTime() < 5 * 60000);
  let state: "live" | "cached" | "stale" | "error" = old.length &&
    old.every((item) => item.providerStatus === "live" &&
      Date.now() - item.sourceTimestamp.getTime() <= 15 * 60000) ? "cached" : "stale";
  let result = old;
  if (!fresh) {
    try {
      const response = await provider.latest(symbols);
      const now = new Date();
      for (const row of response.rates) {
        if (!symbols.includes(row.assetId)) continue;
        const sourceTimestamp = new Date(row.updatedAt);
        const unit = marketAssets[row.assetId].unit;
        const key = { provider: provider.id, symbol: row.assetId, unit };
        await quotes().updateOne(key, { $set: { value: Decimal128.fromString(String(row.price)),
          sourceTimestamp, fetchedAt: now, providerStatus: response.meta.source,
          expiresAt: new Date(now.getTime() + 24 * 3600000), updatedAt: now },
          $setOnInsert: { _id: new ObjectId(), ...key, createdAt: now, schemaVersion: 1 } }, { upsert: true });
        if (response.meta.source === "live") await history().updateOne({ provider: provider.id,
          symbol: row.assetId, sourceTimestamp }, { $setOnInsert: { _id: new ObjectId(), ...key,
          value: Decimal128.fromString(String(row.price)), sourceTimestamp, fetchedAt: now } }, { upsert: true });
      }
      result = await quotes().find({ provider: provider.id, symbol: { $in: symbols } }).toArray();
      state = result.length === symbols.length && response.meta.source === "live" ? "live" : "stale";
    } catch { state = old.length ? "stale" : "error"; }
  }
  const recent = result.filter((item) => item.providerStatus === "live" &&
    Date.now() - item.sourceTimestamp.getTime() <= 15 * 60000);
  for (const quote of recent) await evaluateAlerts(ownerId, quote);
  const allAlerts = await alerts().find({ ownerId }).sort({ createdAt: -1 }).limit(50).toArray();
  const historyRows = await history().find({ provider: provider.id, symbol: { $in: symbols } })
    .sort({ sourceTimestamp: -1 }).limit(100).toArray();
  return { state, provider: provider.id, watchlist: symbols,
    quotes: result.map(quoteDto), alerts: allAlerts.map(alertDto),
    history: historyRows.map((item) => ({ symbol: item.symbol, value: item.value.toString(),
      unit: item.unit, sourceTimestamp: item.sourceTimestamp.toISOString() })) };
}
