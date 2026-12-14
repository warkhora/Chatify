import { AnimatePresence, LayoutGroup, motion } from "motion/react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { otherMember } from "../lib/chat";
import { canManage, loadServerBanner } from "../lib/servers";
import { effectivePresence, usePresences, useUsers, visibleName } from "../lib/store";
import { bannerCss } from "../lib/style";
import type { Channel, ConvRef, DirectMessage, GroupChat, PresenceState, Server, ServerRole, UserProfile } from "../lib/types";
import { convKey } from "../lib/types";
import { Avatar, StyledName } from "./Avatar";
import { ChevronIcon, GearIcon, HomeIcon, LinkIcon, LogoutIcon, PlusIcon, ShieldIcon, UsersIcon } from "./Icons";
import { ServerIcon } from "./Modals";

const EASE = [0.22, 1, 0.36, 1] as const;
const item = { hidden: { opacity: 0, x: -10 }, show: { opacity: 1, x: 0, transition: { duration: 0.45, ease: EASE } } };

export function Badge({ n }: { n: number }) {
  return (
    <AnimatePresence>
      {n > 0 && (
        <motion.span className="badge" initial={{ scale: 0.4, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.4, opacity: 0 }} transition={{ type: "spring", stiffness: 600, damping: 28 }}>
          {n >= 50 ? "50+" : n}
        </motion.span>
      )}
    </AnimatePresence>
  );
}

/* ---------------- Server rail ---------------- */

export function ServerRail({
  servers,
  selected,
  unreadByServer,
  homeUnread,
  isAdmin,
  onSelect,
  onAdd,
  onAdmin,
}: {
  servers: Server[];
  selected: string;
  unreadByServer: Map<string, number>;
  homeUnread: number;
  isAdmin: boolean;
  onSelect: (id: string) => void;
  onAdd: () => void;
  onAdmin: () => void;
}) {
  return (
    <nav className="rail" aria-label="Servers">
      <LayoutGroup id="rail">
        <RailItem active={selected === "home"} label="Home" unread={homeUnread} onClick={() => onSelect("home")}>
          <div className="rail-home">
            <HomeIcon width={22} height={22} />
          </div>
        </RailItem>
        <div className="rail-sep" />
        <motion.div className="rail-list" initial="hidden" animate="show" variants={{ show: { transition: { staggerChildren: 0.04 } } }}>
          {servers.map((s) => (
            <motion.div key={s.id} variants={{ hidden: { opacity: 0, scale: 0.6 }, show: { opacity: 1, scale: 1, transition: { type: "spring", stiffness: 500, damping: 30 } } }}>
              <RailItem active={selected === s.id} label={s.name} unread={unreadByServer.get(s.id) ?? 0} onClick={() => onSelect(s.id)}>
                <ServerIcon server={s} size={44} />
              </RailItem>
            </motion.div>
          ))}
        </motion.div>
        <RailItem active={false} label="Create or join a server" onClick={onAdd}>
          <div className="rail-add">
            <PlusIcon width={20} height={20} />
          </div>
        </RailItem>
        {isAdmin && (
          <RailItem active={selected === "admin"} label="Admin Panel" onClick={onAdmin}>
            <div className="rail-admin">
              <ShieldIcon width={20} height={20} />
            </div>
          </RailItem>
        )}
      </LayoutGroup>
    </nav>
  );
}

function RailItem({ active, label, unread = 0, onClick, children }: { active: boolean; label: string; unread?: number; onClick: () => void; children: ReactNode }) {
  return (
    <div className={`rail-item ${active ? "active" : ""}`}>
      {active && <motion.span layoutId="rail-pill" className="rail-pill" transition={{ type: "spring", stiffness: 520, damping: 38 }} />}
      {!active && unread > 0 && <span className="rail-dot" />}
      <motion.button className="rail-btn" onClick={onClick} whileHover={{ scale: 1.06, borderRadius: 16 }} whileTap={{ scale: 0.94 }} aria-label={label} title={label}>
        {children}
      </motion.button>
      {unread > 0 && !active && <span className="rail-count">{unread >= 50 ? "50+" : unread}</span>}
    </div>
  );
}

/* ---------------- Me card ---------------- */

export function MeCard({ me, presence, onOpenProfile, onSettings }: { me: UserProfile; presence: PresenceState; onOpenProfile: () => void; onSettings: () => void }) {
  return (
    <div className="me-card">
      <button className="me-who" onClick={onOpenProfile} title="View your profile">
        <Avatar user={me} size={34} presence={presence} />
        <div className="who">
          <StyledName user={me} className="name" />
          <div className="status">{me.statusText || `@${me.username}`}</div>
        </div>
      </button>
      <button className="icon-btn" title="Settings" onClick={onSettings}>
        <GearIcon />
      </button>
    </div>
  );
}

