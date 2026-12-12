export const adapterPaths = {
  weather: ["current.temperature_2m", "current.relative_humidity_2m", "daily.temperature_2m_max"],
  air: ["current.us_aqi", "current.pm2_5"],
  market: ["quotes.usd.value", "quotes.gold_18.value", "quotes.usdt.value"],
} as const;
