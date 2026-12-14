import { signOut, type User } from "firebase/auth";
import { Timestamp } from "firebase/firestore";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent, type ReactElement } from "react";
import { isOwnerUser, watchAdminRecord } from "../lib/admin";
import { openDm, otherMember, previewText, setPresence, watchDms, watchGroups, watchReads, watchUnread } from "../lib/chat";
import { watchCustomEmojis } from "../lib/emoji";
import { auth } from "../lib/firebase";
import { getPrefs, setPref, usePrefs } from "../lib/prefs";
import { updateProfile } from "../lib/profile";
import { canManage, canModerate, forgetServer, leaveServer, parseInviteCode, toServer, watchChannels, watchMembers, watchMyRole, watchServerIds } from "../lib/servers";
import { effectivePresence, peekDoc, usePresence, useLiveDocs, useUser, useUsers, visibleName } from "../lib/store";
import type { Channel, ConvRef, CustomEmoji, DirectMessage, GroupChat, Message, PresenceState, Server, ServerMember, ServerRole, UserProfile } from "../lib/types";
import { convKey, sameConv } from "../lib/types";
import { useTheme } from "../theme/ThemeProvider";
import { THEMES, gradientCss } from "../theme/themes";
import { AdminPanel } from "./AdminPanel";
import { Avatar, UserName } from "./Avatar";
import { ChatView } from "./ChatView";
import { TitleBar } from "./Chrome";
import type { EmojiGroup } from "./EmojiPicker";
import { GearIcon, HashIcon, HomeIcon, LinkIcon, LogoutIcon, PaletteIcon, PlusIcon, ShieldIcon, UserIcon, UsersIcon } from "./Icons";
import { MemberList } from "./MemberList";
import { AddServerModal, ConfirmModal, GroupSettingsModal, NewChannelModal, NewMessageModal, ServerIcon } from "./Modals";
import { ProfileDrawer } from "./ProfileCard";
import { QuickSwitcher, type SwitcherItem } from "./QuickSwitcher";
import { ServerSettingsModal, type ServerSettingsTab } from "./ServerSettings";
import { SettingsModal, type SettingsTab } from "./Settings";
import { GroupAvatar, HomeSidebar, MeCard, ServerRail, ServerSidebar } from "./Sidebar";
import { ReportModal, type ReportTarget } from "./Support";
import { useToast } from "./Toasts";

const NAV_KEY = "chatify.nav.v2";
const AWAY_AFTER_MS = 3 * 60_000;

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

function DmHeader({ conv, me, onOpenProfile }: { conv: ConvRef; me: string; onOpenProfile: (uid: string, e: MouseEvent) => void }) {
  const uid = otherMember(conv.id, me);
  const user = useUser(uid);
  const presence = usePresence(uid);
  const st = effectivePresence(presence);
  return (
    <button className="ch-head-btn" onClick={(e) => onOpenProfile(uid, e)}>
      <Avatar user={user} uid={uid} size={28} presence={st} />
      <UserName user={user} size={15} />
      <span className="desc">{user?.status === "deleting" ? "" : `@${user?.username ?? "…"} · ${st === "online" ? "Online" : st === "away" ? "Away" : "Offline"}`}</span>
    </button>
  );
}

