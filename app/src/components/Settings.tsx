import { sendEmailVerification, signOut, type User } from "firebase/auth";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { BADGES } from "../lib/admin";
import { createCustomEmoji, deleteCustomEmoji, watchCustomEmojis } from "../lib/emoji";
import { auth } from "../lib/firebase";
import { useSocial } from "../lib/friends";
import { AVATAR_FULL, AVATAR_THUMB, BANNER_IMAGE, EMOJI_IMAGE, compressImage, dataUrlBytes, pickImageFile } from "../lib/images";
import { setPref, usePrefs, type Prefs } from "../lib/prefs";
import { changeUsername, isUsernameAvailable, normalizeUsername, scheduleDeletion, setAvatar, setBanner, unblockUser, updateProfile, validateUsername } from "../lib/profile";
import { useUsers } from "../lib/store";
import { AVATAR_PRESETS, NAME_FONTS, bannerCss } from "../lib/style";
import type { CustomEmoji, EquippedTag, NameStyle, Server, UserProfile } from "../lib/types";
import { Avatar, BadgeRow, NameTagChip, StyledName, UserName } from "./Avatar";
import { GradientEditor } from "./GradientEditor";
import { BellIcon, CheckIcon, HelpIcon, ImageIcon, KeyboardIcon, LockIcon, PaletteIcon, ShieldIcon, SmileIcon, TagIcon, TrashIcon, UserIcon, XIcon } from "./Icons";
import { Modal } from "./Modals";
import { SupportPanel } from "./Support";
import { ThemeCreator } from "./ThemeCreator";
import { useToast } from "./Toasts";
import { formatLongDate } from "../lib/format";

export type SettingsTab = "account" | "profile" | "tags" | "appearance" | "emoji" | "notifications" | "privacy" | "support";

const TABS: { id: SettingsTab; label: string; icon: ReactNode }[] = [
  { id: "account", label: "My Account", icon: <UserIcon /> },
  { id: "profile", label: "Profile & Display Name", icon: <PaletteIcon /> },
  { id: "tags", label: "Name Tags", icon: <TagIcon /> },
  { id: "appearance", label: "Appearance & Theme Creator", icon: <PaletteIcon /> },
  { id: "emoji", label: "Custom Emojis", icon: <SmileIcon /> },
  { id: "notifications", label: "Notifications & Shortcuts", icon: <BellIcon /> },
  { id: "privacy", label: "Privacy & Safety", icon: <ShieldIcon /> },
  { id: "support", label: "Support & Report", icon: <HelpIcon /> },
];

interface Props {
  open: boolean;
  tab: SettingsTab;
  onTab: (t: SettingsTab) => void;
  onClose: () => void;
  user: User;
  me: UserProfile;
  servers: Server[];
  notifPermission: NotificationPermission;
  onRequestNotifications: () => void;
}

export function SettingsModal(p: Props) {
  return (
    <Modal open={p.open} onClose={p.onClose} className="settings">
      <nav className="st-nav">
        <div className="st-me">
          <Avatar user={p.me} size={40} />
          <div>
            <StyledName user={p.me} />
            <div className="dim small">@{p.me.username}</div>
          </div>
        </div>
        {TABS.map((t) => (
          <button key={t.id} className={`st-tab ${p.tab === t.id ? "on" : ""}`} onClick={() => p.onTab(t.id)}>
            {p.tab === t.id && <motion.span layoutId="st-pill" className="st-pill" transition={{ type: "spring", stiffness: 520, damping: 40 }} />}
            {t.icon}
            <span>{t.label}</span>
          </button>
        ))}
        <div className="st-sep" />
        <button className="st-tab danger" onClick={() => void signOut(auth)}>
          <LockIcon />
          <span>Sign out</span>
        </button>
      </nav>
      <div className="st-content">
        <button className="icon-btn st-close" onClick={p.onClose} aria-label="Close settings">
          <XIcon />
        </button>
        <AnimatePresence mode="wait">
          <motion.div key={p.tab} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}>
            <h2 className="st-title">{TABS.find((t) => t.id === p.tab)?.label}</h2>
            {p.tab === "account" && <AccountTab user={p.user} me={p.me} />}
            {p.tab === "profile" && <ProfileTab me={p.me} />}
            {p.tab === "tags" && <TagsTab me={p.me} servers={p.servers} />}
            {p.tab === "appearance" && <AppearanceTab />}
            {p.tab === "emoji" && <EmojiTab uid={p.me.uid} />}
            {p.tab === "notifications" && <NotificationsTab permission={p.notifPermission} onRequest={p.onRequestNotifications} />}
            {p.tab === "privacy" && <PrivacyTab me={p.me} />}
            {p.tab === "support" && <SupportPanel uid={p.me.uid} />}
          </motion.div>
        </AnimatePresence>
      </div>
    </Modal>
  );
}

