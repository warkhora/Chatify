import { useEffect, useState } from "react";

/** SVG filter used by `.liquid` surfaces: smooth multi-frequency turbulence → gentle refraction. */
export function LiquidGlassDefs() {
  return (
    <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden="true" focusable="false">
      <filter id="liquid-glass" x="-5%" y="-5%" width="110%" height="110%" colorInterpolationFilters="sRGB">
        <feTurbulence type="fractalNoise" baseFrequency="0.006 0.011" numOctaves={2} seed={11} result="noise" />
        <feGaussianBlur in="noise" stdDeviation="2.5" result="smooth" />
        <feDisplacementMap in="SourceGraphic" in2="smooth" scale="22" xChannelSelector="R" yChannelSelector="G" />
      </filter>
      {/* Composer glass: a faint ripple, applied inside backdrop-filter so it only bends what's behind the bar. */}
      <filter id="composer-glass" x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
        <feTurbulence type="fractalNoise" baseFrequency="0.012 0.03" numOctaves={1} seed={7} result="noise" />
        <feGaussianBlur in="noise" stdDeviation="1.6" result="smooth" />
        <feDisplacementMap in="SourceGraphic" in2="smooth" scale="7" xChannelSelector="R" yChannelSelector="G" />
      </filter>
    </svg>
  );
}

export function Ambient() {
  return (
    <div className="ambient" aria-hidden="true">
      <div className="blob b1" />
      <div className="blob b2" />
      <div className="blob b3" />
      <div className="blob b4" />
      <div className="veil" />
      <div className="grain" />
    </div>
  );
}

export function TitleBar({ crumb, onOpenSwitcher }: { crumb?: string; onOpenSwitcher?: () => void }) {
  const bridge = window.chatify;
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    if (!bridge) return;
    void bridge.window.isMaximized().then(setMaximized);
    return bridge.window.onMaximizedChange(setMaximized);
  }, [bridge]);

  return (
    <header className="titlebar" onDoubleClick={() => bridge?.window.toggleMaximize()}>
      <div className="brand">
        <span className="logo" />
        Chatify
      </div>
      {crumb && <span className="crumb">{crumb}</span>}
      <span className="spacer" />
      {onOpenSwitcher && (
        <button className="search-hint" onClick={onOpenSwitcher} onDoubleClick={(e) => e.stopPropagation()} title="Quick Switcher">
          Jump to… <span className="kbd">Ctrl</span>
          <span className="kbd">K</span>
        </button>
      )}
      {bridge && (
        <div className="wincontrols" onDoubleClick={(e) => e.stopPropagation()}>
          <button aria-label="Minimize" title="Minimize" onClick={() => bridge.window.minimize()}>
            <svg viewBox="0 0 10 10"><path d="M0 5h10" stroke="currentColor" strokeWidth="1" /></svg>
          </button>
          <button aria-label={maximized ? "Restore" : "Maximize"} title={maximized ? "Restore" : "Maximize"} onClick={() => bridge.window.toggleMaximize()}>
            {maximized ? (
              <svg viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1">
                <rect x="0.5" y="2.5" width="7" height="7" />
                <path d="M2.5 2.5V.5h7v7h-2" />
              </svg>
            ) : (
              <svg viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1">
                <rect x="0.5" y="0.5" width="9" height="9" />
              </svg>
            )}
          </button>
          <button className="close" aria-label="Close" title="Close" onClick={() => bridge.window.close()}>
            <svg viewBox="0 0 10 10" stroke="currentColor" strokeWidth="1"><path d="M0 0l10 10M10 0 0 10" /></svg>
          </button>
        </div>
      )}
    </header>
  );
}
