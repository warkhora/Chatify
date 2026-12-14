import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useState, type ReactElement } from "react";
import { BADGES, demoteAdmin, moderateProfile, moderateServer, promoteAdmin, readPrivateEmail, searchServers, watchAdmins, watchAllTickets } from "../lib/admin";
import { getUserByUsername, searchUsersByUsername } from "../lib/profile";
import { useUser, useUsers } from "../lib/store";
import type { AdminRecord, Server, SupportTicket, TicketStatus, TicketType, UserProfile } from "../lib/types";
import { Avatar, BadgeRow, StyledName, UserName } from "./Avatar";
import { CrownIcon, FlagIcon, LockIcon, SearchIcon, ShieldIcon, UsersIcon } from "./Icons";
import { ConfirmModal, ServerIcon } from "./Modals";
import { STATUS_LABEL, StatusPill, TYPE_LABEL, TicketThread } from "./Support";
import { useToast } from "./Toasts";
import { formatDateTime } from "../lib/format";

type Section = "inbox" | "users" | "servers" | "admins";

/**
 * Chatify staff tools. Deliberately has no access to direct messages or group chats:
 * nothing here reads /dms or /groupChats, and the security rules deny it regardless.
 */
export function AdminPanel({ me, isOwner, onOpenProfile }: { me: string; isOwner: boolean; onOpenProfile: (uid: string) => void }) {
  const [section, setSection] = useState<Section>("inbox");
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  useEffect(() => watchAllTickets(setTickets), []);
  const openCount = tickets.filter((t) => t.status !== "resolved").length;

  const sections: { id: Section; label: string; icon: ReactElement; badge?: number }[] = [
    { id: "inbox", label: "Reports & Support", icon: <FlagIcon />, badge: openCount },
    { id: "users", label: "Users", icon: <UsersIcon /> },
    { id: "servers", label: "Servers", icon: <ShieldIcon /> },
    { id: "admins", label: "Admins", icon: <CrownIcon /> },
  ];

  return (
    <section className="admin glass specular">
      <header className="admin-head">
        <div className="ah-title">
          <ShieldIcon width={20} height={20} />
          <div>
            <div className="t">Admin Panel</div>
            <div className="s">
              {isOwner ? "Super Admin" : "Admin"} · Private conversations (DMs and group chats) are never visible here.
            </div>
          </div>
        </div>
        <div className="seg">
          {sections.map((s) => (
            <button key={s.id} className={section === s.id ? "on" : ""} onClick={() => setSection(s.id)}>
              {s.icon}
              {s.label}
              {!!s.badge && <span className="badge inline">{s.badge}</span>}
            </button>
          ))}
        </div>
      </header>
      <div className="admin-body">
        <AnimatePresence mode="wait">
          <motion.div key={section} className="admin-pane" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.22 }}>
            {section === "inbox" && <Inbox tickets={tickets} me={me} />}
            {section === "users" && <UsersSection onOpenProfile={onOpenProfile} />}
            {section === "servers" && <ServersSection />}
            {section === "admins" && <AdminsSection me={me} isOwner={isOwner} />}
          </motion.div>
        </AnimatePresence>
      </div>
    </section>
  );
}

/* ---------------- Inbox ---------------- */

