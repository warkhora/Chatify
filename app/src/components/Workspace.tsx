import { signOut, type User } from "firebase/auth";
import { Timestamp } from "firebase/firestore";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent, type ReactElement } from "react";
import { isOwnerUser, watchAdminRecord } from "../lib/admin";
import { markOpened, openDm, otherMember, previewText, setPresence, watchDms, watchGroups, watchOpened, watchReads, watchUnread } from "../lib/chat";
import { watchCustomEmojis } from "../lib/emoji";
import { auth } from "../lib/firebase";
import { friendState, sendFriendRequest, startSocial, useSocial } from "../lib/friends";
import { getPrefs, setPref, usePrefs } from "../lib/prefs";
import { updateProfile } from "../lib/profile";
import {
  canPostIn,
  canViewChannel,
  ensureBuiltinRoles,
  forgetServer,
  leaveServer,
  memberCan,
  outranks,
  parseInviteCode,
  roleFor,
  syncMyRank,
  toChannel,
  toServer,
  watchChannels,
  watchMembers,
  watchMyMember,
  watchOnboarding,
  watchRoles,
  watchServerIds,
  watchServerPrefs,
} from "../lib/servers";
import { effectivePresence, peekDoc, PRESENCE_LABEL, usePresence, useLiveDocs, useUser, useUsers, visibleName } from "../lib/store";
import type { Channel, ConvRef, CustomEmoji, DirectMessage, GroupChat, Message, PresenceState, Role, Server, ServerMember, ServerOnboarding, ServerPrefs, UserProfile } from "../lib/types";
import { convKey, HISTORY_CAP, sameConv } from "../lib/types";
import { useTheme } from "../theme/ThemeProvider";
import { THEMES, gradientCss } from "../theme/themes";
import { AdminPanel } from "./AdminPanel";
import { Avatar, UserName } from "./Avatar";
import { ChatView } from "./ChatView";
import { TitleBar } from "./Chrome";
import type { EmojiGroup } from "./EmojiPicker";
import { DmGate, FriendsPanel, LinkGuard } from "./Friends";
import { ChatBubbleIcon, GearIcon, HashIcon, HomeIcon, InfoIcon, LinkIcon, LogoutIcon, MegaphoneIcon, PaletteIcon, PlusIcon, ShieldIcon, UserIcon, UserPlusIcon, UsersIcon, XIcon } from "./Icons";
import { MemberList } from "./MemberList";
import { NO_MOD, type ModRights } from "./MessageItem";
import { AddServerModal, ConfirmModal, GroupSettingsModal, NewChannelModal, NewMessageModal, ServerIcon } from "./Modals";
import { ProfileBody, ProfileDrawer } from "./ProfileCard";
import { QuickSwitcher, type SwitcherItem } from "./QuickSwitcher";
import { ServerOnboardingModal } from "./ServerOnboarding";
import { ServerSettingsModal, type ServerSettingsTab } from "./ServerSettings";
import { SettingsModal, type SettingsTab } from "./Settings";
import { ChannelGlyph, GroupAvatar, HomeSidebar, MeCard, ServerRail, ServerSidebar } from "./Sidebar";
import { ReportModal, type ReportTarget } from "./Support";
import { useToast } from "./Toasts";

const NAV_KEY = "chatify.nav.v2";
/** Auto presence turns Inactive after this long without keyboard/mouse input anywhere on the computer. */
const AWAY_AFTER_MS = 5 * 60_000;
/** Heartbeat interval. Others see you as Offline once heartbeats stop (see PRESENCE_STALE_MS). */
const HEARTBEAT_MS = 30_000;
const EASE = [0.22, 1, 0.36, 1] as const;

interface NavState {
  selected: string; // "home" | "admin" | serverId
  lastByServer: Record<string, string>;
  lastHome: ConvRef | null;
}

function loadNav(): NavState {
  try {
    const v = JSON.parse(localStorage.getItem(NAV_KEY) ?? "null");
    if (v && typeof v.selected === "string") return { selected: v.selected, lastByServer: v.lastByServer ?? {}, lastHome: v.lastHome ?? null };
  } catch {
    /* ignore */
  }
  return { selected: "home", lastByServer: {}, lastHome: null };
}

/** Reports one server's channels upward so unread counts cover every server. */
function ChannelsWatcher({ sid, onChannels }: { sid: string; onChannels: (sid: string, list: Channel[]) => void }) {
  useEffect(() => watchChannels(sid, (list) => onChannels(sid, list), () => onChannels(sid, [])), [sid, onChannels]);
  return null;
}

/** Keeps one live "messages since I last read" query per conversation. */
function UnreadWatcher({ conv, since, me, onCount, onFresh }: { conv: ConvRef; since: Timestamp; me: string; onCount: (key: string, n: number) => void; onFresh: (c: ConvRef, m: Message) => void }) {
  const sinceMs = since.toMillis();
  const key = convKey(conv);
  useEffect(() => {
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
  }, [key, sinceMs, me]);
  return null;
}

function DmHeader({ uid, onOpenProfile }: { uid: string; onOpenProfile: (uid: string, e: MouseEvent) => void }) {
  const user = useUser(uid);
  const presence = usePresence(uid);
  const st = effectivePresence(presence);
  return (
    <button className="ch-head-btn" onClick={(e) => onOpenProfile(uid, e)}>
      <Avatar user={user} uid={uid} size={28} presence={st} />
      <UserName user={user} size={15} />
      <span className="desc">{user?.status === "deleting" ? "" : `@${user?.username ?? "…"} · ${PRESENCE_LABEL[st]}`}</span>
    </button>
  );
}

