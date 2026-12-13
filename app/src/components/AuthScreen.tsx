import { AnimatePresence, motion } from "motion/react";
import { useState, type FormEvent } from "react";
import {
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  sendPasswordResetEmail,
  signInWithCredential,
  signInWithEmailAndPassword,
  signInWithPopup,
  updateProfile,
} from "firebase/auth";
import { auth } from "../lib/firebase";
import { setPendingDisplayName } from "../lib/session";
import { GoogleIcon } from "./Icons";

type Mode = "signin" | "signup" | "reset";
const EASE = [0.22, 1, 0.36, 1] as const;

export function friendlyAuthError(err: unknown): string {
  const code = (err as { code?: string })?.code ?? "";
  const map: Record<string, string> = {
    "auth/invalid-email": "That email address doesn't look right.",
    "auth/missing-email": "Enter your email address.",
    "auth/missing-password": "Enter your password.",
    "auth/invalid-credential": "Email or password is incorrect.",
    "auth/wrong-password": "Email or password is incorrect.",
    "auth/user-not-found": "No account uses that email yet.",
    "auth/email-already-in-use": "An account with that email already exists. Try signing in.",
    "auth/weak-password": "Use at least 8 characters for your password.",
    "auth/too-many-requests": "Too many attempts. Wait a moment and try again.",
    "auth/network-request-failed": "You appear to be offline. Check your connection.",
    "auth/popup-closed-by-user": "Google sign-in was closed before it finished.",
    "auth/user-disabled": "This account has been disabled.",
    "auth/account-exists-with-different-credential": "This email is already registered with a password. Sign in with email instead.",
  };
  if (map[code]) return map[code];
  if (err instanceof Error && err.message && !err.message.startsWith("Firebase")) return err.message;
  return "Something went wrong. Please try again.";
}

const previewBubbles = [
  { who: "Ava", text: "Shipped the new onboarding 🚀", mine: false },
  { who: "You", text: "Looks incredible. Merging now.", mine: true },
  { who: "Leo", text: "That gradient though ✨", mine: false },
];

