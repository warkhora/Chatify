import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState, type ReactElement } from "react";

export const REPO = "warkhora/Chatify";
export const RELEASES_URL = `https://github.com/${REPO}/releases`;
const LATEST = `${RELEASES_URL}/latest/download`;

/* ------------------------------------------------------------------ */
/* Platforms and installers                                            */
/* ------------------------------------------------------------------ */
export type OsFamily = "windows" | "mac" | "linux";
export type PlatformId = "win-x64" | "mac-arm64" | "mac-x64" | "linux-appimage" | "linux-deb";

type Installer = {
  id: PlatformId;
  os: OsFamily;
  label: string;
  detail: string;
  /** Matches the release asset's file name. */
  match: RegExp;
  /** Used until the GitHub API answers, or if it can't be reached. */
  fallbackName: string;
};

export const INSTALLERS: Installer[] = [
  { id: "win-x64", os: "windows", label: "Windows", detail: "Windows 10 & 11 · 64-bit installer (.exe)", match: /^Chatify-Setup\.exe$/i, fallbackName: "Chatify-Setup.exe" },
  { id: "mac-arm64", os: "mac", label: "macOS · Apple Silicon", detail: "M1, M2, M3, M4 and later (.dmg)", match: /^Chatify-mac-arm64\.dmg$/i, fallbackName: "Chatify-mac-arm64.dmg" },
  { id: "mac-x64", os: "mac", label: "macOS · Intel", detail: "Intel-based Macs (.dmg)", match: /^Chatify-mac-x64\.dmg$/i, fallbackName: "Chatify-mac-x64.dmg" },
  { id: "linux-appimage", os: "linux", label: "Linux · AppImage", detail: "Runs on most distributions (x86_64)", match: /^Chatify-linux-x86_64\.AppImage$/i, fallbackName: "Chatify-linux-x86_64.AppImage" },
  { id: "linux-deb", os: "linux", label: "Linux · Debian / Ubuntu", detail: "Package for apt-based systems (.deb)", match: /^Chatify-linux-amd64\.deb$/i, fallbackName: "Chatify-linux-amd64.deb" },
];

/** Extra archives that are listed for completeness but never the primary download. */
const EXTRAS: { match: RegExp; label: string }[] = [
  { match: /^Chatify-mac-arm64\.zip$/i, label: "macOS · Apple Silicon (.zip)" },
  { match: /^Chatify-mac-x64\.zip$/i, label: "macOS · Intel (.zip)" },
];

export type ResolvedInstaller = Installer & { url: string; size: number | null; available: boolean | null };
export type Release = { version: string | null; installers: ResolvedInstaller[]; extras: { label: string; url: string; size: number }[] };

const initialRelease: Release = {
  version: null,
  installers: INSTALLERS.map((i) => ({ ...i, url: `${LATEST}/${i.fallbackName}`, size: null, available: null })),
  extras: [],
};

/** Reads the latest GitHub release and maps its assets to the known installers. */
export function useLatestRelease(): Release {
  const [rel, setRel] = useState<Release>(initialRelease);
  useEffect(() => {
    const ctrl = new AbortController();
    fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { signal: ctrl.signal, headers: { Accept: "application/vnd.github+json" } })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((data: { tag_name?: string; assets?: Array<{ name: string; browser_download_url: string; size: number }> }) => {
        const assets = data.assets ?? [];
        setRel({
          version: data.tag_name ?? null,
          installers: INSTALLERS.map((i) => {
            const a = assets.find((x) => i.match.test(x.name));
            return { ...i, url: a?.browser_download_url ?? `${LATEST}/${i.fallbackName}`, size: a?.size ?? null, available: !!a };
          }),
          extras: EXTRAS.flatMap((e) => {
            const a = assets.find((x) => e.match.test(x.name));
            return a ? [{ label: e.label, url: a.browser_download_url, size: a.size }] : [];
          }),
        });
      })
      .catch(() => {});
    return () => ctrl.abort();
  }, []);
  return rel;
}

/* ------------------------------------------------------------------ */
/* OS detection                                                        */
/* ------------------------------------------------------------------ */
type UAData = { platform?: string; getHighEntropyValues?: (hints: string[]) => Promise<{ architecture?: string; platform?: string }> };

