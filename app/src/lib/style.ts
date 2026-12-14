import type { CSSProperties } from "react";
import "@fontsource/inter/latin-400.css";
import "@fontsource/inter/latin-700.css";
import "@fontsource/space-grotesk/latin-400.css";
import "@fontsource/space-grotesk/latin-700.css";
import "@fontsource/playfair-display/latin-400.css";
import "@fontsource/playfair-display/latin-700.css";
import "@fontsource/jetbrains-mono/latin-400.css";
import "@fontsource/jetbrains-mono/latin-700.css";
import "@fontsource/pacifico/latin-400.css";
import "@fontsource/bebas-neue/latin-400.css";
import "@fontsource/caveat/latin-400.css";
import "@fontsource/caveat/latin-700.css";
import "@fontsource/orbitron/latin-400.css";
import "@fontsource/orbitron/latin-700.css";
import "@fontsource/righteous/latin-400.css";
import "@fontsource/dm-serif-display/latin-400.css";
import type { BannerSpec, GradientSpec, NameStyle, NameTag } from "./types";

/** Fonts are bundled with the app (no network), so names render the same everywhere. */
export const NAME_FONTS: { id: string; label: string; family: string; weight: number; scale?: number }[] = [
  { id: "system", label: "Chatify", family: "var(--font)", weight: 650 },
  { id: "inter", label: "Inter", family: "'Inter', sans-serif", weight: 700 },
  { id: "space-grotesk", label: "Space Grotesk", family: "'Space Grotesk', sans-serif", weight: 700 },
  { id: "playfair", label: "Playfair", family: "'Playfair Display', serif", weight: 700 },
  { id: "dm-serif", label: "DM Serif", family: "'DM Serif Display', serif", weight: 400 },
  { id: "jetbrains", label: "JetBrains Mono", family: "'JetBrains Mono', monospace", weight: 700, scale: 0.94 },
  { id: "orbitron", label: "Orbitron", family: "'Orbitron', sans-serif", weight: 700, scale: 0.9 },
  { id: "righteous", label: "Righteous", family: "'Righteous', sans-serif", weight: 400 },
  { id: "bebas", label: "Bebas Neue", family: "'Bebas Neue', sans-serif", weight: 400, scale: 1.18 },
  { id: "pacifico", label: "Pacifico", family: "'Pacifico', cursive", weight: 400, scale: 0.96 },
  { id: "caveat", label: "Caveat", family: "'Caveat', cursive", weight: 700, scale: 1.25 },
];

export const fontFor = (id: string | undefined) => NAME_FONTS.find((f) => f.id === id) ?? NAME_FONTS[0];

export function gradientOf(g: GradientSpec) {
  const c = g.colors.filter(Boolean);
  if (c.length <= 1) return c[0] ?? "#ffffff";
  return `linear-gradient(${g.angle}deg, ${c.join(", ")})`;
}

/** Inline styles for a styled display name (font + solid color or 1–4 stop gradient text). */
export function nameStyleCss(s: NameStyle | undefined, size?: number): CSSProperties {
  if (!s) return {};
  const f = fontFor(s.font);
  const base: CSSProperties = { fontFamily: f.family, fontWeight: f.weight, ...(size ? { fontSize: size * (f.scale ?? 1) } : f.scale ? { fontSize: `${f.scale}em` } : {}) };
  const colors = s.colors.filter(Boolean);
  if (colors.length <= 1) {
    // A plain white name follows the theme's text color (so it stays readable on light themes).
    const c = colors[0];
    return !c || c.toLowerCase() === "#f4f5fb" || c.toLowerCase() === "#ffffff" ? base : { ...base, color: c };
  }
  return {
    ...base,
    backgroundImage: gradientOf(s),
    WebkitBackgroundClip: "text",
    backgroundClip: "text",
    color: "transparent",
    WebkitTextFillColor: "transparent",
  };
}

export const bannerCss = (b: BannerSpec | GradientSpec): CSSProperties => ({ background: gradientOf({ colors: b.colors.length ? b.colors : ["#7c5cff", "#22d3ee"], angle: b.angle }) });

export function tagCss(t: NameTag): CSSProperties {
  const colors = t.colors.filter(Boolean);
  return { background: colors.length > 1 ? `linear-gradient(135deg, ${colors.join(", ")})` : colors[0] ?? "#7c5cff" };
}

/* ---------------- Curated default avatars ---------------- */

export const AVATAR_PRESETS: { id: string; colors: [string, string]; glyph: string }[] = [
  { id: "aurora", colors: ["#7c5cff", "#22d3ee"], glyph: "✦" },
  { id: "sunset", colors: ["#f43f5e", "#fb923c"], glyph: "☀" },
  { id: "mint", colors: ["#34d399", "#06b6d4"], glyph: "❋" },
  { id: "ember", colors: ["#f59e0b", "#ef4444"], glyph: "▲" },
  { id: "grape", colors: ["#6366f1", "#a855f7"], glyph: "◆" },
  { id: "lime", colors: ["#14b8a6", "#84cc16"], glyph: "●" },
  { id: "orchid", colors: ["#e879f9", "#6366f1"], glyph: "✿" },
  { id: "sky", colors: ["#38bdf8", "#818cf8"], glyph: "☁" },
  { id: "fox", colors: ["#fb923c", "#f472b6"], glyph: "🦊" },
  { id: "cat", colors: ["#a78bfa", "#22d3ee"], glyph: "🐱" },
  { id: "panda", colors: ["#94a3b8", "#1e293b"], glyph: "🐼" },
  { id: "octo", colors: ["#f472b6", "#7c3aed"], glyph: "🐙" },
  { id: "rocket", colors: ["#0ea5e9", "#1e3a8a"], glyph: "🚀" },
  { id: "planet", colors: ["#f59e0b", "#7c3aed"], glyph: "🪐" },
  { id: "leaf", colors: ["#22c55e", "#065f46"], glyph: "🌿" },
  { id: "bolt", colors: ["#facc15", "#f97316"], glyph: "⚡" },
];

export const presetFor = (id: string | null | undefined) => AVATAR_PRESETS.find((p) => p.id === id) ?? null;

/** Fallback colors for users without a preset or picture. */
const PALETTE: [string, string][] = AVATAR_PRESETS.slice(0, 8).map((p) => p.colors);
export function hashColors(seed: string): [string, string] {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) | 0;
  return PALETTE[Math.abs(h) % PALETTE.length];
}

export function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  const first = [...parts[0]][0] ?? "?";
  const last = parts.length > 1 ? [...parts[parts.length - 1]][0] ?? "" : "";
  return (first + last).toUpperCase();
}

/** Curated swatches for name, banner, and tag color pickers. */
export const SWATCHES = [
  "#ffffff", "#f4f5fb", "#ff6b81", "#f43f5e", "#fb923c", "#f59e0b", "#facc15", "#84cc16", "#34d399", "#10b981",
  "#22d3ee", "#0ea5e9", "#38bdf8", "#6366f1", "#7c5cff", "#a855f7", "#e879f9", "#f472b6", "#94a3b8", "#0b0b12",
];