export function AuthScreen() {
  const [mode, setMode] = useState<Mode>("signin");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState<"" | "email" | "google">("");
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");

  const switchMode = (m: Mode) => {
    setMode(m);
    setError("");
    setInfo("");
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setInfo("");
    if (mode === "signup" && name.trim().length < 2) {
      setError("Choose a display name with at least 2 characters.");
      return;
    }
    if (mode === "signup" && password.length < 8) {
      setError("Use at least 8 characters for your password.");
      return;
    }
    setBusy("email");
    try {
      if (mode === "signin") {
        await signInWithEmailAndPassword(auth, email.trim(), password);
      } else if (mode === "signup") {
        setPendingDisplayName(name.trim());
        const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
        await updateProfile(cred.user, { displayName: name.trim() });
      } else {
        await sendPasswordResetEmail(auth, email.trim());
        setInfo("Check your inbox for a link to reset your password.");
      }
    } catch (err) {
      setError(friendlyAuthError(err));
    } finally {
      setBusy("");
    }
  }

  async function google() {
    setError("");
    setInfo("");
    setBusy("google");
    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: "select_account" });
      if (window.chatify) {
        setInfo("Finish signing in with Google in your browser…");
        const { idToken, accessToken } = await window.chatify.auth.google();
        await signInWithCredential(auth, GoogleAuthProvider.credential(idToken, accessToken));
      } else {
        await signInWithPopup(auth, provider);
      }
    } catch (err) {
      setError(friendlyAuthError(err));
      setInfo("");
    } finally {
      setBusy("");
    }
  }

  function cancelGoogle() {
    void window.chatify?.auth.cancelGoogle();
    setBusy("");
    setInfo("");
  }

  const title = mode === "signin" ? "Welcome back" : mode === "signup" ? "Create your account" : "Reset your password";
  const sub =
    mode === "signin"
      ? "Sign in to pick up right where you left off."
      : mode === "signup"
        ? "It takes ten seconds. No clutter, no paywalls."
        : "We'll email you a secure link to choose a new password.";

  return (
    <div className="auth">
      <motion.section
        className="auth-hero glass specular"
        initial={{ opacity: 0, y: 18 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.9, ease: EASE }}
      >
        <div className="float">
          {previewBubbles.map((b, i) => (
            <motion.div
              key={b.text}
              className={`msg-row first ${b.mine ? "mine" : ""}`}
              style={{ alignSelf: b.mine ? "flex-end" : "flex-start", margin: 0 }}
              initial={{ opacity: 0, y: 16, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ delay: 0.35 + i * 0.18, type: "spring", stiffness: 380, damping: 30 }}
            >
              <div className="msg-body">
                <div className="msg-meta">
                  <span className="author">{b.who}</span>
                </div>
                <div className="bubble">{b.text}</div>
              </div>
            </motion.div>
          ))}
        </div>
        <h1>
          Conversations,
          <br />
          <span className="grad">beautifully fast.</span>
        </h1>
        <p>Chatify is a content-first desktop chat built for speed, focus, and a little bit of joy.</p>
        <div className="chips">
          <span className="chip">Real-time everything</span>
          <span className="chip">Liquid Glass design</span>
          <span className="chip">Gradient themes</span>
          <span className="chip">Zero bloat</span>
        </div>
      </motion.section>

      <div className="auth-card-wrap">
        <motion.div
          className="auth-card glass specular liquid"
          initial={{ opacity: 0, y: 24, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.8, delay: 0.1, ease: EASE }}
        >
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={mode}
              initial={{ opacity: 0, x: 14 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -14 }}
              transition={{ duration: 0.32, ease: EASE }}
            >
              <h2>{title}</h2>
              <p className="sub">{sub}</p>

              {mode !== "reset" && (
                <>
                  {busy === "google" ? (
                    <button type="button" className="btn secondary" onClick={cancelGoogle}>
                      Cancel Google sign-in
                    </button>
                  ) : (
                    <motion.button
                      type="button"
                      className="btn google-btn"
                      onClick={google}
                      disabled={!!busy}
                      whileHover={{ y: -1 }}
                      whileTap={{ scale: 0.98 }}
                    >
                      <GoogleIcon /> Continue with Google
                    </motion.button>
                  )}
                  <div className="or">or use email</div>
                </>
              )}

              <form onSubmit={submit} noValidate>
                {mode === "signup" && (
                  <div className="field">
                    <label htmlFor="name">Display name</label>
                    <input id="name" className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} autoComplete="nickname" placeholder="How others will see you" />
                  </div>
                )}
                <div className="field">
                  <label htmlFor="email">Email</label>
                  <input id="email" className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" placeholder="you@example.com" />
                </div>
                {mode !== "reset" && (
                  <div className="field">
                    <label htmlFor="password" style={{ display: "flex", justifyContent: "space-between" }}>
                      Password
                      {mode === "signin" && (
                        <button type="button" className="link-btn" style={{ fontSize: 12 }} onClick={() => switchMode("reset")}>
                          Forgot password?
                        </button>
                      )}
                    </label>
                    <input
                      id="password"
                      className="input"
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      autoComplete={mode === "signup" ? "new-password" : "current-password"}
                      placeholder={mode === "signup" ? "At least 8 characters" : "Your password"}
                    />
                  </div>
                )}

                <AnimatePresence>
                  {error && (
                    <motion.p className="error-text" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }}>
                      {error}
                    </motion.p>
                  )}
                  {info && (
                    <motion.p className="info-text" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }}>
                      {info}
                    </motion.p>
                  )}
                </AnimatePresence>

                <motion.button className="btn primary" type="submit" disabled={!!busy} style={{ marginTop: 14 }} whileHover={{ y: -1 }} whileTap={{ scale: 0.98 }}>
                  {busy === "email" ? "Just a moment…" : mode === "signin" ? "Sign in" : mode === "signup" ? "Create account" : "Send reset link"}
                </motion.button>
              </form>

              <div className="switch">
                {mode === "signin" && (
                  <>
                    New to Chatify?{" "}
                    <button className="link-btn" onClick={() => switchMode("signup")}>
                      Create an account
                    </button>
                  </>
                )}
                {mode === "signup" && (
                  <>
                    Already have an account?{" "}
                    <button className="link-btn" onClick={() => switchMode("signin")}>
                      Sign in
                    </button>
                  </>
                )}
                {mode === "reset" && (
                  <button className="link-btn" onClick={() => switchMode("signin")}>
                    Back to sign in
                  </button>
                )}
              </div>
            </motion.div>
          </AnimatePresence>
        </motion.div>
      </div>
    </div>
  );
}
