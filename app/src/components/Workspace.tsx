import { signOut } from "firebase/auth";
import { Timestamp } from "firebase/firestore";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ensureDefaultChannels,
  openDm,
  otherMember,
  setPresence,
  watchChannels,
  watchDms,
  watchPresence,
  watchReads,
  watchUnread,
  effectivePresence,
} from "../lib/chat";
import { auth } from "../lib/firebase";
import type { Channel, ConvRef, DirectMessage, Message, Presence, UserProfile } from "../lib/types";
import { convKey, sameConv } from "../lib/types";
import { useTheme } from "../theme/ThemeProvider";
import { THEMES, gradientCss } from "../theme/themes";
import { Avatar } from "./Avatar";
import { ChatView } from "./ChatView";
import { TitleBar } from "./Chrome";
import { HashIcon, LogoutIcon, PaletteIcon, PlusIcon, UserIcon } from "./Icons";
import { NewChannelModal, NewDmModal, ProfileModal, ThemePanel } from "./Modals";
import { QuickSwitcher, type SwitcherItem } from "./QuickSwitcher";
import { Sidebar } from "./Sidebar";
import { useToast } from "./Toasts";

const LAST_CONV_KEY = "chatify.lastConv.v1";
const AWAY_AFTER_MS = 3 * 60_000;

function loadLastConv(): ConvRef {
  try {
    const v = JSON.parse(localStorage.getItem(LAST_CONV_KEY) ?? "null");
    if (v && (v.kind === "channel" || v.kind === "dm") && typeof v.id === "string") return v;
  } catch {
    /* ignore */
  }
  return { kind: "channel", id: "general" };
}

function previewText(m: Message) {
  if (m.text) return m.text.length > 140 ? `${m.text.slice(0, 140)}…` : m.text;
  return m.attachments?.length ? "Sent an attachment" : "New message";
}

