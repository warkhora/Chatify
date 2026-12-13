/**
 * Google sign-in bridge for the Chatify desktop app.
 *
 * The app opens this page in the user's normal browser with a one-time
 * loopback port and state. After Google sign-in, the Google credential is
 * posted straight back to the app on 127.0.0.1, which completes sign-in with
 * Firebase `signInWithCredential`. Nothing is stored in this browser.
 */
import { StrictMode, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { motion } from "motion/react";
import { initializeApp } from "firebase/app";
import { browserPopupRedirectResolver, GoogleAuthProvider, inMemoryPersistence, initializeAuth, signInWithPopup, signOut } from "firebase/auth";
import "./styles.css";

const app = initializeApp({
  apiKey: "AIzaSyDPW-AGqfZH3VunwghOQJ7iVmRIOgyIAXk",
  authDomain: "webify-studio.firebaseapp.com",
  projectId: "webify-studio",
  storageBucket: "webify-studio.firebasestorage.app",
  messagingSenderId: "775459076510",
  appId: "1:775459076510:web:bb23524ca0c78052403e8f",
  measurementId: "G-WV96N9KKEP",
});
const auth = initializeAuth(app, { persistence: inMemoryPersistence, popupRedirectResolver: browserPopupRedirectResolver });

const GoogleIcon = () => (
  <svg viewBox="0 0 48 48" aria-hidden="true">
    <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34.1 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
    <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34.1 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
    <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
    <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
  </svg>
);

function postToApp(port: number, fields: Record<string, string>) {
  const form = document.createElement("form");
  form.method = "POST";
  form.action = `http://127.0.0.1:${port}/callback`;
  for (const [k, v] of Object.entries(fields)) {
    const input = document.createElement("input");
    input.type = "hidden";
    input.name = k;
    input.value = v;
    form.appendChild(input);
  }
  document.body.appendChild(form);
  form.submit();
}

function AuthBridge() {
  const params = useMemo(() => new URLSearchParams(location.search), []);
  const port = Number(params.get("port"));
  const state = params.get("state") ?? "";
  const valid = Number.isInteger(port) && port >= 1024 && port <= 65535 && /^[a-f0-9]{32,128}$/.test(state);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  async function go() {
    setBusy(true);
    setError("");
    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: "select_account" });
      const result = await signInWithPopup(auth, provider);
      const cred = GoogleAuthProvider.credentialFromResult(result);
      await signOut(auth);
      if (!cred?.idToken && !cred?.accessToken) throw new Error("Google didn't return a credential.");
      setDone(true);
      postToApp(port, { id_token: cred.idToken ?? "", access_token: cred.accessToken ?? "", state });
    } catch (err) {
      const code = (err as { code?: string }).code;
      setError(
        code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request"
          ? "The Google window was closed. Try again when you're ready."
          : code === "auth/popup-blocked"
            ? "Your browser blocked the Google pop-up. Allow pop-ups for this site and try again."
            : "Sign-in didn't complete. Please try again.",
      );
      setBusy(false);
    }
  }

  return (
    <>
      <div className="mesh" aria-hidden="true">
        <i />
        <i />
        <i />
        <i />
        <div className="veil" />
      </div>
      <main className="auth-page">
        <motion.div className="auth-card glass specular" initial={{ opacity: 0, y: 20, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }}>
          <img src="/favicon.svg" alt="" />
          {!valid ? (
            <>
              <h1>Open this from Chatify</h1>
              <p>This page finishes Google sign-in for the Chatify desktop app. Start from “Continue with Google” inside the app.</p>
              <a className="btn secondary" href="/">
                Go to the Chatify homepage
              </a>
            </>
          ) : done ? (
            <>
              <h1>Returning to Chatify…</h1>
              <p>You can close this tab once the app shows you're signed in.</p>
            </>
          ) : (
            <>
              <h1>Sign in to Chatify</h1>
              <p>Continue with your Google account. You'll be sent straight back to the desktop app.</p>
              <button className="google" onClick={go} disabled={busy}>
                <GoogleIcon /> {busy ? "Waiting for Google…" : "Continue with Google"}
              </button>
              {error && <div className="err">{error}</div>}
              <div className="fine">Your Google credential goes only to the Chatify app running on this computer.</div>
            </>
          )}
        </motion.div>
      </main>
    </>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <AuthBridge />
  </StrictMode>,
);