function Inbox({ tickets, me }: { tickets: SupportTicket[]; me: string }) {
  const [status, setStatus] = useState<TicketStatus | "all">("open");
  const [type, setType] = useState<TicketType | "all">("all");
  const [open, setOpen] = useState<string | null>(null);
  const filtered = tickets.filter((t) => (status === "all" || t.status === status) && (type === "all" || t.type === type));
  const users = useUsers(filtered.slice(0, 100).map((t) => t.uid));
  const current = tickets.find((t) => t.id === open);
  if (current) return <TicketThread ticket={current} me={me} asAdmin onBack={() => setOpen(null)} />;

  return (
    <>
      <div className="filters">
        <div className="seg small">
          {(["open", "in-progress", "resolved", "all"] as const).map((s) => (
            <button key={s} className={status === s ? "on" : ""} onClick={() => setStatus(s)}>
              {s === "all" ? "All" : STATUS_LABEL[s]}
              <span className="dim"> {s === "all" ? tickets.length : tickets.filter((t) => t.status === s).length}</span>
            </button>
          ))}
        </div>
        <div className="seg small">
          {(["all", "report", "bug", "question", "feedback"] as const).map((t) => (
            <button key={t} className={type === t ? "on" : ""} onClick={() => setType(t)}>
              {t === "all" ? "Any type" : TYPE_LABEL[t]}
            </button>
          ))}
        </div>
      </div>
      <div className="ticket-list">
        {filtered.length === 0 && <p className="dim">Nothing here. 🎉</p>}
        {filtered.map((t) => (
          <button key={t.id} className="ticket-row" onClick={() => setOpen(t.id)}>
            <Avatar user={users.get(t.uid)} uid={t.uid} size={30} />
            <div className="tr-main">
              <div className="tr-subject">
                {!t.lastFromAdmin && t.status !== "resolved" && <span className="new-dot" title="Awaiting reply" />}
                {t.subject}
              </div>
              <div className="tr-sub">
                {TYPE_LABEL[t.type]} · {users.get(t.uid) ? `@${users.get(t.uid)!.username}` : "unknown user"} · {t.lastMessageAt && formatDateTime(t.lastMessageAt.toDate())}
              </div>
            </div>
            <StatusPill status={t.status} />
          </button>
        ))}
      </div>
    </>
  );
}

/* ---------------- Users ---------------- */

