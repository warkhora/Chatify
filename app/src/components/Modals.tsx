import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { MAX_GROUP_MEMBERS, createGroup, leaveGroup, updateGroup, deleteGroup } from "../lib/chat";
import { GROUP_ICON, SERVER_ICON, compressImage, pickImageFile } from "../lib/images";
import { searchUsersByUsername } from "../lib/profile";
import { createChannel, createServer, joinWithInvite, parseInviteCode, resolveInvite, slugifyChannel, type ChannelOptions, type InvitePreview } from "../lib/servers";
import { effectivePresence, usePresences, useUsers, visibleName } from "../lib/store";
import { bannerCss } from "../lib/style";
import type { GroupChat, Role, UserProfile } from "../lib/types";
import { ChannelOptionsFields, DEFAULT_CHANNEL_OPTIONS } from "./ChannelOptions";
import { Avatar, StyledName, UserName } from "./Avatar";
import { ImageIcon, XIcon } from "./Icons";

const EASE = [0.22, 1, 0.36, 1] as const;

export function Modal({ open, onClose, children, className = "modal" }: { open: boolean; onClose: () => void; children: ReactNode; className?: string }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.22 }}>
          <motion.div
            className={`${className} glass specular`}
            role="dialog"
            aria-modal="true"
            initial={{ opacity: 0, y: 18, scale: 0.96, filter: "blur(4px)" }}
            animate={{ opacity: 1, y: 0, scale: 1, filter: "blur(0px)" }}
            exit={{ opacity: 0, y: 10, scale: 0.98, filter: "blur(2px)" }}
            transition={{ duration: 0.42, ease: EASE }}
          >
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function ConfirmModal({
  open,
  onClose,
  title,
  body,
  confirm,
  danger,
  onConfirm,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  body: ReactNode;
  confirm: string;
  danger?: boolean;
  onConfirm: () => Promise<void> | void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (open) setError("");
  }, [open]);
  return (
    <Modal open={open} onClose={onClose}>
      <h3>{title}</h3>
      <div className="sub">{body}</div>
      {error && <p className="error-text">{error}</p>}
      <div className="actions">
        <button className="btn secondary" onClick={onClose}>
          Cancel
        </button>
        <button
          className={`btn ${danger ? "danger" : "primary"}`}
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setError("");
            try {
              await onConfirm();
              onClose();
            } catch (e) {
              setError(e instanceof Error ? e.message : "Something went wrong.");
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? "Working…" : confirm}
        </button>
      </div>
    </Modal>
  );
}

/* ---------------- Image picker field ---------------- */

export function IconPicker({ value, onChange, size = 64, label = "Icon", round = false }: { value: string | null; onChange: (v: string | null) => void; size?: number; label?: string; round?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <div className="icon-picker">
      <button
        className={`ip-btn ${round ? "round" : ""}`}
        style={{ width: size, height: size }}
        onClick={async () => {
          const f = await pickImageFile();
          if (!f) return;
          setBusy(true);
          setError("");
          try {
            onChange((await compressImage(f, round ? GROUP_ICON : SERVER_ICON)).dataUrl);
          } catch (e) {
            setError(e instanceof Error ? e.message : "That image couldn't be used.");
          } finally {
            setBusy(false);
          }
        }}
        aria-label={`Upload ${label.toLowerCase()}`}
      >
        {value ? <img src={value} alt="" /> : busy ? <span className="spinner" /> : <ImageIcon width={22} height={22} />}
      </button>
      <div>
        <div className="ip-label">{label}</div>
        {value ? (
          <button className="link-btn subtle" onClick={() => onChange(null)}>
            Remove
          </button>
        ) : (
          <span className="info-dim">PNG, JPG, WebP or GIF. Compressed automatically.</span>
        )}
        {error && <p className="error-text">{error}</p>}
      </div>
    </div>
  );
}

/* ---------------- Servers: create & join ---------------- */