/* ---------------- Home sidebar (DMs & groups) ---------------- */

export function HomeSidebar({
  me,
  dms,
  groups,
  unread,
  active,
  onSelect,
  onNew,
  onNewGroup,
  footer,
}: {
  me: UserProfile;
  dms: DirectMessage[];
  groups: GroupChat[];
  unread: Map<string, number>;
  active: ConvRef | null;
  onSelect: (c: ConvRef) => void;
  onNew: () => void;
  onNewGroup: () => void;
  footer: ReactNode;
}) {
  const partnerIds = dms.map((d) => otherMember(d.id, me.uid));
  const partners = useUsers(partnerIds);
  const presence = usePresences(partnerIds);
  const groupMemberIds = [...new Set(groups.flatMap((g) => g.members.slice(0, 4)))];
  const groupUsers = useUsers(groupMemberIds);
  const isActive = (c: ConvRef) => !!active && convKey(active) === convKey(c);

  return (
    <aside className="sidebar glass specular">
      <div className="sb-head home">
        <div className="sb-title">Home</div>
        <button className="icon-btn" title="New message or group" onClick={onNew}>
          <PlusIcon />
        </button>
      </div>
      <div className="scroll">
        <LayoutGroup id="nav">
          <div className="section-head">Direct messages</div>
          <motion.div initial="hidden" animate="show" variants={{ show: { transition: { staggerChildren: 0.035 } } }}>
            {dms.length === 0 && (
              <motion.button variants={item} className="nav-item" onClick={onNew}>
                <span className="nav-hover" />
                <span className="label" style={{ color: "var(--text-3)" }}>
                  Start a conversation…
                </span>
              </motion.button>
            )}
            {dms.map((d) => {
              const ref: ConvRef = { kind: "dm", id: d.id };
              const otherUid = otherMember(d.id, me.uid);
              const other = partners.get(otherUid);
              const n = unread.get(convKey(ref)) ?? 0;
              const on = isActive(ref);
              return (
                <motion.button key={d.id} variants={item} className={`nav-item tall ${on ? "active" : ""} ${n && !on ? "unread" : ""}`} onClick={() => onSelect(ref)} whileTap={{ scale: 0.98 }}>
                  <span className="nav-hover" />
                  {on && <motion.span layoutId="nav-pill" className="nav-pill" transition={{ type: "spring", stiffness: 520, damping: 40 }} />}
                  <Avatar user={other} uid={otherUid} size={30} presence={effectivePresence(presence.get(otherUid))} />
                  <span className="label">
                    <StyledName user={other} />
                    {other?.statusText && other.status !== "deleting" && <span className="sub-label">{other.statusText}</span>}
                  </span>
                  {!on && <Badge n={n} />}
                </motion.button>
              );
            })}
          </motion.div>

          <div className="section-head">
            Group chats
            <button className="icon-btn" title="New group chat" onClick={onNewGroup}>
              <PlusIcon />
            </button>
          </div>
          <motion.div initial="hidden" animate="show" variants={{ show: { transition: { staggerChildren: 0.035, delayChildren: 0.08 } } }}>
            {groups.length === 0 && <p className="sb-empty">Groups of 2–10 people show up here.</p>}
            {groups.map((g) => {
              const ref: ConvRef = { kind: "group", id: g.id };
              const n = unread.get(convKey(ref)) ?? 0;
              const on = isActive(ref);
              const others = g.members.filter((m) => m !== me.uid);
              const label = g.name || others.map((u) => visibleName(groupUsers.get(u))).slice(0, 3).join(", ") || "Group";
              return (
                <motion.button key={g.id} variants={item} className={`nav-item tall ${on ? "active" : ""} ${n && !on ? "unread" : ""}`} onClick={() => onSelect(ref)} whileTap={{ scale: 0.98 }}>
                  <span className="nav-hover" />
                  {on && <motion.span layoutId="nav-pill" className="nav-pill" transition={{ type: "spring", stiffness: 520, damping: 40 }} />}
                  <GroupAvatar group={g} me={me.uid} users={groupUsers} size={30} />
                  <span className="label">
                    {label}
                    <span className="sub-label">{g.members.length} members</span>
                  </span>
                  {!on && <Badge n={n} />}
                </motion.button>
              );
            })}
          </motion.div>
        </LayoutGroup>
      </div>
      {footer}
    </aside>
  );
}