function UsersSection({ onOpenProfile }: { onOpenProfile: (uid: string) => void }) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<UserProfile[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  useEffect(() => {
    const s = q.trim().replace(/^@/, "");
    if (!s) return setResults([]);
    let alive = true;
    const t = setTimeout(async () => {
      const [list, exact] = await Promise.all([searchUsersByUsername(s, 20).catch((): UserProfile[] => []), getUserByUsername(s).catch(() => null)]);
      if (!alive) return;
      if (exact && !list.some((u) => u.uid === exact.uid)) list.unshift(exact);
      setResults(list);
    }, 250);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [q]);

  return (
    <div className="split">
      <div className="split-list">
        <div className="search-box">
          <SearchIcon width={16} height={16} />
          <input className="input bare" placeholder="Search by @username" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
        </div>
        {results.map((u) => (
          <button key={u.uid} className={`person ${selected === u.uid ? "sel" : ""}`} onClick={() => setSelected(u.uid)}>
            <Avatar user={u} size={32} />
            <div className="pinfo">
              <UserName user={u} />
              <div className="ps">
                @{u.username}
                {u.status !== "active" && <span className={`status-pill ${u.status}`}>{u.status}</span>}
              </div>
            </div>
          </button>
        ))}
      </div>
      <div className="split-detail">{selected ? <UserEditor key={selected} uid={selected} onOpenProfile={onOpenProfile} /> : <p className="dim">Select a user to moderate their public profile.</p>}</div>
    </div>
  );
}

function UserEditor({ uid, onOpenProfile }: { uid: string; onOpenProfile: (uid: string) => void }) {
  const toast = useToast();
  const user = useUser(uid);
  const [form, setForm] = useState<{ displayName: string; bio: string; statusText: string; badges: string[] } | null>(null);
  const [email, setEmail] = useState<string | null | undefined>(undefined);
  const [confirmBan, setConfirmBan] = useState(false);
  const [protectedOwner, setProtectedOwner] = useState(false);
  const [admins, setAdmins] = useState<AdminRecord[]>([]);
  useEffect(() => watchAdmins(setAdmins), []);
  useEffect(() => setProtectedOwner(admins.some((a) => a.uid === uid && a.protected)), [admins, uid]);
  useEffect(() => {
    if (user && !form) setForm({ displayName: user.displayName, bio: user.bio, statusText: user.statusText, badges: user.badges });
  }, [user, form]);

  if (!user || !form) return <span className="spinner" />;
  const run = (p: Promise<unknown>, ok: string) => void p.then(() => toast(ok)).catch(() => toast("That change was rejected.", "error"));

  return (
    <div className="user-editor">
      <div className="ue-head">
        <Avatar user={user} size={56} />
        <div>
          <StyledName user={user} size={20} />
          <div className="dim">@{user.username}</div>
          <div className="dim small">uid {user.uid}</div>
        </div>
        <button className="btn secondary" style={{ marginLeft: "auto" }} onClick={() => onOpenProfile(uid)}>
          View profile
        </button>
      </div>
      {protectedOwner ? (
        <div className="protected-note">
          <LockIcon width={16} height={16} /> This is the Chatify owner's account. It's permanently protected and can't be moderated or demoted by anyone.
        </div>
      ) : (
        <>
          <div className="kv">
            <span>Status: {user.status}</span>
            {user.status === "banned" ? (
              <button className="btn secondary" onClick={() => run(moderateProfile(uid, { status: "active" }), "User unbanned")}>
                Lift ban
              </button>
            ) : (
              user.status === "active" && (
                <button className="btn danger" onClick={() => setConfirmBan(true)}>
                  Ban from Chatify
                </button>
              )
            )}
          </div>
          <div className="kv">
            <span>Email: {email === undefined ? "hidden" : email ?? "none"}</span>
            {email === undefined && (
              <button className="ghost-btn" onClick={() => void readPrivateEmail(uid).then(setEmail).catch(() => toast("Couldn't load the email.", "error"))}>
                Reveal email
              </button>
            )}
          </div>
          <div className="field">
            <label>Display name</label>
            <input className="input" value={form.displayName} maxLength={32} onChange={(e) => setForm({ ...form, displayName: e.target.value })} />
          </div>
          <div className="field">
            <label>Status</label>
            <input className="input" value={form.statusText} maxLength={60} onChange={(e) => setForm({ ...form, statusText: e.target.value })} />
          </div>
          <div className="field">
            <label>Bio</label>
            <textarea className="input textarea" rows={3} value={form.bio} maxLength={190} onChange={(e) => setForm({ ...form, bio: e.target.value })} />
          </div>
          <div className="st-h">Badges</div>
          <div className="badge-grid">
            {Object.entries(BADGES)
              .filter(([id]) => id !== "owner")
              .map(([id, b]) => {
                const on = form.badges.includes(id);
                return (
                  <button key={id} className={`chip-btn ${on ? "on" : ""}`} onClick={() => setForm({ ...form, badges: on ? form.badges.filter((x) => x !== id) : [...form.badges, id] })}>
                    {b.icon} {b.label}
                  </button>
                );
              })}
          </div>
          <div className="actions left">
            <button className="btn secondary" onClick={() => run(moderateProfile(uid, { avatarThumb: null, avatarPreset: "aurora" }), "Avatar reset")}>
              Reset avatar
            </button>
            <button
              className="btn primary"
              disabled={!form.displayName.trim()}
              onClick={() => run(moderateProfile(uid, { displayName: form.displayName.trim(), bio: form.bio.trim(), statusText: form.statusText.trim(), badges: form.badges }), "Profile updated")}
            >
              Save public profile
            </button>
          </div>
          <ConfirmModal
            open={confirmBan}
            onClose={() => setConfirmBan(false)}
            title={`Ban @${user.username}?`}
            body="They'll be signed out of everything and see a suspension notice. You can lift the ban later."
            confirm="Ban user"
            danger
            onConfirm={() => moderateProfile(uid, { status: "banned" })}
          />
        </>
      )}
      {user.badges.length > 0 && (
        <div className="dim small" style={{ marginTop: 12 }}>
          Current badges: <BadgeRow badges={user.badges} />
        </div>
      )}
    </div>
  );
}

/* ---------------- Servers ---------------- */

function ServersSection() {
  const toast = useToast();
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Server[]>([]);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let alive = true;
    const t = setTimeout(() => void searchServers(q).then((r) => alive && setResults(r)).catch(() => alive && setResults([])), 250);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [q, tick]);
  const owners = useUsers(results.map((s) => s.ownerId));
  const run = (p: Promise<unknown>, ok: string) =>
    void p
      .then(() => (toast(ok), setTick((x) => x + 1)))
      .catch(() => toast("That change was rejected.", "error"));

  return (
    <>
      <div className="search-box">
        <SearchIcon width={16} height={16} />
        <input className="input bare" placeholder="Search servers by name (case-sensitive) or paste an id" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="server-table">
        {results.map((s) => (
          <div key={s.id} className={`st-row ${s.suspended ? "suspended" : ""}`}>
            <ServerIcon server={s} size={40} />
            <div className="st-who">
              <div className="nm">
                {s.name} {s.suspended && <span className="status-pill banned">suspended</span>}
              </div>
              <div className="dim small">
                Owner @{owners.get(s.ownerId)?.username ?? "…"} · {s.rateLimit}/min · {s.id}
              </div>
              {s.description && <div className="dim small clamp">{s.description}</div>}
            </div>
            <div className="st-actions">
              {s.icon && (
                <button className="ghost-btn" onClick={() => run(moderateServer(s.id, { icon: null }), "Icon removed")}>
                  Remove icon
                </button>
              )}
              {s.description && (
                <button className="ghost-btn" onClick={() => run(moderateServer(s.id, { description: "" }), "Description cleared")}>
                  Clear description
                </button>
              )}
              <button className={`btn ${s.suspended ? "secondary" : "danger"}`} onClick={() => run(moderateServer(s.id, { suspended: !s.suspended }), s.suspended ? "Server restored" : "Server suspended")}>
                {s.suspended ? "Restore" : "Suspend"}
              </button>
            </div>
          </div>
        ))}
        {results.length === 0 && <p className="dim">No servers found.</p>}
      </div>
    </>
  );
}

