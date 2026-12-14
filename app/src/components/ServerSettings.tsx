import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { BANNER_IMAGE, compressImage, pickImageFile } from "../lib/images";
import { defaultTagText, isOffensiveText } from "../lib/profile";
import {
  DEFAULT_RATE_LIMIT,
  INVITE_BASE,
  MAX_RATE_LIMIT,
  MIN_RATE_LIMIT,
  banMember,
  canManage,
  createInvite,
  deleteChannel,
  deleteServer,
  kickMember,
  revokeInvite,
  setRole,
  setServerBannerImage,
  setServerNameTag,
  unbanMember,
  updateChannel,
  updateServer,
  watchBans,
  watchInvites,
  watchMembers,
} from "../lib/servers";
import { useUsers } from "../lib/store";
import { bannerCss } from "../lib/style";
import type { BannerSpec, Channel, Invite, NameTag, Server, ServerMember, ServerRole } from "../lib/types";
import { Avatar, NameTagChip, StyledName } from "./Avatar";
import { GradientEditor } from "./GradientEditor";
import { ChevronIcon, ClockIcon, CopyIcon, GearIcon, HashIcon, LinkIcon, ShieldIcon, SmileIcon, TagIcon, TrashIcon, UsersIcon, XIcon } from "./Icons";
import { ConfirmModal, IconPicker, Modal } from "./Modals";
import { EmojiManager } from "./Settings";
import { useToast } from "./Toasts";
import { formatDateTime } from "../lib/format";

export type ServerSettingsTab = "overview" | "channels" | "members" | "invites" | "nametag" | "antispam" | "emoji" | "danger";

type Tab = ServerSettingsTab;

const ROLE_NAMES: Record<ServerRole, string> = { owner: "Owner", admin: "Admin", moderator: "Moderator", member: "Member" };
const TAG_ICONS = ["⭐", "🔥", "💎", "⚡", "🎮", "🎨", "🎵", "🌙", "🌸", "🍀", "👑", "🚀", "🛡️", "💜", "🐉", "☕"];

interface Props {
  open: boolean;
  onClose: () => void;
  server: Server;
  role: ServerRole | null;
  initialTab?: ServerSettingsTab;
  channels: Channel[];
  me: string;
  onDeleted: () => void;
}

export function ServerSettingsModal({ open, onClose, server, role, initialTab, channels, me, onDeleted }: Props) {
  const admin = canManage(role);
  const tabs = useMemo(() => {
    const t: { id: Tab; label: string; icon: ReactNode }[] = [];
    if (admin) t.push({ id: "overview", label: "Overview", icon: <GearIcon /> }, { id: "channels", label: "Channels", icon: <HashIcon /> });
    t.push({ id: "members", label: "Members & Roles", icon: <UsersIcon /> }, { id: "invites", label: "Invites", icon: <LinkIcon /> });
    if (admin) t.push({ id: "nametag", label: "Name Tag", icon: <TagIcon /> }, { id: "antispam", label: "Anti-spam", icon: <ShieldIcon /> }, { id: "emoji", label: "Custom Emojis", icon: <SmileIcon /> });
    if (role === "owner") t.push({ id: "danger", label: "Delete server", icon: <TrashIcon /> });
    return t;
  }, [admin, role]);
  const [tab, setTab] = useState<Tab>(tabs[0].id);
  useEffect(() => {
    if (open) setTab(tabs.some((t) => t.id === initialTab) ? initialTab! : tabs[0].id);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Modal open={open} onClose={onClose} className="settings">
      <nav className="st-nav">
        <div className="st-me">
          <div className="dim small upper">{server.name}</div>
        </div>
        {tabs.map((t) => (
          <button key={t.id} className={`st-tab ${tab === t.id ? "on" : ""} ${t.id === "danger" ? "danger" : ""}`} onClick={() => setTab(t.id)}>
            {tab === t.id && <motion.span layoutId="ss-pill" className="st-pill" transition={{ type: "spring", stiffness: 520, damping: 40 }} />}
            {t.icon}
            <span>{t.label}</span>
          </button>
        ))}
      </nav>
      <div className="st-content">
        <button className="icon-btn st-close" onClick={onClose} aria-label="Close server settings">
          <XIcon />
        </button>
        <AnimatePresence mode="wait">
          <motion.div key={tab} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}>
            <h2 className="st-title">{tabs.find((t) => t.id === tab)?.label}</h2>
            {tab === "overview" && <OverviewTab server={server} />}
            {tab === "channels" && <ChannelsTab server={server} channels={channels} />}
            {tab === "members" && <MembersTab server={server} role={role} me={me} />}
            {tab === "invites" && <InvitesTab server={server} me={me} />}
            {tab === "nametag" && <NameTagTab server={server} />}
            {tab === "antispam" && <AntiSpamTab server={server} />}
            {tab === "emoji" && <EmojiManager uid={me} ownerType="server" ownerId={server.id} canEdit={admin} />}
            {tab === "danger" && <DangerTab server={server} me={me} onDeleted={onDeleted} />}
          </motion.div>
        </AnimatePresence>
      </div>
    </Modal>
  );
}

