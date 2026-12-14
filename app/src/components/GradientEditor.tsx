import { motion } from "motion/react";
import { useCallback, useRef, type PointerEvent as RPointerEvent } from "react";
import { SWATCHES } from "../lib/style";
import { PlusIcon, XIcon } from "./Icons";

/** Circular 0–360° dial. Drag anywhere on it; arrow keys nudge by 1° (Shift: 15°). */
/** Colors offered for a newly added stop: vivid, never near-white or near-black. */
const VIVID = ["#7c5cff", "#22d3ee", "#f472b6", "#34d399", "#fb923c", "#facc15", "#a855f7", "#38bdf8"];

export function AngleDial({ value, onChange, size = 76, gradient }: { value: number; onChange: (deg: number) => void; size?: number; gradient?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const fromEvent = useCallback(
    (e: { clientX: number; clientY: number }) => {
      const r = ref.current!.getBoundingClientRect();
      const dx = e.clientX - (r.left + r.width / 2);
      const dy = e.clientY - (r.top + r.height / 2);
      // CSS gradient angles: 0deg points up, increasing clockwise.
      const deg = (Math.atan2(dx, -dy) * 180) / Math.PI;
      onChange(Math.round((deg + 360) % 360));
    },
    [onChange],
  );
  const onDown = (e: RPointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    fromEvent(e);
  };
  return (
    <div
      ref={ref}
      className="angle-dial"
      style={{ width: size, height: size, background: gradient }}
      role="slider"
      tabIndex={0}
      aria-label="Gradient angle"
      aria-valuemin={0}
      aria-valuemax={360}
      aria-valuenow={value}
      onPointerDown={onDown}
      onPointerMove={(e) => e.buttons === 1 && fromEvent(e)}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 15 : 1;
        if (e.key === "ArrowRight" || e.key === "ArrowUp") onChange((value + step) % 361);
        if (e.key === "ArrowLeft" || e.key === "ArrowDown") onChange((value - step + 361) % 361);
      }}
    >
      <div className="dial-inner">
        <motion.div className="needle" animate={{ rotate: value }} transition={{ type: "spring", stiffness: 600, damping: 40 }}>
          <span />
        </motion.div>
        <div className="deg">{value}°</div>
      </div>
    </div>
  );
}

export function GradientEditor({
  colors,
  angle,
  onColors,
  onAngle,
  min = 1,
  max = 4,
  showAngle = true,
  compact = false,
}: {
  colors: string[];
  angle: number;
  onColors: (c: string[]) => void;
  onAngle: (a: number) => void;
  min?: number;
  max?: number;
  showAngle?: boolean;
  compact?: boolean;
}) {
  const gradient = colors.length > 1 ? `linear-gradient(${angle}deg, ${colors.join(", ")})` : colors[0];
  return (
    <div className={`gradient-editor ${compact ? "compact" : ""}`}>
      <div className="ge-stops">
        {colors.map((c, i) => (
          <div className="stop" key={i}>
            <input type="color" value={c} aria-label={`Color ${i + 1}`} onChange={(e) => onColors(colors.map((x, j) => (j === i ? e.target.value : x)))} />
            <code>{c.toUpperCase()}</code>
            {colors.length > min && (
              <button className="icon-btn" aria-label={`Remove color ${i + 1}`} onClick={() => onColors(colors.filter((_, j) => j !== i))}>
                <XIcon />
              </button>
            )}
          </div>
        ))}
        {colors.length < max && (
          <button className="ghost-btn add-stop" onClick={() => onColors([...colors, VIVID.find((c) => !colors.map((x) => x.toLowerCase()).includes(c)) ?? VIVID[colors.length % VIVID.length]])}>
            <PlusIcon width={14} height={14} /> Add color
          </button>
        )}
      </div>
      <div className="swatches">
        {SWATCHES.map((s) => (
          <button
            key={s}
            className="sw"
            style={{ background: s }}
            title={s}
            aria-label={`Use ${s}`}
            onClick={() => {
              // Clicking a swatch replaces the last color (or the only one).
              const next = [...colors];
              next[next.length - 1] = s;
              onColors(next);
            }}
          />
        ))}
      </div>
      {showAngle && colors.length > 1 && (
        <div className="ge-angle">
          <AngleDial value={angle} onChange={onAngle} gradient={gradient} size={compact ? 60 : 76} />
          <div className="ge-slider">
            <label>
              Angle <b>{angle}°</b>
            </label>
            <input type="range" min={0} max={360} value={angle} onChange={(e) => onAngle(Number(e.target.value))} aria-label="Gradient angle slider" />
            <div className="ticks">
              {[0, 90, 180, 270, 360].map((t) => (
                <button key={t} onClick={() => onAngle(t)}>
                  {t}°
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