export function AddServerModal({ open, onClose, uid, initialCode, onJoined }: { open: boolean; onClose: () => void; uid: string; initialCode?: string | null; onJoined: (sid: string) => void }) {
  const [tab, setTab] = useState<"create" | "join">("create");
  const [name, setName] = useState("");
  const [desc, setDesc] = useState("");
  const [icon, setIcon] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [preview, setPreview] = useState<InvitePreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setName("");
    setDesc("");
    setIcon(null);
    setError("");
    setPreview(null);
    setCode(initialCode ?? "");
    setTab(initialCode ? "join" : "create");
  }, [open, initialCode]);

  useEffect(() => {
    setPreview(null);
    const c = parseInviteCode(code);
    if (!c || !open) return;
    let alive = true;
    const t = setTimeout(() => {
      resolveInvite(c, uid)
        .then((p) => alive && (setPreview(p), setError("")))
        .catch((e) => alive && setError(e instanceof Error ? e.message : "That invite didn't work."));
    }, 300);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [code, uid, open]);

  async function create(e: FormEvent) {
    e.preventDefault();
    if (name.trim().length < 2) return setError("Server names need at least 2 characters.");
    setBusy(true);
    setError("");
    try {
      const sid = await createServer(uid, { name, description: desc, icon });
      onJoined(sid);
      onClose();
    } catch {
      setError("Couldn't create the server. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function join() {
    if (!preview) return;
    if (preview.alreadyMember) {
      onJoined(preview.server.id);
      onClose();
      return;
    }
    setBusy(true);
    setError("");
    try {
      await joinWithInvite(preview.code, preview.server.id, uid);
      onJoined(preview.server.id);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't join that server.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} className="modal wide">
      <div className="seg big">
        <button className={tab === "create" ? "on" : ""} onClick={() => setTab("create")}>
          Create a server
        </button>
        <button className={tab === "join" ? "on" : ""} onClick={() => setTab("join")}>
          Join with an invite
        </button>
      </div>
      {tab === "create" ? (
        <form onSubmit={create}>
          <p className="sub">Your own space with text channels, roles, custom emoji, and a collectible Name Tag.</p>
          <IconPicker value={icon} onChange={setIcon} label="Server icon" />
          <div className="field">
            <label htmlFor="sname">Server name</label>
            <input id="sname" className="input" autoFocus value={name} maxLength={50} onChange={(e) => setName(e.target.value)} placeholder="e.g. Design Club" />
          </div>
          <div className="field">
            <label htmlFor="sdesc">Description (optional)</label>
            <input id="sdesc" className="input" value={desc} maxLength={300} onChange={(e) => setDesc(e.target.value)} placeholder="What's this server about?" />
          </div>
          {error && <p className="error-text">{error}</p>}
          <div className="actions">
            <button type="button" className="btn secondary" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn primary" disabled={busy}>
              {busy ? "Creating…" : "Create server"}
            </button>
          </div>
        </form>
      ) : (
        <>
          <p className="sub">Paste an invite link or code, like chatify-desktop.vercel.app/invite/AbC123xy.</p>
          <div className="field">
            <input className="input" autoFocus value={code} onChange={(e) => setCode(e.target.value)} placeholder="Invite link or code" />
          </div>
          <AnimatePresence>
            {preview && (
              <motion.div className="invite-preview" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
                <div className="ipb" style={bannerCss(preview.server.banner)} />
                <div className="ipc">
                  <ServerIcon server={preview.server} size={52} />
                  <div>
                    <div className="ipn">{preview.server.name}</div>
                    <div className="ipd">{preview.server.description || "No description yet."}</div>
                  </div>
                </div>
                {preview.expired && <p className="error-text">This invite has expired.</p>}
                {preview.server.suspended && <p className="error-text">This server is suspended.</p>}
              </motion.div>
            )}
          </AnimatePresence>
          {error && <p className="error-text">{error}</p>}
          <div className="actions">
            <button className="btn secondary" onClick={onClose}>
              Cancel
            </button>
            <button className="btn primary" disabled={!preview || preview.expired || preview.server.suspended || busy} onClick={() => void join()}>
              {busy ? "Joining…" : preview?.alreadyMember ? "Open server" : "Join server"}
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}

export function ServerIcon({ server, size = 48 }: { server: { name: string; icon: string | null; banner?: { colors: string[]; angle: number } }; size?: number }) {
  const letters = server.name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => [...w][0])
    .join("")
    .toUpperCase();
  return (
    <div className="server-icon" style={{ width: size, height: size, fontSize: size * 0.34, ...(server.icon ? {} : bannerCss(server.banner ?? { colors: ["#7c5cff", "#22d3ee"], angle: 135 })) }}>
      {server.icon ? <img src={server.icon} alt="" draggable={false} /> : letters}
    </div>
  );
}

export function NewChannelModal({
  open,
  onClose,
  serverId,
  position,
  roles,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  serverId: string;
  position: number;
  roles: Role[];
  onCreated: (id: string, data: ChannelOptions & { description: string; position: number }) => void;
}) {
  const [name, setName] = useState("");
  const [desc, setDesc] = useState("");
  const [opts, setOpts] = useState<ChannelOptions>(DEFAULT_CHANNEL_OPTIONS);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const slug = slugifyChannel(name);
  useEffect(() => {
    if (open) {
      setName("");
      setDesc("");
      setOpts(DEFAULT_CHANNEL_OPTIONS);
      setError("");
    }
  }, [open]);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const id = await createChannel(serverId, name, desc, position, opts);
      onCreated(id, { ...opts, description: desc.trim(), position });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't create the channel.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal open={open} onClose={onClose} className="modal wide">
      <form onSubmit={submit}>
        <h3>Create a channel</h3>
        <p className="sub">Pick a type, then choose who can post and read.</p>
        <div className="field">
          <label htmlFor="cname">Name</label>
          <input id="cname" className="input" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. design-crit" maxLength={40} />
          {name && slug !== name && <span className="info-text">Will be created as #{slug || "…"}</span>}
        </div>
        <div className="field">
          <label htmlFor="cdesc">Description (optional)</label>
          <input id="cdesc" className="input" value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="What's this channel about?" maxLength={200} />
        </div>
        <ChannelOptionsFields value={opts} onChange={setOpts} roles={roles} />
        {error && <p className="error-text">{error}</p>}
        <div className="actions">
          <button type="button" className="btn secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn primary" disabled={!slug || busy}>
            {busy ? "Creating…" : "Create channel"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/* ---------------- People search ---------------- */

export function usePeopleSearch(q: string, exclude: string[]) {
  const [results, setResults] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(false);
  const key = exclude.join(",");
  useEffect(() => {
    const s = q.trim();
    if (s.length < 1) return setResults([]);
    setLoading(true);
    let alive = true;
    const t = setTimeout(() => {
      searchUsersByUsername(s)
        .then((r) => alive && setResults(r.filter((u) => !key.split(",").includes(u.uid))))
        .catch(() => alive && setResults([]))
        .finally(() => alive && setLoading(false));
    }, 220);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [q, key]);
  return { results, loading };
}

export function PersonRow({ u, onClick, right }: { u: UserProfile; onClick: () => void; right?: ReactNode }) {
  return (
    <button className="person" onClick={onClick}>
      <Avatar user={u} size={36} />
      <div className="pinfo">
        <UserName user={u} />
        <div className="ps">@{u.username}</div>
      </div>
      {right}
    </button>
  );
}

export function NewMessageModal({
  open,
  onClose,
  me,
  recent,
  onDm,
  onGroup,
  groupOnly = false,
}: {
  open: boolean;
  onClose: () => void;
  me: string;
  recent: string[];
  onDm: (uid: string) => void;
  onGroup: (gid: string) => void;
  /** Opened from "New group chat": even a single pick makes a 2-person group. */
  groupOnly?: boolean;
}) {
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<UserProfile[]>([]);
  const [groupName, setGroupName] = useState("");
  const [icon, setIcon] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { results, loading } = usePeopleSearch(q, [me, ...picked.map((p) => p.uid)]);
  const recentUsers = useUsers(recent.filter((r) => r !== me).slice(0, 8));
  const presence = usePresences(recent.slice(0, 8));

  useEffect(() => {
    if (open) {
      setQ("");
      setPicked([]);
      setGroupName("");
      setIcon(null);
      setError("");
    }
  }, [open]);

  const toggle = (u: UserProfile) => {
    setPicked((p) => (p.some((x) => x.uid === u.uid) ? p.filter((x) => x.uid !== u.uid) : p.length >= MAX_GROUP_MEMBERS - 1 ? p : [...p, u]));
    setQ("");
  };

  async function start() {
    if (!picked.length) return;
    setError("");
    if (picked.length === 1 && !groupOnly) {
      onDm(picked[0].uid);
      return;
    }
    setBusy(true);
    try {
      const gid = await createGroup(me, picked.map((p) => p.uid), groupName, icon);
      onGroup(gid);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't create the group.");
    } finally {
      setBusy(false);
    }
  }

  const list = q.trim() ? results : [...recentUsers.values()].filter((u) => !picked.some((p) => p.uid === u.uid));

  return (
    <Modal open={open} onClose={onClose} className="modal wide">
      <h3>{groupOnly ? "New group chat" : "New message"}</h3>
      <p className="sub">
        {groupOnly
          ? `Add 1 to ${MAX_GROUP_MEMBERS - 1} people. You can rename the group and add more people later.`
          : `Pick one person for a direct message, or up to ${MAX_GROUP_MEMBERS - 1} people for a group chat.`}
      </p>
      <div className="picked">
        {picked.map((p) => (
          <motion.span key={p.uid} className="pick-chip" layout initial={{ scale: 0.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}>
            <Avatar user={p} size={20} />
            {visibleName(p)}
            <button aria-label={`Remove ${visibleName(p)}`} onClick={() => toggle(p)}>
              <XIcon width={12} height={12} />
            </button>
          </motion.span>
        ))}
        <input className="pick-input" autoFocus placeholder={picked.length ? "Add more people…" : "Search by @username"} value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="people">
        {!q.trim() && list.length > 0 && <div className="people-head">Recent</div>}
        {q.trim() && !loading && list.length === 0 && <p className="sub" style={{ padding: "8px 10px" }}>No one with a username starting with “{q.trim()}”.</p>}
        {list.map((u) => (
          <PersonRow
            key={u.uid}
            u={u}
            onClick={() => toggle(u)}
            right={
              <span className="ps" style={{ marginLeft: "auto" }}>
                {effectivePresence(presence.get(u.uid)) === "online" ? "Online" : ""}
              </span>
            }
          />
        ))}
      </div>
      <AnimatePresence>
        {(picked.length > 1 || (groupOnly && picked.length > 0)) && (
          <motion.div className="group-setup" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }}>
            <IconPicker value={icon} onChange={setIcon} label="Group icon (optional)" size={48} round />
            <input className="input" value={groupName} onChange={(e) => setGroupName(e.target.value)} maxLength={50} placeholder="Group name (optional)" />
          </motion.div>
        )}
      </AnimatePresence>
      {error && <p className="error-text">{error}</p>}
      <div className="actions">
        <span className="info-dim" style={{ marginRight: "auto" }}>
          {picked.length > 1 || (groupOnly && picked.length) ? `${picked.length + 1} of ${MAX_GROUP_MEMBERS} people` : ""}
        </span>
        <button className="btn secondary" onClick={onClose}>
          Cancel
        </button>
        <button className="btn primary" disabled={!picked.length || busy} onClick={() => void start()}>
          {busy ? "Creating…" : picked.length > 1 || groupOnly ? "Create group chat" : "Message"}
        </button>
      </div>
    </Modal>
  );
}

/* ---------------- Group settings ---------------- */

export function GroupSettingsModal({ open, onClose, group, me, onLeft }: { open: boolean; onClose: () => void; group: GroupChat | null; me: string; onLeft: () => void }) {
  const [name, setName] = useState("");
  const [icon, setIcon] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const members = useUsers(group?.members ?? []);
  const { results } = usePeopleSearch(q, group?.members ?? []);

  useEffect(() => {
    if (open && group) {
      setName(group.name);
      setIcon(group.icon);
      setQ("");
      setError("");
    }
  }, [open, group]);

  if (!group) return null;
  const isOwner = group.ownerId === me;
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError("");
    try {
      await fn();
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't work. Try again.");
      return false;
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} className="modal wide">
      <h3>Group settings</h3>
      <p className="sub">
        {group.members.length} of {MAX_GROUP_MEMBERS} people. Only members can ever see this conversation.
      </p>
      <div className="group-setup" style={{ marginBottom: 14 }}>
        <IconPicker value={icon} onChange={setIcon} label="Group icon" size={48} round />
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={50} placeholder="Group name" />
        <button className="btn secondary" disabled={busy || (name === group.name && icon === group.icon)} onClick={() => void run(() => updateGroup(group, { name: name.trim(), icon }))}>
          Save
        </button>
      </div>
      <div className="people-head">Members</div>
      <div className="people short">
        {group.members.map((uid) => {
          const u = members.get(uid);
          return (
            <div key={uid} className="person static">
              <Avatar user={u} uid={uid} size={32} />
              <div className="pinfo">
                <StyledName user={u} />
                <div className="ps">{uid === group.ownerId ? "Owner" : u ? `@${u.username}` : ""}</div>
              </div>
              {isOwner && uid !== me && (
                <button className="ghost-btn" style={{ marginLeft: "auto" }} disabled={busy || group.members.length <= 2} onClick={() => void run(() => updateGroup(group, { members: group.members.filter((m) => m !== uid) }))}>
                  Remove
                </button>
              )}
            </div>
          );
        })}
      </div>
      {group.members.length < MAX_GROUP_MEMBERS && (
        <>
          <div className="people-head">Add people</div>
          <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by @username" />
          <div className="people short">
            {results.map((u) => (
              <PersonRow key={u.uid} u={u} onClick={() => void run(() => updateGroup(group, { members: [...group.members, u.uid] })).then((ok) => ok && setQ(""))} right={<span className="ps" style={{ marginLeft: "auto" }}>Add</span>} />
            ))}
          </div>
        </>
      )}
      {error && <p className="error-text">{error}</p>}
      <div className="actions">
        {isOwner && (
          <button className="btn danger" style={{ marginRight: "auto" }} disabled={busy} onClick={() => void run(() => deleteGroup(group)).then((ok) => ok && onLeft())}>
            Close group
          </button>
        )}
        <button className="btn secondary" disabled={busy} onClick={() => void run(() => leaveGroup(group, me)).then((ok) => ok && onLeft())}>
          Leave group
        </button>
        <button className="btn primary" onClick={onClose}>
          Done
        </button>
      </div>
    </Modal>
  );
}