function useSaver() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    setBusy(true);
    try {
      await fn();
      if (ok) toast(ok);
      return true;
    } catch (e) {
      toast(e instanceof Error && !e.message.includes("permission") ? e.message : "You don't have permission to do that.", "error");
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, run };
}

/* ---------------- Overview ---------------- */

function OverviewTab({ server }: { server: Server }) {
  const { busy, run } = useSaver();
  const toast = useToast();
  const [name, setName] = useState(server.name);
  const [desc, setDesc] = useState(server.description);
  const [icon, setIcon] = useState(server.icon);
  const [banner, setBanner] = useState<BannerSpec>(server.banner);
  const dirty = name !== server.name || desc !== server.description || icon !== server.icon || JSON.stringify(banner) !== JSON.stringify(server.banner);

  return (
    <>
      <div className="ss-preview" style={bannerCss(banner)}>
        <span>{name || "Server"}</span>
      </div>
      <IconPicker value={icon} onChange={setIcon} label="Server icon" />
      <div className="field">
        <label>Server name</label>
        <input className="input" value={name} maxLength={50} onChange={(e) => setName(e.target.value)} />
      </div>
      <div className="field">
        <label>Description</label>
        <textarea className="input textarea" rows={3} value={desc} maxLength={300} onChange={(e) => setDesc(e.target.value)} />
      </div>
      <div className="st-h">Banner</div>
      <div className="seg" style={{ margin: "6px 0 10px" }}>
        <button className={banner.type === "gradient" ? "on" : ""} onClick={() => setBanner({ ...banner, type: "gradient" })}>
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
              const ok = await run(async () => {
                await setServerBannerImage(server.id, img.dataUrl);
                await updateServer(server.id, { banner: next });
              }, "Banner uploaded");
              if (ok) setBanner(next);
            } catch (e) {
              toast(e instanceof Error ? e.message : "That image couldn't be used.", "error");
            }
          }}
        >
          Upload image
        </button>
      </div>
      {banner.type === "gradient" && <GradientEditor compact colors={banner.colors} angle={banner.angle} onColors={(colors) => setBanner({ ...banner, colors })} onAngle={(angle) => setBanner({ ...banner, angle })} />}
      <div className="actions left">
        <button
          className="btn primary"
          disabled={!dirty || busy || name.trim().length < 2}
          onClick={() => void run(() => updateServer(server.id, { name: name.trim(), description: desc.trim(), icon, banner }), "Server updated")}
        >
          Save changes
        </button>
      </div>
    </>
  );
}

/* ---------------- Channels ---------------- */

function ChannelsTab({ server, channels }: { server: Server; channels: Channel[] }) {
  const { busy, run } = useSaver();
  const [confirm, setConfirm] = useState<Channel | null>(null);
  const [descs, setDescs] = useState<Record<string, string>>({});
  const move = (i: number, dir: -1 | 1) => {
    const a = channels[i];
    const b = channels[i + dir];
    if (!a || !b) return;
    void run(async () => {
      await updateChannel(server.id, a.id, { position: b.position === a.position ? a.position + dir : b.position });
      await updateChannel(server.id, b.id, { position: a.position });
    });
  };
  return (
    <>
      <p className="st-desc">Rename by deleting and recreating; reorder with the arrows. Members see channels in this order.</p>
      <div className="ch-list">
        {channels.map((c, i) => (
          <div key={c.id} className="ch-row">
            <span className="hash">#</span>
            <div className="ch-main">
              <div className="ch-name">{c.name}</div>
              <input
                className="input slim"
                placeholder="Channel description"
                maxLength={200}
                value={descs[c.id] ?? c.description}
                onChange={(e) => setDescs({ ...descs, [c.id]: e.target.value })}
                onBlur={() => descs[c.id] !== undefined && descs[c.id] !== c.description && void run(() => updateChannel(server.id, c.id, { description: descs[c.id].trim() }), "Description saved")}
              />
            </div>
            <button className="icon-btn" disabled={busy || i === 0} onClick={() => move(i, -1)} title="Move up">
              <ChevronIcon style={{ transform: "rotate(-90deg)" }} />
            </button>
            <button className="icon-btn" disabled={busy || i === channels.length - 1} onClick={() => move(i, 1)} title="Move down">
              <ChevronIcon style={{ transform: "rotate(90deg)" }} />
            </button>
            <button className="icon-btn danger" disabled={busy || channels.length <= 1} onClick={() => setConfirm(c)} title="Delete channel">
              <TrashIcon />
            </button>
          </div>
        ))}
      </div>
      <ConfirmModal
        open={!!confirm}
        onClose={() => setConfirm(null)}
        title={`Delete #${confirm?.name}?`}
        body="All messages and files in this channel are deleted for everyone. This can't be undone."
        confirm="Delete channel"
        danger
        onConfirm={() => deleteChannel(server.id, confirm!.id)}
      />
    </>
  );
}

