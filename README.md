# Chatify

Desktop chat app built with Electron and backed by Firebase (`webify-studio`).
Builds are distributed through GitHub Releases, and a small download website is hosted on Vercel.

## Repository layout

| Path | What it is |
|---|---|
| `app/` | Electron desktop app (Chatify client). Built and released via GitHub Releases. |
| `web/` | Download website deployed to Vercel. Links to the latest GitHub Release. |
| `firestore.rules` | **Source of truth** for Firestore security rules on `webify-studio`. |
| `firestore.indexes.json` | Firestore composite indexes. |
| `firebase.json` / `.firebaserc` | Firebase CLI config, pinned to project `webify-studio`. |

`app/` and `web/` are independent: each has its own `package.json` and dependencies, and neither imports from the other.

## Firestore rules workflow

Every time a feature adds or changes a Firestore collection, update `firestore.rules` in the same change, then deploy:

```sh
firebase deploy --only firestore:rules
```

The rules start from **deny everything**; each collection must be opened explicitly.

## Website deploys

Deploy `web/` with the Vercel CLI (`vercel` from inside `web/`). If the CLI is unavailable, zip the contents of `web/` and upload them manually.
