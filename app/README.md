# Chatify — desktop app (`/app`)

Electron + React + TypeScript client for Chatify.

```sh
npm install
npm run dev     # hot-reloading dev build
npm run build   # typecheck + bundles (dist/, dist-electron/)
npm run dist    # Windows installer in release/
```

| Path | Purpose |
|---|---|
| `electron/main.ts` | Window, `app://` protocol + CSP, window controls, Google loopback sign-in, link previews |
| `electron/preload.ts` | The only bridge the renderer can use (`window.chatify`) |
| `src/lib/` | Firebase setup, Firestore data layer, attachments, emoji data |
| `src/components/` | UI: auth, sidebar, chat view, messages, modals, Quick Switcher |
| `src/theme/` | Gradient theme engine |

Set `CHATIFY_WEB_URL` at build time to point Google sign-in at a different website deployment.