/* ---------------- Members ---------------- */

function MembersTab({ server, role, me }: { server: Server; role: ServerRole | null; me: string }) {
  const { busy, run } = useSaver();
  const [members, setMembers] = useState<ServerMember[]>([]);
  const [bans, setBans] = useState<string[]>([]);
  const [q, setQ] = useState("");
  const [confirm, setConfirm] = useState<{ kind: "kick" | "ban"; uid: string } | null>(null);
  useEffect(() => watchMembers(server.id, setMembers), [server.id]);
  useEffect(() => watchBans(server.id, setBans), [server.id]);
  const users = useUsers([...members.map((m) => m.uid), ...bans].slice(0, 400));
  const isOwner = role === "owner";
  const admin = canManage(role);
  const order: ServerRole[] = ["owner", "admin", "moderator", "member"];
  const list = members
    .filter((m) => {
      const u = users.get(m.uid);
      const s = q.trim().toLowerCase();
      return !s || u?.username.includes(s) || u?.displayName.toLowerCase().includes(s);
    })
    .sort((a, b) => order.indexOf(a.role) - order.indexOf(b.role));

  const canEdit = (m: ServerMember) => m.uid !== me && m.role !== "owner" && (isOwner || (admin && (m.role === "moderator" || m.role === "member")));
  const roleOptions: Exclude<ServerRole, "owner">[] = isOwner ? ["admin", "moderator", "member"] : ["moderator", "member"];
  const name = (uid: string) => users.get(uid)?.displayName ?? "this member";

  return (
    <>
      <p className="st-desc">
        {members.length} members. Owners manage admins; admins manage moderators. Moderators can delete messages and create invites.
      </p>
      <input className="input" placeholder="Search members" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="member-table">
        {list.map((m) => {
          const u = users.get(m.uid);
          return (
            <div key={m.uid} className="mt-row">
              <Avatar user={u} uid={m.uid} size={34} />
              <div className="mt-who">
                <StyledName user={u} />
                <div className="dim small">@{u?.username ?? "…"}</div>
              </div>
              {canEdit(m) ? (
                <select className="input slim select" value={m.role} disabled={busy} onChange={(e) => void run(() => setRole(server.id, m.uid, e.target.value as Exclude<ServerRole, "owner">), "Role updated")}>
                  {(roleOptions.includes(m.role as Exclude<ServerRole, "owner">) ? roleOptions : [m.role as Exclude<ServerRole, "owner">, ...roleOptions]).map((r) => (
                    <option key={r} value={r}>
                      {ROLE_NAMES[r]}
                    </option>
                  ))}
                </select>
              ) : (
                <span className={`role-pill rp-${m.role}`}>{ROLE_NAMES[m.role]}</span>
              )}
              {canEdit(m) && (
                <>
                  <button className="ghost-btn" disabled={busy} onClick={() => setConfirm({ kind: "kick", uid: m.uid })}>
                    Kick
                  </button>
                  <button className="ghost-btn danger" disabled={busy} onClick={() => setConfirm({ kind: "ban", uid: m.uid })}>
                    Ban
                  </button>
                </>
              )}
            </div>
          );
        })}
      </div>
      {bans.length > 0 && (
        <>
          <div className="st-h" style={{ marginTop: 20 }}>
            Banned
          </div>
          {bans.map((uid) => (
            <div key={uid} className="mt-row">
              <Avatar user={users.get(uid)} uid={uid} size={30} />
              <div className="mt-who">
                <StyledName user={users.get(uid)} />
              </div>
              {admin && (
                <button className="ghost-btn" disabled={busy} onClick={() => void run(() => unbanMember(server.id, uid), "Unbanned")}>
                  Unban
                </button>
              )}
            </div>
          ))}
        </>
      )}
      <ConfirmModal
        open={!!confirm}
        onClose={() => setConfirm(null)}
        title={confirm?.kind === "ban" ? `Ban ${name(confirm.uid)}?` : `Kick ${confirm ? name(confirm.uid) : ""}?`}
        body={confirm?.kind === "ban" ? "They're removed and can't rejoin, even with an invite, until unbanned." : "They're removed from the server but can rejoin with an invite."}
        confirm={confirm?.kind === "ban" ? "Ban" : "Kick"}
        danger
        onConfirm={() => (confirm!.kind === "ban" ? banMember(server.id, confirm!.uid, me) : kickMember(server.id, confirm!.uid))}
      />
    </>
  );
}

