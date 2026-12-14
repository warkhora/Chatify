import { motion } from "motion/react";
import { useTheme } from "../theme/ThemeProvider";
import { CUSTOM_THEME_ID, MAX_STOPS, MODES, THEMES, gradientCss, prefersDarkText, type BackdropMode } from "../theme/themes";
import { GradientEditor } from "./GradientEditor";

/** Miniature of the app chrome rendered with a given backdrop mode. */
export function ModePreview({ stops, angle, mode, active, onClick }: { stops: string[]; angle: number; mode: BackdropMode; active?: boolean; onClick?: () => void }) {
  const g = gradientCss(stops, angle);
  const base = mode === "light" ? "#ffffff" : mode === "dark" ? "#000000" : "transparent";
  const opacity = mode === "pure" ? 1 : 0.5;
  const darkInk = prefersDarkText(stops, mode);
  return (
    <button className={`mode-preview ${active ? "active" : ""} ${darkInk ? "ink-dark" : "ink-light"}`} onClick={onClick}>
      <div className="mp-canvas" style={{ background: base }}>
        <div className="mp-grad" style={{ background: g, opacity }} />
        <div className="mp-ui">
          <div className="mp-side" />
          <div className="mp-main">
            <div className="mp-line w60" />
            <div className="mp-bubble" />
            <div className="mp-bubble mine" style={{ background: g }} />
            <div className="mp-line w40" />
          </div>
        </div>
      </div>
      {active && <motion.span layoutId="mode-ring" className="ring" transition={{ type: "spring", stiffness: 500, damping: 36 }} />}
    </button>
  );
}

export function ThemeCreator() {
  const t = useTheme();
  return (
    <div className="theme-creator">
      <div className="tc-label">Backdrop mode</div>
      <div className="mode-grid">
        {MODES.map((m) => (
          <div key={m.id} className="mode-col">
            <ModePreview stops={t.stops} angle={t.angle} mode={m.id} active={t.mode === m.id} onClick={() => t.setMode(m.id)} />
            <div className="mode-name">{m.name}</div>
            <div className="mode-desc">{m.desc}</div>
          </div>
        ))}
      </div>

      <div className="tc-label">Presets</div>
      <div className="theme-grid">
        {THEMES.map((p) => (
          <motion.button key={p.id} className="theme-card" onClick={() => t.applyPreset(p.id)} whileTap={{ scale: 0.97 }}>
            <div className="prev" style={{ background: gradientCss(p.stops, p.angle) }} />
            <div className="nm">{p.name}</div>
            {t.presetId === p.id && <motion.span layoutId="theme-ring" className="ring" transition={{ type: "spring", stiffness: 500, damping: 36 }} />}
          </motion.button>
        ))}
      </div>

      <div className="tc-label">
        Custom gradient {t.presetId === CUSTOM_THEME_ID && <span className="info-text inline">Active</span>}
      </div>
      <div className="tc-live" style={{ background: gradientCss(t.stops, t.angle) }}>
        <span>{t.stops.length === 1 ? "Solid color" : `${t.stops.length} colors · ${t.angle}°`}</span>
      </div>
      <GradientEditor colors={t.stops} angle={t.angle} onColors={t.setStops} onAngle={t.setAngle} min={1} max={MAX_STOPS} />
    </div>
  );
}
