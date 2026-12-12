import { requireUser } from "@/src/core/auth/session";
import { defaultWeatherLocationId, forecast, savedLocations } from "@/src/modules/weather/service";
import { WeatherBoard } from "@/src/components/ui/WeatherBoard";
import type { Locale } from "@/src/i18n/text";

export default async function WeatherPage({ params }: { params: Promise<{ locale: Locale }> }) {
  const { locale } = await params;
  const user = await requireUser(locale);
  const locations = await savedLocations(user.id);
  const defaultLocationId = await defaultWeatherLocationId(user.id, locations);
  const selected = locations.find((item) => item.id === defaultLocationId) ?? locations[0];
  const [weather, air] = await Promise.all([forecast(selected, "weather"), forecast(selected, "air")]);
  return <div className="narrow-page page-stack"><div className="page-heading" data-art="mountain">
    <h1>{locale === "fa" ? "آب‌وهوا" : "Weather"}</h1></div>
    <WeatherBoard locale={locale} initialLocations={locations} defaultLocationId={defaultLocationId}
      initial={{ location: selected, weather, air }} />
  </div>;
}
