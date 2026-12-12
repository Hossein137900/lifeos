export const widgetIds = ["today", "next", "weather", "market", "budget", "habits", "reading"] as const;
export type WidgetId = (typeof widgetIds)[number];
export type WidgetSize = "small" | "wide";
export type Widget = { id: WidgetId; size: WidgetSize };
