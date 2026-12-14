# Chatify — desktop app (`/app`)

Electron + React + TypeScript client for Chatify.

```sh
npm install
npm run dev     # hot-reloading dev build
npm run build   # typecheck + bundles (dist/, dist-electron/)
npm run dist        # Windows installer in release/
npm run dist:mac    # macOS dmg + zip (arm64, x64), on a Mac
npm run dist:linux  # AppImage + deb, on Linux
```

CI builds all three platforms from `.github/workflows/release.yml` whenever a GitHub Release is published.

| Path | Purpose |
|---|---|
| `electron/main.ts` | Window, `app://` protocol + CSP, window controls, Google loopback sign-in, link previews |
| `electron/preload.ts` | The only bridge the renderer can use (`window.chatify`) |
| `src/lib/` | Firebase setup (with emulator mode), data layer: profiles and usernames, servers, chats, emoji, admin, image compression, preferences |
| `src/components/` | UI: auth, onboarding, sidebar, chat view, messages, server and group settings, member list, profile cards, settings, theme creator, support, admin panel |
| `src/theme/` | Gradient theme engine: up to 4 stops, 0–360° angle, Light Tint / Dark Tint / Pure Color with automatic readable text |

Set `CHATIFY_WEB_URL` at build time to point Google sign-in at a different website deployment.
