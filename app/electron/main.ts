import { app, BrowserWindow, ipcMain, net, powerMonitor, protocol, session, shell } from "electron";
import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { dirname, join, normalize, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

declare const __CHATIFY_WEB_URL__: string;

const __dirname = dirname(fileURLToPath(import.meta.url));
const DEV_URL = process.env.VITE_DEV_SERVER_URL;
const WEB_URL = (process.env.CHATIFY_WEB_URL || __CHATIFY_WEB_URL__).replace(/\/$/, "");
const RENDERER_DIR = join(__dirname, "..", "dist");
const APP_ORIGIN = "app://chatify";

const CSP = [
  "default-src 'self'",
  "script-src 'self' https://www.googletagmanager.com",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  "media-src 'self' data: blob: https:",
  "connect-src 'self' https://*.googleapis.com https://*.firebaseio.com wss://*.firebaseio.com https://*.google-analytics.com https://*.analytics.google.com https://www.googletagmanager.com https://firebasestorage.googleapis.com https://*.firebasestorage.app",
  "frame-src 'none'",
  "object-src 'none'",
  "base-uri 'none'",
].join("; ");

protocol.registerSchemesAsPrivileged([
  { scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
]);

if (!app.requestSingleInstanceLock()) app.quit();
app.setAppUserModelId("com.warkhora.chatify");

let win: BrowserWindow | null = null;

/* ---------- chatify:// deep links (invites) ---------- */
const DEEP_LINK_SCHEME = "chatify";
if (process.defaultApp && process.argv.length >= 2) {
  app.setAsDefaultProtocolClient(DEEP_LINK_SCHEME, process.execPath, [join(process.cwd(), process.argv[1])]);
} else {
  app.setAsDefaultProtocolClient(DEEP_LINK_SCHEME);
}
const findDeepLink = (argv: string[]) => argv.find((a) => a.startsWith(`${DEEP_LINK_SCHEME}://`)) ?? null;
let pendingDeepLink: string | null = findDeepLink(process.argv);

function deliverDeepLink(url: string) {
  if (!/^chatify:\/\/invite\/[A-Za-z0-9]{6,12}\/?$/.test(url)) return;
  if (win && !win.webContents.isLoading()) {
    win.webContents.send("deeplink", url);
    if (win.isMinimized()) win.restore();
    win.focus();
  } else {
    pendingDeepLink = url;
  }
}
// macOS delivers links through open-url (also before the app is ready).
app.on("open-url", (e, url) => {
  e.preventDefault();
  deliverDeepLink(url);
});
ipcMain.handle("deeplink:take", () => {
  const url = pendingDeepLink;
  pendingDeepLink = null;
  return url;
});

function isSafeExternal(url: string) {
  try {
    const u = new URL(url);
    return u.protocol === "https:" || u.protocol === "http:" || u.protocol === "mailto:";
  } catch {
    return false;
  }
}

function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 880,
    minHeight: 560,
    frame: false,
    show: false,
    backgroundColor: "#07080d",
    title: "Chatify",
    icon: join(__dirname, "..", "build", "icon.png"),
    webPreferences: {
      preload: join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      spellcheck: true,
    },
  });

  win.once("ready-to-show", () => win?.show());
  const sendMax = () => win?.webContents.send("window:maximized", win.isMaximized());
  win.on("maximize", sendMax);
  win.on("unmaximize", sendMax);
  win.on("focus", () => win?.webContents.send("window:focus", true));
  win.on("blur", () => win?.webContents.send("window:focus", false));

  // Never open new Electron windows; hand safe links to the default browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isSafeExternal(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (e, url) => {
    const allowed = DEV_URL ? url.startsWith(DEV_URL) : url.startsWith(APP_ORIGIN);
    if (!allowed) {
      e.preventDefault();
      if (isSafeExternal(url)) void shell.openExternal(url);
    }
  });

  if (DEV_URL) void win.loadURL(DEV_URL);
  else void win.loadURL(`${APP_ORIGIN}/index.html`);

  const smokeOut = process.env.CHATIFY_SMOKE;
  if (smokeOut) {
    win.webContents.on("console-message", (event) => {
      const { level, message } = event as unknown as { level: string; message: string };
      console.log(`[renderer:${level}] ${message}`);
    });
    win.webContents.once("did-finish-load", () => {
      setTimeout(async () => {
        const img = await win!.webContents.capturePage();
        writeFileSync(smokeOut, img.toPNG());
        console.log(`[smoke] screenshot written to ${smokeOut}`);
        app.quit();
      }, 6000);
    });
  }
}

