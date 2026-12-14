export type BackdropMode = "light" | "dark" | "pure";

export interface Theme {
  id: string;
  name: string;
  /** 1–6 gradient stops. */
  stops: string[];
  angle: number;
}

export interface ThemeSettings {
  stops: string[];
  angle: number;
  mode: BackdropMode;
  /** Preset the stops came from, or "custom". */
  presetId: string;
}

export const MAX_STOPS = 6;

export const THEMES: Theme[] = [
  { id: "aurora-prism", name: "Aurora Prism", stops: ["#7c5cff", "#22d3ee", "#34d399", "#f472b6"], angle: 135 },
  { id: "midnight-ocean", name: "Midnight Ocean", stops: ["#1e3a8a", "#0ea5e9", "#6366f1", "#0f766e"], angle: 160 },
  { id: "sunset-velvet", name: "Sunset Velvet", stops: ["#f43f5e", "#fb923c", "#a855f7", "#be185d"], angle: 120 },
  { id: "cyber-emerald", name: "Cyber Emerald", stops: ["#10b981", "#84cc16", "#06b6d4", "#065f46"], angle: 145 },
  { id: "solar-flare", name: "Solar Flare", stops: ["#f59e0b", "#ef4444", "#facc15", "#ea580c"], angle: 110 },
  { id: "obsidian-glass", name: "Obsidian Glass", stops: ["#64748b", "#94a3b8", "#334155", "#a5b4fc"], angle: 135 },
];

export const CUSTOM_THEME_ID = "custom";

export const MODES: { id: BackdropMode; name: string; desc: string }[] = [
  { id: "light", name: "Light Tint", desc: "Your gradient at 50% over clean white." },
  { id: "dark", name: "Dark Tint", desc: "Your gradient at 50% over deep black." },
  { id: "pure", name: "Pure Color", desc: "Your gradient at full strength, no base bleed." },
];

export const DEFAULT_THEME: ThemeSettings = { stops: THEMES[0].stops, angle: THEMES[0].angle, mode: "dark", presetId: THEMES[0].id };

/** Pads to 4 stops for the ambient mesh (which always uses four blobs). */
export function padStops(stops: string[]) {
  const s = stops.filter(Boolean).slice(0, MAX_STOPS);
  if (!s.length) s.push("#7c5cff");
  const out = s.slice(0, 4);
  while (out.length < 4) out.push(s[out.length % s.length]);
  return out;
}

export function gradientCss(stops: string[], angle = 135) {
  const s = stops.filter(Boolean);
  if (s.length === 0) return "#7c5cff";
  if (s.length === 1) return `linear-gradient(${angle}deg, ${s[0]}, ${s[0]})`;
  return `linear-gradient(${angle}deg, ${s.join(", ")})`;
}

/* ---------------- Color math for readable text ---------------- */

export function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h.padEnd(6, "0");
  const n = parseInt(full.slice(0, 6), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function channel(c: number) {
  const v = c / 255;
  return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}

export function luminance(hex: string) {
  const [r, g, b] = hexToRgb(hex);
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** Effective backdrop luminance for a mode, used to choose light or dark text. */
export function backdropLuminance(stops: string[], mode: BackdropMode) {
  const avg = stops.reduce((n, s) => n + luminance(s), 0) / Math.max(1, stops.length);
  if (mode === "light") return 0.5 * 1 + 0.5 * avg;
  if (mode === "dark") return 0.5 * avg;
  return avg;
}

/** WCAG contrast ratio between two relative luminances. */
const contrast = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

/**
 * Pure mode shows the gradient at full strength, so text must stay readable over every
 * stop, not just the average: pick the ink whose worst-case contrast is higher.
 */
export function prefersDarkText(stops: string[], mode: BackdropMode) {
  if (mode === "light") return true;
  if (mode === "dark") return false;
  const lums = stops.length ? stops.map(luminance) : [0];
  const worstWhite = Math.min(...lums.map((l) => contrast(1, l)));
  const worstBlack = Math.min(...lums.map((l) => contrast(0, l)));
  return worstBlack > worstWhite;
}
