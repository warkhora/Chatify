import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { BANNER_IMAGE, compressImage, pickImageFile } from "../lib/images";
import { defaultTagText, isOffensiveText } from "../lib/profile";
import {
  DEFAULT_ONBOARDING,
  DEFAULT_RATE_LIMIT,
  INVITE_BASE,
  MAX_RATE_LIMIT,
  MIN_RATE_LIMIT,
  assignRole,
  banMember,
  createInvite,
  createRole,
  deleteChannel,
  deleteRole,
  deleteServer,
  kickMember,
  memberCan,
  outranks,
  revokeInvite,
  roleFor,
  saveOnboarding,
  setServerBannerImage,
  setServerNameTag,
  setServerTheme,
  unbanMember,
  updateChannel,
  updateRole,
  updateServer,
  watchBans,
  watchInvites,
  watchMembers,
  watchOnboarding,
  type ChannelOptions,
} from "../lib/servers";
import { useUsers } from "../lib/store";
import { bannerCss } from "../lib/style";
import { MAX_ROLE_RANK, OWNER_RANK, PERMISSIONS, type BannerSpec, type Channel, type Invite, type NameTag, type Permission, type Role, type Server, type ServerMember, type ServerOnboarding, type ServerTheme } from "../lib/types";
import { gradientCss } from "../theme/themes";
import { Avatar, NameTagChip, StyledName } from "./Avatar";
import { ChannelOptionsFields } from "./ChannelOptions";
import { GradientEditor } from "./GradientEditor";
import { ChevronIcon, ClockIcon, CopyIcon, CrownIcon, GearIcon, HashIcon, LinkIcon, PaletteIcon, PlusIcon, ShieldIcon, SmileIcon, TagIcon, TrashIcon, UsersIcon, XIcon } from "./Icons";
import { ConfirmModal, IconPicker, Modal } from "./Modals";
import { EmojiManager } from "./Settings";
import { ChannelGlyph } from "./Sidebar";
import { useToast } from "./Toasts";
import { formatDateTime } from "../lib/format";

export type ServerSettingsTab = "overview" | "channels" | "roles" | "members" | "invites" | "onboarding" | "theme" | "nametag" | "antispam" | "emoji" | "danger";

type Tab = ServerSettingsTab;

const TAG_ICONS = ["⭐", "🔥", "💎", "⚡", "🎮", "🎨", "🎵", "🌙", "🌸", "🍀", "👑", "🚀", "🛡️", "💜", "🐉", "☕"];
const ROLE_COLORS = ["#ff6b81", "#f5b942", "#3ee08f", "#22d3ee", "#7c5cff", "#f472b6", "#9aa0b4", "#fb923c"];

interface Props {
  open: boolean;
  onClose: () => void;
  server: Server;
  member: ServerMember;
  roles: Role[];
  initialTab?: ServerSettingsTab;
  channels: Channel[];
  me: string;
  onDeleted: () => void;
}

