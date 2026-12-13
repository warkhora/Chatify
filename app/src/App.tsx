import { onAuthStateChanged, type User } from "firebase/auth";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import { useEffect, useState } from "react";
import { AuthScreen } from "./components/AuthScreen";
import { Ambient, LiquidGlassDefs, TitleBar } from "./components/Chrome";
import { ToastProvider } from "./components/Toasts";
import { Workspace } from "./components/Workspace";
import { ensureProfile, watchUsers } from "./lib/chat";
import { auth } from "./lib/firebase";
import { takePendingDisplayName } from "./lib/session";
import type { UserProfile } from "./lib/types";
import { ThemeProvider } from "./theme/ThemeProvider";

function Root() {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [users, setUsers] = useState<Map<string, UserProfile>>(new Map());
  const [profileReady, setProfileReady] = useState(false);
  const [profileError, setProfileError] = useState("");

  useEffect(() => onAuthStateChanged(auth, setUser), []);

  useEffect(() => {
    setProfileReady(false);
    setProfileError("");
    if (!user) return;
    const fallback = user.displayName || user.email?.split("@")[0] || "New user";
    const name = takePendingDisplayName() ?? fallback;
    ensureProfile(user.uid, name, user.photoURL)
      .then(() => setProfileReady(true))
      .catch(() => setProfileError("We couldn't load your profile. Check your connection and restart Chatify."));
    return watchUsers(setUsers);
  }, [user]);

  const me = user ? users.get(user.uid) : undefined;
  const state = user === undefined ? "loading" : !user ? "auth" : me && profileReady ? "app" : "loading";

  return (
    <div className="shell">
      <AnimatePresence mode="wait">
        {state === "app" && me ? (
          <motion.div key="app" style={{ display: "contents" }} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <Workspace me={me} users={users} />
          </motion.div>
        ) : (
          <motion.div key={state} style={{ display: "contents" }} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.3 }}>
            <TitleBar />
            {state === "auth" ? (
              <AuthScreen />
            ) : (
              <div className="splash">
                {profileError ? (
                  <p className="error-text">{profileError}</p>
                ) : (
                  <motion.div className="logo" animate={{ scale: [1, 1.08, 1], rotate: [0, 6, 0] }} transition={{ duration: 1.6, repeat: Infinity, ease: [0.22, 1, 0.36, 1] }} />
                )}
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <MotionConfig reducedMotion="user" transition={{ ease: [0.22, 1, 0.36, 1] }}>
        <ToastProvider>
          <LiquidGlassDefs />
          <Ambient />
          <Root />
        </ToastProvider>
      </MotionConfig>
    </ThemeProvider>
  );
}
