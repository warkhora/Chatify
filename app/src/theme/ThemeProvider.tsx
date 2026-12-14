import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { CUSTOM_THEME_ID, DEFAULT_THEME, MAX_STOPS, THEMES, gradientCss, padStops, prefersDarkText, type BackdropMode, type ThemeSettings } from "./themes";

interface ThemeState extends ThemeSettings {
  /** True when the backdrop is bright enough that UI text switches to dark ink. */
  inkDark: boolean;
  applyPreset: (id: string) => void;
  setStops: (stops: string[]) => void;
  setAngle: (angle: number) => void;
  setMode: (mode: BackdropMode) => void;
  setAll: (t: ThemeSettings) => void;
}

const ThemeContext = createContext<ThemeState | null>(null);
const STORAGE_KEY = "chatify.theme.v2";

function load(): ThemeSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const v = JSON.parse(raw);
      if (Array.isArray(v.stops) && v.stops.length && typeof v.angle === "number" && ["light", "dark", "pure"].includes(v.mode)) return v;
    }
    // Migrate the v1 theme choice.
    const old = JSON.parse(localStorage.getItem("chatify.theme.v1") ?? "null");
    if (old?.themeId) {
      const preset = THEMES.find((t) => t.id === old.themeId);
      if (preset) return { stops: preset.stops, angle: preset.angle, mode: "dark", presetId: preset.id };
      if (Array.isArray(old.customStops)) return { stops: old.customStops, angle: 135, mode: "dark", presetId: CUSTOM_THEME_ID };
    }
  } catch {
    /* ignore corrupt storage */
  }
  return DEFAULT_THEME;
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<ThemeSettings>(load);
  const inkDark = useMemo(() => prefersDarkText(state.stops, state.mode), [state.stops, state.mode]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }, [state]);

  // Push everything into CSS custom properties; registered properties transition smoothly.
  useEffect(() => {
    const root = document.documentElement;
    padStops(state.stops).forEach((c, i) => root.style.setProperty(`--g${i + 1}`, c));
    root.style.setProperty("--theme-angle", `${state.angle}deg`);
    root.style.setProperty("--theme-gradient", gradientCss(state.stops, state.angle));
    root.dataset.mode = state.mode;
    root.dataset.ink = inkDark ? "dark" : "light";
  }, [state, inkDark]);

  const applyPreset = useCallback((id: string) => {
    const t = THEMES.find((x) => x.id === id);
    if (t) setState((s) => ({ ...s, stops: t.stops, angle: t.angle, presetId: t.id }));
  }, []);
  const setStops = useCallback((stops: string[]) => setState((s) => ({ ...s, stops: stops.slice(0, MAX_STOPS), presetId: CUSTOM_THEME_ID })), []);
  const setAngle = useCallback((angle: number) => setState((s) => ({ ...s, angle: Math.round(((angle % 361) + 361) % 361) })), []);
  const setMode = useCallback((mode: BackdropMode) => setState((s) => ({ ...s, mode })), []);
  const setAll = useCallback((t: ThemeSettings) => setState(t), []);

  const value = useMemo(() => ({ ...state, inkDark, applyPreset, setStops, setAngle, setMode, setAll }), [state, inkDark, applyPreset, setStops, setAngle, setMode, setAll]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error("useTheme must be used inside ThemeProvider");
  return ctx;
}
