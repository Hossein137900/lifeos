import { NerkhAraProvider, type MarketAsset } from "../src/modules/market/service";

const assets: MarketAsset[] = ["usd", "usdt", "gold_18", "coin_emami"];

async function main() {
  const provider = new NerkhAraProvider();
  const result = await provider.latest(assets);
  if (result.rates.length !== assets.length || result.meta.currency !== "toman")
    throw new Error("MARKET_LIVE_SMOKE_INCOMPLETE");
  for (const assetId of assets) {
    const row = result.rates.find((item) => item.assetId === assetId);
    if (!row || !Number.isFinite(Date.parse(row.updatedAt)) || row.price <= 0)
      throw new Error(`MARKET_LIVE_SMOKE_INVALID_${assetId}`);
    console.log(`${assetId}: sourceTime=${row.updatedAt}`);
  }
  console.log(`NerkhAra read-only smoke: ${result.meta.source}; ${assets.length} mapped assets; units validated as toman`);
  if (result.meta.source !== "live") process.exitCode = 1;
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "MARKET_LIVE_SMOKE_FAILED");
  process.exitCode = 1;
});