function Section({ title, desc, children }: { title: string; desc?: ReactNode; children: ReactNode }) {
  return (
    <section className="st-section">
      <div className="st-h">{title}</div>
      {desc && <p className="st-desc">{desc}</p>}
      {children}
    </section>
  );
}

function Toggle({ on, onChange, label, desc }: { on: boolean; onChange: (v: boolean) => void; label: string; desc?: string }) {
  return (
    <button className="toggle-row" onClick={() => onChange(!on)} role="switch" aria-checked={on}>
      <div>
        <div className="tl">{label}</div>
        {desc && <div className="td">{desc}</div>}
      </div>
      <span className={`switch ${on ? "on" : ""}`}>
        <motion.span className="knob" layout transition={{ type: "spring", stiffness: 700, damping: 36 }} />
      </span>
    </button>
  );
}

/* ---------------- My Account ---------------- */

function AccountTab({ user, me }: { user: User; me: UserProfile }) {
  const toast = useToast();
  const [username, setUsername] = useState(me.username);
  const [state, setState] = useState<{ ok: boolean; msg: string }>({ ok: false, msg: "" });
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [typed, setTyped] = useState("");
  const google = user.providerData.some((p) => p.providerId === "google.com");

  useEffect(() => {
    const n = normalizeUsername(username);
    if (n === me.username) return setState({ ok: false, msg: "" });
    const err = validateUsername(n);
    if (err) return setState({ ok: false, msg: err });
    setState({ ok: false, msg: "Checking…" });
    const t = setTimeout(() => {
      isUsernameAvailable(n, me.uid)
        .then((free) => setState(free ? { ok: true, msg: `@${n} is available` } : { ok: false, msg: `@${n} is taken` }))
        .catch(() => setState({ ok: false, msg: "Couldn't check right now." }));
    }, 350);
    return () => clearTimeout(t);
  }, [username, me.username, me.uid]);

  return (
    <>
      <Section title="Email" desc="Your email is private. It's never shown on your profile or to other users.">
        <div className="kv">
          <span>{user.email ?? "No email on this account"}</span>
          {user.email &&
            (user.emailVerified ? (
              <span className="ok-pill">
                <CheckIcon width={12} height={12} /> Verified
              </span>
            ) : (
              <button className="ghost-btn" onClick={() => void sendEmailVerification(user).then(() => toast("Verification email sent. Check your inbox.")).catch(() => toast("Couldn't send the email. Try again later.", "error"))}>
                Send verification email
              </button>
            ))}
        </div>
        <div className="dim small">Signed in with {google ? "Google" : "email and password"}.</div>
      </Section>

      <Section title="Username" desc="Unique across Chatify. Changing it frees up your old one for others.">
        <div className="row-inline">
          <div className={`username-field compact ${state.ok ? "ok" : ""}`}>
            <span className="at">@</span>
            <input className="input" value={username} maxLength={20} onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/\s/g, ""))} />
          </div>
          <button
            className="btn primary"
            disabled={!state.ok || busy}
            onClick={async () => {
              setBusy(true);
              try {
                await changeUsername(me.uid, me.username, normalizeUsername(username));
                toast("Username updated");
              } catch {
                toast("That username can't be used.", "error");
              } finally {
                setBusy(false);
              }
            }}
          >
            Save
          </button>
        </div>
        {state.msg && <p className={state.ok ? "info-text" : "error-text"}>{state.msg}</p>}
      </Section>

      <Section title="Delete account" desc="Your account is locked and hidden right away, then permanently deleted after 14 days. Sign back in before then to cancel.">
        {!confirm ? (
          <button className="btn danger" onClick={() => setConfirm(true)}>
            <TrashIcon width={16} height={16} /> Delete my account
          </button>
        ) : (
          <motion.div className="danger-box" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}>
            <p>
              Type <b>@{me.username}</b> to confirm. Your profile disappears immediately and everything is erased on{" "}
              <b>{formatLongDate(new Date(Date.now() + 14 * 86_400_000))}</b>.
            </p>
            <input className="input" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={`@${me.username}`} />
            <div className="actions">
              <button className="btn secondary" onClick={() => (setConfirm(false), setTyped(""))}>
                Keep my account
              </button>
              <button
                className="btn danger"
                disabled={typed.replace(/^@/, "") !== me.username || busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await scheduleDeletion(me.uid);
                    await signOut(auth);
                  } catch {
                    toast("Couldn't schedule deletion. Try again.", "error");
                    setBusy(false);
                  }
                }}
              >
                Delete in 14 days
              </button>
            </div>
          </motion.div>
        )}
      </Section>
    </>
  );
}

