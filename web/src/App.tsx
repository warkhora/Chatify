import { AnimatePresence, LayoutGroup, motion, useInView, useScroll, useSpring, useTransform } from "motion/react";
import { useEffect, useMemo, useRef, useState, type FormEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { DownloadButton, InstallNotes, InstallerList, PlatformMenu, REPO, RELEASES_URL, useDetectedPlatform, useLatestRelease, type PlatformId, type Release } from "./downloads";
import { FeatureTabs } from "./showcase";

const EASE = [0.22, 1, 0.36, 1] as const;

/* ------------------------------------------------------------------ */
/* Themes                                                              */
/* ------------------------------------------------------------------ */
const THEMES = [
  { id: "aurora-prism", name: "Aurora Prism", stops: ["#7c5cff", "#22d3ee", "#34d399", "#f472b6"] },
  { id: "midnight-ocean", name: "Midnight Ocean", stops: ["#1e3a8a", "#0ea5e9", "#6366f1", "#0f766e"] },
  { id: "sunset-velvet", name: "Sunset Velvet", stops: ["#f43f5e", "#fb923c", "#a855f7", "#be185d"] },
  { id: "cyber-emerald", name: "Cyber Emerald", stops: ["#10b981", "#84cc16", "#06b6d4", "#065f46"] },
  { id: "solar-flare", name: "Solar Flare", stops: ["#f59e0b", "#ef4444", "#facc15", "#ea580c"] },
  { id: "obsidian-glass", name: "Obsidian Glass", stops: ["#64748b", "#94a3b8", "#334155", "#a5b4fc"] },
];
const pad = (s: string[]) => {
  const out = s.slice(0, 4);
  while (out.length < 4) out.push(out[out.length % Math.max(1, out.length)] ?? "#7c5cff");
  return out;
};
const grad = (s: string[], a = 135) => `linear-gradient(${a}deg, ${s.join(", ")})`;
function applyStops(stops: string[]) {
  pad(stops).forEach((c, i) => document.documentElement.style.setProperty(`--g${i + 1}`, c));
}

/* ------------------------------------------------------------------ */
/* Small pieces                                                        */
/* ------------------------------------------------------------------ */
function Reveal({ children, delay = 0, y = 30 }: { children: ReactNode; delay?: number; y?: number }) {
  return (
    <motion.div initial={{ opacity: 0, y }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: "-80px" }} transition={{ duration: 0.9, delay, ease: EASE }}>
      {children}
    </motion.div>
  );
}

