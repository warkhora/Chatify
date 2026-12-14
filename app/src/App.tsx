import { onAuthStateChanged, signOut, type User } from "firebase/auth";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import { useEffect, useState } from "react";
import { AuthScreen } from "./components/AuthScreen";
import { Ambient, LiquidGlassDefs, TitleBar } from "./components/Chrome";
import { LockIcon, TrashIcon } from "./components/Icons";
import { Onboarding } from "./components/Onboarding";
import { ToastProvider } from "./components/Toasts";
import { Workspace } from "./components/Workspace";
import { syncOwnerRecord } from "./lib/admin";
import { auth } from "./lib/firebase";
import { usePrefs } from "./lib/prefs";
import { cancelDeletion, ensurePrivateAccount, purgeAccount } from "./lib/profile";
import { useUser } from "./lib/store";
import type { PrivateAccount } from "./lib/types";
import { ThemeProvider } from "./theme/ThemeProvider";
import { formatLongDate } from "./lib/format";

type Phase = "loading" | "auth" | "account" | "restore" | "purging" | "error";

function Splash({ message }: { message?: string }) {
  return (
    <div className="splash">
      {message ? (
        <p className="error-text">{message}</p>
      ) : (
        <motion.div className="logo" animate={{ scale: [1, 1.08, 1], rotate: [0, 6, 0] }} transition={{ duration: 1.6, repeat: Infinity, ease: [0.22, 1, 0.36, 1] }} />
      )}
    </div>
  );
}

function Gate({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <div className="auth-wrap">
      <motion.div className="auth-card glass specular gate" initial={{ opacity: 0, y: 16, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}>
        <div className="gate-icon">{icon}</div>
        <h1>{title}</h1>
        {children}
      </motion.div>
    </div>
  );
}

function RestoreScreen({ user, account, onRestored }: { user: User; account: PrivateAccount; onRestored: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const when = account.deletionScheduledAt?.toDate();
  return (
    <Gate icon={<TrashIcon width={28} height={28} />} title="Your account is scheduled for deletion">
      <p className="sub">
        Everything will be permanently erased on <b>{when && formatLongDate(when)}</b>. Until then your profile is hidden. Changed your mind?
      </p>
      {error && <p className="error-text">{error}</p>}
      <button
        className="btn primary block"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            await cancelDeletion(user.uid);
            onRestored();
          } catch {
            setError("Couldn't restore your account. Try again.");
            setBusy(false);
          }
        }}
      >
        {busy ? "Restoring…" : "Keep my account"}
      </button>
      <button className="btn secondary block" onClick={() => void signOut(auth)}>
        Sign out and keep the deletion
      </button>
    </Gate>
  );
}

function AccountGate({ user, onWorkspace }: { user: User; onWorkspace: (v: boolean) => void }) {
  const profile = useUser(user.uid);
  const [onboarded, setOnboarded] = useState(false);
  // Once onboarding starts it stays mounted until it reports success, so an optimistic
  // (then rejected) write can't flash the workspace and wipe what the user entered.
  const [onboarding, setOnboarding] = useState(false);
  const needsOnboarding = profile !== undefined && profile?.status !== "banned" && !profile?.username;
  useEffect(() => {
    if (needsOnboarding) setOnboarding(true);
  }, [needsOnboarding]);
  if (profile === undefined) return <Splash />;
  if (profile?.status === "banned") {
    return (
      <Gate icon={<LockIcon width={28} height={28} />} title="Your account is suspended">
        <p className="sub">This account was suspended by the Chatify team for breaking the community rules. If you think this is a mistake, contact support from the website.</p>
        <button className="btn secondary block" onClick={() => void signOut(auth)}>
          Sign out
        </button>
      </Gate>
    );
  }
  if ((onboarding && !onboarded) || !profile || !profile.username) {
    if (onboarded) return <Splash />;
    return <Onboarding user={user} onDone={() => setOnboarded(true)} onSignOut={() => void signOut(auth)} />;
  }
  return <WorkspaceMount me={profile} user={user} onWorkspace={onWorkspace} />;
}

function WorkspaceMount({ me, user, onWorkspace }: { me: NonNullable<ReturnType<typeof useUser>>; user: User; onWorkspace: (v: boolean) => void }) {
  useEffect(() => {
    onWorkspace(true);
    return () => onWorkspace(false);
  }, [onWorkspace]);
  return <Workspace me={me} user={user} />;
}

function Root() {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [phase, setPhase] = useState<Phase>("loading");
  const [account, setAccount] = useState<PrivateAccount | null>(null);
  const [error, setError] = useState("");

  useEffect(() => onAuthStateChanged(auth, setUser), []);

  useEffect(() => {
    setAccount(null);
    setError("");
    if (user === undefined) return setPhase("loading");
    if (!user) return setPhase("auth");
    setPhase("loading");
    let alive = true;
    (async () => {
      await syncOwnerRecord(user).catch(() => {});
      const acct = await ensurePrivateAccount(user);
      if (!alive) return;
      setAccount(acct);
      const due = acct.deletionScheduledAt?.toMillis();
      if (due && due <= Date.now()) {
        setPhase("purging");
        await purgeAccount(user);
        return;
      }
      setPhase(due ? "restore" : "account");
    })().catch(() => {
      if (!alive) return;
      setError("We couldn't load your account. Check your connection and restart Chatify.");
      setPhase("error");
    });
    return () => {
      alive = false;
    };
  }, [user]);

  const showChrome = phase !== "account";
  return (
    <div className="shell">
      <AnimatePresence mode="wait">
        <motion.div key={phase} style={{ display: "contents" }} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.3 }}>
          {showChrome && <TitleBar />}
          {phase === "auth" && <AuthScreen />}
          {phase === "loading" && <Splash />}
          {phase === "error" && <Splash message={error} />}
          {phase === "purging" && <Splash message="Your 14-day grace period has ended. Deleting your account…" />}
          {phase === "restore" && user && account && <RestoreScreen user={user} account={account} onRestored={() => setPhase("account")} />}
          {phase === "account" && user && <AccountGateWithChrome user={user} />}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

/** Onboarding and gates need the title bar; the workspace renders its own. */
function AccountGateWithChrome({ user }: { user: User }) {
  const [inWorkspace, setInWorkspace] = useState(false);
  return (
    <>
      {!inWorkspace && <TitleBar />}
      <AccountGate user={user} onWorkspace={setInWorkspace} />
    </>
  );
}

function Motion({ children }: { children: React.ReactNode }) {
  const prefs = usePrefs();
  return (
    <MotionConfig reducedMotion={prefs.reduceMotion ? "always" : "user"} transition={{ ease: [0.22, 1, 0.36, 1] }}>
      {children}
    </MotionConfig>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <Motion>
        <ToastProvider>
          <LiquidGlassDefs />
          <Ambient />
          <Root />
        </ToastProvider>
      </Motion>
    </ThemeProvider>
  );
}
