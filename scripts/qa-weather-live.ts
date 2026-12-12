import "./env";

type Current = { time?: string; temperature_2m?: number; us_aqi?: number; pm2_5?: number };

async function check(kind: "weather" | "air") {
  const endpoint = kind === "weather"
    ? "https://api.open-meteo.com/v1/forecast"
    : "https://air-quality-api.open-meteo.com/v1/air-quality";
  const url = new URL(endpoint);
  url.searchParams.set("latitude", "35.6892");
  url.searchParams.set("longitude", "51.3890");
  url.searchParams.set("timezone", "Asia/Tehran");
  url.searchParams.set("current", kind === "weather" ? "temperature_2m" : "us_aqi,pm2_5");
  const response = await fetch(url, { signal: AbortSignal.timeout(10000), cache: "no-store" });
  if (!response.ok) throw new Error(`${kind.toUpperCase()}_HTTP_${response.status}`);
  const data = await response.json() as { timezone?: string; current?: Current };
  if (data.timezone !== "Asia/Tehran" || !data.current?.time) throw new Error(`${kind.toUpperCase()}_INVALID_PAYLOAD`);
  if (kind === "weather" && !Number.isFinite(data.current.temperature_2m)) throw new Error("WEATHER_TEMPERATURE_MISSING");
  if (kind === "air" && !Number.isFinite(data.current.us_aqi)) throw new Error("AIR_AQI_MISSING");
  console.log(`${kind}: live Open-Meteo response at ${data.current.time}, Tehran timezone, expected fields present`);
}

async function main() {
  if (process.env.OPEN_METEO_USAGE !== "noncommercial") throw new Error("NONCOMMERCIAL_USAGE_NOT_CONFIRMED");
  await check("weather");
  await check("air");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "WEATHER_QA_FAILED");
  process.exitCode = 1;
});