/* ---------------- Admins ---------------- */

function AdminsSection({ me, isOwner }: { me: string; isOwner: boolean }) {
  const toast = useToast();
  const [admins, setAdmins] = useState<AdminRecord[]>([]);
  const [username, setUsername] = useState("");
  const [confirm, setConfirm] = useState<AdminRecord | null>(null);
  useEffect(() => watchAdmins(setAdmins), []);
  const users = useUsers(admins.map((a) => a.uid));
  const sorted = useMemo(() => [...admins].sort((a, b) => Number(b.protected) - Number(a.protected)), [admins]);

  async function promote() {
    const u = await getUserByUsername(username.replace(/^@/, "")).catch(() => null);
    if (!u) return toast("No user with that username.", "error");
    if (admins.some((a) => a.uid === u.uid)) return toast(`@${u.username} is already an admin.`);
    try {
      await promoteAdmin(me, u.uid);
      setUsername("");
      toast(`@${u.username} is now an admin`);
    } catch {
      toast("Only the Chatify owner can promote admins.", "error");
    }
  }

  return (
    <>
      <p className="st-desc">Admins can moderate public profiles and servers and answer support tickets. They can never read direct messages or group chats.</p>
      {isOwner && (
        <div className="row-inline">
          <div className="username-field compact">
            <span className="at">@</span>
            <input className="input" placeholder="username" value={username} onChange={(e) => setUsername(e.target.value.toLowerCase())} onKeyDown={(e) => e.key === "Enter" && void promote()} />
          </div>
          <button className="btn primary" disabled={!username.trim()} onClick={() => void promote()}>
            Promote to admin
          </button>
        </div>
      )}
      <div className="member-table">
        {sorted.map((a) => {
          const u = users.get(a.uid);
          return (
            <div key={a.uid} className="mt-row">
              <Avatar user={u} uid={a.uid} size={34} />
              <div className="mt-who">
                <StyledName user={u} />
                <div className="dim small">@{u?.username ?? "…"}</div>
              </div>
              {a.protected ? (
                <span className="role-pill rp-owner" title="Permanent Super Admin. Can't be removed or demoted, not even by themselves.">
                  <LockIcon width={12} height={12} /> Owner · Super Admin
                </span>
              ) : (
                <>
                  <span className="role-pill rp-admin">Admin</span>
                  {isOwner && (
                    <button className="ghost-btn danger" onClick={() => setConfirm(a)}>
                      Demote
                    </button>
                  )}
                </>
              )}
            </div>
          );
        })}
      </div>
      <ConfirmModal
        open={!!confirm}
        onClose={() => setConfirm(null)}
        title={`Remove @${confirm ? users.get(confirm.uid)?.username ?? "admin" : ""} as admin?`}
        body="They lose access to the Admin Panel immediately."
        confirm="Demote"
        danger
        onConfirm={() => demoteAdmin(confirm!)}
      />
    </>
  );
}
