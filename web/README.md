# Chatify — website (`/web`)

Product and download site, live at https://chatify-desktop.vercel.app.

- `index.html` / `src/App.tsx`: the landing page, with the interactive mini-chat, the theme playground (angle dial and backdrop modes), and invite links at `/invite/CODE`.
- `src/downloads.tsx`: reads the latest GitHub Release, detects the visitor's OS for the main button, and lists every installer with first-launch notes.
- `src/showcase.tsx`: interactive demos of servers, group chats, Name Tags, custom emoji and profile cards.
- `auth.html` / `src/auth.tsx`: the Google sign-in bridge (`/auth`) used by the desktop app.

```sh
npm install
npm run dev
npm run build
```

Deployed by the Vercel project `chatify` (root directory `web/`). If the CLI isn't available, run `npm run build` and upload the contents of `dist/`.