/* ---------------- Profile & Display Name ---------------- */

function ProfileTab({ me }: { me: UserProfile }) {
  const toast = useToast();
  const [displayName, setDisplayName] = useState(me.displayName);
  const [nameStyle, setNameStyle] = useState<NameStyle>(me.nameStyle);
  const [bio, setBio] = useState(me.bio);
  const [statusText, setStatusText] = useState(me.statusText);
  const [banner, setBannerState] = useState(me.banner);
  const [busy, setBusy] = useState<"" | "save" | "avatar" | "banner">("");

  const dirty = displayName !== me.displayName || JSON.stringify(nameStyle) !== JSON.stringify(me.nameStyle) || bio !== me.bio || statusText !== me.statusText;
  const preview = { ...me, displayName: displayName || me.displayName, nameStyle, bio, statusText, banner };

  async function save() {
    if (!displayName.trim()) return toast("Your display name can't be empty.", "error");
    setBusy("save");
    try {
      await updateProfile(me.uid, { displayName: displayName.trim().slice(0, 32), nameStyle, bio: bio.trim(), statusText: statusText.trim() });
      toast("Profile saved");
    } catch {
      toast("Couldn't save your profile.", "error");
    } finally {
      setBusy("");
    }
  }

  async function uploadAvatar() {
    const f = await pickImageFile();
    if (!f) return;
    setBusy("avatar");
    try {
      const [full, thumb] = await Promise.all([compressImage(f, AVATAR_FULL), compressImage(f, AVATAR_THUMB)]);
      await setAvatar(me.uid, full.dataUrl, thumb.dataUrl, null, me.avatarVersion + 1);
      toast(`Avatar updated (${Math.round(full.bytes / 1024)} KB)`);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't update your avatar.", "error");
    } finally {
      setBusy("");
    }
  }

  async function saveBanner(next: typeof banner, image: string | null) {
    setBusy("banner");
    try {
      await setBanner(me.uid, next, image);
      toast("Banner updated");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't update your banner.", "error");
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="profile-tab">
      <div className="pt-preview">
        <div className="mini-card glass">
          <div className="mc-banner" style={bannerCss(preview.banner)} />
          <div className="mc-avatar">
            <Avatar user={preview} size={72} />
          </div>
          <div className="mc-body">
            <div className="row-inline tight">
              <StyledName user={preview} size={22} />
              {me.equippedTag && <NameTagChip tag={me.equippedTag} size="md" />}
            </div>
            <div className="handle">@{me.username}</div>
            {statusText && <div className="pd-status">{statusText}</div>}
            {bio && <p className="bio">{bio}</p>}
          </div>
        </div>
      </div>

      <Section title="Display name">
        <input className="input" value={displayName} maxLength={32} onChange={(e) => setDisplayName(e.target.value)} />
        <div className="font-grid" style={{ marginTop: 10 }}>
          {NAME_FONTS.map((f) => (
            <button key={f.id} className={`font-opt ${nameStyle.font === f.id ? "sel" : ""}`} onClick={() => setNameStyle({ ...nameStyle, font: f.id })} style={{ fontFamily: f.family, fontWeight: f.weight }}>
              {f.label}
            </button>
          ))}
        </div>
        <div style={{ marginTop: 10 }}>
          <GradientEditor compact colors={nameStyle.colors} angle={nameStyle.angle} onColors={(colors) => setNameStyle({ ...nameStyle, colors })} onAngle={(angle) => setNameStyle({ ...nameStyle, angle })} />
        </div>
      </Section>

      <Section title="Status & bio">
        <input className="input" value={statusText} maxLength={60} onChange={(e) => setStatusText(e.target.value)} placeholder="What are you up to?" />
        <textarea className="input textarea" style={{ marginTop: 8 }} rows={3} value={bio} maxLength={190} onChange={(e) => setBio(e.target.value)} placeholder="About me" />
        <div className="actions left">
          <button className="btn primary" disabled={!dirty || busy !== ""} onClick={() => void save()}>
            {busy === "save" ? "Saving…" : "Save changes"}
          </button>
        </div>
      </Section>

      <Section title="Avatar" desc="Uploads are compressed automatically (under 650 KB), so any photo works.">
        <div className="preset-grid">
          <button className="preset upload" onClick={() => void uploadAvatar()} title="Upload a picture">
            {busy === "avatar" ? <span className="spinner" /> : me.avatarThumb ? <img src={me.avatarThumb} alt="" /> : <ImageIcon width={20} height={20} />}
          </button>
          {AVATAR_PRESETS.map((p) => (
            <button
              key={p.id}
              className={`preset ${!me.avatarThumb && me.avatarPreset === p.id ? "sel" : ""}`}
              style={{ background: `linear-gradient(135deg, ${p.colors[0]}, ${p.colors[1]})` }}
              onClick={() => void setAvatar(me.uid, null, null, p.id, me.avatarVersion).catch(() => toast("Couldn't update your avatar.", "error"))}
            >
              {p.glyph}
            </button>
          ))}
        </div>
      </Section>

      <Section title="Banner">
        <div className="seg" style={{ marginBottom: 10 }}>
          <button className={banner.type === "gradient" ? "on" : ""} onClick={() => setBannerState({ ...banner, type: "gradient" })}>
            Gradient
          </button>
          <button
            className={banner.type === "image" ? "on" : ""}
            onClick={async () => {
              const f = await pickImageFile();
              if (!f) return;
              try {
                const img = await compressImage(f, BANNER_IMAGE);
                const next = { ...banner, type: "image" as const, version: banner.version + 1 };
                setBannerState(next);
                await saveBanner(next, img.dataUrl);
              } catch (e) {
                toast(e instanceof Error ? e.message : "That image couldn't be used.", "error");
              }
            }}
          >
            {busy === "banner" ? "Uploading…" : "Upload image"}
          </button>
        </div>
        {banner.type === "gradient" && (
          <>
            <GradientEditor compact colors={banner.colors} angle={banner.angle} onColors={(colors) => setBannerState({ ...banner, colors })} onAngle={(angle) => setBannerState({ ...banner, angle })} />
            <div className="actions left">
              <button className="btn secondary" disabled={busy !== "" || JSON.stringify(banner) === JSON.stringify(me.banner)} onClick={() => void saveBanner({ ...banner, type: "gradient" }, null)}>
                Save banner
              </button>
            </div>
          </>
        )}
      </Section>
    </div>
  );
}

/* ---------------- Name Tags ---------------- */

function TagsTab({ me, servers }: { me: UserProfile; servers: Server[] }) {
  const toast = useToast();
  const collected = servers.filter((s) => s.nameTag);
  const equipped = me.equippedTag;
  const equip = (t: EquippedTag | null) =>
    void updateProfile(me.uid, { equippedTag: t })
      .then(() => toast(t ? `Equipped ${t.text}` : "Name Tag removed"))
      .catch(() => toast("Couldn't equip that tag. The server may have changed it — try again.", "error"));

  return (
    <>
      <p className="st-desc">Every server you join with a Name Tag adds it to your collection. Equip one to show it next to your name everywhere.</p>
      <div className="tag-preview glass">
        <Avatar user={me} size={36} />
        <UserName user={me} size={16} />
      </div>
      <div className="tag-grid">
        <motion.button className={`tag-card ${!equipped ? "on" : ""}`} onClick={() => equip(null)} whileTap={{ scale: 0.97 }}>
          <span className="none-tag">None</span>
          <div className="tc-src">Show no tag</div>
        </motion.button>
        {collected.map((s) => {
          const on = equipped?.serverId === s.id && equipped.text === s.nameTag!.text;
          return (
            <motion.button key={s.id} className={`tag-card ${on ? "on" : ""}`} onClick={() => equip({ ...s.nameTag!, serverId: s.id })} whileTap={{ scale: 0.97 }} whileHover={{ y: -2 }}>
              <NameTagChip tag={s.nameTag!} size="lg" />
              <div className="tc-src">from {s.name}</div>
              {on && <motion.span layoutId="tag-ring" className="ring" transition={{ type: "spring", stiffness: 500, damping: 36 }} />}
            </motion.button>
          );
        })}
      </div>
      {collected.length === 0 && <p className="dim">You haven't collected any Name Tags yet. Join servers that have one, or create a tag for your own server in Server Settings.</p>}
    </>
  );
}

/* ---------------- Appearance ---------------- */

function AppearanceTab() {
  const prefs = usePrefs();
  return (
    <>
      <ThemeCreator />
      <Section title="Layout">
        <Toggle on={prefs.compactMode} onChange={(v) => setPref("compactMode", v)} label="Compact messages" desc="Tighter spacing to fit more on screen." />
        <Toggle on={prefs.showMemberList} onChange={(v) => setPref("showMemberList", v)} label="Show member list" desc="In servers and group chats." />
      </Section>
    </>
  );
}

/* ---------------- Custom Emojis ---------------- */

export function EmojiManager({ uid, ownerType, ownerId, canEdit }: { uid: string; ownerType: "user" | "server"; ownerId: string; canEdit: boolean }) {
  const toast = useToast();
  const [list, setList] = useState<CustomEmoji[]>([]);
  const [name, setName] = useState("");
  const [image, setImage] = useState<{ data: string; bytes: number } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => watchCustomEmojis(ownerType, ownerId, setList), [ownerType, ownerId]);

  async function pick() {
    const f = await pickImageFile("image/png,image/jpeg,image/webp,image/gif");
    if (!f) return;
    try {
      // Small GIFs keep their animation; everything else is re-encoded to WebP.
      if (f.type === "image/gif" && f.size <= 60 * 1024) {
        const data = await new Promise<string>((res, rej) => {
          const r = new FileReader();
          r.onload = () => res(r.result as string);
          r.onerror = () => rej(r.error);
          r.readAsDataURL(f);
        });
        setImage({ data, bytes: dataUrlBytes(data) });
      } else {
        const img = await compressImage(f, EMOJI_IMAGE);
        setImage({ data: img.dataUrl, bytes: img.bytes });
      }
      if (!name) setName(f.name.replace(/\.[a-z0-9]+$/i, "").toLowerCase().replace(/[^a-z0-9_]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 32));
    } catch (e) {
      toast(e instanceof Error ? e.message : "That image couldn't be used.", "error");
    }
  }

  async function add() {
    if (!image) return;
    if (list.some((e) => e.name === name)) return toast(`:${name}: already exists here.`, "error");
    setBusy(true);
    try {
      await createCustomEmoji(uid, ownerType, ownerId, name, image.data);
      setImage(null);
      setName("");
      toast(`Added :${name}:`);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't add that emoji.", "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {canEdit && (
        <div className="emoji-add">
          <button className="emoji-drop" onClick={() => void pick()}>
            {image ? <img src={image.data} alt="" /> : <ImageIcon width={22} height={22} />}
          </button>
          <div className="ea-fields">
            <div className="username-field compact">
              <span className="at">:</span>
              <input className="input" value={name} maxLength={32} placeholder="emoji_name" onChange={(e) => setName(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ""))} />
              <span className="at">:</span>
            </div>
            <div className="dim small">{image ? `${Math.round(image.bytes / 1024)} KB after compression` : "PNG, JPG, WebP, or small GIF. Auto-compressed."}</div>
          </div>
          <button className="btn primary" disabled={!image || name.length < 2 || busy} onClick={() => void add()}>
            Add emoji
          </button>
        </div>
      )}
      <div className="emoji-list">
        {list.map((e) => (
          <div key={e.id} className="emoji-item">
            <img src={e.data} alt="" />
            <span>:{e.name}:</span>
            {(canEdit || e.createdBy === uid) && (
              <button className="icon-btn" title="Delete emoji" onClick={() => void deleteCustomEmoji(e.id).catch(() => toast("Couldn't delete that emoji.", "error"))}>
                <TrashIcon width={14} height={14} />
              </button>
            )}
          </div>
        ))}
        {list.length === 0 && <p className="dim">No custom emoji yet.</p>}
      </div>
    </>
  );
}

