export const visualArt = {
  mountain: "/visuals/dashboard-mountain.webp",
  tasks: "/visuals/tasks-desk.webp",
  calendar: "/visuals/calendar-planner.webp",
  goals: "/visuals/goals-target.webp",
  journey: "/visuals/next-road.webp",
  finance: "/visuals/finance-market.webp",
  library: "/visuals/library-books.webp",
} as const;

export type VisualArt = keyof typeof visualArt;

const routeArt: Record<string, VisualArt> = {
  today: "tasks",
  tasks: "tasks",
  "quick-add": "tasks",
  calendar: "calendar",
  habits: "calendar",
  notifications: "calendar",
  automations: "calendar",
  goals: "goals",
  projects: "goals",
  focus: "goals",
  market: "finance",
  finance: "finance",
  assets: "finance",
  obligations: "finance",
  shopping: "finance",
  notes: "library",
  library: "library",
  bookmarks: "library",
  collections: "library",
  files: "library",
  audio: "library",
  weather: "mountain",
  modes: "mountain",
  search: "mountain",
  more: "mountain",
  settings: "mountain",
};

export function visualForRoute(route: string | null): VisualArt {
  return routeArt[route?.split("/")[0] ?? ""] ?? "mountain";
}