export function Workspace({ me, user }: { me: UserProfile; user: User }) {
  const toast = useToast();
  const prefs = usePrefs();
  const theme = useTheme();
  const social = useSocial();
  const [nav, setNav] = useState<NavState>(loadNav);
  const [active, setActive] = useState<ConvRef | null>(null);
  const [serverIds, setServerIds] = useState<string[] | null>(null);
  const [channelsBy, setChannelsBy] = useState<Map<string, Channel[]>>(new Map());
  const [dms, setDms] = useState<DirectMessage[]>([]);
  const [groups, setGroups] = useState<GroupChat[]>([]);
  const [reads, setReads] = useState<Map<string, Timestamp>>(new Map());
  const [opened, setOpened] = useState<Map<string, Timestamp> | null>(null);
  const [unread, setUnread] = useState<Map<string, number>>(new Map());
  const [myMember, setMyMember] = useState<ServerMember | null | undefined>(undefined);
  const [members, setMembers] = useState<ServerMember[]>([]);
  const [roles, setRoles] = useState<Role[] | null>(null);
  const [onboarding, setOnboarding] = useState<ServerOnboarding | null | undefined>(undefined);
  const [serverPrefs, setServerPrefs] = useState<Map<string, ServerPrefs> | null>(null);
  const [myEmoji, setMyEmoji] = useState<CustomEmoji[]>([]);
  const [serverEmoji, setServerEmoji] = useState<CustomEmoji[]>([]);
  const [isAdmin, setIsAdmin] = useState(false);
  const [focused, setFocused] = useState(document.hasFocus());
  const [myState, setMyState] = useState<PresenceState>("online");
  const [modal, setModal] = useState<"" | "addServer" | "newMessage" | "newGroup" | "newChannel" | "groupSettings" | "serverSettings" | "leaveServer" | "serverPrefs">("");
  const [inviteCode, setInviteCode] = useState<string | null>(null);
  const [settings, setSettings] = useState<SettingsTab | null>(null);
  const [profileUid, setProfileUid] = useState<string | null>(null);
  const [report, setReport] = useState<ReportTarget | null>(null);
  const [switcher, setSwitcher] = useState(false);
  const [thread, setThread] = useState<Message | null>(null);
  const [notifPerm, setNotifPerm] = useState<NotificationPermission>(typeof Notification !== "undefined" ? Notification.permission : "denied");

  const isOwner = isOwnerUser(user);
  const selected = nav.selected;
  const activeRef = useRef(active);
  const focusedRef = useRef(focused);
  activeRef.current = active;
  focusedRef.current = focused;

  /* ----- Subscriptions ----- */
  useEffect(() => startSocial(me.uid), [me.uid]);
  useEffect(() => watchServerIds(me.uid, setServerIds), [me.uid]);
  useEffect(() => watchDms(me.uid, setDms), [me.uid]);
  useEffect(() => watchGroups(me.uid, setGroups), [me.uid]);
  useEffect(() => watchReads(me.uid, setReads), [me.uid]);
  useEffect(() => watchOpened(me.uid, setOpened), [me.uid]);
  useEffect(() => watchServerPrefs(me.uid, setServerPrefs), [me.uid]);
  useEffect(() => watchCustomEmojis("user", me.uid, setMyEmoji), [me.uid]);
  useEffect(() => watchAdminRecord(me.uid, (r) => setIsAdmin(!!r)), [me.uid]);

  const serverMap = useLiveDocs((serverIds ?? []).map((s) => `servers/${s}`), toServer);
  const servers = useMemo(() => (serverIds ?? []).map((id) => serverMap.get(id)).filter((s): s is Server => !!s), [serverIds, serverMap]);
  const server = selected !== "home" && selected !== "admin" ? (serverMap.get(selected) ?? null) : null;
  const allChannels = useMemo(() => (server ? (channelsBy.get(server.id) ?? []) : []), [server, channelsBy]);
  // Channels I can't read are hidden (their names stay private to the roles that can).
  const channels = useMemo(() => (myMember ? allChannels.filter((c) => canViewChannel(myMember, c)) : allChannels), [allChannels, myMember]);

  const onChannels = useCallback((sid: string, list: Channel[]) => {
    setChannelsBy((prev) => {
      const next = new Map(prev);
      next.set(sid, list);
      return next;
    });
  }, []);

  useEffect(() => {
    setMyMember(undefined);
    setMembers([]);
    setRoles(null);
    setOnboarding(undefined);
    setServerEmoji([]);
    if (!server) return;
    const subs = [
      watchMyMember(server.id, me.uid, setMyMember),
      watchMembers(server.id, setMembers, () => setMembers([])),
      watchRoles(server.id, setRoles),
      watchOnboarding(server.id, setOnboarding),
      watchCustomEmojis("server", server.id, setServerEmoji),
    ];
    return () => subs.forEach((u) => u());
  }, [server?.id, me.uid]); // eslint-disable-line react-hooks/exhaustive-deps

  // v2 servers: the owner creates the built-in Member/Explorer roles on first visit.
  useEffect(() => {
    if (server && roles && myMember && myMember.rank >= 100 && (!roles.some((r) => r.id === "member") || !roles.some((r) => r.id === "explorer"))) {
      void ensureBuiltinRoles(server.id, roles).catch(() => {});
    }
  }, [server, roles, myMember]);
  // Keep my rank/permissions in step with my role after someone edits it.
  useEffect(() => {
    if (server && roles && myMember) void syncMyRank(server.id, myMember, roles).catch(() => {});
  }, [server, roles, myMember]);

  const roleMap = useMemo(() => new Map((roles ?? []).map((r) => [r.id, r])), [roles]);
  const memberById = useMemo(() => new Map(members.map((m) => [m.uid, m])), [members]);
  const myServerPrefs = server ? serverPrefs?.get(server.id) : undefined;

  useEffect(() => localStorage.setItem(NAV_KEY, JSON.stringify(nav)), [nav]);

  // Drop a selection that no longer exists.
  useEffect(() => {
    if (serverIds && selected !== "home" && selected !== "admin" && !serverIds.includes(selected)) setNav((n) => ({ ...n, selected: "home" }));
    if (selected === "admin" && !isAdmin && !isOwner) {
      const t = setTimeout(() => setNav((n) => (n.selected === "admin" ? { ...n, selected: "home" } : n)), 1500);
      return () => clearTimeout(t);
    }
  }, [serverIds, selected, isAdmin, isOwner]);

  /* ----- Friends & DMs ----- */
  // Incoming requests stay hidden until accepted; the recipient sees them under Friends → Pending.
  const visibleDms = useMemo(
    () =>
      dms.filter((d) => {
        const f = social.friends.get(d.id);
        return !f || f.status === "accepted" || f.requester === me.uid;
      }),
    [dms, social.friends, me.uid],
  );
  const pendingDms = useMemo(() => new Set(visibleDms.filter((d) => friendState(social.friends.get(d.id), me.uid) === "outgoing").map((d) => d.id)), [visibleDms, social.friends, me.uid]);
  const incoming = useMemo(() => [...social.friends.values()].filter((f) => f.status === "pending" && f.requester !== me.uid), [social.friends, me.uid]);

  /* ----- Resolve the active conversation for the current selection ----- */
  useEffect(() => {
    if (selected === "admin") return setActive(null);
    if (selected === "home") {
      const candidates: ConvRef[] = [...dms.map((d) => ({ kind: "dm" as const, id: d.id })), ...groups.map((g) => ({ kind: "group" as const, id: g.id }))];
      setActive((cur) => {
        if (cur && cur.kind !== "channel" && candidates.some((c) => sameConv(c, cur))) return cur;
        const last = nav.lastHome;
        if (last && candidates.some((c) => sameConv(c, last))) return last;
        return null;
      });
      return;
    }
    if (!channels.length) return setActive((cur) => (cur?.kind === "channel" && cur.serverId === selected ? cur : null));
    setActive((cur) => {
      if (cur?.kind === "channel" && cur.serverId === selected && channels.some((c) => c.id === cur.id)) return cur;
      const remembered = nav.lastByServer[selected];
      const id = channels.some((c) => c.id === remembered) ? remembered : channels[0].id;
      return { kind: "channel", serverId: selected, id };
    });
  }, [selected, channels, dms, groups]); // eslint-disable-line react-hooks/exhaustive-deps

  const go = useCallback((c: ConvRef) => {
    setActive(c);
    setNav((n) =>
      c.kind === "channel" ? { ...n, selected: c.serverId, lastByServer: { ...n.lastByServer, [c.serverId]: c.id } } : { ...n, selected: "home", lastHome: c },
    );
  }, []);
  const selectSpace = useCallback((id: string) => setNav((n) => ({ ...n, selected: id })), []);
  const openFriends = useCallback(() => {
    setActive(null);
    setNav((n) => ({ ...n, selected: "home", lastHome: null }));
  }, []);

  // Threads belong to one channel.
  const activeKey = active ? convKey(active) : "";
  useEffect(() => setThread(null), [activeKey]);

  // Remember when I first opened each channel ("history since first open").
  useEffect(() => {
    if (active?.kind === "channel" && opened && !opened.has(activeKey)) void markOpened(me.uid, active);
  }, [activeKey, opened, me.uid]); // eslint-disable-line react-hooks/exhaustive-deps
  const openedFallback = useMemo(() => Date.now(), [activeKey]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ----- Server theme & onboarding ----- */
  useEffect(() => {
    const t = server?.theme;
    const use = !!t && (myServerPrefs?.useTheme ?? true);
    theme.setOverride(use && t ? { stops: t.colors, angle: t.angle, mode: t.mode, presetId: `server-${server!.id}` } : null);
  }, [server?.id, server?.theme, myServerPrefs?.useTheme]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => theme.setOverride(null), []); // eslint-disable-line react-hooks/exhaustive-deps

  const needsOnboarding = !!server && !!myMember && myMember.rank < 100 && onboarding?.enabled === true && serverPrefs !== null && !myServerPrefs?.onboarded;
  useEffect(() => {
    if (needsOnboarding && !modal) setModal("serverPrefs");
  }, [needsOnboarding]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ----- Focus & presence ----- */
  useEffect(() => {
    const onFocus = () => setFocused(true);
    const onBlur = () => setFocused(false);
    window.addEventListener("focus", onFocus);
    window.addEventListener("blur", onBlur);
    const off = window.chatify?.window.onFocusChange(setFocused);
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

  const presenceMode = prefs.presenceMode;
  const beatRef = useRef<() => void>(() => {});
  useEffect(() => {
    let locked = false;
    let asleep = false;
    const compute = async (): Promise<PresenceState> => {
      if (presenceMode === "online") return "online";
      if (presenceMode === "away" || locked) return "away";
      const systemIdle = ((await window.chatify?.power?.idleSeconds().catch(() => 0)) ?? 0) * 1000;
      const appIdle = focusedRef.current ? 0 : Date.now() - lastInput.current;
      // Outside Electron only our own window's input is visible.
      const idle = window.chatify?.power ? systemIdle : appIdle;
      return idle > AWAY_AFTER_MS ? "away" : "online";
    };
    const beat = async () => {
      if (asleep || !navigator.onLine) return;
      const s = await compute();
      setMyState(s);
      void setPresence(me.uid, s).catch(() => {});
    };
    beatRef.current = () => void beat();
    void beat();
    const t = setInterval(() => void beat(), HEARTBEAT_MS);
    const goOffline = () => void setPresence(me.uid, "offline").catch(() => {});
    const onOnline = () => void beat();
    window.addEventListener("beforeunload", goOffline);
    window.addEventListener("online", onOnline);
    const offPower = window.chatify?.power?.onChange((st) => {
      if (st === "suspend") {
        asleep = true;
        setMyState("offline");
        goOffline();
      } else if (st === "resume") {
        asleep = false;
        void beat();
      } else {
        locked = st === "lock";
        void beat();
      }
    });
    return () => {
      clearInterval(t);
      window.removeEventListener("beforeunload", goOffline);
      window.removeEventListener("online", onOnline);
      offPower?.();
    };
  }, [me.uid, presenceMode]);

  useEffect(() => {
    if (focused && myState === "away" && presenceMode === "auto") beatRef.current();
  }, [focused, myState, presenceMode]);

  /* ----- Deep links (chatify://invite/CODE) ----- */
  useEffect(() => {
    const handle = (url: string) => {
      const code = parseInviteCode(url);
      if (!code) return;
      setInviteCode(code);
      setModal("addServer");
    };
    void window.chatify?.deepLink?.takePending().then((u) => u && handle(u));
    return window.chatify?.deepLink?.onLink(handle);
  }, []);

  /* ----- Unread counts & notifications ----- */
  const allConvs = useMemo<ConvRef[]>(() => {
    const list: ConvRef[] = [];
    for (const [sid, chs] of channelsBy) if (serverIds?.includes(sid)) for (const c of chs) list.push({ kind: "channel", serverId: sid, id: c.id });
    // Only friends' DMs: pending ones can't be read (or don't exist yet) for the other side.
    for (const d of visibleDms) if (social.friends.get(d.id)?.status === "accepted") list.push({ kind: "dm", id: d.id });
    for (const g of groups) list.push({ kind: "group", id: g.id });
    return list.slice(0, 250);
  }, [channelsBy, serverIds, visibleDms, social.friends, groups]);

  const baseline = useMemo(() => me.createdAt ?? Timestamp.now(), [me.createdAt]);
  const onUnreadCount = useCallback((key: string, n: number) => {
    setUnread((prev) => {
      if (prev.get(key) === n) return prev;
      const next = new Map(prev);
      next.set(key, n);
      return next;
    });
  }, []);

  // System notifications are on by default: ask once when the app starts.
  useEffect(() => {
    if (typeof Notification === "undefined" || Notification.permission !== "default" || !getPrefs().desktopNotifications) return;
    void Notification.requestPermission().then(setNotifPerm);
  }, []);

  const showNotification = useCallback((title: string, body: string, tag: string, onClick: () => void) => {
    const p = getPrefs();
    if (p.flashTaskbar) window.chatify?.window.flash();
    if (!p.desktopNotifications || typeof Notification === "undefined" || Notification.permission !== "granted") return;
    const n = new Notification(title, { body, tag });
    n.onclick = () => {
      window.chatify?.window.show();
      window.focus();
      onClick();
    };
  }, []);

  const notifyRef = useRef<(c: ConvRef, m: Message) => void>(() => {});
  notifyRef.current = (c, m) => {
    const p = getPrefs();
    if (social.blocked.has(m.authorId)) return;
    let where = "";
    if (c.kind === "channel") {
      const s = serverMap.get(c.serverId);
      const ch = channelsBy.get(c.serverId)?.find((x) => x.id === c.id);
      const level = serverPrefs?.get(c.serverId)?.notify ?? "all";
      const isAnnouncement = ch?.type === "announcement";
      if (level === "none") return;
      if (level === "announcements" && !isAnnouncement) return;
      if (!p.notifyServers && !isAnnouncement) return;
      where = ` · #${ch?.name ?? c.id}${s ? ` (${s.name})` : ""}`;
    } else {
      if (!p.notifyDms) return;
      if (c.kind === "group") {
        const g = groups.find((x) => x.id === c.id);
        where = g?.name ? ` · ${g.name}` : " · group";
      }
    }
    const author = peekDoc<UserProfile>(`users/${m.authorId}`);
    const name = author ? visibleName(author) : "Someone";
    const title = m.kind === "post" ? `📣 ${name}${where}` : `${name}${where}`;
    showNotification(title, previewText(m).replace(/<:([a-z0-9_]+):[A-Za-z0-9]+>/g, ":$1:"), convKey(c), () => go(c));
  };
  const onFresh = useCallback((c: ConvRef, m: Message) => {
    if (!sameConv(activeRef.current, c) || !focusedRef.current) notifyRef.current(c, m);
  }, []);

  // New friend requests get a notification too.
  const seenRequests = useRef<Set<string> | null>(null);
  useEffect(() => {
    const ids = new Set(incoming.map((f) => f.id));
    if (seenRequests.current) {
      for (const f of incoming) {
        if (seenRequests.current.has(f.id) || !getPrefs().notifyDms) continue;
        const from = peekDoc<UserProfile>(`users/${f.requester}`);
        showNotification("New friend request", `${from ? visibleName(from) : "Someone"} wants to be your friend.`, `fr-${f.id}`, openFriends);
      }
    }
    seenRequests.current = ids;
  }, [incoming, showNotification, openFriends]);

  const enableNotifications = useCallback(() => {
    void Notification.requestPermission().then((p) => {
      setNotifPerm(p);
      toast(p === "granted" ? "Desktop notifications are on." : "Notifications are blocked.");
    });
  }, [toast]);

  const unreadFor = useCallback((pred: (k: string) => boolean) => [...unread.entries()].reduce((n, [k, v]) => (pred(k) && (!active || k !== convKey(active)) ? n + v : n), 0), [unread, active]);
  const unreadByServer = useMemo(() => {
    const m = new Map<string, number>();
    for (const sid of serverIds ?? []) m.set(sid, unreadFor((k) => k.startsWith(`s_${sid}~`)));
    return m;
  }, [serverIds, unreadFor]);
  const homeUnread = unreadFor((k) => k.startsWith("d_") || k.startsWith("g_")) + incoming.length;
  const totalUnread = unreadFor(() => true) + incoming.length;
  useEffect(() => {
    document.title = totalUnread ? `(${totalUnread}) Chatify` : "Chatify";
  }, [totalUnread]);

  /* ----- Actions ----- */
  const startDm = useCallback(
    async (uid: string) => {
      setModal("");
      setProfileUid(null);
      try {
        // Not friends yet: send the request first; the DM opens in "held" mode.
        if (!social.friends.has([me.uid, uid].sort().join("_"))) {
          if (social.blocked.has(uid)) throw new Error("Unblock this person first.");
          await sendFriendRequest(me.uid, uid);
          toast("Friend request sent. Messages you write now are delivered when they accept.");
        }
        go({ kind: "dm", id: await openDm(me.uid, uid) });
      } catch (e) {
        toast(e instanceof Error && !e.message.startsWith("Firebase") ? e.message : "Couldn't open that conversation.", "error");
      }
    },
    [me.uid, toast, go, social.friends, social.blocked],
  );

  const doSignOut = useCallback(async () => {
    await setPresence(me.uid, "offline").catch(() => {});
    await signOut(auth);
  }, [me.uid]);

  const [serverTab, setServerTab] = useState<ServerSettingsTab>("overview");
  const openServerSettings = (tab: ServerSettingsTab) => {
    setServerTab(tab);
    setModal("serverSettings");
  };

  const openProfile = useCallback((uid: string) => setProfileUid(uid), []);
  const onOpenProfile = useCallback((uid: string, _e?: MouseEvent) => setProfileUid(uid), []);

  const doLeaveServer = useCallback(async () => {
    if (!server) return;
    await leaveServer(server.id, me.uid);
    if (me.equippedTag?.serverId === server.id) await updateProfile(me.uid, { equippedTag: null }).catch(() => {});
    setNav((n) => ({ ...n, selected: "home" }));
    toast(`You left ${server.name}`);
  }, [server, me.uid, me.equippedTag, toast]);

  /* ----- Keyboard shortcuts ----- */
  const navOrder = useMemo<ConvRef[]>(() => {
    if (selected === "home") return [...visibleDms.map((d) => ({ kind: "dm" as const, id: d.id })), ...groups.map((g) => ({ kind: "group" as const, id: g.id }))];
    if (server) return channels.map((c) => ({ kind: "channel" as const, serverId: server.id, id: c.id }));
    return [];
  }, [selected, visibleDms, groups, server, channels]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSwitcher((v) => !v);
      } else if (mod && e.key === ",") {
        e.preventDefault();
        setSettings((s) => (s ? null : "account"));
      } else if (mod && e.altKey && (e.key === "ArrowDown" || e.key === "ArrowUp") && navOrder.length) {
        e.preventDefault();
        const idx = navOrder.findIndex((c) => sameConv(c, activeRef.current));
        const next = navOrder[(idx + (e.key === "ArrowDown" ? 1 : -1) + navOrder.length) % navOrder.length];
        if (next) go(next);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navOrder, go]);

  /* ----- Quick switcher ----- */
  const dmPartnerIds = useMemo(() => visibleDms.map((d) => otherMember(d.id, me.uid)), [visibleDms, me.uid]);
  const dmPartners = useUsers(dmPartnerIds);
  const groupUsers = useUsers([...new Set(groups.flatMap((g) => g.members.slice(0, 4)))]);

  const switcherItems = useMemo<SwitcherItem[]>(() => {
    const list: SwitcherItem[] = [];
    for (const s of servers) {
      list.push({ id: `s:${s.id}`, group: "Servers", label: s.name, icon: <ServerIcon server={s} size={20} />, keywords: s.description, hint: unreadByServer.get(s.id) ? `${unreadByServer.get(s.id)} unread` : undefined, run: () => selectSpace(s.id) });
      const chs = s.id === server?.id ? channels : (channelsBy.get(s.id) ?? []);
      for (const c of chs) {
        const ref: ConvRef = { kind: "channel", serverId: s.id, id: c.id };
        const n = unread.get(convKey(ref));
        list.push({ id: `c:${s.id}:${c.id}`, group: "Channels", label: `#${c.name}`, hint: n ? `${n} unread · ${s.name}` : s.name, icon: <ChannelGlyph type={c.type} />, keywords: `${c.description} ${s.name}`, run: () => go(ref) });
      }
    }
    for (const d of visibleDms) {
      const uid = otherMember(d.id, me.uid);
      const u = dmPartners.get(uid);
      list.push({ id: `d:${d.id}`, group: "People", label: visibleName(u), hint: u ? `@${u.username}` : undefined, icon: <Avatar user={u} uid={uid} size={20} />, keywords: u?.username, run: () => go({ kind: "dm", id: d.id }) });
    }
    for (const g of groups) {
      const label = g.name || g.members.filter((m) => m !== me.uid).map((m) => visibleName(groupUsers.get(m))).slice(0, 3).join(", ");
      list.push({ id: `g:${g.id}`, group: "People", label, hint: `${g.members.length} members`, icon: <GroupAvatar group={g} me={me.uid} users={groupUsers} size={20} />, run: () => go({ kind: "group", id: g.id }) });
    }
    for (const t of THEMES) {
      list.push({ id: `t:${t.id}`, group: "Themes", label: t.name, hint: theme.presetId === t.id ? "Current" : "Theme", icon: <span className="swatch" style={{ background: gradientCss(t.stops, t.angle) }} />, keywords: "theme color gradient", run: () => theme.applyPreset(t.id) });
    }
    list.push(
      { id: "a:home", group: "Actions", label: "Go Home", icon: <HomeIcon width={16} height={16} />, keywords: "dms direct messages", run: () => selectSpace("home") },
      { id: "a:friends", group: "Actions", label: "Friends", icon: <UserPlusIcon width={16} height={16} />, keywords: "add friend requests pending blocked", run: openFriends },
      { id: "a:msg", group: "Actions", label: "New message or group chat", icon: <PlusIcon width={16} height={16} />, keywords: "dm group people", run: () => setModal("newMessage") },
      { id: "a:server", group: "Actions", label: "Create or join a server", icon: <PlusIcon width={16} height={16} />, keywords: "invite new", run: () => setModal("addServer") },
      { id: "a:theme", group: "Actions", label: "Theme Creator", icon: <PaletteIcon width={16} height={16} />, keywords: "appearance gradient custom", run: () => setSettings("appearance") },
      { id: "a:profile", group: "Actions", label: "Edit profile", icon: <UserIcon width={16} height={16} />, keywords: "display name avatar banner", run: () => setSettings("profile") },
      { id: "a:settings", group: "Actions", label: "Settings", icon: <GearIcon width={16} height={16} />, keywords: "preferences account", run: () => setSettings("account") },
    );
    if (isAdmin || isOwner) list.push({ id: "a:admin", group: "Actions", label: "Admin Panel", icon: <ShieldIcon width={16} height={16} />, keywords: "moderation reports", run: () => selectSpace("admin") });
    list.push({ id: "a:signout", group: "Actions", label: "Sign out", icon: <LogoutIcon width={16} height={16} />, keywords: "log out", run: () => void doSignOut() });
    return list;
  }, [servers, server?.id, channels, channelsBy, unread, unreadByServer, visibleDms, groups, dmPartners, groupUsers, me.uid, theme, isAdmin, isOwner, go, selectSpace, doSignOut, openFriends]);

  /* ----- Emoji groups for the picker ----- */
  const useServerEmoji = myServerPrefs?.useEmojis ?? true;
  const emojiGroups = useMemo<EmojiGroup[]>(() => {
    const g: EmojiGroup[] = [];
    if (active?.kind === "channel" && server && serverEmoji.length && useServerEmoji) g.push({ label: server.name, emojis: serverEmoji });
    if (myEmoji.length) g.push({ label: "Your emoji", emojis: myEmoji });
    return g;
  }, [active?.kind, server, serverEmoji, myEmoji, useServerEmoji]);
  const allCustom = useMemo(() => emojiGroups.flatMap((g) => g.emojis), [emojiGroups]);

  /* ----- Moderation rights per author (rank-checked, like the rules) ----- */
  const modFor = useCallback(
    (authorId: string): ModRights => {
      if (!myMember) return NO_MOD;
      const ok = outranks(myMember, memberById.get(authorId));
      return { delete: ok && memberCan(myMember, "deleteMessages"), edit: ok && memberCan(myMember, "editMessages"), images: ok && memberCan(myMember, "deleteImages") };
    },
    [myMember, memberById],
  );

  /* ----- Main pane ----- */
  const activeChannel = active?.kind === "channel" ? channels.find((c) => c.id === active.id) : undefined;
  const channelName = active?.kind === "channel" ? (activeChannel?.name ?? active.id) : "";
  const activeGroup = active?.kind === "group" ? groups.find((g) => g.id === active.id) : undefined;
  const dmPartnerUid = active?.kind === "dm" ? otherMember(active.id, me.uid) : null;
  const dmPartner = dmPartnerUid ? (dmPartners.get(dmPartnerUid) ?? peekDoc<UserProfile>(`users/${dmPartnerUid}`) ?? undefined) : undefined;
  const crumb =
    selected === "admin"
      ? "Admin Panel"
      : active?.kind === "channel"
        ? `${server?.name ?? ""} › #${channelName}`
        : active?.kind === "dm"
          ? visibleName(dmPartner)
          : active?.kind === "group"
            ? activeGroup?.name || "Group chat"
            : selected === "home"
              ? "Friends"
              : server?.name;

  const showMembers = prefs.showMemberList && !thread && (active?.kind === "channel" || active?.kind === "group");
  const memberEntries = useMemo(
    () =>
      active?.kind === "channel"
        ? members.map((m) => ({ uid: m.uid, role: roleFor(m, roleMap), tags: m.tags }))
        : activeGroup
          ? activeGroup.members.map((uid) => ({ uid }))
          : [],
    [active?.kind, members, roleMap, activeGroup],
  );

  const meCard = <MeCard me={me} presence={myState} mode={presenceMode} onMode={(m) => setPref("presenceMode", m)} onOpenProfile={() => setProfileUid(me.uid)} onSettings={() => setSettings("account")} />;

  const reportFor = (conv: ConvRef) =>
    conv.kind === "channel"
      ? (m: Message) =>
          setReport({
            targetType: "message",
            targetId: `servers/${conv.serverId}/channels/${conv.id}/messages/${m.id}`,
            targetLabel: `Message by @${peekDoc<UserProfile>(`users/${m.authorId}`)?.username ?? m.authorId} in #${channelName} (${server?.name ?? ""})`,
            excerpt: (m.title ? `${m.title}\n` : "") + m.text.slice(0, 500),
          })
      : null;

  let main: ReactElement;
  if (selected === "admin" && (isAdmin || isOwner)) {
    main = <AdminPanel me={me.uid} isOwner={isOwner} onOpenProfile={openProfile} />;
  } else if (server && myMember === null) {
    main = (
      <section className="chat empty-state">
        <div className="orb">
          <ShieldIcon width={30} height={30} />
        </div>
        <h2>You're no longer a member of {server.name}</h2>
        <p>You may have been removed, or the server was deleted.</p>
        <button className="btn primary" onClick={() => void forgetServer(server.id, me.uid).catch(() => {})}>
          Remove from my list
        </button>
      </section>
    );
  } else if (active) {
    const conv = active;
    const type = activeChannel?.type ?? "text";
    const canPost = conv.kind !== "channel" || !myMember || canPostIn(myMember, activeChannel);
    const header =
      conv.kind === "channel" ? (
        <>
          <span className={`hash type-${type}`}>
            <ChannelGlyph type={type} size={18} />
          </span>
          <span className="title">{channelName}</span>
          {activeChannel?.description && <span className="desc">{activeChannel.description}</span>}
        </>
      ) : conv.kind === "dm" ? (
        <DmHeader uid={dmPartnerUid!} onOpenProfile={onOpenProfile} />
      ) : (
        <>
          {activeGroup && <GroupAvatar group={activeGroup} me={me.uid} users={groupUsers} size={26} />}
          <span className="title">{activeGroup?.name || activeGroup?.members.filter((m) => m !== me.uid).map((m) => visibleName(groupUsers.get(m))).slice(0, 3).join(", ")}</span>
          <span className="desc">{activeGroup?.members.length} members · only members can see this chat</span>
        </>
      );
    const headerActions = (
      <div className="head-actions">
        {conv.kind === "channel" && memberCan(myMember, "manageInvites") && (
          <button className="icon-btn" title="Invite people" onClick={() => openServerSettings("invites")}>
            <LinkIcon />
          </button>
        )}
        {conv.kind === "group" && (
          <button className="icon-btn" title="Group settings" onClick={() => setModal("groupSettings")}>
            <GearIcon />
          </button>
        )}
        {conv.kind === "dm" ? (
          <button className={`icon-btn ${prefs.showDmInfo ? "on" : ""}`} title={prefs.showDmInfo ? "Hide profile" : "Show profile"} onClick={() => setPref("showDmInfo", !prefs.showDmInfo)}>
            <InfoIcon />
          </button>
        ) : (
          <button className={`icon-btn ${prefs.showMemberList ? "on" : ""}`} title="Toggle member list" onClick={() => setPref("showMemberList", !prefs.showMemberList)}>
            <UsersIcon />
          </button>
        )}
      </div>
    );
    const fullHeader = (
      <>
        {header}
        {headerActions}
      </>
    );
    const welcome =
      conv.kind === "channel"
        ? {
            orb: type === "announcement" ? <MegaphoneIcon width={30} height={30} /> : type === "feedback" ? <ChatBubbleIcon width={30} height={30} /> : <HashIcon width={30} height={30} />,
            title: `Welcome to #${channelName}`,
            text:
              activeChannel?.description ||
              (type === "announcement" ? "Announcements from this server show up here." : type === "feedback" ? "Post feedback here. Click any post to discuss it." : `This is the start of #${channelName} in ${server?.name ?? "this server"}.`),
          }
        : conv.kind === "dm"
          ? { orb: <Avatar user={dmPartner} size={64} />, title: visibleName(dmPartner), text: `This is the beginning of your direct messages with ${visibleName(dmPartner)}. Only the two of you can see them.` }
          : { orb: <UsersIcon width={30} height={30} />, title: activeGroup?.name || "Group chat", text: "This is the start of your group chat. Only its members can read it." };

    const fstate = conv.kind === "dm" ? friendState(social.friends.get(conv.id), me.uid) : "friends";
    const iBlocked = conv.kind === "dm" && !!dmPartnerUid && social.blocked.has(dmPartnerUid);
    const readOnly =
      conv.kind === "channel" && server?.suspended
        ? "This server is suspended. Messages are read-only."
        : conv.kind === "channel" && !canPost
          ? `You don't have permission to post in #${channelName}.`
          : conv.kind === "dm" && iBlocked
            ? `You blocked ${visibleName(dmPartner)}. Unblock them to send messages.`
            : conv.kind === "dm" && dmPartner?.status === "deleting"
              ? "This account is scheduled for deletion. You can't send messages to it."
              : conv.kind === "dm" && dmPartner?.status === "banned"
                ? "This account is suspended."
                : null;
    const sinceOpen = conv.kind === "channel" && activeChannel?.history === "since-open" ? (opened?.get(activeKey)?.toMillis() ?? openedFallback) : null;

    const gate = conv.kind === "dm" && !iBlocked && (fstate === "incoming" || fstate === "none");
    const center = gate ? (
      <DmGate me={me.uid} other={dmPartnerUid!} header={fullHeader} />
    ) : (
      <ChatView
        conv={conv}
        me={me}
        title={conv.kind === "channel" ? `#${channelName}` : conv.kind === "dm" ? `@${dmPartner?.username ?? ""}` : activeGroup?.name || "the group"}
        header={fullHeader}
        welcome={welcome}
        windowFocused={focused}
        rateLimit={conv.kind === "channel" ? server?.rateLimit : undefined}
        modFor={conv.kind === "channel" ? modFor : undefined}
        readOnly={readOnly}
        emojiGroups={emojiGroups}
        customEmojis={allCustom}
        onOpenProfile={onOpenProfile}
        onReport={reportFor(conv)}
        mode={conv.kind === "channel" ? type : "text"}
        held={fstate === "outgoing"}
        historyCap={conv.kind === "channel" ? HISTORY_CAP[type] : undefined}
        since={sinceOpen}
        blocked={social.blocked}
        openThreadId={thread?.id ?? null}
        onOpenThread={type === "feedback" ? setThread : undefined}
        notice={
          fstate === "outgoing" && !iBlocked ? (
            <div className="held-notice">
              <span className="held-dot" /> Friend request pending. Messages in red aren't delivered until {visibleName(dmPartner)} accepts.
            </div>
          ) : null
        }
      />
    );

    main = (
      <div className="main-row">
        <AnimatePresence mode="wait">
          <motion.div key={convKey(conv)} className="chat-slot" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2, ease: EASE }}>
            {center}
          </motion.div>
        </AnimatePresence>
        <AnimatePresence>
          {thread && conv.kind === "channel" && (
            <motion.div key={`thread-${thread.id}`} className="thread-pane" initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 24 }} transition={{ duration: 0.32, ease: EASE }}>
              <ChatView
                conv={conv}
                me={me}
                title={thread.title || "this post"}
                header={
                  <>
                    <ChatBubbleIcon width={18} height={18} />
                    <span className="title">{thread.title || "Discussion"}</span>
                    <span className="desc">{thread.replyCount ? `${thread.replyCount} ${thread.replyCount === 1 ? "reply" : "replies"}` : "Thread"}</span>
                    <div className="head-actions">
                      <button className="icon-btn" title="Close thread" onClick={() => setThread(null)}>
                        <XIcon />
                      </button>
                    </div>
                  </>
                }
                welcome={welcome}
                windowFocused={focused}
                rateLimit={server?.rateLimit}
                modFor={modFor}
                readOnly={server?.suspended ? "This server is suspended. Messages are read-only." : null}
                emojiGroups={emojiGroups}
                customEmojis={allCustom}
                onOpenProfile={onOpenProfile}
                onReport={null}
                threadOf={thread}
                blocked={social.blocked}
                className="thread"
              />
            </motion.div>
          )}
        </AnimatePresence>
        <AnimatePresence>
          {conv.kind === "dm" && prefs.showDmInfo && dmPartnerUid && (
            <motion.aside key="dm-info" className="dm-info" initial={{ width: 0, opacity: 0 }} animate={{ width: 320, opacity: 1 }} exit={{ width: 0, opacity: 0 }} transition={{ duration: 0.34, ease: EASE }}>
              <div className="dm-info-inner">
                <ProfileBody
                  pane
                  uid={dmPartnerUid}
                  me={me.uid}
                  myServerIds={serverIds ?? []}
                  onClose={() => setPref("showDmInfo", false)}
                  onOpenServer={selectSpace}
                  onMessage={() => {}}
                  onReport={(uid) => setReport({ targetType: "user", targetId: uid, targetLabel: dmPartner ? `@${dmPartner.username}` : uid })}
                  onEditProfile={() => setSettings("profile")}
                />
              </div>
            </motion.aside>
          )}
        </AnimatePresence>
        <AnimatePresence>{showMembers && memberEntries.length > 0 && <MemberList key="members" members={memberEntries} roles={roleMap} onOpenProfile={onOpenProfile} />}</AnimatePresence>
      </div>
    );
  } else if (selected === "home") {
    main = <FriendsPanel me={me.uid} onMessage={(uid) => void startDm(uid)} onOpenProfile={onOpenProfile} />;
  } else {
    main = (
      <section className="chat empty-state">
        <motion.div className="orb" initial={{ scale: 0.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}>
          <HashIcon width={30} height={30} />
        </motion.div>
        <h2>{server?.name ?? "Loading…"}</h2>
        <p>{server ? (allChannels.length ? "You don't have access to any channels here yet." : "This server has no channels yet.") : ""}</p>
      </section>
    );
  }

  return (
    <>
      <TitleBar crumb={crumb} onOpenSwitcher={() => setSwitcher(true)} />
      <motion.main className={`workspace ${prefs.compactMode ? "compact" : ""}`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.4 }}>
        <ServerRail
          servers={servers}
          selected={selected}
          unreadByServer={unreadByServer}
          homeUnread={homeUnread}
          isAdmin={isAdmin || isOwner}
          onSelect={selectSpace}
          onAdd={() => {
            setInviteCode(null);
            setModal("addServer");
          }}
          onAdmin={() => selectSpace("admin")}
        />
        {selected === "admin" ? null : server ? (
          <ServerSidebar
            server={server}
            member={myMember ?? null}
            channels={channels}
            unread={unread}
            active={active}
            onSelect={go}
            onNewChannel={() => setModal("newChannel")}
            onSettings={() => openServerSettings(memberCan(myMember, "manageServer") ? "overview" : memberCan(myMember, "manageChannels") ? "channels" : "members")}
            onInvite={() => (memberCan(myMember, "manageInvites") ? openServerSettings("invites") : toast("Ask someone who can manage invites for an invite link."))}
            onLeave={() => setModal("leaveServer")}
            onPrefs={() => setModal("serverPrefs")}
            footer={meCard}
          />
        ) : (
          <HomeSidebar
            me={me}
            dms={visibleDms}
            groups={groups}
            unread={unread}
            active={active}
            onSelect={go}
            onNew={() => setModal("newMessage")}
            onNewGroup={() => setModal("newGroup")}
            footer={meCard}
            friendsActive={!active}
            onFriends={openFriends}
            incomingCount={incoming.length}
            pendingDms={pendingDms}
          />
        )}
        {main}
      </motion.main>

      {(serverIds ?? []).map((sid) => (
        <ChannelsWatcher key={sid} sid={sid} onChannels={onChannels} />
      ))}
      {allConvs.map((c) => (
        <UnreadWatcher key={convKey(c)} conv={c} since={reads.get(convKey(c)) ?? baseline} me={me.uid} onCount={onUnreadCount} onFresh={onFresh} />
      ))}

      <LinkGuard />
      <QuickSwitcher open={switcher} onClose={() => setSwitcher(false)} items={switcherItems} />
      <AddServerModal open={modal === "addServer"} onClose={() => setModal("")} uid={me.uid} initialCode={inviteCode} onJoined={(sid) => selectSpace(sid)} />
      <NewMessageModal
        open={modal === "newMessage" || modal === "newGroup"}
        groupOnly={modal === "newGroup"}
        onClose={() => setModal("")}
        me={me.uid}
        recent={dmPartnerIds}
        onDm={(uid) => void startDm(uid)}
        onGroup={(gid) => go({ kind: "group", id: gid })}
      />
      {server && (
        <>
          <NewChannelModal
            open={modal === "newChannel"}
            onClose={() => setModal("")}
            serverId={server.id}
            position={allChannels.length}
            roles={roles ?? []}
            onCreated={(id, data) => {
              // Show it right away, before the listener catches up.
              const list = channelsBy.get(server.id) ?? [];
              if (!list.some((c) => c.id === id)) onChannels(server.id, [...list, toChannel(server.id, id, { ...data, name: id })]);
              go({ kind: "channel", serverId: server.id, id });
            }}
          />
          {myMember && (
            <ServerSettingsModal
              open={modal === "serverSettings"}
              onClose={() => setModal("")}
              server={server}
              member={myMember}
              roles={roles ?? []}
              initialTab={serverTab}
              channels={allChannels}
              me={me.uid}
              onDeleted={() => {
                setModal("");
                setNav((n) => ({ ...n, selected: "home" }));
              }}
            />
          )}
          {myMember && (
            <ServerOnboardingModal
              open={modal === "serverPrefs"}
              onClose={() => setModal("")}
              server={server}
              me={me}
              member={myMember}
              config={onboarding ?? null}
              roles={roles ?? []}
              members={members}
              prefs={myServerPrefs}
              emojis={serverEmoji}
              firstRun={!myServerPrefs?.onboarded && myMember.rank < 100 && onboarding?.enabled === true}
            />
          )}
          <ConfirmModal open={modal === "leaveServer"} onClose={() => setModal("")} title={`Leave ${server.name}?`} body="You'll need a new invite to come back." confirm="Leave server" danger onConfirm={doLeaveServer} />
        </>
      )}
      <GroupSettingsModal open={modal === "groupSettings"} onClose={() => setModal("")} group={activeGroup ?? null} me={me.uid} onLeft={() => (setModal(""), setActive(null))} />
      <SettingsModal
        open={!!settings}
        tab={settings ?? "account"}
        onTab={setSettings}
        onClose={() => setSettings(null)}
        user={user}
        me={me}
        servers={servers}
        notifPermission={notifPerm}
        onRequestNotifications={enableNotifications}
      />
      <ProfileDrawer
        uid={profileUid}
        me={me.uid}
        myServerIds={serverIds ?? []}
        onClose={() => setProfileUid(null)}
        onOpenServer={selectSpace}
        onMessage={(uid) => void startDm(uid)}
        onReport={(uid) => {
          const u = peekDoc<UserProfile>(`users/${uid}`);
          setProfileUid(null);
          setReport({ targetType: "user", targetId: uid, targetLabel: u ? `@${u.username}` : uid });
        }}
        onEditProfile={() => {
          setProfileUid(null);
          setSettings("profile");
        }}
      />
      <ReportModal target={report} onClose={() => setReport(null)} uid={me.uid} />
    </>
  );
}