/* ---------------- Invites ---------------- */

const EXPIRY: { label: string; hours: number | null }[] = [
  { label: "1 hour", hours: 1 },
  { label: "1 day", hours: 24 },
  { label: "7 days", hours: 168 },
  { label: "Never", hours: null },
];

function InvitesTab({ server, me }: { server: Server; me: string }) {
  const toast = useToast();
  const { busy, run } = useSaver();
  const [invites, setInvites] = useState<Invite[]>([]);
  const [expiry, setExpiry] = useState<number | null>(168);
  useEffect(() => watchInvites(server.id, setInvites), [server.id]);
  const creators = useUsers(invites.map((i) => i.createdBy));
  const copy = (code: string) => void navigator.clipboard.writeText(INVITE_BASE + code).then(() => toast("Invite link copied"));

  return (
    <>
      <p className="st-desc">Share a link like {INVITE_BASE}AbC123xy. Anyone with the link can join while it's valid.</p>
      <div className="row-inline">
        <div className="seg">
          {EXPIRY.map((e) => (
            <button key={e.label} className={expiry === e.hours ? "on" : ""} onClick={() => setExpiry(e.hours)}>
              {e.label}
            </button>
          ))}
        </div>
        <button
          className="btn primary"
          disabled={busy}
          onClick={async () => {
            let code = "";
            if (await run(async () => void (code = await createInvite(server.id, me, expiry)))) copy(code);
          }}
        >
          <LinkIcon width={16} height={16} /> Create invite
        </button>
      </div>
      <div className="invite-list">
        {invites.length === 0 && <p className="dim">No active invites.</p>}
        {invites.map((i) => {
          const expired = !!i.expiresAt && i.expiresAt.toMillis() < Date.now();
          return (
            <div key={i.code} className={`invite-row ${expired ? "expired" : ""}`}>
              <code>{i.code}</code>
              <span className="dim small">
                by {creators.get(i.createdBy)?.displayName ?? "…"} ·{" "}
                {i.expiresAt ? (
                  <>
                    <ClockIcon width={12} height={12} /> {expired ? "expired" : `expires ${formatDateTime(i.expiresAt.toDate())}`}
                  </>
                ) : (
                  "never expires"
                )}
              </span>
              <button className="icon-btn" title="Copy link" onClick={() => copy(i.code)}>
                <CopyIcon />
              </button>
              <button className="icon-btn danger" title="Revoke" disabled={busy} onClick={() => void run(() => revokeInvite(server.id, i.code), "Invite revoked")}>
                <TrashIcon />
              </button>
            </div>
          );
        })}
      </div>
    </>
  );
}

/* ---------------- Name Tag ---------------- */