function detectOsSync(): OsFamily | null {
  const nav = navigator as Navigator & { userAgentData?: UAData };
  const p = (nav.userAgentData?.platform || navigator.platform || "").toLowerCase();
  const ua = navigator.userAgent.toLowerCase();
  if (/iphone|ipad|ipod|android/.test(ua)) return null; // phones get the full list instead of a guess
  if (p.includes("win") || ua.includes("windows")) return "windows";
  if (p.includes("mac") || ua.includes("mac os")) return "mac";
  if (p.includes("linux") || ua.includes("linux") || ua.includes("x11")) return "linux";
  return null;
}

/**
 * Picks the installer that best fits this computer. Macs default to Apple Silicon (every Mac sold
 * since 2023), and switch to Intel when Chromium reports an x86 CPU.
 */
export function useDetectedPlatform(): PlatformId | null {
  const [id, setId] = useState<PlatformId | null>(() => {
    const os = detectOsSync();
    return os === "windows" ? "win-x64" : os === "mac" ? "mac-arm64" : os === "linux" ? "linux-appimage" : null;
  });
  useEffect(() => {
    if (id !== "mac-arm64") return;
    const uad = (navigator as Navigator & { userAgentData?: UAData }).userAgentData;
    uad?.getHighEntropyValues?.(["architecture"]).then((v) => {
      if (v.architecture === "x86") setId("mac-x64");
    }).catch(() => {});
  }, [id]);
  return id;
}

/* ------------------------------------------------------------------ */
/* Icons                                                               */
/* ------------------------------------------------------------------ */
export const WindowsIcon = () => (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M3 5.1 10.4 4v7.2H3V5.1Zm0 13.8 7.4 1.1v-7.1H3v6Zm8.3 1.2L21 21.5v-8.6h-9.7v7.2Zm0-16.2v7.3H21V2.5L11.3 3.9Z" />
  </svg>
);
export const AppleIcon = () => (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M16.37 12.6c-.02-2.2 1.8-3.27 1.88-3.32-1.03-1.5-2.62-1.7-3.18-1.73-1.35-.14-2.64.8-3.33.8-.69 0-1.74-.78-2.87-.76-1.47.02-2.83.86-3.59 2.18-1.53 2.66-.39 6.6 1.1 8.76.73 1.06 1.6 2.24 2.73 2.2 1.1-.05 1.51-.71 2.84-.71 1.32 0 1.7.71 2.86.69 1.18-.02 1.93-1.07 2.65-2.13.84-1.22 1.18-2.41 1.2-2.47-.03-.01-2.3-.88-2.32-3.5ZM14.2 6.13c.6-.74 1.01-1.75.9-2.77-.87.04-1.93.58-2.55 1.31-.56.65-1.05 1.69-.92 2.69.97.07 1.96-.49 2.57-1.23Z" />
  </svg>
);
export const LinuxIcon = () => (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M12 2c-2.2 0-3.6 1.9-3.6 4.4 0 1.2.3 2.1.1 3-.3 1.2-2.3 2.9-2.9 4.9-.4 1.3-.1 2.4.4 3.1-.7.5-1.6 1-1.3 1.9.3.9 1.6.8 2.6 1.1 1 .3 1.6 1.1 2.6 1.1.8 0 1.3-.5 2.1-.6h1.6c.8.1 1.3.6 2.1.6 1 0 1.6-.8 2.6-1.1 1-.3 2.3-.2 2.6-1.1.3-.9-.6-1.4-1.3-1.9.5-.7.8-1.8.4-3.1-.6-2-2.6-3.7-2.9-4.9-.2-.9.1-1.8.1-3C15.6 3.9 14.2 2 12 2Zm-1.6 4.1c.4 0 .7.5.7 1s-.3 1-.7 1-.7-.5-.7-1 .3-1 .7-1Zm3.2 0c.4 0 .7.5.7 1s-.3 1-.7 1-.7-.5-.7-1 .3-1 .7-1ZM12 9.2c.9 0 2 .6 2 1s-1.1 1.2-2 1.2-2-.8-2-1.2 1.1-1 2-1Z" />
  </svg>
);
export const osIcon = (os: OsFamily): ReactElement => (os === "windows" ? <WindowsIcon /> : os === "mac" ? <AppleIcon /> : <LinuxIcon />);