export function Workspace({ me, users }: { me: UserProfile; users: Map<string, UserProfile> }) {
  const toast = useToast();
  const { themeId, setTheme } = useTheme();
  const [channels, setChannels] = useState<Channel[]>([]);
  const [dms, setDms] = useState<DirectMessage[]>([]);
  const [presence, setPresenceMap] = useState<Map<string, Presence>>(new Map());
  const [reads, setReads] = useState<Map<string, Timestamp>>(new Map());
  const [unread, setUnread] = useState<Map<string, number>>(new Map());
  const [active, setActive] = useState<ConvRef>(loadLastConv);
  const [focused, setFocused] = useState(document.hasFocus());
  const [myState, setMyState] = useState<Presence["state"]>("online");
  const [modal, setModal] = useState<"" | "channel" | "dm" | "themes" | "profile">("");
  const [switcher, setSwitcher] = useState(false);
  const [notifPerm, setNotifPerm] = useState(typeof Notification !== "undefined" ? Notification.permission : "denied");

  const activeRef = useRef(active);
  const focusedRef = useRef(focused);
  activeRef.current = active;
  focusedRef.current = focused;

  /* ----- Data subscriptions ----- */
  useEffect(() => {
    void ensureDefaultChannels(me.uid);
    const u1 = watchChannels(setChannels);
    const u2 = watchDms(me.uid, setDms);
    const u3 = watchPresence(setPresenceMap);
    const u4 = watchReads(me.uid, setReads);
    return () => {
      u1();
      u2();
      u3();
      u4();
    };
  }, [me.uid]);

  useEffect(() => {
    localStorage.setItem(LAST_CONV_KEY, JSON.stringify(active));
  }, [active]);

  // If the remembered conversation disappeared, fall back to #general.
  useEffect(() => {
    if (active.kind === "channel" && channels.length && !channels.some((c) => c.id === active.id)) setActive({ kind: "channel", id: "general" });
  }, [channels, active]);

  /* ----- Window focus & presence heartbeat ----- */
  useEffect(() => {
    const bridge = window.chatify;
    const onFocus = () => setFocused(true);
    const onBlur = () => setFocused(false);
    window.addEventListener("focus", onFocus);
    window.addEventListener("blur", onBlur);
    const off = bridge?.window.onFocusChange(setFocused);
    return () => {
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("blur", onBlur);
      off?.();
    };
  }, []);

  const lastInput = useRef(Date.now());
  useEffect(() => {
    const bump = () => (lastInput.current = Date.now());
    window.addEventListener("mousemove", bump);
    window.addEventListener("keydown", bump);
    return () => {
      window.removeEventListener("mousemove", bump);
      window.removeEventListener("keydown", bump);
    };
  }, []);

  useEffect(() => {
    const compute = (): Presence["state"] => (Date.now() - lastInput.current > AWAY_AFTER_MS && !focusedRef.current ? "away" : "online");
    const beat = () => {
      const s = compute();
      setMyState(s);
      void setPresence(me.uid, s).catch(() => {});
    };
    beat();
    const t = setInterval(beat, 60_000);
    const goOffline = () => void setPresence(me.uid, "offline").catch(() => {});
    window.addEventListener("beforeunload", goOffline);
    return () => {
      clearInterval(t);
      window.removeEventListener("beforeunload", goOffline);
    };
  }, [me.uid]);

  useEffect(() => {
    if (focused && myState === "away") {
      setMyState("online");
      void setPresence(me.uid, "online").catch(() => {});
    }
  }, [focused, myState, me.uid]);

  /* ----- Unread counts + desktop notifications ----- */
  const convs = useMemo<ConvRef[]>(
    () => [...channels.map((c) => ({ kind: "channel" as const, id: c.id })), ...dms.map((d) => ({ kind: "dm" as const, id: d.id }))],
    [channels, dms],
  );
  const baseline = useMemo(() => me.createdAt ?? Timestamp.now(), [me.createdAt]);
  const onUnreadCount = useCallback((key: string, n: number) => {
    setUnread((prev) => {
      if (prev.get(key) === n) return prev;
      const next = new Map(prev);
      next.set(key, n);
      return next;
    });
  }, []);
  const onFresh = useCallback((c: ConvRef, m: Message) => {
    if (!sameConv(activeRef.current, c) || !focusedRef.current) notify(c, m);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const usersRef = useRef(users);
  usersRef.current = users;
  const channelsRef = useRef(channels);
  channelsRef.current = channels;

  function notify(c: ConvRef, m: Message) {
    window.chatify?.window.flash();
    if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
    const author = usersRef.current.get(m.authorId)?.displayName ?? "Someone";
    const where = c.kind === "channel" ? ` in #${channelsRef.current.find((x) => x.id === c.id)?.name ?? c.id}` : "";
    const n = new Notification(`${author}${where}`, { body: previewText(m), silent: false, tag: convKey(c) });
    n.onclick = () => {
      window.focus();
      setActive(c);
    };
  }

  const enableNotifications = useCallback(() => {
    void Notification.requestPermission().then((p) => {
      setNotifPerm(p);
      toast(p === "granted" ? "Desktop notifications are on." : "Notifications are blocked.");
    });
  }, [toast]);

  /* ----- Navigation helpers ----- */
  const select = useCallback((c: ConvRef) => setActive(c), []);
  const startDm = useCallback(
    async (uid: string) => {
      setModal("");
      try {
        const id = await openDm(me.uid, uid);
        setActive({ kind: "dm", id });
      } catch {
        toast("Couldn't open that conversation.", "error");
      }
    },
    [me.uid, toast],
  );

  const doSignOut = useCallback(async () => {
    await setPresence(me.uid, "offline").catch(() => {});
    await signOut(auth);
  }, [me.uid]);

  /* ----- Keyboard shortcuts ----- */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSwitcher((v) => !v);
      } else if (mod && e.altKey && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
        e.preventDefault();
        const idx = convs.findIndex((c) => sameConv(c, activeRef.current));
        const next = convs[(idx + (e.key === "ArrowDown" ? 1 : -1) + convs.length) % convs.length];
        if (next) setActive(next);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [convs]);

  const switcherItems = useMemo<SwitcherItem[]>(() => {
    const list: SwitcherItem[] = [];
    for (const c of channels) {
      list.push({
        id: `c:${c.id}`,
        group: "Channels",
        label: `#${c.name}`,
        hint: unread.get(`c_${c.id}`) ? `${unread.get(`c_${c.id}`)} unread` : undefined,
        icon: <HashIcon width={16} height={16} />,
        keywords: c.description,
        run: () => setActive({ kind: "channel", id: c.id }),
      });
    }
    for (const u of users.values()) {
      if (u.uid === me.uid) continue;
      list.push({
        id: `u:${u.uid}`,
        group: "People",
        label: u.displayName,
        hint: effectivePresence(presence.get(u.uid)) === "online" ? "Online" : undefined,
        icon: <Avatar uid={u.uid} name={u.displayName} photoURL={u.photoURL} size={22} />,
        run: () => void startDm(u.uid),
      });
    }
    for (const t of THEMES) {
      list.push({
        id: `t:${t.id}`,
        group: "Themes",
        label: t.name,
        hint: themeId === t.id ? "Current" : "Theme",
        icon: <span className="swatch" style={{ background: gradientCss(t.stops) }} />,
        keywords: "theme color gradient",
        run: () => setTheme(t.id),
      });
    }
    list.push(
      { id: "a:theme", group: "Actions", label: "Customize gradient…", icon: <PaletteIcon width={16} height={16} />, keywords: "theme custom", run: () => setModal("themes") },
      { id: "a:channel", group: "Actions", label: "Create a channel", icon: <PlusIcon width={16} height={16} />, keywords: "new", run: () => setModal("channel") },
      { id: "a:dm", group: "Actions", label: "New direct message", icon: <PlusIcon width={16} height={16} />, keywords: "dm people", run: () => setModal("dm") },
      { id: "a:profile", group: "Actions", label: "Edit profile", icon: <UserIcon width={16} height={16} />, keywords: "name account", run: () => setModal("profile") },
      { id: "a:signout", group: "Actions", label: "Sign out", icon: <LogoutIcon width={16} height={16} />, keywords: "log out", run: () => void doSignOut() },
    );
    return list;
  }, [channels, users, me.uid, presence, unread, themeId, setTheme, startDm, doSignOut]);

  const activeChannel = active.kind === "channel" ? channels.find((c) => c.id === active.id) : undefined;
  const dmPartner = active.kind === "dm" ? users.get(otherMember(active.id, me.uid)) : undefined;
  const crumb = active.kind === "channel" ? `#${activeChannel?.name ?? active.id}` : dmPartner?.displayName;
  const totalUnread = [...unread.entries()].reduce((n, [k, v]) => (k === convKey(active) ? n : n + v), 0);

  useEffect(() => {
    document.title = totalUnread ? `(${totalUnread}) Chatify` : "Chatify";
  }, [totalUnread]);

  return (
    <>
      <TitleBar crumb={crumb} onOpenSwitcher={() => setSwitcher(true)} />
      <motion.main className="workspace" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.5 }}>
        <Sidebar
          me={me}
          channels={channels}
          dms={dms}
          users={users}
          presence={presence}
          unread={unread}
          active={active}
          myPresence={myState}
          onSelect={select}
          onNewChannel={() => setModal("channel")}
          onNewDm={() => setModal("dm")}
          onThemes={() => setModal("themes")}
          onProfile={() => setModal("profile")}
          onSignOut={() => void doSignOut()}
          onEnableNotifications={notifPerm === "default" ? enableNotifications : null}
        />
        <AnimatePresence mode="wait">
          <motion.div
            key={convKey(active)}
            style={{ display: "flex", minHeight: 0, minWidth: 0 }}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
          >
            <div style={{ flex: 1, display: "flex", minWidth: 0 }}>
              <ChatView conv={active} me={me} users={users} presence={presence} channel={activeChannel} dmPartner={dmPartner} windowFocused={focused} />
            </div>
          </motion.div>
        </AnimatePresence>
      </motion.main>

      <QuickSwitcher open={switcher} onClose={() => setSwitcher(false)} items={switcherItems} />
      <NewChannelModal open={modal === "channel"} onClose={() => setModal("")} uid={me.uid} onCreated={(id) => setActive({ kind: "channel", id })} />
      <NewDmModal open={modal === "dm"} onClose={() => setModal("")} me={me.uid} users={users} presence={presence} onPick={(uid) => void startDm(uid)} />
      <ThemePanel open={modal === "themes"} onClose={() => setModal("")} />
      <ProfileModal open={modal === "profile"} onClose={() => setModal("")} uid={me.uid} currentName={me.displayName} onSaved={() => toast("Profile updated")} />
      {convs.map((c) => (
        <UnreadWatcher key={convKey(c)} conv={c} since={reads.get(convKey(c)) ?? baseline} me={me.uid} onCount={onUnreadCount} onFresh={onFresh} />
      ))}
    </>
  );
}

/** Keeps one live "messages since I last read" query per conversation. */
function UnreadWatcher({ conv, since, me, onCount, onFresh }: { conv: ConvRef; since: Timestamp; me: string; onCount: (key: string, n: number) => void; onFresh: (c: ConvRef, m: Message) => void }) {
  const sinceMs = since.toMillis();
  useEffect(() => {
    const key = convKey(conv);
    let seen: Set<string> | null = null;
    return watchUnread(conv, Timestamp.fromMillis(sinceMs), (msgs) => {
      const others = msgs.filter((m) => m.authorId !== me);
      onCount(key, others.length);
      if (seen) {
        const fresh = others.filter((m) => !seen!.has(m.id));
        if (fresh.length) onFresh(conv, fresh[fresh.length - 1]);
      }
      seen = new Set(others.map((m) => m.id));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conv.kind, conv.id, sinceMs, me]);
  return null;
}
