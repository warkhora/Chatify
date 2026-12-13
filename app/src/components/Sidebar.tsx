import { AnimatePresence, LayoutGroup, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { effectivePresence, otherMember } from "../lib/chat";
import type { Channel, ConvRef, DirectMessage, Presence, UserProfile } from "../lib/types";
import { convKey } from "../lib/types";
import { Avatar } from "./Avatar";
import { LogoutIcon, PaletteIcon, PlusIcon, UserIcon, BellIcon } from "./Icons";

const EASE = [0.22, 1, 0.36, 1] as const;

interface Props {
  me: UserProfile;
  channels: Channel[];
  dms: DirectMessage[];
  users: Map<string, UserProfile>;
  presence: Map<string, Presence>;
  unread: Map<string, number>;
  active: ConvRef | null;
  myPresence: Presence["state"];
  onSelect: (c: ConvRef) => void;
  onNewChannel: () => void;
  onNewDm: () => void;
  onThemes: () => void;
  onProfile: () => void;
  onSignOut: () => void;
  onEnableNotifications: (() => void) | null;
}

const item = {
  hidden: { opacity: 0, x: -10 },
  show: { opacity: 1, x: 0, transition: { duration: 0.45, ease: EASE } },
};

function Badge({ n }: { n: number }) {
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

export function Sidebar(p: Props) {
  const [menu, setMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menu) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenu(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [menu]);

  const isActive = (c: ConvRef) => !!p.active && p.active.kind === c.kind && p.active.id === c.id;

  return (
    <aside className="sidebar glass specular">
      <div className="scroll">
        <LayoutGroup id="nav">
          <div className="section-head">
            Channels
            <button className="icon-btn" title="Create channel" onClick={p.onNewChannel}>
              <PlusIcon />
            </button>
          </div>
          <motion.div initial="hidden" animate="show" variants={{ show: { transition: { staggerChildren: 0.035 } } }}>
            {p.channels.map((c) => {
              const ref: ConvRef = { kind: "channel", id: c.id };
              const n = p.unread.get(convKey(ref)) ?? 0;
              const active = isActive(ref);
              return (
                <motion.button key={c.id} variants={item} className={`nav-item ${active ? "active" : ""} ${n && !active ? "unread" : ""}`} onClick={() => p.onSelect(ref)} whileTap={{ scale: 0.98 }}>
                  <span className="nav-hover" />
                  {active && <motion.span layoutId="nav-pill" className="nav-pill" transition={{ type: "spring", stiffness: 520, damping: 40 }} />}
                  <span className="hash">#</span>
                  <span className="label">{c.name}</span>
                  {!active && <Badge n={n} />}
                </motion.button>
              );
            })}
          </motion.div>

          <div className="section-head">
            Direct messages
            <button className="icon-btn" title="New direct message" onClick={p.onNewDm}>
              <PlusIcon />
            </button>
          </div>
          <motion.div initial="hidden" animate="show" variants={{ show: { transition: { staggerChildren: 0.035, delayChildren: 0.1 } } }}>
            {p.dms.length === 0 && (
              <motion.button variants={item} className="nav-item" onClick={p.onNewDm}>
                <span className="nav-hover" />
                <span className="label" style={{ color: "var(--text-3)" }}>
                  Start a conversation…
                </span>
              </motion.button>
            )}
            {p.dms.map((d) => {
              const ref: ConvRef = { kind: "dm", id: d.id };
              const otherUid = otherMember(d.id, p.me.uid);
              const other = p.users.get(otherUid);
              const n = p.unread.get(convKey(ref)) ?? 0;
              const active = isActive(ref);
              return (
                <motion.button key={d.id} variants={item} className={`nav-item ${active ? "active" : ""} ${n && !active ? "unread" : ""}`} onClick={() => p.onSelect(ref)} whileTap={{ scale: 0.98 }}>
                  <span className="nav-hover" />
                  {active && <motion.span layoutId="nav-pill" className="nav-pill" transition={{ type: "spring", stiffness: 520, damping: 40 }} />}
                  <Avatar uid={otherUid} name={other?.displayName ?? "?"} photoURL={other?.photoURL} size={24} presence={effectivePresence(p.presence.get(otherUid))} />
                  <span className="label">{other?.displayName ?? "Unknown user"}</span>
                  {!active && <Badge n={n} />}
                </motion.button>
              );
            })}
          </motion.div>
        </LayoutGroup>
      </div>

      <div className="me-card" ref={menuRef} style={{ position: "relative" }}>
        <Avatar uid={p.me.uid} name={p.me.displayName} photoURL={p.me.photoURL} size={34} presence={p.myPresence} />
        <div className="who">
          <div className="name">{p.me.displayName}</div>
          <div className="status">{p.myPresence === "online" ? "Online" : p.myPresence === "away" ? "Away" : "Offline"}</div>
        </div>
        <button className="icon-btn" title="Themes" onClick={p.onThemes}>
          <PaletteIcon />
        </button>
        <button className="icon-btn" title="Account" onClick={() => setMenu((v) => !v)}>
          <UserIcon />
        </button>
        <AnimatePresence>
          {menu && (
            <motion.div
              className="popover menu glass specular"
              style={{ bottom: 58, right: 10 }}
              initial={{ opacity: 0, y: 8, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 6, scale: 0.98 }}
              transition={{ type: "spring", stiffness: 500, damping: 36 }}
            >
              <button onClick={() => (setMenu(false), p.onProfile())}>
                <UserIcon /> Edit profile
              </button>
              <button onClick={() => (setMenu(false), p.onThemes())}>
                <PaletteIcon /> Themes
              </button>
              {p.onEnableNotifications && (
                <button onClick={() => (setMenu(false), p.onEnableNotifications?.())}>
                  <BellIcon /> Enable notifications
                </button>
              )}
              <div className="sep" />
              <button className="danger" onClick={() => (setMenu(false), p.onSignOut())}>
                <LogoutIcon /> Sign out
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </aside>
  );
}