const mb = (n: number | null) => (n ? `${Math.max(1, Math.round(n / 1024 / 1024))} MB` : null);

/* ------------------------------------------------------------------ */
/* Primary button + platform picker                                    */
/* ------------------------------------------------------------------ */
export function DownloadButton({ release, platform, size = "lg" }: { release: Release; platform: PlatformId | null; size?: "sm" | "lg" }) {
  const inst = release.installers.find((i) => i.id === platform);
  if (!inst) {
    return (
      <a href="#download" className={`btn primary ${size}`}>
        Download Chatify
      </a>
    );
  }
  const label = size === "sm" ? "Download" : `Download for ${inst.os === "windows" ? "Windows" : inst.os === "mac" ? "macOS" : "Linux"}`;
  return (
    <motion.a href={inst.url} className={`btn primary ${size}`} whileHover={{ y: -2 }} whileTap={{ scale: 0.97 }} transition={{ type: "spring", stiffness: 500, damping: 30 }}>
      {osIcon(inst.os)} {label}
    </motion.a>
  );
}

/** A dropdown listing every installer of the latest release. */
export function PlatformMenu({ release, platform }: { release: Release; platform: PlatformId | null }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  return (
    <div className="pmenu" ref={ref}>
      <button className="btn secondary lg" aria-expanded={open} aria-haspopup="menu" onClick={() => setOpen((o) => !o)}>
        Other platforms
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ width: 16, height: 16, transform: open ? "rotate(180deg)" : undefined, transition: "transform .2s" }}>
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      <AnimatePresence>
        {open && (
          <motion.div className="pmenu-pop glass" role="menu" initial={{ opacity: 0, y: -6, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -6, scale: 0.98 }} transition={{ duration: 0.18 }}>
            <InstallerList release={release} platform={platform} compact />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export function InstallerList({ release, platform, compact = false }: { release: Release; platform: PlatformId | null; compact?: boolean }) {
  return (
    <div className={`inst-list ${compact ? "compact" : ""}`}>
      {release.installers.map((i) => (
        <a key={i.id} className={`inst ${i.id === platform ? "rec" : ""} ${i.available === false ? "pending" : ""}`} href={i.url} role="menuitem">
          <span className="ic">{osIcon(i.os)}</span>
          <span className="tx">
            <b>
              {i.label}
              {i.id === platform && <em>Recommended</em>}
            </b>
            <small>{i.available === false ? "Building — check back in a few minutes" : [i.detail, mb(i.size)].filter(Boolean).join(" · ")}</small>
          </span>
          <svg className="dl" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 4v12m0 0-5-5m5 5 5-5M5 20h14" />
          </svg>
        </a>
      ))}
      {!compact &&
        release.extras.map((x) => (
          <a key={x.url} className="inst extra" href={x.url}>
            <span className="ic">
              <AppleIcon />
            </span>
            <span className="tx">
              <b>{x.label}</b>
              <small>{mb(x.size)}</small>
            </span>
          </a>
        ))}
      <a className="inst-all" href={RELEASES_URL} target="_blank" rel="noreferrer">
        All releases and checksums on GitHub →
      </a>
    </div>
  );
}

/** First-launch notes for unsigned builds. */
export function InstallNotes() {
  return (
    <div className="inst-notes">
      <div>
        <b>
          <AppleIcon /> macOS
        </b>
        Chatify isn't notarized by Apple yet. The first time, right-click the app in Applications and choose <i>Open</i>, then confirm. If macOS says the app is damaged, run <code>xattr -dr com.apple.quarantine /Applications/Chatify.app</code> in Terminal.
      </div>
      <div>
        <b>
          <LinuxIcon /> Linux
        </b>
        Make the AppImage executable with <code>chmod +x Chatify-linux-x86_64.AppImage</code>, or install the .deb with <code>sudo apt install ./Chatify-linux-amd64.deb</code>.
      </div>
      <div>
        <b>
          <WindowsIcon /> Windows
        </b>
        SmartScreen may warn about a new publisher. Choose <i>More info</i> → <i>Run anyway</i>.
      </div>
    </div>
  );
}