/* ---------- app:// protocol: serve the built renderer ---------- */
function registerAppProtocol() {
  protocol.handle("app", async (request) => {
    const { pathname } = new URL(request.url);
    let rel = decodeURIComponent(pathname).replace(/^\/+/, "") || "index.html";
    const filePath = normalize(join(RENDERER_DIR, rel));
    if (!filePath.startsWith(RENDERER_DIR + sep) && filePath !== RENDERER_DIR) {
      return new Response("Forbidden", { status: 403 });
    }
    const res = await net.fetch(pathToFileURL(filePath).toString());
    if (rel.endsWith(".html")) {
      const headers = new Headers(res.headers);
      headers.set("Content-Security-Policy", CSP);
      headers.set("Content-Type", "text/html; charset=utf-8");
      return new Response(res.body, { status: res.status, headers });
    }
    return res;
  });
}

/* ---------- Window controls ---------- */
ipcMain.on("window:minimize", () => win?.minimize());
ipcMain.on("window:toggle-maximize", () => (win?.isMaximized() ? win.unmaximize() : win?.maximize()));
ipcMain.on("window:close", () => win?.close());
ipcMain.handle("window:is-maximized", () => win?.isMaximized() ?? false);
ipcMain.on("window:flash", () => {
  if (win && !win.isFocused()) win.flashFrame(true);
});
ipcMain.on("window:show", () => {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
});
ipcMain.handle("app:version", () => app.getVersion());

/* ---------- Power state for presence (sleep / lock / idle) ---------- */
ipcMain.handle("power:idle-seconds", () => powerMonitor.getSystemIdleTime());
const sendPower = (state: "suspend" | "resume" | "lock" | "unlock") => win?.webContents.send("power", state);
app.whenReady().then(() => {
  powerMonitor.on("suspend", () => sendPower("suspend"));
  powerMonitor.on("resume", () => sendPower("resume"));
  powerMonitor.on("lock-screen", () => sendPower("lock"));
  powerMonitor.on("unlock-screen", () => sendPower("unlock"));
});
ipcMain.handle("shell:open-external", (_e, url: string) => {
  if (isSafeExternal(url)) return shell.openExternal(url);
});

/* ---------- Google sign-in via system browser + loopback ---------- */
let activeAuthServer: Server | null = null;

ipcMain.handle("auth:google", () => {
  activeAuthServer?.close();
  const state = randomBytes(24).toString("hex");

  return new Promise<{ idToken: string | null; accessToken: string | null }>((resolve, reject) => {
    const page = (title: string, body: string) =>
      `<!doctype html><meta charset="utf-8"><title>${title}</title><style>body{margin:0;height:100vh;display:grid;place-items:center;background:#07080d;color:#f4f5fb;font:16px/1.5 system-ui,-apple-system,Segoe UI,sans-serif}main{text-align:center;max-width:420px;padding:40px;border-radius:24px;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.12)}h1{font-size:22px;margin:0 0 8px}p{opacity:.7;margin:0}</style><main><h1>${title}</h1><p>${body}</p></main>`;

    const server = createServer((req, res) => {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      if (url.pathname !== "/callback") {
        res.writeHead(404).end();
        return;
      }
      const finish = (params: URLSearchParams) => {
        if (params.get("state") !== state) {
          res.writeHead(400, { "Content-Type": "text/html; charset=utf-8" });
          res.end(page("Sign-in link expired", "Start Google sign-in again from the Chatify app."));
          return;
        }
        const idToken = params.get("id_token");
        const accessToken = params.get("access_token");
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(page("You're signed in", "You can close this tab and return to Chatify."));
        cleanup();
        if (!idToken && !accessToken) reject(new Error("Google didn't return a credential."));
        else resolve({ idToken, accessToken });
        if (win) {
          if (win.isMinimized()) win.restore();
          win.focus();
        }
      };
      if (req.method === "POST") {
        let body = "";
        req.on("data", (c) => {
          body += c;
          if (body.length > 64_000) req.destroy();
        });
        req.on("end", () => finish(new URLSearchParams(body)));
      } else {
        finish(url.searchParams);
      }
    });

    const timeout = setTimeout(() => {
      cleanup();
      reject(new Error("Google sign-in timed out. Please try again."));
    }, 5 * 60_000);

    function cleanup() {
      clearTimeout(timeout);
      server.close();
      if (activeAuthServer === server) activeAuthServer = null;
    }

    activeAuthServer = server;
    server.on("error", (err) => {
      cleanup();
      reject(err);
    });
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      void shell.openExternal(`${WEB_URL}/auth?port=${port}&state=${state}`);
    });
  });
});

