# Chatify — website (`/web`)

Product and download site, live at https://chatify-desktop.vercel.app.

- `index.html` / `src/App.tsx`: the landing page, with the interactive mini-chat, theme playground, and Windows download (resolved from the latest GitHub Release, with a direct fallback URL).
- `auth.html` / `src/auth.tsx`: the Google sign-in bridge (`/auth`) used by the desktop app.

```sh
npm install
npm run dev
npm run build
```

Deployed by the Vercel project `chatify` (root directory `web/`). If the CLI isn't available, run `npm run build` and upload the contents of `dist/`.