function EmojiTab({ uid }: { uid: string }) {
  return (
    <>
      <p className="st-desc">
        Personal emoji work everywhere you chat. Use them from the emoji picker or by typing <code>:name:</code>. Servers can have their own emoji too (Server Settings → Custom Emojis).
      </p>
      <EmojiManager uid={uid} ownerType="user" ownerId={uid} canEdit />
    </>
  );
}

/* ---------------- Notifications & Shortcuts ---------------- */

const SHORTCUTS: [string, string][] = [
  ["Ctrl + K", "Quick Switcher: jump to any channel, chat, person, or theme"],
  ["Ctrl + Alt + ↑ / ↓", "Previous / next conversation"],
  ["Ctrl + ,", "Open Settings"],
  ["Enter / Shift + Enter", "Send / new line"],
  ["↑ (empty composer)", "Edit your last message"],
  [":name", "Emoji autocomplete (Tab or Enter to insert)"],
  ["Esc", "Cancel reply, close dialogs"],
  ["Shift + click delete", "Delete without confirmation"],
];

function NotificationsTab({ permission, onRequest }: { permission: NotificationPermission; onRequest: () => void }) {
  const prefs = usePrefs();
  const set = <K extends keyof Prefs>(k: K) => (v: Prefs[K]) => setPref(k, v);
  return (
    <>
      <Section title="Desktop notifications">
        {permission !== "granted" && (
          <div className="kv">
            <span>{permission === "denied" ? "Notifications are blocked by your system." : "Chatify needs permission to show notifications."}</span>
            {permission === "default" && (
              <button className="btn primary" onClick={onRequest}>
                Enable
              </button>
            )}
          </div>
        )}
        <Toggle on={prefs.desktopNotifications} onChange={set("desktopNotifications")} label="Show notifications" desc="When a message arrives in a conversation you're not looking at." />
        <Toggle on={prefs.notifyDms} onChange={set("notifyDms")} label="Direct messages & group chats" />
        <Toggle on={prefs.notifyServers} onChange={set("notifyServers")} label="Server channels" />
        <Toggle on={prefs.flashTaskbar} onChange={set("flashTaskbar")} label="Flash the taskbar" desc="Highlights Chatify when it's in the background." />
      </Section>
      <Section title="Presence" desc="You always show as Offline when Chatify is closed, asleep or disconnected, whatever you pick here.">
        <div className="seg">
          {(["auto", "online", "away"] as const).map((m) => (
            <button key={m} className={prefs.presenceMode === m ? "on" : ""} onClick={() => setPref("presenceMode", m)}>
              {m === "auto" ? "Automatic" : m === "online" ? "Always Online" : "Inactive"}
            </button>
          ))}
        </div>
        <p className="info-dim" style={{ marginTop: 6 }}>Automatic switches to Inactive (yellow) after 5 minutes without keyboard or mouse input, or when your computer is locked.</p>
      </Section>
      <Section title="Keyboard shortcuts">
        <div className="shortcut-list">
          {SHORTCUTS.map(([k, d]) => (
            <div key={k} className="sc-row">
              <span className="sc-keys">
                <KeyboardIcon width={14} height={14} />
                {k.split(" + ").map((part, i) => (
                  <span key={i}>
                    {i > 0 && " + "}
                    <span className="kbd">{part}</span>
                  </span>
                ))}
              </span>
              <span className="sc-desc">{d}</span>
            </div>
          ))}
        </div>
      </Section>
    </>
  );
}

