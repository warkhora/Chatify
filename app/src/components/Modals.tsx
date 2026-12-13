import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { createChannel, slugifyChannel, updateDisplayName, effectivePresence } from "../lib/chat";
import type { Presence, UserProfile } from "../lib/types";
import { useTheme } from "../theme/ThemeProvider";
import { CUSTOM_THEME_ID, THEMES, gradientCss, padStops } from "../theme/themes";
import { Avatar } from "./Avatar";
import { PlusIcon, XIcon } from "./Icons";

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

export function NewChannelModal({ open, onClose, uid, onCreated }: { open: boolean; onClose: () => void; uid: string; onCreated: (id: string) => void }) {
  const [name, setName] = useState("");
  const [desc, setDesc] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const slug = slugifyChannel(name);

  useEffect(() => {
    if (open) {
      setName("");
      setDesc("");
      setError("");
    }
  }, [open]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const id = await createChannel(uid, name, desc);
      onCreated(id);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't create the channel.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose}>
      <form onSubmit={submit}>
        <h3>Create a channel</h3>
        <p className="sub">Channels are open to everyone in the workspace.</p>
        <div className="field">
          <label htmlFor="cname">Name</label>
          <input id="cname" className="input" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. design-crit" maxLength={40} />
          {name && slug !== name && <span className="info-text">Will be created as #{slug || "…"}</span>}
        </div>
        <div className="field">
          <label htmlFor="cdesc">Description (optional)</label>
          <input id="cdesc" className="input" value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="What's this channel about?" maxLength={200} />
        </div>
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

export function NewDmModal({
  open,
  onClose,
  me,
  users,
  presence,
  onPick,
}: {
  open: boolean;
  onClose: () => void;
  me: string;
  users: Map<string, UserProfile>;
  presence: Map<string, Presence>;
  onPick: (uid: string) => void;
}) {
  const [q, setQ] = useState("");
  useEffect(() => {
    if (open) setQ("");
  }, [open]);
  const list = useMemo(
    () =>
      [...users.values()]
        .filter((u) => u.uid !== me && u.displayName.toLowerCase().includes(q.trim().toLowerCase()))
        .sort((a, b) => a.displayName.localeCompare(b.displayName)),
    [users, me, q],
  );
  return (
    <Modal open={open} onClose={onClose}>
      <h3>New message</h3>
      <p className="sub">Start a private 1-on-1 conversation.</p>
      <div className="field">
        <input className="input" autoFocus placeholder="Search people" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="people">
        {list.length === 0 && <p className="sub" style={{ padding: "8px 10px" }}>No one matches “{q}”. Invite a friend to Chatify!</p>}
        {list.map((u) => {
          const st = effectivePresence(presence.get(u.uid));
          return (
            <button key={u.uid} className="person" onClick={() => onPick(u.uid)}>
              <Avatar uid={u.uid} name={u.displayName} photoURL={u.photoURL} size={36} presence={st} />
              <div>
                <div className="pn">{u.displayName}</div>
                <div className="ps">{st === "online" ? "Online" : st === "away" ? "Away" : "Offline"}</div>
              </div>
            </button>
          );
        })}
      </div>
    </Modal>
  );
}

export function ProfileModal({ open, onClose, uid, currentName, onSaved }: { open: boolean; onClose: () => void; uid: string; currentName: string; onSaved: () => void }) {
  const [name, setName] = useState(currentName);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (open) {
      setName(currentName);
      setError("");
    }
  }, [open, currentName]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (name.trim().length < 2) {
      setError("Use at least 2 characters.");
      return;
    }
    setBusy(true);
    try {
      await updateDisplayName(uid, name);
      onSaved();
      onClose();
    } catch {
      setError("Couldn't save your profile. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose}>
      <form onSubmit={submit}>
        <h3>Edit profile</h3>
        <p className="sub">This is how you appear to everyone else.</p>
        <div className="field">
          <label htmlFor="pname">Display name</label>
          <input id="pname" className="input" autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={40} />
        </div>
        {error && <p className="error-text">{error}</p>}
        <div className="actions">
          <button type="button" className="btn secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn primary" disabled={busy}>
            {busy ? "Saving…" : "Save"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function ThemePanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { themeId, customStops, setTheme, setCustomStops } = useTheme();
  const [draft, setDraft] = useState<string[]>(customStops);
  useEffect(() => {
    if (open) setDraft(customStops);
  }, [open, customStops]);

  const update = (next: string[]) => {
    setDraft(next);
    setCustomStops(next);
  };

  return (
    <Modal open={open} onClose={onClose} className="modal theme-panel">
      <h3>Themes</h3>
      <p className="sub">Every theme tints the ambient mesh and glass highlights across the whole app.</p>
      <div className="theme-grid">
        {THEMES.map((t) => (
          <motion.button key={t.id} className="theme-card" onClick={() => setTheme(t.id)} whileTap={{ scale: 0.97 }}>
            <div className="prev" style={{ background: gradientCss(t.stops) }} />
            <div className="nm">{t.name}</div>
            {themeId === t.id && <motion.span layoutId="theme-ring" className="ring" transition={{ type: "spring", stiffness: 500, damping: 36 }} />}
          </motion.button>
        ))}
      </div>
      <div className="builder">
        <div className="row" style={{ justifyContent: "space-between" }}>
          <strong>Custom gradient</strong>
          {themeId === CUSTOM_THEME_ID ? <span className="info-text">Active</span> : (
            <button className="link-btn" onClick={() => update(draft)}>
              Use custom
            </button>
          )}
        </div>
        <div className="preview-bar" style={{ background: gradientCss(padStops(draft).slice(0, Math.max(2, draft.length)), 90) }} />
        <div className="row">
          {draft.map((c, i) => (
            <div className="stop" key={i}>
              <input type="color" value={c} aria-label={`Gradient stop ${i + 1}`} onChange={(e) => update(draft.map((x, j) => (j === i ? e.target.value : x)))} />
              <code>{c.toUpperCase()}</code>
              {draft.length > 2 && (
                <button className="icon-btn" aria-label="Remove stop" onClick={() => update(draft.filter((_, j) => j !== i))}>
                  <XIcon />
                </button>
              )}
            </div>
          ))}
          {draft.length < 4 && (
            <button className="ghost-btn" onClick={() => update([...draft, "#ffffff"])} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <PlusIcon width={14} height={14} /> Add stop
            </button>
          )}
        </div>
      </div>
      <div className="actions">
        <button className="btn primary" onClick={onClose}>
          Done
        </button>
      </div>
    </Modal>
  );
}