export function Workspace({ me, user }: { me: UserProfile; user: User }) {
  const toast = useToast();
  const prefs = usePrefs();
  const theme = useTheme();
  const [nav, setNav] = useState<NavState>(loadNav);
  const [active, setActive] = useState<ConvRef | null>(null);
  const [serverIds, setServerIds] = useState<string[] | null>(null);
  const [channelsBy, setChannelsBy] = useState<Map<string, Channel[]>>(new Map());
  const [dms, setDms] = useState<DirectMessage[]>([]);
  const [groups, setGroups] = useState<GroupChat[]>([]);
  const [reads, setReads] = useState<Map<string, Timestamp>>(new Map());
  const [unread, setUnread] = useState<Map<string, number>>(new Map());
  const [myRole, setMyRole] = useState<ServerRole | null | undefined>(undefined);
  const [members, setMembers] = useState<ServerMember[]>([]);
  const [myEmoji, setMyEmoji] = useState<CustomEmoji[]>([]);
  const [serverEmoji, setServerEmoji] = useState<CustomEmoji[]>([]);
  const [isAdmin, setIsAdmin] = useState(false);
  const [focused, setFocused] = useState(document.hasFocus());
  const [myState, setMyState] = useState<PresenceState>("online");
  const [modal, setModal] = useState<"" | "addServer" | "newMessage" | "newGroup" | "newChannel" | "groupSettings" | "serverSettings" | "leaveServer">("");
  const [inviteCode, setInviteCode] = useState<string | null>(null);
  const [settings, setSettings] = useState<SettingsTab | null>(null);
  const [profileUid, setProfileUid] = useState<string | null>(null);
  const [report, setReport] = useState<ReportTarget | null>(null);
  const [switcher, setSwitcher] = useState(false);
  const [notifPerm, setNotifPerm] = useState<NotificationPermission>(typeof Notification !== "undefined" ? Notification.permission : "denied");

  const isOwner = isOwnerUser(user);
  const selected = nav.selected;
  const activeRef = useRef(active);
  const focusedRef = useRef(focused);
  activeRef.current = active;
  focusedRef.current = focused;

  /* ----- Subscriptions ----- */
  useEffect(() => watchServerIds(me.uid, setServerIds), [me.uid]);
  useEffect(() => watchDms(me.uid, setDms), [me.uid]);
  useEffect(() => watchGroups(me.uid, setGroups), [me.uid]);
  useEffect(() => watchReads(me.uid, setReads), [me.uid]);
  useEffect(() => watchCustomEmojis("user", me.uid, setMyEmoji), [me.uid]);
  useEffect(() => watchAdminRecord(me.uid, (r) => setIsAdmin(!!r)), [me.uid]);

  const serverMap = useLiveDocs((serverIds ?? []).map((s) => `servers/${s}`), toServer);
  const servers = useMemo(() => (serverIds ?? []).map((id) => serverMap.get(id)).filter((s): s is Server => !!s), [serverIds, serverMap]);
  const server = selected !== "home" && selected !== "admin" ? (serverMap.get(selected) ?? null) : null;
  const channels = useMemo(() => (server ? (channelsBy.get(server.id) ?? []) : []), [server, channelsBy]);

  const onChannels = useCallback((sid: string, list: Channel[]) => {
    setChannelsBy((prev) => {
      const next = new Map(prev);
      next.set(sid, list);
      return next;
    });
  }, []);

  useEffect(() => {
    setMyRole(undefined);
    setMembers([]);
    setServerEmoji([]);
    if (!server) return;
    const a = watchMyRole(server.id, me.uid, setMyRole);
    const b = watchMembers(server.id, setMembers, () => setMembers([]));
    const c = watchCustomEmojis("server", server.id, setServerEmoji);
    return () => {
      a();
      b();
      c();
    };
  }, [server?.id, me.uid]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => localStorage.setItem(NAV_KEY, JSON.stringify(nav)), [nav]);

  // Drop a selection that no longer exists.
  useEffect(() => {
    if (serverIds && selected !== "home" && selected !== "admin" && !serverIds.includes(selected)) setNav((n) => ({ ...n, selected: "home" }));
    if (selected === "admin" && !isAdmin && !isOwner) {
      const t = setTimeout(() => setNav((n) => (n.selected === "admin" ? { ...n, selected: "home" } : n)), 1500);
      return () => clearTimeout(t);
    }
  }, [serverIds, selected, isAdmin, isOwner]);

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
    if (!channels.length) return setActive(null);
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

  useEffect(() => {
    const compute = (): PresenceState => (Date.now() - lastInput.current > AWAY_AFTER_MS && !focusedRef.current ? "away" : "online");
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
    for (const d of dms) list.push({ kind: "dm", id: d.id });
    for (const g of groups) list.push({ kind: "group", id: g.id });
    return list.slice(0, 250);
  }, [channelsBy, serverIds, dms, groups]);

  const baseline = useMemo(() => me.createdAt ?? Timestamp.now(), [me.createdAt]);
  const onUnreadCount = useCallback((key: string, n: number) => {
    setUnread((prev) => {
      if (prev.get(key) === n) return prev;
      const next = new Map(prev);
      next.set(key, n);
      return next;
    });
  }, []);

  const notifyRef = useRef<(c: ConvRef, m: Message) => void>(() => {});
  notifyRef.current = (c, m) => {
    const p = getPrefs();
    if (c.kind === "channel" ? !p.notifyServers : !p.notifyDms) return;
    if (p.flashTaskbar) window.chatify?.window.flash();
    if (!p.desktopNotifications || typeof Notification === "undefined" || Notification.permission !== "granted") return;
    const author = peekDoc<UserProfile>(`users/${m.authorId}`);
    const name = author ? visibleName(author) : "Someone";
    let where = "";
    if (c.kind === "channel") {
      const s = serverMap.get(c.serverId);
      const ch = channelsBy.get(c.serverId)?.find((x) => x.id === c.id);
      where = ` · #${ch?.name ?? "channel"}${s ? ` (${s.name})` : ""}`;
    } else if (c.kind === "group") {
      const g = groups.find((x) => x.id === c.id);
      where = g?.name ? ` · ${g.name}` : " · group";
    }
    const n = new Notification(`${name}${where}`, { body: previewText(m).replace(/<:([a-z0-9_]+):[A-Za-z0-9]+>/g, ":$1:"), tag: convKey(c) });
    n.onclick = () => {
      window.focus();
      go(c);
    };
  };
  const onFresh = useCallback((c: ConvRef, m: Message) => {
    if (!sameConv(activeRef.current, c) || !focusedRef.current) notifyRef.current(c, m);
  }, []);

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
  const homeUnread = unreadFor((k) => k.startsWith("d_") || k.startsWith("g_"));
  const totalUnread = unreadFor(() => true);
  useEffect(() => {
    document.title = totalUnread ? `(${totalUnread}) Chatify` : "Chatify";
  }, [totalUnread]);

  /* ----- Actions ----- */
  const startDm = useCallback(
    async (uid: string) => {
      setModal("");
      setProfileUid(null);
      try {
        go({ kind: "dm", id: await openDm(me.uid, uid) });
      } catch (e) {
        toast(e instanceof Error ? e.message : "Couldn't open that conversation.", "error");
      }
    },
    [me.uid, toast, go],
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
    if (selected === "home") return [...dms.map((d) => ({ kind: "dm" as const, id: d.id })), ...groups.map((g) => ({ kind: "group" as const, id: g.id }))];
    if (server) return channels.map((c) => ({ kind: "channel" as const, serverId: server.id, id: c.id }));
    return [];
  }, [selected, dms, groups, server, channels]);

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
  const dmPartnerIds = useMemo(() => dms.map((d) => otherMember(d.id, me.uid)), [dms, me.uid]);
  const dmPartners = useUsers(dmPartnerIds);
  const groupUsers = useUsers([...new Set(groups.flatMap((g) => g.members.slice(0, 4)))]);

  const switcherItems = useMemo<SwitcherItem[]>(() => {
    const list: SwitcherItem[] = [];
    for (const s of servers) {
      list.push({ id: `s:${s.id}`, group: "Servers", label: s.name, icon: <ServerIcon server={s} size={20} />, keywords: s.description, hint: unreadByServer.get(s.id) ? `${unreadByServer.get(s.id)} unread` : undefined, run: () => selectSpace(s.id) });
      for (const c of channelsBy.get(s.id) ?? []) {
        const ref: ConvRef = { kind: "channel", serverId: s.id, id: c.id };
        const n = unread.get(convKey(ref));
        list.push({ id: `c:${s.id}:${c.id}`, group: "Channels", label: `#${c.name}`, hint: n ? `${n} unread · ${s.name}` : s.name, icon: <HashIcon width={16} height={16} />, keywords: `${c.description} ${s.name}`, run: () => go(ref) });
      }
    }
    for (const d of dms) {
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
      { id: "a:msg", group: "Actions", label: "New message or group chat", icon: <PlusIcon width={16} height={16} />, keywords: "dm group people", run: () => setModal("newMessage") },
      { id: "a:server", group: "Actions", label: "Create or join a server", icon: <PlusIcon width={16} height={16} />, keywords: "invite new", run: () => setModal("addServer") },
      { id: "a:theme", group: "Actions", label: "Theme Creator", icon: <PaletteIcon width={16} height={16} />, keywords: "appearance gradient custom", run: () => setSettings("appearance") },
      { id: "a:profile", group: "Actions", label: "Edit profile", icon: <UserIcon width={16} height={16} />, keywords: "display name avatar banner", run: () => setSettings("profile") },
      { id: "a:settings", group: "Actions", label: "Settings", icon: <GearIcon width={16} height={16} />, keywords: "preferences account", run: () => setSettings("account") },
    );
    if (isAdmin || isOwner) list.push({ id: "a:admin", group: "Actions", label: "Admin Panel", icon: <ShieldIcon width={16} height={16} />, keywords: "moderation reports", run: () => selectSpace("admin") });
    list.push({ id: "a:signout", group: "Actions", label: "Sign out", icon: <LogoutIcon width={16} height={16} />, keywords: "log out", run: () => void doSignOut() });
    return list;
  }, [servers, channelsBy, unread, unreadByServer, dms, groups, dmPartners, groupUsers, me.uid, theme, isAdmin, isOwner, go, selectSpace, doSignOut]);

  /* ----- Emoji groups for the picker ----- */
  const emojiGroups = useMemo<EmojiGroup[]>(() => {
    const g: EmojiGroup[] = [];
    if (active?.kind === "channel" && server && serverEmoji.length) g.push({ label: server.name, emojis: serverEmoji });
    if (myEmoji.length) g.push({ label: "Your emoji", emojis: myEmoji });
    return g;
  }, [active?.kind, server, serverEmoji, myEmoji]);
  const allCustom = useMemo(() => emojiGroups.flatMap((g) => g.emojis), [emojiGroups]);

  /* ----- Main pane ----- */
  const activeChannel = active?.kind === "channel" ? channels.find((c) => c.id === active.id) : undefined;
  const activeGroup = active?.kind === "group" ? groups.find((g) => g.id === active.id) : undefined;
  const dmPartner = active?.kind === "dm" ? dmPartners.get(otherMember(active.id, me.uid)) : undefined;
  const crumb =
    selected === "admin"
      ? "Admin Panel"
      : active?.kind === "channel"
        ? `${server?.name ?? ""} › #${activeChannel?.name ?? ""}`
        : active?.kind === "dm"
          ? visibleName(dmPartner)
          : active?.kind === "group"
            ? activeGroup?.name || "Group chat"
            : selected === "home"
              ? "Home"
              : server?.name;

  const showMembers = prefs.showMemberList && (active?.kind === "channel" || active?.kind === "group");
  const memberEntries = useMemo(
    () => (active?.kind === "channel" ? members.map((m) => ({ uid: m.uid, role: m.role })) : activeGroup ? activeGroup.members.map((uid) => ({ uid })) : []),
    [active?.kind, members, activeGroup],
  );

  const meCard = <MeCard me={me} presence={myState} onOpenProfile={() => setProfileUid(me.uid)} onSettings={() => setSettings("account")} />;

  let main: ReactElement;
  if (selected === "admin" && (isAdmin || isOwner)) {
    main = <AdminPanel me={me.uid} isOwner={isOwner} onOpenProfile={openProfile} />;
  } else if (server && myRole === null) {
    main = (
      <section className="chat glass specular empty-state">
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
    const header =
      conv.kind === "channel" ? (
        <>
          <span className="hash">#</span>
          <span className="title">{activeChannel?.name ?? ""}</span>
          {activeChannel?.description && <span className="desc">{activeChannel.description}</span>}
        </>
      ) : conv.kind === "dm" ? (
        <DmHeader conv={conv} me={me.uid} onOpenProfile={onOpenProfile} />
      ) : (
        <>
          {activeGroup && <GroupAvatar group={activeGroup} me={me.uid} users={groupUsers} size={26} />}
          <span className="title">{activeGroup?.name || activeGroup?.members.filter((m) => m !== me.uid).map((m) => visibleName(groupUsers.get(m))).slice(0, 3).join(", ")}</span>
          <span className="desc">{activeGroup?.members.length} members · only members can see this chat</span>
        </>
      );
    const headerActions = (
      <div className="head-actions">
        {conv.kind === "channel" && canModerate(myRole) && (
          <button className="icon-btn" title="Invite people" onClick={() => openServerSettings("invites")}>
            <LinkIcon />
          </button>
        )}
        {conv.kind === "group" && (
          <button className="icon-btn" title="Group settings" onClick={() => setModal("groupSettings")}>
            <GearIcon />
          </button>
        )}
        {conv.kind !== "dm" && (
          <button className={`icon-btn ${prefs.showMemberList ? "on" : ""}`} title="Toggle member list" onClick={() => setPref("showMemberList", !prefs.showMemberList)}>
            <UsersIcon />
          </button>
        )}
      </div>
    );
    const welcome =
      conv.kind === "channel"
        ? { orb: <HashIcon width={30} height={30} />, title: `Welcome to #${activeChannel?.name ?? ""}`, text: activeChannel?.description || `This is the start of #${activeChannel?.name ?? ""} in ${server?.name ?? "this server"}.` }
        : conv.kind === "dm"
          ? { orb: <Avatar user={dmPartner} size={64} />, title: visibleName(dmPartner), text: `This is the beginning of your direct messages with ${visibleName(dmPartner)}. Only the two of you can see them.` }
          : { orb: <UsersIcon width={30} height={30} />, title: activeGroup?.name || "Group chat", text: "This is the start of your group chat. Only its members can read it." };
    const readOnly =
      conv.kind === "channel" && server?.suspended
        ? "This server is suspended. Messages are read-only."
        : conv.kind === "dm" && dmPartner?.status === "deleting"
          ? "This account is scheduled for deletion. You can't send messages to it."
          : conv.kind === "dm" && dmPartner?.status === "banned"
            ? "This account is suspended."
            : null;

    main = (
      <div className="main-row">
        <AnimatePresence mode="wait">
          <motion.div key={convKey(conv)} className="chat-slot" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.26, ease: [0.22, 1, 0.36, 1] }}>
            <ChatView
              conv={conv}
              me={me}
              title={conv.kind === "channel" ? `#${activeChannel?.name ?? ""}` : conv.kind === "dm" ? `@${dmPartner?.username ?? ""}` : activeGroup?.name || "the group"}
              header={
                <>
                  {header}
                  {headerActions}
                </>
              }
              welcome={welcome}
              windowFocused={focused}
              rateLimit={conv.kind === "channel" ? server?.rateLimit : undefined}
              canModerate={conv.kind === "channel" && canModerate(myRole)}
              readOnly={readOnly}
              emojiGroups={emojiGroups}
              customEmojis={allCustom}
              onOpenProfile={onOpenProfile}
              onReport={
                conv.kind === "channel"
                  ? (m) =>
                      setReport({
                        targetType: "message",
                        targetId: `servers/${conv.serverId}/channels/${conv.id}/messages/${m.id}`,
                        targetLabel: `Message by @${peekDoc<UserProfile>(`users/${m.authorId}`)?.username ?? m.authorId} in #${activeChannel?.name ?? ""} (${server?.name ?? ""})`,
                        excerpt: m.text.slice(0, 500),
                      })
                  : null
              }
            />
          </motion.div>
        </AnimatePresence>
        <AnimatePresence>{showMembers && memberEntries.length > 0 && <MemberList key="members" members={memberEntries} onOpenProfile={onOpenProfile} />}</AnimatePresence>
      </div>
    );
  } else {
    main = (
      <section className="chat glass specular empty-state">
        <motion.div className="orb" initial={{ scale: 0.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}>
          {selected === "home" ? <HomeIcon width={30} height={30} /> : <HashIcon width={30} height={30} />}
        </motion.div>
        {selected === "home" ? (
          <>
            <h2>Hey {me.displayName} 👋</h2>
            <p>Start a direct message or a group chat with up to 10 people, or hop into one of your servers.</p>
            <div className="row-inline center">
              <button className="btn primary" onClick={() => setModal("newMessage")}>
                New message
              </button>
              <button className="btn secondary" onClick={() => setModal("addServer")}>
                Create or join a server
              </button>
            </div>
          </>
        ) : (
          <>
            <h2>{server?.name ?? "Loading…"}</h2>
            <p>{server ? "This server has no channels yet." : ""}</p>
          </>
        )}
      </section>
    );
  }

  return (
    <>
      <TitleBar crumb={crumb} onOpenSwitcher={() => setSwitcher(true)} />
      <motion.main className={`workspace ${prefs.compactMode ? "compact" : ""}`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.5 }}>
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
            role={myRole ?? null}
            channels={channels}
            unread={unread}
            active={active}
            onSelect={go}
            onNewChannel={() => setModal("newChannel")}
            onSettings={() => openServerSettings(canManage(myRole) ? "overview" : "members")}
            onInvite={() => (canModerate(myRole) ? openServerSettings("invites") : toast("Ask a moderator or admin of this server for an invite link."))}
            onLeave={() => setModal("leaveServer")}
            footer={meCard}
          />
        ) : (
          <HomeSidebar me={me} dms={dms} groups={groups} unread={unread} active={active} onSelect={go} onNew={() => setModal("newMessage")} onNewGroup={() => setModal("newGroup")} footer={meCard} />
        )}
        {main}
      </motion.main>

      {(serverIds ?? []).map((sid) => (
        <ChannelsWatcher key={sid} sid={sid} onChannels={onChannels} />
      ))}
      {allConvs.map((c) => (
        <UnreadWatcher key={convKey(c)} conv={c} since={reads.get(convKey(c)) ?? baseline} me={me.uid} onCount={onUnreadCount} onFresh={onFresh} />
      ))}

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
          <NewChannelModal open={modal === "newChannel"} onClose={() => setModal("")} serverId={server.id} position={channels.length} onCreated={(id) => go({ kind: "channel", serverId: server.id, id })} />
          {myRole && (
            <ServerSettingsModal
              open={modal === "serverSettings"}
              onClose={() => setModal("")}
              server={server}
              role={myRole}
              initialTab={serverTab}
              channels={channels}
              me={me.uid}
              onDeleted={() => {
                setModal("");
                setNav((n) => ({ ...n, selected: "home" }));
              }}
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