/* ---------------- Privacy & Safety ---------------- */

function PrivacyTab({ me }: { me: UserProfile }) {
  const toast = useToast();
  const prefs = usePrefs();
  const social = useSocial();
  const blocked = useMemo(() => [...social.blocked], [social.blocked]);
  const users = useUsers(blocked);
  const badges = useMemo(() => me.badges.filter((b) => BADGES[b]), [me.badges]);
  return (
    <>
      <Section title="Direct messages">
        <Toggle
          on={me.dmPolicy === "everyone"}
          onChange={(v) => void updateProfile(me.uid, { dmPolicy: v ? "everyone" : "nobody" }).catch(() => toast("Couldn't update that setting.", "error"))}
          label="Allow friend requests"
          desc="Only friends can message you. When off, nobody can send you a new friend request. Existing friends keep working."
        />
      </Section>
      <Section title="Blocked users" desc="Blocked people can't message you, send you friend requests, or see your messages in DMs. Their server messages are collapsed for you.">
        {blocked.length === 0 && <p className="dim">You haven't blocked anyone.</p>}
        {blocked.map((uid) => (
          <div key={uid} className="person static">
            <Avatar user={users.get(uid)} uid={uid} size={32} />
            <div className="pinfo">
              <StyledName user={users.get(uid)} />
              <div className="ps">@{users.get(uid)?.username}</div>
            </div>
            <button className="ghost-btn" style={{ marginLeft: "auto" }} onClick={() => void unblockUser(me.uid, uid)}>
              Unblock
            </button>
          </div>
        ))}
      </Section>
      <Section title="Trusted link domains" desc="Links to these sites open without asking first. Every other link shows a confirmation.">
        {prefs.trustedDomains.length === 0 && <p className="dim">No trusted domains yet. Tick "Always trust" when you open a link to add one.</p>}
        <div className="trusted-list">
          {prefs.trustedDomains.map((d) => (
            <span key={d} className="trusted-chip">
              {d}
              <button aria-label={`Stop trusting ${d}`} onClick={() => setPref("trustedDomains", prefs.trustedDomains.filter((x) => x !== d))}>
                <XIcon width={12} height={12} />
              </button>
            </span>
          ))}
        </div>
      </Section>
      <Section title="How Chatify protects you">
        <ul className="privacy-list">
          <li>
            <ShieldIcon width={16} height={16} /> Your email is stored privately and never shown on your profile.
          </li>
          <li>
            <LockIcon width={16} height={16} /> Direct messages and group chats can only be read by their members. Not even Chatify admins can open them.
          </li>
          <li>
            <ImageIcon width={16} height={16} /> Photos you upload are re-encoded on your device, which strips location metadata.
          </li>
        </ul>
        {badges.length > 0 && (
          <div className="dim small" style={{ marginTop: 8 }}>
            Your badges: <BadgeRow badges={badges} />
          </div>
        )}
      </Section>
    </>
  );
}