export function GroupAvatar({ group, me, users, size }: { group: GroupChat; me: string; users: Map<string, UserProfile>; size: number }) {
  if (group.icon) {
    return (
      <div className="avatar" style={{ width: size, height: size }}>
        <div className="face">
          <img src={group.icon} alt="" />
        </div>
      </div>
    );
  }
  const others = group.members.filter((m) => m !== me).slice(0, 2);
  return (
    <div className="group-avatar" style={{ width: size, height: size }}>
      {others.map((u, i) => (
        <span key={u} className={`ga ga${i}`}>
          <Avatar user={users.get(u)} uid={u} size={Math.round(size * 0.68)} />
        </span>
      ))}
    </div>
  );
}

/* ---------------- Server sidebar ---------------- */

export function ServerSidebar({
  server,
  role,
  channels,
  unread,
  active,
  onSelect,
  onNewChannel,
  onSettings,
  onInvite,
  onLeave,
  footer,
}: {
  server: Server;
  role: ServerRole | null;
  channels: Channel[];
  unread: Map<string, number>;
  active: ConvRef | null;
  onSelect: (c: ConvRef) => void;
  onNewChannel: () => void;
  onSettings: () => void;
  onInvite: () => void;
  onLeave: () => void;
  footer: ReactNode;
}) {
  const [menu, setMenu] = useState(false);
  const [bannerImg, setBannerImg] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const admin = canManage(role);

  useEffect(() => {
    setBannerImg(null);
    if (server.banner.type === "image") void loadServerBanner(server.id, server.banner.version).then(setBannerImg);
  }, [server.id, server.banner.type, server.banner.version]);

  useEffect(() => {
    if (!menu) return;
    const onDown = (e: MouseEvent) => menuRef.current && !menuRef.current.contains(e.target as Node) && setMenu(false);
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [menu]);

  return (
    <aside className="sidebar glass specular">
      <div className="sb-banner" style={bannerImg ? { backgroundImage: `url(${bannerImg})` } : bannerCss(server.banner)} ref={menuRef}>
        <button className="sb-server-btn" onClick={() => setMenu((v) => !v)}>
          <span className="nm">{server.name}</span>
          <motion.span animate={{ rotate: menu ? 90 : 0 }}>
            <ChevronIcon width={16} height={16} />
          </motion.span>
        </button>
        <AnimatePresence>
          {menu && (
            <motion.div
              className="popover menu glass specular"
              style={{ top: 52, left: 10, right: 10 }}
              initial={{ opacity: 0, y: -6, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -4, scale: 0.98 }}
              transition={{ type: "spring", stiffness: 500, damping: 36 }}
            >
              <button onClick={() => (setMenu(false), onInvite())}>
                <LinkIcon /> Invite people
              </button>
              {admin && (
                <button onClick={() => (setMenu(false), onSettings())}>
                  <GearIcon /> Server settings
                </button>
              )}
              {admin && (
                <button onClick={() => (setMenu(false), onNewChannel())}>
                  <PlusIcon /> Create channel
                </button>
              )}
              {!admin && role === "moderator" && (
                <button onClick={() => (setMenu(false), onSettings())}>
                  <UsersIcon /> Members & invites
                </button>
              )}
              {role !== "owner" && (
                <>
                  <div className="sep" />
                  <button className="danger" onClick={() => (setMenu(false), onLeave())}>
                    <LogoutIcon /> Leave server
                  </button>
                </>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
      {server.suspended && <div className="sb-warning">This server is suspended by Chatify. It's read-only.</div>}
      <div className="scroll">
        <LayoutGroup id="nav">
          <div className="section-head">
            Text channels
            {admin && (
              <button className="icon-btn" title="Create channel" onClick={onNewChannel}>
                <PlusIcon />
              </button>
            )}
          </div>
          <motion.div initial="hidden" animate="show" variants={{ show: { transition: { staggerChildren: 0.035 } } }} key={server.id}>
            {channels.map((c) => {
              const ref: ConvRef = { kind: "channel", serverId: server.id, id: c.id };
              const n = unread.get(convKey(ref)) ?? 0;
              const on = !!active && convKey(active) === convKey(ref);
              return (
                <motion.button key={c.id} variants={item} className={`nav-item ${on ? "active" : ""} ${n && !on ? "unread" : ""}`} onClick={() => onSelect(ref)} whileTap={{ scale: 0.98 }}>
                  <span className="nav-hover" />
                  {on && <motion.span layoutId="nav-pill" className="nav-pill" transition={{ type: "spring", stiffness: 520, damping: 40 }} />}
                  <span className="hash">#</span>
                  <span className="label">{c.name}</span>
                  {!on && <Badge n={n} />}
                </motion.button>
              );
            })}
          </motion.div>
        </LayoutGroup>
      </div>
      {footer}
    </aside>
  );
}