function NameTagTab({ server }: { server: Server }) {
  const { busy, run } = useSaver();
  const [tag, setTag] = useState<NameTag>(server.nameTag ?? { text: defaultTagText(server.name), colors: ["#7c5cff", "#22d3ee"], icon: "⭐" });
  const offensive = isOffensiveText(tag.text);
  const valid = /^[A-Za-z0-9]{2,6}$/.test(tag.text) && !offensive;
  return (
    <>
      <p className="st-desc">Members who join collect this badge and can equip it next to their name: [DisplayName] [{tag.text || "TAG"}]. Changing it updates everyone who has it equipped the next time they equip it.</p>
      <div className="tag-stage">
        <motion.div key={JSON.stringify(tag)} initial={{ scale: 0.85, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: "spring", stiffness: 500, damping: 26 }}>
          <NameTagChip tag={{ ...tag, text: tag.text || "TAG" }} size="lg" />
        </motion.div>
      </div>
      <div className="field">
        <label>Text (2–6 letters or numbers)</label>
        <input className="input" value={tag.text} maxLength={6} onChange={(e) => setTag({ ...tag, text: e.target.value.replace(/[^A-Za-z0-9]/g, "").toUpperCase() })} />
        {offensive && <p className="check-msg bad">That tag isn't allowed. Try something else.</p>}
      </div>
      <div className="st-h">Icon</div>
      <div className="tag-icons">
        <button className={`ti ${tag.icon === null ? "on" : ""}`} onClick={() => setTag({ ...tag, icon: null })}>
          —
        </button>
        {TAG_ICONS.map((i) => (
          <button key={i} className={`ti ${tag.icon === i ? "on" : ""}`} onClick={() => setTag({ ...tag, icon: i })}>
            {i}
          </button>
        ))}
      </div>
      <div className="st-h" style={{ marginTop: 14 }}>
        Color
      </div>
      <GradientEditor compact showAngle={false} colors={tag.colors} angle={90} onColors={(colors) => setTag({ ...tag, colors })} onAngle={() => {}} />
      <div className="actions left">
        {server.nameTag && (
          <button className="btn secondary" disabled={busy} onClick={() => void run(() => setServerNameTag(server.id, null), "Name Tag removed")}>
            Remove tag
          </button>
        )}
        <button className="btn primary" disabled={!valid || busy} onClick={() => void run(() => setServerNameTag(server.id, tag), "Name Tag saved")}>
          Save Name Tag
        </button>
      </div>
    </>
  );
}

/* ---------------- Anti-spam ---------------- */

function AntiSpamTab({ server }: { server: Server }) {
  const { busy, run } = useSaver();
  const [limit, setLimit] = useState(server.rateLimit);
  const pct = ((limit - MIN_RATE_LIMIT) / (MAX_RATE_LIMIT - MIN_RATE_LIMIT)) * 100;
  return (
    <>
      <p className="st-desc">
        Each member can send at most this many messages per minute in this server. It's enforced by Chatify's servers, not just the app. Bursts of more than 5 messages in 4 seconds are also slowed down.
      </p>
      <div className="rate-card glass">
        <div className="rate-num">
          <motion.span key={limit} initial={{ y: 6, opacity: 0 }} animate={{ y: 0, opacity: 1 }}>
            {limit}
          </motion.span>
          <small>messages / minute</small>
        </div>
        <input
          type="range"
          className="range"
          min={MIN_RATE_LIMIT}
          max={MAX_RATE_LIMIT}
          value={limit}
          onChange={(e) => setLimit(Number(e.target.value))}
          style={{ ["--pct" as string]: `${pct}%` }}
          aria-label="Messages per minute"
        />
        <div className="rate-ticks">
          {[MIN_RATE_LIMIT, 30, 60, DEFAULT_RATE_LIMIT, 128, 192, MAX_RATE_LIMIT].map((v) => (
            <button key={v} className={limit === v ? "on" : ""} onClick={() => setLimit(v)}>
              {v}
              {v === DEFAULT_RATE_LIMIT ? " (default)" : ""}
            </button>
          ))}
        </div>
      </div>
      <div className="actions left">
        <button className="btn primary" disabled={busy || limit === server.rateLimit} onClick={() => void run(() => updateServer(server.id, { rateLimit: limit }), `Limit set to ${limit}/min`)}>
          Save limit
        </button>
      </div>
    </>
  );
}

/* ---------------- Danger zone ---------------- */

function DangerTab({ server, me, onDeleted }: { server: Server; me: string; onDeleted: () => void }) {
  const toast = useToast();
  const [typed, setTyped] = useState("");
  const [progress, setProgress] = useState("");
  return (
    <div className="danger-box">
      <p>
        Deleting <b>{server.name}</b> removes every channel, message, file, invite and emoji for all members. This can't be undone. Type the server name to confirm.
      </p>
      <input className="input" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={server.name} />
      {progress && <p className="info-text">{progress}</p>}
      <div className="actions">
        <button
          className="btn danger"
          disabled={typed !== server.name || !!progress}
          onClick={async () => {
            setProgress("Deleting…");
            try {
              await deleteServer(server.id, me, setProgress);
              onDeleted();
              toast(`${server.name} was deleted`);
            } catch {
              toast("Couldn't finish deleting the server. Try again.", "error");
              setProgress("");
            }
          }}
        >
          Delete server forever
        </button>
      </div>
    </div>
  );
}