ipcMain.handle("auth:cancel-google", () => {
  activeAuthServer?.close();
  activeAuthServer = null;
});

/* ---------- Link previews (fetched in main to avoid CORS) ---------- */
const previewCache = new Map<string, LinkPreview | null>();
type LinkPreview = { url: string; title: string; description?: string; image?: string; siteName?: string };

function isBlockedHost(hostname: string) {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local") || h.endsWith(".internal")) return true;
  if (/^(127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(h)) return true;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(h)) return true;
  if (h === "::1" || h.startsWith("fc") || h.startsWith("fd") || h.startsWith("fe80")) return true;
  return false;
}

function decodeEntities(s: string) {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .trim();
}

function metaContent(html: string, key: string) {
  const re1 = new RegExp(`<meta[^>]+(?:property|name)=["']${key}["'][^>]*content=["']([^"']*)["']`, "i");
  const re2 = new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name)=["']${key}["']`, "i");
  const m = html.match(re1) ?? html.match(re2);
  return m ? decodeEntities(m[1]) : undefined;
}

ipcMain.handle("link:preview", async (_e, rawUrl: string): Promise<LinkPreview | null> => {
  if (previewCache.has(rawUrl)) return previewCache.get(rawUrl)!;
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }
  if (!/^https?:$/.test(url.protocol) || isBlockedHost(url.hostname)) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const res = await net.fetch(url.toString(), {
      signal: controller.signal,
      headers: { "User-Agent": "Mozilla/5.0 (compatible; ChatifyLinkPreview/1.0)", Accept: "text/html" },
    });
    if (!res.ok || !(res.headers.get("content-type") ?? "").includes("text/html") || !res.body) {
      previewCache.set(rawUrl, null);
      return null;
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let html = "";
    while (html.length < 400_000) {
      const { done, value } = await reader.read();
      if (done) break;
      html += decoder.decode(value, { stream: true });
      if (/<\/head>/i.test(html)) break;
    }
    void reader.cancel().catch(() => {});
    const title = metaContent(html, "og:title") ?? metaContent(html, "twitter:title") ?? decodeEntities(html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1] ?? "");
    if (!title) {
      previewCache.set(rawUrl, null);
      return null;
    }
    let image = metaContent(html, "og:image") ?? metaContent(html, "twitter:image");
    if (image) {
      try {
        const abs = new URL(image, url);
        image = abs.protocol === "https:" ? abs.toString() : undefined;
      } catch {
        image = undefined;
      }
    }
    const preview: LinkPreview = {
      url: url.toString(),
      title: title.slice(0, 200),
      description: metaContent(html, "og:description") ?? metaContent(html, "description"),
      image,
      siteName: metaContent(html, "og:site_name") ?? url.hostname.replace(/^www\./, ""),
    };
    if (preview.description) preview.description = preview.description.slice(0, 300);
    previewCache.set(rawUrl, preview);
    return preview;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
});

/* ---------- Lifecycle ---------- */
app.on("second-instance", (_e, argv) => {
  const link = findDeepLink(argv);
  if (link) deliverDeepLink(link);
  if (win) {
    if (win.isMinimized()) win.restore();
    win.focus();
  }
});

app.whenReady().then(() => {
  registerAppProtocol();
  // Deny every permission request except notifications and clipboard writes.
  session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => {
    cb(permission === "notifications" || permission === "clipboard-sanitized-write");
  });
  createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  activeAuthServer?.close();
  if (process.platform !== "darwin") app.quit();
});