export function ServerSettingsModal({ open, onClose, server, member, roles, initialTab, channels, me, onDeleted }: Props) {
  const can = (p: Permission) => memberCan(member, p);
  const isOwner = member.rank >= OWNER_RANK;
  const tabs = useMemo(() => {
    const t: { id: Tab; label: string; icon: ReactNode }[] = [];
    if (can("manageServer")) t.push({ id: "overview", label: "Overview", icon: <GearIcon /> });
    if (can("manageChannels")) t.push({ id: "channels", label: "Channels", icon: <HashIcon /> });
    if (can("manageRoles")) t.push({ id: "roles", label: "Roles", icon: <ShieldIcon /> });
    t.push({ id: "members", label: "Members", icon: <UsersIcon /> });
    if (can("manageInvites")) t.push({ id: "invites", label: "Invites", icon: <LinkIcon /> });
    if (can("manageServer"))
      t.push(
        { id: "onboarding", label: "Onboarding", icon: <PlusIcon /> },
        { id: "theme", label: "Color theme", icon: <PaletteIcon /> },
        { id: "nametag", label: "Name Tag", icon: <TagIcon /> },
        { id: "antispam", label: "Anti-spam", icon: <ShieldIcon /> },
      );
    if (can("manageEmojis")) t.push({ id: "emoji", label: "Custom Emojis", icon: <SmileIcon /> });
    if (isOwner) t.push({ id: "danger", label: "Delete server", icon: <TrashIcon /> });
    return t;
  }, [member]); // eslint-disable-line react-hooks/exhaustive-deps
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
            {tab === "channels" && <ChannelsTab server={server} channels={channels} roles={roles} />}
            {tab === "roles" && <RolesTab server={server} member={member} roles={roles} />}
            {tab === "members" && <MembersTab server={server} member={member} roles={roles} me={me} />}
            {tab === "invites" && <InvitesTab server={server} me={me} />}
            {tab === "onboarding" && <OnboardingTab server={server} member={member} roles={roles} />}
            {tab === "theme" && <ThemeTab server={server} />}
            {tab === "nametag" && <NameTagTab server={server} />}
            {tab === "antispam" && <AntiSpamTab server={server} />}
            {tab === "emoji" && <EmojiManager uid={me} ownerType="server" ownerId={server.id} canEdit={can("manageEmojis")} />}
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
      toast(e instanceof Error && !e.message.includes("permission") && !e.message.startsWith("Firebase") ? e.message : "You don't have permission to do that.", "error");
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

function ChannelsTab({ server, channels, roles }: { server: Server; channels: Channel[]; roles: Role[] }) {
  const { busy, run } = useSaver();
  const [confirm, setConfirm] = useState<Channel | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [descs, setDescs] = useState<Record<string, string>>({});
  const [drafts, setDrafts] = useState<Record<string, ChannelOptions>>({});
  const move = (i: number, dir: -1 | 1) => {
    const a = channels[i];
    const b = channels[i + dir];
    if (!a || !b) return;
    void run(async () => {
      await updateChannel(server.id, a.id, { position: b.position === a.position ? a.position + dir : b.position });
      await updateChannel(server.id, b.id, { position: a.position });
    });
  };
  const optsOf = (c: Channel): ChannelOptions => drafts[c.id] ?? { type: c.type, postRoles: c.postRoles, readPublic: c.readPublic, history: c.history };
  return (
    <>
      <p className="st-desc">Reorder with the arrows. Open a channel to change its type, who can post, who can read, and how much history members see.</p>
      <div className="ch-list">
        {channels.map((c, i) => {
          const o = optsOf(c);
          const dirty = !!drafts[c.id] && JSON.stringify(drafts[c.id]) !== JSON.stringify({ type: c.type, postRoles: c.postRoles, readPublic: c.readPublic, history: c.history });
          return (
            <div key={c.id} className={`ch-block ${open === c.id ? "open" : ""}`}>
              <div className="ch-row">
                <span className={`hash type-${c.type}`}>
                  <ChannelGlyph type={c.type} />
                </span>
                <div className="ch-main">
                  <div className="ch-name">
                    {c.name} <span className="dim small">· {c.type}{c.postRoles.length ? " · restricted" : ""}{c.history === "since-open" ? " · since first open" : ""}</span>
                  </div>
                  <input
                    className="input slim"
                    placeholder="Channel description"
                    maxLength={200}
                    value={descs[c.id] ?? c.description}
                    onChange={(e) => setDescs({ ...descs, [c.id]: e.target.value })}
                    onBlur={() => descs[c.id] !== undefined && descs[c.id] !== c.description && void run(() => updateChannel(server.id, c.id, { description: descs[c.id].trim() }), "Description saved")}
                  />
                </div>
                <button className={`icon-btn ${open === c.id ? "on" : ""}`} onClick={() => setOpen(open === c.id ? null : c.id)} title="Channel settings">
                  <GearIcon />
                </button>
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
              <AnimatePresence initial={false}>
                {open === c.id && (
                  <motion.div className="ch-edit" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}>
                    <ChannelOptionsFields value={o} onChange={(v) => setDrafts({ ...drafts, [c.id]: v })} roles={roles} disabled={busy} />
                    {o.type !== c.type && <p className="info-text">Existing messages keep their old look; new ones use the new type.</p>}
                    <div className="actions left">
                      <button
                        className="btn primary"
                        disabled={!dirty || busy}
                        onClick={() =>
                          void run(() => updateChannel(server.id, c.id, o), "Channel updated").then((ok) => {
                            if (ok) setDrafts(({ [c.id]: _, ...rest }) => rest);
                          })
                        }
                      >
                        Save channel
                      </button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          );
        })}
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

/* ---------------- Roles ---------------- */

function RoleEditor({ initial, maxRank, myPerms, isOwner, builtin, onSave, onCancel, busy }: { initial: Omit<Role, "id">; maxRank: number; myPerms: Permission[]; isOwner: boolean; builtin: boolean; onSave: (r: Omit<Role, "id">) => void; onCancel: () => void; busy: boolean }) {
  const [r, setR] = useState(initial);
  const togglePerm = (p: Permission) => setR({ ...r, perms: r.perms.includes(p) ? r.perms.filter((x) => x !== p) : [...r.perms, p] });
  return (
    <div className="role-editor">
      <div className="row-inline">
        <input className="input" placeholder="Role name, e.g. AI-Expert" maxLength={32} value={r.name} onChange={(e) => setR({ ...r, name: e.target.value })} />
        <input className="input icon-in" placeholder="🙂" maxLength={4} value={r.icon ?? ""} onChange={(e) => setR({ ...r, icon: e.target.value.trim() || null })} title="Icon (optional emoji)" />
      </div>
      <div className="role-colors">
        {ROLE_COLORS.map((c) => (
          <button key={c} className={`rc ${r.color === c ? "on" : ""}`} style={{ background: c }} onClick={() => setR({ ...r, color: c })} aria-label={`Color ${c}`} />
        ))}
        <input type="color" value={r.color} onChange={(e) => setR({ ...r, color: e.target.value })} aria-label="Custom color" />
      </div>
      <div className="field">
        <label>
          Rank <b>{r.rank}</b> <span className="dim small">· 100 owner · 1 member · 0 explorer. You can only manage roles ranked below {maxRank + 1}.</span>
        </label>
        <input type="range" className="range" min={builtin ? r.rank : 2} max={builtin ? r.rank : maxRank} disabled={builtin} value={r.rank} onChange={(e) => setR({ ...r, rank: Number(e.target.value) })} style={{ ["--pct" as string]: `${(r.rank / Math.max(1, maxRank)) * 100}%` }} />
      </div>
      <div className="perm-grid">
        {PERMISSIONS.map((p) => {
          const allowed = isOwner || myPerms.includes(p.id);
          return (
            <label key={p.id} className={`perm ${allowed ? "" : "disabled"}`} title={allowed ? p.desc : "You can't grant a permission you don't have."}>
              <input type="checkbox" disabled={!allowed} checked={r.perms.includes(p.id)} onChange={() => togglePerm(p.id)} />
              <span>
                <b>{p.label}</b>
                <span className="dim small">{p.desc}</span>
              </span>
            </label>
          );
        })}
      </div>
      <div className="actions left">
        <button className="btn secondary" onClick={onCancel}>
          Cancel
        </button>
        <button className="btn primary" disabled={busy || !r.name.trim()} onClick={() => onSave({ ...r, name: r.name.trim() })}>
          Save role
        </button>
      </div>
    </div>
  );
}

function RolesTab({ server, member, roles }: { server: Server; member: ServerMember; roles: Role[] }) {
  const { busy, run } = useSaver();
  const [members, setMembers] = useState<ServerMember[]>([]);
  const [editing, setEditing] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<Role | null>(null);
  useEffect(() => watchMembers(server.id, setMembers), [server.id]);
  const isOwner = member.rank >= OWNER_RANK;
  const maxRank = Math.min(MAX_ROLE_RANK, member.rank - 1);
  const holders = (rid: string) => members.filter((m) => m.roleId === rid);
  const memberRole = roles.find((r) => r.id === "member");
  const blank: Omit<Role, "id"> = { name: "", color: ROLE_COLORS[4], rank: Math.max(2, Math.min(10, maxRank)), perms: [], icon: null };

  return (
    <>
      <p className="st-desc">
        Roles carry a rank from 0 to 100 and a set of permissions. You can edit roles and members ranked strictly below you ({member.rank}), and give out roles up to your own rank.
      </p>
      <div className="role-list">
        <div className="role-row locked">
          <span className="role-dot" style={{ background: "#f5b942" }} />
          <CrownIcon width={15} height={15} />
          <b>Owner</b>
          <span className="rank">100</span>
          <span className="dim small">All permissions · can't be changed</span>
        </div>
        {roles.map((r) => {
          const canEdit = r.rank < member.rank && memberCan(member, "manageRoles");
          const builtin = r.id === "member" || r.id === "explorer";
          return (
            <div key={r.id} className="role-block">
              <div className="role-row">
                <span className="role-dot" style={{ background: r.color }} />
                {r.icon && <span>{r.icon}</span>}
                <b style={{ color: r.color }}>{r.name}</b>
                <span className="rank">{r.rank}</span>
                <span className="dim small">
                  {holders(r.id).length} {holders(r.id).length === 1 ? "member" : "members"} · {r.perms.length ? r.perms.map((p) => PERMISSIONS.find((x) => x.id === p)?.label).join(", ") : "no extra permissions"}
                </span>
                {canEdit && (
                  <>
                    <button className="icon-btn" title="Edit role" onClick={() => setEditing(editing === r.id ? null : r.id)}>
                      <GearIcon />
                    </button>
                    {!builtin && (
                      <button className="icon-btn danger" title="Delete role" onClick={() => setConfirm(r)}>
                        <TrashIcon />
                      </button>
                    )}
                  </>
                )}
              </div>
              <AnimatePresence initial={false}>
                {editing === r.id && (
                  <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}>
                    <RoleEditor
                      initial={r}
                      maxRank={maxRank}
                      myPerms={member.perms}
                      isOwner={isOwner}
                      builtin={builtin}
                      busy={busy}
                      onCancel={() => setEditing(null)}
                      onSave={(next) => void run(() => updateRole(server.id, { ...next, id: r.id }, holders(r.id)), "Role saved").then((ok) => ok && setEditing(null))}
                    />
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          );
        })}
      </div>
      {maxRank >= 2 && (
        <>
          {editing === "new" ? (
            <RoleEditor initial={blank} maxRank={maxRank} myPerms={member.perms} isOwner={isOwner} builtin={false} busy={busy} onCancel={() => setEditing(null)} onSave={(r) => void run(() => createRole(server.id, r), `Created @${r.name}`).then((ok) => ok && setEditing(null))} />
          ) : (
            <button className="btn secondary" onClick={() => setEditing("new")}>
              <PlusIcon width={16} height={16} /> Create role
            </button>
          )}
        </>
      )}
      <ConfirmModal
        open={!!confirm}
        onClose={() => setConfirm(null)}
        title={`Delete @${confirm?.name}?`}
        body={`${confirm ? holders(confirm.id).length : 0} members with this role go back to Member.`}
        confirm="Delete role"
        danger
        onConfirm={() => deleteRole(server.id, confirm!.id, holders(confirm!.id), memberRole)}
      />
    </>
  );
}

/* ---------------- Members ---------------- */

function MembersTab({ server, member, roles, me }: { server: Server; member: ServerMember; roles: Role[]; me: string }) {
  const { busy, run } = useSaver();
  const [members, setMembers] = useState<ServerMember[]>([]);
  const [bans, setBans] = useState<string[]>([]);
  const [q, setQ] = useState("");
  const [confirm, setConfirm] = useState<{ kind: "kick" | "ban"; uid: string } | null>(null);
  useEffect(() => watchMembers(server.id, setMembers), [server.id]);
  useEffect(() => (memberCan(member, "banMembers") || memberCan(member, "kickMembers") ? watchBans(server.id, setBans) : undefined), [server.id, member]);
  const users = useUsers([...members.map((m) => m.uid), ...bans].slice(0, 400));
  const roleMap = useMemo(() => new Map(roles.map((r) => [r.id, r])), [roles]);
  const assignable = roles.filter((r) => r.rank <= member.rank);
  const list = members
    .filter((m) => {
      const u = users.get(m.uid);
      const s = q.trim().toLowerCase();
      return !s || u?.username.includes(s) || u?.displayName.toLowerCase().includes(s);
    })
    .sort((a, b) => b.rank - a.rank);

  const above = (m: ServerMember) => m.uid !== me && outranks(member, m);
  const name = (uid: string) => users.get(uid)?.displayName ?? "this member";

  return (
    <>
      <p className="st-desc">
        {members.length} members. You can change roles for, kick, or ban people ranked below you (your rank: {member.rank}).
      </p>
      <input className="input" placeholder="Search members" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="member-table">
        {list.map((m) => {
          const u = users.get(m.uid);
          const role = roleFor(m, roleMap);
          const editable = above(m) && memberCan(member, "manageRoles") && m.rank < OWNER_RANK;
          return (
            <div key={m.uid} className="mt-row">
              <Avatar user={u} uid={m.uid} size={34} />
              <div className="mt-who">
                <StyledName user={u} />
                <div className="dim small">
                  @{u?.username ?? "…"}
                  {m.tags.length > 0 && ` · ${m.tags.map((t) => `@${roleMap.get(t)?.name ?? t}`).join(" ")}`}
                </div>
              </div>
              {editable ? (
                <select
                  className="input slim select"
                  value={roleMap.has(m.roleId) ? m.roleId : ""}
                  disabled={busy}
                  onChange={(e) => {
                    const r = roleMap.get(e.target.value);
                    if (r) void run(() => assignRole(server.id, m.uid, r), `${name(m.uid)} is now @${r.name}`);
                  }}
                >
                  {!roleMap.has(m.roleId) && <option value="">{role.name}</option>}
                  {assignable.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name} · {r.rank}
                    </option>
                  ))}
                </select>
              ) : (
                <span className="role-pill" style={{ ["--rc" as string]: role.color }}>
                  {role.icon} {role.name} · {m.rank}
                </span>
              )}
              {above(m) && memberCan(member, "kickMembers") && (
                <button className="ghost-btn" disabled={busy} onClick={() => setConfirm({ kind: "kick", uid: m.uid })}>
                  Kick
                </button>
              )}
              {above(m) && memberCan(member, "banMembers") && (
                <button className="ghost-btn danger" disabled={busy} onClick={() => setConfirm({ kind: "ban", uid: m.uid })}>
                  Ban
                </button>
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
              {memberCan(member, "banMembers") && (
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

/* ---------------- Onboarding ---------------- */

function OnboardingTab({ server, member, roles }: { server: Server; member: ServerMember; roles: Role[] }) {
  const { busy, run } = useSaver();
  const [loaded, setLoaded] = useState<ServerOnboarding | null | undefined>(undefined);
  const [o, setO] = useState<ServerOnboarding>(DEFAULT_ONBOARDING);
  const [newRole, setNewRole] = useState("");
  useEffect(
    () =>
      watchOnboarding(server.id, (v) => {
        setLoaded(v);
        if (v) setO(v);
      }),
    [server.id],
  );
  const candidates = roles.filter((r) => r.id !== "member" && r.id !== "explorer");
  const toggle = (id: string) => setO({ ...o, roleOptions: o.roleOptions.includes(id) ? o.roleOptions.filter((x) => x !== id) : o.roleOptions.length >= 10 ? o.roleOptions : [...o.roleOptions, id] });
  const canCreate = memberCan(member, "manageRoles") && member.rank > 2;
  const dirty = loaded === null || JSON.stringify(loaded) !== JSON.stringify(o);

  return (
    <>
      <p className="st-desc">New members walk through these steps the first time they open the server. Everyone can revisit them later from the server menu → My server preferences.</p>
      <label className="ob-toggle big">
        <input type="checkbox" checked={o.enabled} onChange={(e) => setO({ ...o, enabled: e.target.checked })} />
        <span>
          <b>Show onboarding to new members</b>
          <span className="dim small">Off: members can still open their preferences, but nothing pops up when they join.</span>
        </span>
      </label>

      <div className="ob-q">
        <label className="ob-toggle">
          <input type="checkbox" checked={o.rolesEnabled} onChange={(e) => setO({ ...o, rolesEnabled: e.target.checked })} />
          <span>
            <b>1 · Pick roles</b>
            <span className="dim small">Members choose up to {o.maxRoles} of up to 10 roles. Picks show in the member list and can unlock channels that allow those roles to post.</span>
          </span>
        </label>
        {o.rolesEnabled && (
          <div className="ob-q-body">
            <input className="input" maxLength={120} value={o.rolesTitle} onChange={(e) => setO({ ...o, rolesTitle: e.target.value })} placeholder="Question, e.g. What are you into?" />
            <div className="role-pick">
              {candidates.map((r) => (
                <button key={r.id} className={`role-chip ${o.roleOptions.includes(r.id) ? "on" : ""}`} style={{ ["--rc" as string]: r.color }} onClick={() => toggle(r.id)}>
                  {r.icon && <span>{r.icon}</span>}@{r.name}
                </button>
              ))}
              {!candidates.length && <span className="dim small">Create a role first, e.g. @AI-Expert.</span>}
            </div>
            {canCreate && (
              <div className="row-inline">
                <input className="input slim" maxLength={32} value={newRole} onChange={(e) => setNewRole(e.target.value)} placeholder="New option, e.g. AI-Expert" />
                <button
                  className="btn secondary slim"
                  disabled={busy || !newRole.trim() || o.roleOptions.length >= 10}
                  onClick={() =>
                    void run(async () => {
                      const id = await createRole(server.id, { name: newRole.trim().replace(/^@/, ""), color: ROLE_COLORS[o.roleOptions.length % ROLE_COLORS.length], rank: 2, perms: [], icon: null });
                      setO((cur) => ({ ...cur, roleOptions: [...cur.roleOptions, id].slice(0, 10) }));
                      setNewRole("");
                    }, "Role created")
                  }
                >
                  <PlusIcon width={14} height={14} /> Add
                </button>
              </div>
            )}
            <div className="row-inline">
              <span className="dim small">Each member can pick up to</span>
              <div className="seg">
                {[1, 2, 3].map((n) => (
                  <button key={n} className={o.maxRoles === n ? "on" : ""} onClick={() => setO({ ...o, maxRoles: n })}>
                    {n}
                  </button>
                ))}
              </div>
            </div>
            <span className="info-dim">{o.roleOptions.length}/10 options</span>
          </div>
        )}
      </div>

      <div className="ob-q">
        <label className="ob-toggle">
          <input type="checkbox" checked={o.notificationsEnabled} onChange={(e) => setO({ ...o, notificationsEnabled: e.target.checked })} />
          <span>
            <b>2 · Notifications</b>
            <span className="dim small">All messages, announcements only, or nothing, plus system notifications (on by default).</span>
          </span>
        </label>
      </div>

      <div className="ob-q">
        <label className="ob-toggle">
          <input type="checkbox" checked={o.customizationsEnabled} onChange={(e) => setO({ ...o, customizationsEnabled: e.target.checked })} />
          <span>
            <b>3 · Server customizations</b>
            <span className="dim small">Let members turn on this server's Name Tag, custom emojis and color theme.</span>
          </span>
        </label>
      </div>

      <div className="actions left">
        <button className="btn primary" disabled={busy || !dirty} onClick={() => void run(() => saveOnboarding(server.id, o), "Onboarding saved")}>
          Save onboarding
        </button>
      </div>
    </>
  );
}

/* ---------------- Server color theme ---------------- */

function ThemeTab({ server }: { server: Server }) {
  const { busy, run } = useSaver();
  const [t, setT] = useState<ServerTheme>(server.theme ?? { colors: ["#7c5cff", "#22d3ee", "#34d399"], angle: 135, mode: "dark" });
  return (
    <>
      <p className="st-desc">Members who turn on this server's theme see these colors while they're in the server. It never replaces their own theme anywhere else.</p>
      <div className="theme-preview" style={{ background: gradientCss(t.colors, t.angle) }}>
        <span>{server.name}</span>
      </div>
      <GradientEditor colors={t.colors} angle={t.angle} max={4} onColors={(colors) => setT({ ...t, colors: colors.slice(0, 4) })} onAngle={(angle) => setT({ ...t, angle: Math.round(angle) % 361 })} />
      <div className="st-h" style={{ marginTop: 12 }}>
        Backdrop
      </div>
      <div className="seg">
        {(["dark", "light", "pure"] as const).map((m) => (
          <button key={m} className={t.mode === m ? "on" : ""} onClick={() => setT({ ...t, mode: m })}>
            {m === "dark" ? "Dark" : m === "light" ? "Light" : "Pure gradient"}
          </button>
        ))}
      </div>
      <div className="actions left">
        {server.theme && (
          <button className="btn secondary" disabled={busy} onClick={() => void run(() => setServerTheme(server.id, null), "Theme removed")}>
            Remove theme
          </button>
        )}
        <button className="btn primary" disabled={busy} onClick={() => void run(() => setServerTheme(server.id, t), "Server theme saved")}>
          Save theme
        </button>
      </div>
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
