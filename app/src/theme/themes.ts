export interface Theme {
  id: string;
  name: string;
  /** 2–4 gradient stops; padded to 4 when applied. */
  stops: string[];
}

export const THEMES: Theme[] = [
  { id: "aurora-prism", name: "Aurora Prism", stops: ["#7c5cff", "#22d3ee", "#34d399", "#f472b6"] },
  { id: "midnight-ocean", name: "Midnight Ocean", stops: ["#1e3a8a", "#0ea5e9", "#6366f1", "#0f766e"] },
  { id: "sunset-velvet", name: "Sunset Velvet", stops: ["#f43f5e", "#fb923c", "#a855f7", "#be185d"] },
  { id: "cyber-emerald", name: "Cyber Emerald", stops: ["#10b981", "#84cc16", "#06b6d4", "#065f46"] },
  { id: "solar-flare", name: "Solar Flare", stops: ["#f59e0b", "#ef4444", "#facc15", "#ea580c"] },
  { id: "obsidian-glass", name: "Obsidian Glass", stops: ["#64748b", "#94a3b8", "#334155", "#a5b4fc"] },
];

export const CUSTOM_THEME_ID = "custom";

export function padStops(stops: string[]) {
  const s = stops.filter(Boolean).slice(0, 4);
  while (s.length < 4) s.push(s[s.length % Math.max(1, s.length)] ?? "#7c5cff");
  return s;
}

export function gradientCss(stops: string[], angle = 135) {
  return `linear-gradient(${angle}deg, ${stops.join(", ")})`;
}