function LiquidDefs() {
  return (
    <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden="true">
      <filter id="liquid-glass" x="-5%" y="-5%" width="110%" height="110%" colorInterpolationFilters="sRGB">
        <feTurbulence type="fractalNoise" baseFrequency="0.006 0.011" numOctaves={2} seed={11} result="noise" />
        <feGaussianBlur in="noise" stdDeviation="2.5" result="smooth" />
        <feDisplacementMap in="SourceGraphic" in2="smooth" scale="22" xChannelSelector="R" yChannelSelector="G" />
      </filter>
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* Interactive mini chat                                               */
/* ------------------------------------------------------------------ */
type DemoMsg = { id: number; who: string; color: string; text: string; mine?: boolean; rx: Record<string, number>; myRx: string[] };
const PEOPLE = {
  ava: { who: "Ava", color: "linear-gradient(135deg,#f472b6,#fb923c)" },
  leo: { who: "Leo", color: "linear-gradient(135deg,#34d399,#06b6d4)" },
  you: { who: "You", color: "linear-gradient(135deg,#7c5cff,#22d3ee)" },
};
const REPLIES = [
  { p: PEOPLE.ava, t: "Ooh, that landed instantly ⚡" },
  { p: PEOPLE.leo, t: "Try hovering a message and tapping a reaction 👀" },
  { p: PEOPLE.ava, t: "Glass bubbles never get old ✨" },
  { p: PEOPLE.leo, t: "Pro tip: Ctrl + K jumps anywhere in the real app." },
  { p: PEOPLE.ava, t: "Okay you're officially one of us 🎉" },
];
const QUICK = ["👍", "❤️", "😂", "🎉", "🔥"];

function MiniChat() {
  const [msgs, setMsgs] = useState<DemoMsg[]>([
    { id: 1, ...PEOPLE.ava, text: "Welcome to the Chatify preview! 👋", rx: { "👋": 3 }, myRx: [] },
    { id: 2, ...PEOPLE.leo, text: "Everything here is live. Type something below and hit Enter.", rx: {}, myRx: [] },
    { id: 3, ...PEOPLE.ava, text: "Markdown works too: `npm run ship` 🚀", rx: { "🔥": 2 }, myRx: [] },
  ]);
  const [text, setText] = useState("");
  const [typing, setTyping] = useState<string | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const replyIdx = useRef(0);
  const idRef = useRef(10);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [msgs, typing]);

  function send(e?: FormEvent, raw?: string) {
    e?.preventDefault();
    const t = (raw ?? text).trim().slice(0, 300);
    if (!t) return;
    setMsgs((m) => [...m, { id: idRef.current++, ...PEOPLE.you, text: t, mine: true, rx: {}, myRx: [] }]);
    setText("");
    const r = REPLIES[replyIdx.current++ % REPLIES.length];
    setTimeout(() => setTyping(r.p.who), 500);
    setTimeout(() => {
      setTyping(null);
      setMsgs((m) => [...m, { id: idRef.current++, ...r.p, text: r.t, rx: {}, myRx: [] }]);
    }, 1700);
  }

  function react(id: number, e: string) {
    setMsgs((list) =>
      list.map((m) => {
        if (m.id !== id) return m;
        const mine = m.myRx.includes(e);
        const rx = { ...m.rx, [e]: (m.rx[e] ?? 0) + (mine ? -1 : 1) };
        if (rx[e] <= 0) delete rx[e];
        return { ...m, rx, myRx: mine ? m.myRx.filter((x) => x !== e) : [...m.myRx, e] };
      }),
    );
  }

  const render = (t: string) => t.split(/(`[^`]+`)/g).map((part, i) => (part.startsWith("`") && part.endsWith("`") ? <code key={i}>{part.slice(1, -1)}</code> : part));

  return (
    <div className="chatpane">
      <div className="head liquid">
        <span className="h">#</span>general<span className="d">Say hello and talk about anything.</span>
      </div>
      <div className="msgs" ref={listRef}>
        <AnimatePresence initial={false}>
          {msgs.map((m) => (
            <motion.div
              key={m.id}
              layout="position"
              className={`m ${m.mine ? "mine" : ""}`}
              initial={{ opacity: 0, y: 16, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ type: "spring", stiffness: 520, damping: 36 }}
              onMouseEnter={() => setHover(m.id)}
              onMouseLeave={() => setHover(null)}
            >
              <div className="av" style={{ background: m.color }}>{m.who[0]}</div>
              <div className="col">
                <div className="who">
                  {m.who}
                  <span>just now</span>
                </div>
                <div className="b">{render(m.text)}</div>
                {Object.keys(m.rx).length > 0 && (
                  <div className="rx">
                    <AnimatePresence initial={false}>
                      {Object.entries(m.rx).map(([e, n]) => (
                        <motion.button
                          key={e}
                          layout
                          className={m.myRx.includes(e) ? "mine" : ""}
                          onClick={() => react(m.id, e)}
                          initial={{ scale: 0.5, opacity: 0 }}
                          animate={{ scale: 1, opacity: 1 }}
                          exit={{ scale: 0.5, opacity: 0 }}
                          whileTap={{ scale: 0.85 }}
                          transition={{ type: "spring", stiffness: 600, damping: 24 }}
                        >
                          {e}
                          <span>{n}</span>
                        </motion.button>
                      ))}
                    </AnimatePresence>
                  </div>
                )}
              </div>
              <AnimatePresence>
                {hover === m.id && (
                  <motion.div className="tools glass" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 4 }} transition={{ duration: 0.15 }}>
                    {QUICK.map((e) => (
                      <button key={e} onClick={() => react(m.id, e)} aria-label={`React with ${e}`}>
                        {e}
                      </button>
                    ))}
                  </motion.div>
                )}
              </AnimatePresence>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
      <div className="typing-row">
        <AnimatePresence>
          {typing && (
            <motion.span style={{ display: "flex", gap: 8, alignItems: "center" }} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
              <span className="dots">
                <i />
                <i />
                <i />
              </span>
              {typing} is typing…
            </motion.span>
          )}
        </AnimatePresence>
      </div>
      <form className="composer glass liquid" onSubmit={send}>
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Message #general — try it!" maxLength={300} aria-label="Type a test message" />
        <div className="quick">
          {["👋", "🎉"].map((e) => (
            <button type="button" key={e} onClick={() => send(undefined, e)} aria-label={`Send ${e}`}>
              {e}
            </button>
          ))}
        </div>
        <motion.button className="send" type="submit" disabled={!text.trim()} whileTap={{ scale: 0.9 }} aria-label="Send">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M5 12h13M12 5l7 7-7 7" />
          </svg>
        </motion.button>
      </form>
    </div>
  );
}

function DesktopWindow({ children, active = "general" }: { children: ReactNode; active?: string }) {
  const items = [
    { id: "general", label: "general", badge: 0 },
    { id: "showcase", label: "showcase", badge: 3 },
    { id: "design", label: "design-crit", badge: 0 },
  ];
  return (
    <div className="window glass specular">
      <div className="tb liquid">
        <span className="lg" /> <b style={{ color: "var(--text)" }}>Chatify</b>
        <span className="sp" />
        <span className="wc">
          <span>—</span>
          <span>▢</span>
          <span>✕</span>
        </span>
      </div>
      <div className="body">
        <div className="side">
          <div className="h">Channels</div>
          <LayoutGroup id="mock-side">
            {items.map((it) => (
              <div key={it.id} className={`it ${active === it.id ? "on" : ""}`}>
                {active === it.id && <motion.span layoutId="mock-pill" className="pill" />}
                <span style={{ color: "var(--text-3)" }}>#</span>
                <span>{it.label}</span>
                {it.badge > 0 && <span className="badge">{it.badge}</span>}
              </div>
            ))}
          </LayoutGroup>
          <div className="h">Direct messages</div>
          <div className="it">
            <span className="dot" />
            <span>Ava</span>
          </div>
          <div className="it">
            <span className="dot away" />
            <span>Leo</span>
          </div>
        </div>
        {children}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Sections                                                            */
/* ------------------------------------------------------------------ */
function Hero({ release, platform }: { release: Release; platform: PlatformId | null }) {
  const ref = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start start", "end start"] });
  const smooth = useSpring(scrollYProgress, { stiffness: 120, damping: 30, mass: 0.4 });
  const rotateX = useTransform(smooth, [0, 0.5], [16, 0]);
  const scale = useTransform(smooth, [0, 0.5], [0.92, 1]);
  const y = useTransform(smooth, [0, 1], [0, -60]);
  const titleY = useTransform(smooth, [0, 1], [0, 120]);
  const titleOpacity = useTransform(smooth, [0, 0.35], [1, 0]);

  return (
    <header className="hero" ref={ref}>
      <div className="wrap">
        <motion.div className="hero-copy" style={{ y: titleY, opacity: titleOpacity }}>
          <motion.span className="eyebrow" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.7, ease: EASE }}>
            <span className="pulse" /> <b>Chatify {release.version?.replace(/^v/, "") ?? "2.0"}</b> is here — Windows, macOS &amp; Linux
          </motion.span>
          <motion.h1 initial={{ opacity: 0, y: 30 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 1, delay: 0.08, ease: EASE }}>
            Conversations,
            <br />
            <span className="grad-text">beautifully fast.</span>
          </motion.h1>
          <motion.p className="lede" initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 1, delay: 0.18, ease: EASE }}>
            A content-first desktop chat for friends, groups and communities. Servers, Name Tags, custom emoji and a 360° theme creator that makes it unmistakably yours.
          </motion.p>
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 1, delay: 0.28, ease: EASE }}>
            <div className="cta-row">
              <DownloadButton release={release} platform={platform} />
              <PlatformMenu release={release} platform={platform} />
            </div>
            <div className="cta-note">
              Free · Windows 10 &amp; 11 · macOS 11+ (Apple Silicon &amp; Intel) · Linux AppImage &amp; .deb · <a href="#try">Try it live ↓</a>
            </div>
          </motion.div>
        </motion.div>

        <div className="hero-stage" id="try">
          <motion.div style={{ rotateX, scale, y, transformOrigin: "50% 0%" }} initial={{ opacity: 0, y: 80 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 1.2, delay: 0.35, ease: EASE }}>
            <div style={{ position: "relative" }}>
              <motion.div className="try-hint" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 1.4 }}>
                ↓ This is interactive — say hi
              </motion.div>
              <DesktopWindow>
                <MiniChat />
              </DesktopWindow>
            </div>
          </motion.div>
        </div>
      </div>
    </header>
  );
}

const FEATURES = [
  {
    key: "speed",
    kicker: "Instant",
    title: "Messages land before you blink.",
    text: "Real-time sync delivers every message, reaction, and edit the moment it happens. Presence dots, live typing, and unread badges keep you in the flow without a single refresh.",
  },
  {
    key: "glass",
    kicker: "Liquid Glass",
    title: "Translucent, layered, and alive.",
    text: "Panels float above an ambient mesh with razor-thin specular highlights and a subtle liquid refraction — beautiful, yet tuned so your text always stays crisp and readable.",
  },
  {
    key: "themes",
    kicker: "Gradient themes",
    title: "Your colors. Everywhere.",
    text: "Switch between six curated themes or build your own gradient: up to four colors, any angle from 0 to 360°, and Light Tint, Dark Tint or Pure Color modes. The whole app re-tints itself smoothly.",
  },
  {
    key: "keys",
    kicker: "Quality of life",
    title: "Everything is one keystroke away.",
    text: "Press Ctrl + K to jump to any channel, person, or theme. Reply in threads, edit with the ↑ key, drop in files, and format with Markdown. Small touches that add up.",
  },
];

function FeatureVisual({ k }: { k: string }) {
  if (k === "speed")
    return (
      <div className="visual glass specular v-speed">
        {[180, 260, 340, 420].map((s, i) => (
          <motion.span
            key={s}
            className="ring"
            style={{ width: s, height: s }}
            animate={{ scale: [1, 1.06, 1], opacity: [0.5, 0.15, 0.5] }}
            transition={{ duration: 2.4, delay: i * 0.25, repeat: Infinity, ease: "easeInOut" }}
          />
        ))}
        <motion.div className="core" animate={{ y: [0, -6, 0] }} transition={{ duration: 3, repeat: Infinity, ease: "easeInOut" }}>
          &lt;50ms
        </motion.div>
      </div>
    );
  if (k === "glass")
    return (
      <div className="visual glass specular v-glass">
        <div className="orbs">
          <motion.i style={{ width: 220, height: 220, background: "var(--g1)", top: 40, left: 30, filter: "blur(10px)" }} animate={{ x: [0, 60, 0], y: [0, 30, 0] }} transition={{ duration: 9, repeat: Infinity, ease: "easeInOut" }} />
          <motion.i style={{ width: 180, height: 180, background: "var(--g2)", bottom: 40, right: 40, filter: "blur(10px)" }} animate={{ x: [0, -50, 0], y: [0, -40, 0] }} transition={{ duration: 11, repeat: Infinity, ease: "easeInOut" }} />
          <motion.i style={{ width: 140, height: 140, background: "var(--g4)", top: 180, right: 120, filter: "blur(10px)" }} animate={{ x: [0, 30, 0], y: [0, 50, 0] }} transition={{ duration: 8, repeat: Infinity, ease: "easeInOut" }} />
        </div>
        <div className="pane glass liquid specular" style={{ inset: "18% 12% 34% 12%" }} />
        <div className="pane glass specular" style={{ inset: "58% 22% 12% 22%" }} />
      </div>
    );
  if (k === "themes")
    return (
      <div className="visual glass specular v-themes">
        {THEMES.slice(0, 4).map((t, i) => (
          <motion.div
            key={t.id}
            className="sw"
            style={{ background: grad(t.stops) }}
            animate={{ rotate: [-14 + i * 9, -10 + i * 9, -14 + i * 9], x: (i - 1.5) * 70, y: [0, -10, 0] }}
            transition={{ duration: 5 + i, repeat: Infinity, ease: "easeInOut" }}
          />
        ))}
      </div>
    );
  return (
    <div className="visual glass specular v-keys" style={{ display: "flex", flexDirection: "column" }}>
      <div style={{ display: "flex", gap: 8 }}>
        <span className="kbd">Ctrl</span>
        <span className="kbd">K</span>
      </div>
      <div className="palette glass liquid">
        <div className="q">⌕ Jump to…</div>
        {["# general", "# showcase", "Ava", "Theme: Sunset Velvet"].map((r, i) => (
          <motion.div key={r} className={`r ${i === 1 ? "sel" : ""}`} initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.08 }}>
            {r}
          </motion.div>
        ))}
      </div>
    </div>
  );
}

function Step({ f, i, onActive }: { f: (typeof FEATURES)[number]; i: number; onActive: (k: string) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { margin: "-45% 0px -45% 0px" });
  useEffect(() => {
    if (inView) onActive(f.key);
  }, [inView, f.key, onActive]);
  return (
    <div className="step" ref={ref}>
      <motion.div animate={{ opacity: inView ? 1 : 0.28 }} transition={{ duration: 0.5, ease: EASE }}>
        <span className="num">0{i + 1}</span>
        <div className="kicker grad-text">{f.kicker}</div>
        <h3>{f.title}</h3>
        <p>{f.text}</p>
      </motion.div>
    </div>
  );
}

function Showcase() {
  const [active, setActive] = useState(FEATURES[0].key);
  return (
    <section className="block" id="features">
      <div className="wrap">
        <Reveal>
          <div className="center">
            <div className="kicker grad-text">Why Chatify</div>
            <h2 className="h2">Built for the way you actually talk.</h2>
            <p className="sub">No clutter. No paywalled perks. Just the fastest, most delightful way to keep a conversation going.</p>
          </div>
        </Reveal>
        <div className="showcase">
          <div className="steps">
            {FEATURES.map((f, i) => (
              <Step key={f.key} f={f} i={i} onActive={setActive} />
            ))}
          </div>
          <div className="stick">
            <AnimatePresence mode="wait">
              <motion.div
                key={active}
                style={{ width: "100%", display: "grid", placeItems: "center" }}
                initial={{ opacity: 0, scale: 0.94, filter: "blur(8px)" }}
                animate={{ opacity: 1, scale: 1, filter: "blur(0px)" }}
                exit={{ opacity: 0, scale: 1.03, filter: "blur(6px)" }}
                transition={{ duration: 0.55, ease: EASE }}
              >
                <FeatureVisual k={active} />
              </motion.div>
            </AnimatePresence>
          </div>
        </div>
      </div>
    </section>
  );
}

type ThemeMode = "light" | "dark" | "pure";
const MODES: { id: ThemeMode; name: string; desc: string }[] = [
  { id: "light", name: "Light Tint", desc: "White base, theme at 50%" },
  { id: "dark", name: "Dark Tint", desc: "Black base, theme at 50%" },
  { id: "pure", name: "Pure Color", desc: "Theme at 100%" },
];
const lum = (hex: string) => {
  const n = parseInt(hex.replace("#", "").padEnd(6, "0").slice(0, 6), 16);
  const ch = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * ch((n >> 16) & 255) + 0.7152 * ch((n >> 8) & 255) + 0.0722 * ch(n & 255);
};
/** Same rule as the app: the ink with the better worst-case contrast over every stop wins. */
function darkInk(stops: string[], mode: ThemeMode) {
  if (mode !== "pure") return mode === "light";
  const ls = stops.map(lum);
  const worstWhite = Math.min(...ls.map((l) => 1.05 / (l + 0.05)));
  const worstBlack = Math.min(...ls.map((l) => (l + 0.05) / 0.05));
  return worstBlack > worstWhite;
}

function AngleDial({ angle, onAngle }: { angle: number; onAngle: (a: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const from = (e: ReactPointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    const a = (Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2)) * 180) / Math.PI + 90;
    onAngle(Math.round((a + 360) % 360));
  };
  return (
    <div
      ref={ref}
      className="dial"
      role="slider"
      aria-label="Gradient angle"
      aria-valuemin={0}
      aria-valuemax={360}
      aria-valuenow={angle}
      tabIndex={0}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        from(e);
      }}
      onPointerMove={(e) => {
        if (e.buttons) from(e);
      }}
      onKeyDown={(e) => {
        if (e.key === "ArrowRight" || e.key === "ArrowUp") onAngle((angle + 5) % 360);
        if (e.key === "ArrowLeft" || e.key === "ArrowDown") onAngle((angle + 355) % 360);
      }}
    >
      <span className="needle" style={{ transform: `rotate(${angle}deg)` }}>
        <i />
      </span>
      <b>{angle}°</b>
    </div>
  );
}

function ThemePlayground({
  themeId,
  stops,
  angle,
  mode,
  onAngle,
  onMode,
  onTheme,
  onStops,
}: {
  themeId: string;
  stops: string[];
  angle: number;
  mode: ThemeMode;
  onAngle: (a: number) => void;
  onMode: (m: ThemeMode) => void;
  onTheme: (id: string) => void;
  onStops: (s: string[]) => void;
}) {
  const p = pad(stops);
  const g = grad(stops.length === 1 ? [stops[0], stops[0]] : stops, angle);
  const ink = darkInk(stops, mode);
  const stageBg =
    mode === "pure" ? g : mode === "light" ? `linear-gradient(rgba(255,255,255,.5), rgba(255,255,255,.5)), ${g}` : `linear-gradient(rgba(0,0,0,.5), rgba(0,0,0,.5)), ${g}`;

  return (
    <section className="block" id="themes">
      <div className="wrap">
        <Reveal>
          <div className="center">
            <div className="kicker grad-text">Theme engine</div>
            <h2 className="h2">Paint it in your colors.</h2>
            <p className="sub">Mix up to four colors, spin the gradient anywhere from 0 to 360°, and pick a backdrop mode. Watch the preview — and this entire page — morph in real time.</p>
          </div>
        </Reveal>
        <div className="playground">
          <Reveal>
            <div className="controls glass specular">
              <h4>Curated themes</h4>
              <LayoutGroup id="themes">
                <div className="theme-list">
                  {THEMES.map((t) => (
                    <motion.button key={t.id} className="theme-btn" onClick={() => onTheme(t.id)} whileHover={{ y: -2 }} whileTap={{ scale: 0.97 }}>
                      <div className="sw" style={{ background: grad(t.stops) }} />
                      {t.name}
                      {themeId === t.id && <motion.span layoutId="theme-ring" className="ring" transition={{ type: "spring", stiffness: 500, damping: 36 }} />}
                    </motion.button>
                  ))}
                </div>
              </LayoutGroup>
              <h4 style={{ marginTop: 22 }}>Backdrop mode</h4>
              <div className="modes">
                {MODES.map((m) => (
                  <button key={m.id} className={mode === m.id ? "on" : ""} onClick={() => onMode(m.id)}>
                    <b>{m.name}</b>
                    <small>{m.desc}</small>
                  </button>
                ))}
              </div>
              <h4 style={{ marginTop: 22 }}>Custom gradient {themeId === "custom" && <span style={{ color: "var(--text-2)", textTransform: "none", letterSpacing: 0 }}>· active</span>}</h4>
              <div className="angle-row">
                <AngleDial angle={angle} onAngle={onAngle} />
                <div style={{ flex: 1 }}>
                  <div style={{ height: 40, borderRadius: 12, background: g, boxShadow: "inset 0 1px 0 rgba(255,255,255,.4)" }} />
                  <input className="angle-range" type="range" min={0} max={360} value={angle} onChange={(e) => onAngle(Number(e.target.value))} aria-label="Gradient angle" />
                </div>
              </div>
              <div className="stops">
                {stops.map((c, i) => (
                  <label className="stop" key={i}>
                    <input type="color" value={c} onChange={(e) => onStops(stops.map((x, j) => (j === i ? e.target.value : x)))} aria-label={`Gradient color ${i + 1}`} />
                    {c.toUpperCase()}
                    {stops.length > 1 && (
                      <button type="button" onClick={() => onStops(stops.filter((_, j) => j !== i))} aria-label="Remove color">
                        ×
                      </button>
                    )}
                  </label>
                ))}
                {stops.length < 4 && (
                  <button className="add-stop" onClick={() => onStops([...stops, ["#7c5cff", "#22d3ee", "#f472b6", "#34d399"].find((c) => !stops.includes(c)) ?? "#22d3ee"])}>
                    + Add color
                  </button>
                )}
              </div>
            </div>
          </Reveal>
          <Reveal delay={0.1}>
            <div className={`preview-stage glass specular mode-${mode} ${ink ? "ink-dark" : "ink-light"}`} style={{ background: stageBg }}>
              <div className="local-mesh" style={{ opacity: mode === "dark" ? 1 : 0.35 }}>
                <i style={{ background: `radial-gradient(closest-side, ${p[0]}, transparent)`, top: "-25%", left: "-15%" }} />
                <i style={{ background: `radial-gradient(closest-side, ${p[1]}, transparent)`, top: "-10%", right: "-25%" }} />
                <i style={{ background: `radial-gradient(closest-side, ${p[2]}, transparent)`, bottom: "-35%", left: "15%" }} />
                <i style={{ background: `radial-gradient(closest-side, ${p[3]}, transparent)`, bottom: "-30%", right: "-15%" }} />
              </div>
              <div style={{ position: "relative", display: "flex", flexDirection: "column", gap: 14 }}>
                <div className="glass liquid specular" style={{ borderRadius: 16, padding: "12px 16px", display: "flex", alignItems: "center", gap: 10, fontWeight: 650 }}>
                  <span style={{ color: "var(--text-3)" }}>#</span> showcase
                  <span style={{ marginLeft: "auto", width: 22, height: 22, borderRadius: 7, background: grad(p) }} />
                </div>
                {[
                  { w: "Ava", t: "New theme just dropped 🎨", mine: false },
                  { w: "You", t: "Those colors are unreal.", mine: true },
                  { w: "Leo", t: "Every panel tints itself. Wild.", mine: false },
                ].map((m) => (
                  <div className={`m ${m.mine ? "mine" : ""}`} key={m.t}>
                    <div className="av" style={{ background: grad([p[0], p[2]]) }}>{m.w[0]}</div>
                    <div className="col">
                      <div className="who">{m.w}</div>
                      <div className="b">{m.t}</div>
                    </div>
                  </div>
                ))}
                <div className="composer glass liquid" style={{ margin: "8px 0 0" }}>
                  <input disabled placeholder="Message #showcase" />
                  <span className="send" style={{ display: "grid" }}>➜</span>
                </div>
              </div>
            </div>
          </Reveal>
        </div>
      </div>
    </section>
  );
}

function Philosophy() {
  const pillars = [
    { ic: "⚡", t: "Speed is a feature", d: "A lean client and real-time sync mean messages appear instantly — even on modest hardware." },
    { ic: "🫧", t: "Calm by design", d: "Content first, chrome second. No pop-ups, no feeds, no noise competing for your attention." },
    { ic: "🎁", t: "Nothing paywalled", d: "Themes, reactions, files, and every quality-of-life touch are included. Free, for everyone." },
    { ic: "🤝", t: "Friends first", d: "Only friends can DM you. Messages sent before a request is accepted wait, undelivered, until it is." },
    { ic: "🛡️", t: "Roles with real ranks", d: "Ranks from 0 to 100 and fine-grained permissions, enforced by the database, not just the app." },
    { ic: "📣", t: "Channels with purpose", d: "Text, announcement and feedback channels, onboarding questions, and server themes you can opt into." },
  ];
  return (
    <section className="block" id="philosophy">
      <div className="wrap">
        <Reveal>
          <div className="center">
            <div className="kicker grad-text">Zero bloat</div>
            <h2 className="h2">Everything you need. Nothing you don't.</h2>
          </div>
        </Reveal>
        <div className="pillars">
          {pillars.map((p, i) => (
            <Reveal key={p.t} delay={i * 0.08}>
              <motion.div className="pillar glass specular" whileHover={{ y: -4 }} transition={{ type: "spring", stiffness: 400, damping: 30 }}>
                <div className="ic">{p.ic}</div>
                <h3>{p.t}</h3>
                <p>{p.d}</p>
              </motion.div>
            </Reveal>
          ))}
        </div>
        <Reveal delay={0.2}>
          <div className="nope">
            {["Ads in your DMs", "Premium-only emoji", "Upsell banners", "Bloated sidebars", "Algorithmic feeds"].map((n) => (
              <span key={n}>{n}</span>
            ))}
          </div>
        </Reveal>
      </div>
    </section>
  );
}

function FinalCta({ release, platform }: { release: Release; platform: PlatformId | null }) {
  return (
    <section className="block" id="download">
      <div className="wrap">
        <Reveal>
          <div className="final glass specular">
            <img className="icon" src="/favicon.svg" alt="" />
            <h2 className="h2">Ready when you are.</h2>
            <p className="sub" style={{ margin: "0 auto 30px" }}>
              Download Chatify, create an account in seconds, and start talking.
              {release.version && <> You're getting version {release.version.replace(/^v/, "")}.</>}
            </p>
            <DownloadButton release={release} platform={platform} />
            <div className="final-list">
              <InstallerList release={release} platform={platform} />
            </div>
            <InstallNotes />
          </div>
        </Reveal>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Invite links: chatify-desktop.vercel.app/invite/CODE                */
/* ------------------------------------------------------------------ */
const inviteCode = (() => {
  const m = window.location.pathname.match(/^\/invite\/([A-Za-z0-9]{6,12})\/?$/);
  return m ? m[1] : null;
})();

function InviteSheet({ code, release, platform }: { code: string; release: Release; platform: PlatformId | null }) {
  const [open, setOpen] = useState(true);
  const [copied, setCopied] = useState(false);
  const deep = `chatify://invite/${code}`;
  return (
    <AnimatePresence>
      {open && (
        <motion.div className="invite-veil" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setOpen(false)}>
          <motion.div
            className="invite-sheet glass specular"
            role="dialog"
            aria-modal="true"
            aria-labelledby="inv-title"
            initial={{ y: 40, scale: 0.96 }}
            animate={{ y: 0, scale: 1 }}
            exit={{ y: 20, opacity: 0 }}
            transition={{ type: "spring", stiffness: 380, damping: 32 }}
            onClick={(e) => e.stopPropagation()}
          >
            <img className="icon" src="/favicon.svg" alt="" />
            <h2 id="inv-title">You've been invited to a Chatify server</h2>
            <p>Open the invite in Chatify to see the server and join. Don't have the app yet? Install it, then paste this code under Join with an invite.</p>
            <button
              className="inv-code"
              onClick={() => {
                void navigator.clipboard?.writeText(code).then(() => setCopied(true));
              }}
            >
              {code}
              <span>{copied ? "Copied ✓" : "Copy code"}</span>
            </button>
            <div className="cta-row">
              <a className="btn primary lg" href={deep}>
                Open in Chatify
              </a>
              <DownloadButton release={release} platform={platform} />
            </div>
            <button className="inv-close" onClick={() => setOpen(false)}>
              Continue to the website
            </button>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */
export default function App() {
  const release = useLatestRelease();
  const platform = useDetectedPlatform();
  const [angle, setAngle] = useState(135);
  const [mode, setMode] = useState<ThemeMode>("dark");
  const [themeId, setThemeId] = useState("aurora-prism");
  const [custom, setCustom] = useState(["#ff6ad5", "#8c6cff", "#4fd1ff"]);
  const stops = useMemo(() => (themeId === "custom" ? custom : THEMES.find((t) => t.id === themeId)!.stops), [themeId, custom]);

  useEffect(() => {
    document.documentElement.classList.add("theme-scope");
    applyStops(stops);
  }, [stops]);

  const { scrollY } = useScroll();
  const navBg = useTransform(scrollY, [0, 120], [0, 1]);

  return (
    <>
      <LiquidDefs />
      <div className="mesh" aria-hidden="true">
        <i />
        <i />
        <i />
        <i />
        <div className="veil" />
      </div>
      <motion.nav className="nav glass liquid specular" initial={{ y: -30, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ duration: 0.8, ease: EASE }}>
        <a className="logo" href="#">
          <img src="/favicon.svg" alt="" /> Chatify
        </a>
        <div className="links">
          <a href="#v2">What's new</a>
          <a href="#features">Features</a>
          <a href="#themes">Themes</a>
          <a href="#philosophy">Philosophy</a>
          <a href={RELEASES_URL} target="_blank" rel="noreferrer">
            Releases
          </a>
        </div>
        <span className="spacer" />
        <motion.span style={{ opacity: navBg }}>
          <DownloadButton release={release} platform={platform} size="sm" />
        </motion.span>
      </motion.nav>
      <main className="page">
        <Hero release={release} platform={platform} />
        <FeatureTabs />
        <Showcase />
        <ThemePlayground
          themeId={themeId}
          stops={stops}
          angle={angle}
          mode={mode}
          onAngle={setAngle}
          onMode={setMode}
          onTheme={setThemeId}
          onStops={(s) => {
            setCustom(s);
            setThemeId("custom");
          }}
        />
        <Philosophy />
        <FinalCta release={release} platform={platform} />
      </main>
      {inviteCode && <InviteSheet code={inviteCode} release={release} platform={platform} />}
      <footer className="page">
        <div className="wrap">
          <span>© {new Date().getFullYear()} Chatify. Crafted for speed and calm.</span>
          <span style={{ display: "flex", gap: 18 }}>
            <a href={RELEASES_URL} target="_blank" rel="noreferrer">
              Release notes
            </a>
            <a href={`https://github.com/${REPO}`} target="_blank" rel="noreferrer">
              GitHub
            </a>
          </span>
        </div>
      </footer>
    </>
  );
}
