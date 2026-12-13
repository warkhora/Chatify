import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { CUSTOM_THEME_ID, THEMES, padStops, type Theme } from "./themes";

interface ThemeState {
  themeId: string;
  customStops: string[];
  active: Theme;
  setTheme: (id: string) => void;
  setCustomStops: (stops: string[]) => void;
}

const ThemeContext = createContext<ThemeState | null>(null);
const STORAGE_KEY = "chatify.theme.v1";

function load(): { themeId: string; customStops: string[] } {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const v = JSON.parse(raw);
      if (typeof v.themeId === "string" && Array.isArray(v.customStops)) return v;
    }
  } catch {
    /* ignore corrupt storage */
  }
  return { themeId: THEMES[0].id, customStops: ["#ff6ad5", "#8c6cff", "#4fd1ff"] };
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState(load);

  const active = useMemo<Theme>(() => {
    if (state.themeId === CUSTOM_THEME_ID) return { id: CUSTOM_THEME_ID, name: "Custom", stops: state.customStops };
    return THEMES.find((t) => t.id === state.themeId) ?? THEMES[0];
  }, [state]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }, [state]);

  // Push the stops into registered CSS custom properties; CSS transitions them smoothly.
  useEffect(() => {
    const root = document.documentElement;
    padStops(active.stops).forEach((c, i) => root.style.setProperty(`--g${i + 1}`, c));
  }, [active]);

  const setTheme = useCallback((themeId: string) => setState((s) => ({ ...s, themeId })), []);
  const setCustomStops = useCallback(
    (customStops: string[]) => setState({ themeId: CUSTOM_THEME_ID, customStops: customStops.slice(0, 4) }),
    [],
  );

  const value = useMemo(() => ({ ...state, active, setTheme, setCustomStops }), [state, active, setTheme, setCustomStops]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error("useTheme must be used inside ThemeProvider");
  return ctx;
}
