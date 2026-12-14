# Chatify

Fast, content-first, distraction-free desktop chat. Electron + React on the desktop, Firebase (`webify-studio`) for auth and real-time data, GitHub Releases for distribution, and a download website on Vercel.

- **Website:** https://chatify-desktop.vercel.app
- **Download:** [latest release](https://github.com/warkhora/Chatify/releases/latest): Windows (`Chatify-Setup.exe`), macOS (Apple Silicon and Intel `.dmg` / `.zip`), Linux (`.AppImage` / `.deb`)

## What's in 2.0

- **Onboarding** after sign-up: unique `@username` (checked live against `/usernames`), styled display name (font + color or 1–4 color gradient), avatar and banner (uploaded and compressed, or presets). Email stays private in `/usersPrivate`.
- **Servers** with icon, banner, description, channels, invite links (`chatify://invite/CODE` or `https://chatify-desktop.vercel.app/invite/CODE`), roles and moderators, and a per-server message rate limit (default 96/min, 10–256) enforced in the client and in the rules.
- **Group chats** of 2–10 people with name, icon, typing indicators and unread counts.
- **Name Tags** (2–6 characters, gradient and icon) that members collect and equip, plus **custom emoji** for users and servers, `:shortcodes:` and reactions.
- **Profile cards**, a **360° theme creator** (Light Tint, Dark Tint, Pure Color), settings, 14-day account deletion, support tickets and an admin panel.
- **Privacy guarantee:** nobody, including admins and the owner, can read DMs or group chats. This is enforced in `firestore.rules` and covered by `tests/rules.test.mjs`.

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
npm run dist:mac   # macOS dmg + zip, arm64 and x64 (run on a Mac)
npm run dist:linux # AppImage + deb (run on Linux)
```

Local testing against the Firebase emulators (never production): put `VITE_FIREBASE_EMULATORS=1` in `app/.env.emulator`, start the emulators with `firebase emulators:start --only auth,firestore,storage --project demo-chatify`, then run `npx vite --mode emulator`.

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

The rules deny everything by default; each path is opened explicitly and every write is shape-checked. Test them against the emulator before deploying:

```sh
cd tests && npm install && cd ..
firebase emulators:exec --only firestore --project demo-chatify "node --test tests/rules.test.mjs"
```

## Website

```sh
cd web
npm install
npm run dev
```

The Vercel project `chatify` has its root directory set to `web/`, so pushes to `main` deploy automatically. Manual deploy from the repo root: `vercel deploy --prod`.

## Releasing

1. Bump `version` in `app/package.json` and commit.
2. `gh release create vX.Y.Z --title "Chatify X.Y.Z" --notes "…"` (optionally attach a locally built `app/release/Chatify-Setup.exe`).
3. `.github/workflows/release.yml` then builds Windows, macOS and Linux on native GitHub runners and attaches every installer to the release. It can also be started by hand from the Actions tab with a tag.

The website reads the latest release from the GitHub API, picks the right installer for the visitor's OS, and lists all the others. macOS and Linux builds are unsigned, so the site shows first-launch notes for Gatekeeper and SmartScreen.
