# Chatify

Fast, content-first, distraction-free desktop chat. Electron + React on the desktop, Firebase (`webify-studio`) for auth and real-time data, GitHub Releases for distribution, and a download website on Vercel.

- **Website:** https://chatify-desktop.vercel.app
- **Download:** [latest Windows installer](https://github.com/warkhora/Chatify/releases/latest/download/Chatify-Setup.exe)

## Repository layout

| Path | What it is |
|---|---|
| `app/` | Electron desktop app (React + TypeScript + Vite + Motion). Packaged with electron-builder. |
| `web/` | Download website (React + Vite + Motion) and the Google sign-in bridge page (`/auth`). Deployed to Vercel. |
| `firestore.rules` | **Source of truth** for Firestore security rules on `webify-studio`. |
| `storage.rules` | Cloud Storage rules, ready for when Storage is enabled. |
| `firebase.json` / `.firebaserc` | Firebase CLI config, pinned to `webify-studio`. |

`app/` and `web/` are independent: each has its own `package.json`, and neither imports from the other.

## Desktop app

```sh
cd app
npm install
npm run dev        # Vite + Electron with hot reload
npm run build      # typecheck + production bundles
npm run dist       # Windows NSIS installer -> app/release/Chatify-Setup.exe
```

Architecture notes:

- **Security:** `contextIsolation`, `sandbox`, no `nodeIntegration`; the renderer talks to the main process only through `electron/preload.ts`. The production renderer is served over a custom `app://` protocol with a strict Content-Security-Policy.
- **Google sign-in:** the app opens `https://chatify-desktop.vercel.app/auth` in the system browser with a one-time loopback port and state. The page signs in with Google and posts the credential back to `127.0.0.1`, and the app finishes with `signInWithCredential`. No Electron pop-ups are involved.
- **Presence** is heartbeat-based (`presence/{uid}` every 60 s; stale after 2.5 min).
- **Attachments** upload to Firebase Storage when it's enabled, otherwise files up to 700 KB are stored inline in Firestore.

## Data model and rules workflow

Every Firestore path the app uses is documented at the top of `firestore.rules`. When a feature adds or changes a collection, update the rules in the same change, then deploy:

```sh
firebase deploy --only firestore:rules
```

The rules deny everything by default; each path is opened explicitly and every write is shape-checked.

## Website

```sh
cd web
npm install
npm run dev
```

The Vercel project `chatify` has its root directory set to `web/`, so pushes to `main` deploy automatically. Manual deploy from the repo root: `vercel deploy --prod`.

## Releasing

1. Bump `version` in `app/package.json`.
2. `cd app && npm run dist`
3. `gh release create vX.Y.Z app/release/Chatify-Setup.exe --title "Chatify X.Y.Z" --notes "…"`

The website's download button always resolves to the latest release's `.exe`.
