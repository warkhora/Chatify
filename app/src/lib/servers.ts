import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
  type DocumentData,
} from "firebase/firestore";
import { db } from "./firebase";
import { resilientSnapshot } from "./live";
import { DEFAULT_BANNER } from "./store";
import {
  ALL_PERMISSIONS,
  EXPLORER_RANK,
  MEMBER_RANK,
  OWNER_RANK,
  type BannerSpec,
  type Channel,
  type ChannelHistory,
  type ChannelType,
  type Invite,
  type NameTag,
  type Permission,
  type Role,
  type Server,
  type ServerMember,
  type ServerOnboarding,
  type ServerPrefs,
  type ServerRole,
  type ServerTheme,
} from "./types";

export const DEFAULT_RATE_LIMIT = 96;
export const MIN_RATE_LIMIT = 10;
export const MAX_RATE_LIMIT = 256;

export function toServer(id: string, d: DocumentData | undefined): Server {
  const data = d ?? {};
  return {
    id,
    name: data.name ?? "Server",
    description: data.description ?? "",
    icon: data.icon ?? null,
    banner: data.banner ?? DEFAULT_BANNER,
    ownerId: data.ownerId ?? "",
    rateLimit: data.rateLimit ?? DEFAULT_RATE_LIMIT,
    nameTag: data.nameTag ?? null,
    theme: data.theme ?? null,
    suspended: !!data.suspended,
    createdAt: data.createdAt ?? null,
  };
}

export function slugifyChannel(name: string) {
  return name
    .toLowerCase()
    .trim()
    .replace(/^#/, "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9-\s_]/g, "")
    .replace(/[\s_]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 32);
}

/* ---------------- Ranks & permissions ---------------- */

const LEGACY_RANK: Record<string, number> = { owner: OWNER_RANK, admin: 80, moderator: 50, member: MEMBER_RANK };
const LEGACY_PERMS: Record<string, Permission[]> = {
  owner: ALL_PERMISSIONS,
  admin: ALL_PERMISSIONS,
  moderator: ["manageInvites", "deleteMessages", "deleteImages"],
  member: [],
};

export function toMember(uid: string, d: DocumentData | undefined): ServerMember {
  const data = d ?? {};
  const role = (data.role ?? "member") as ServerRole;
  return {
    uid,
    role,
    roleId: data.roleId ?? (role === "owner" ? "owner" : role === "member" ? "member" : `legacy-${role}`),
    rank: typeof data.rank === "number" ? data.rank : (LEGACY_RANK[role] ?? MEMBER_RANK),
    perms: Array.isArray(data.perms) ? data.perms : (LEGACY_PERMS[role] ?? []),
    tags: Array.isArray(data.tags) ? data.tags : [],
    joinedAt: data.joinedAt ?? null,
  };
}

/** Same check as the rules: rank 100 holds every permission. */
export function memberCan(m: ServerMember | null | undefined, p: Permission) {
  return !!m && (m.rank >= OWNER_RANK || m.perms.includes(p));
}
export const isStaff = (m: ServerMember | null | undefined) => !!m && (m.rank >= OWNER_RANK || m.perms.length > 0);
/** Can `actor` act on `target` (kick, ban, assign roles)? Only strictly lower ranks. */
export const outranks = (actor: ServerMember | null | undefined, target: ServerMember | null | undefined) => !!actor && (!target || actor.rank > target.rank);

/** Display role for a member: their role doc, or a built-in stand-in. */
export function roleFor(m: ServerMember, roles: Map<string, Role>): Role {
  const r = roles.get(m.roleId);
  if (r) return r;
  if (m.roleId === "owner" || m.rank >= OWNER_RANK) return { id: "owner", name: "Owner", color: "#f5b942", rank: OWNER_RANK, perms: ALL_PERMISSIONS, icon: "👑" };
  if (m.role === "admin") return { id: m.roleId, name: "Admin", color: "#ff6b81", rank: m.rank, perms: m.perms, icon: null };
  if (m.role === "moderator") return { id: m.roleId, name: "Moderator", color: "#22d3ee", rank: m.rank, perms: m.perms, icon: null };
  return { id: "member", name: "Member", color: "#9aa0b4", rank: MEMBER_RANK, perms: m.perms, icon: null };
}

/* ---------------- Membership index ---------------- */

/** The ids of servers a user belongs to (public, used for mutual servers too). */
export function watchServerIds(uid: string, cb: (ids: string[]) => void) {
  return resilientSnapshot(query(collection(db, "users", uid, "servers"), orderBy("joinedAt")), (snap) => cb(snap.docs.map((d) => d.id)), (_, retry) => !retry && cb([]));
}

export async function getServerIds(uid: string) {
  const snap = await getDocs(collection(db, "users", uid, "servers"));
  return snap.docs.map((d) => d.id);
}

/* ---------------- Create / delete ---------------- */

export interface NewServer {
  name: string;
  description: string;
  icon: string | null;
  banner?: BannerSpec;
}

const BUILTIN_ROLES: Record<"member" | "explorer", Omit<Role, "id">> = {
  member: { name: "Member", color: "#9aa0b4", rank: MEMBER_RANK, perms: [], icon: null },
  explorer: { name: "Explorer", color: "#6b7280", rank: EXPLORER_RANK, perms: [], icon: "🧭" },
};

const channelDoc = (name: string, description: string, position: number, type: ChannelType = "text", extra: Partial<Pick<Channel, "postRoles" | "readPublic" | "history">> = {}) => ({
  name,
  description,
  position,
  type,
  postRoles: extra.postRoles ?? [],
  readPublic: extra.readPublic ?? true,
  history: extra.history ?? "full",
  createdAt: serverTimestamp(),
  lastMessageAt: serverTimestamp(),
});

export async function createServer(uid: string, s: NewServer) {
  const ref = doc(collection(db, "servers"));
  const sid = ref.id;
  const batch = writeBatch(db);
  batch.set(ref, {
    name: s.name.trim().slice(0, 50),
    description: s.description.trim().slice(0, 300),
    icon: s.icon,
    banner: s.banner ?? DEFAULT_BANNER,
    ownerId: uid,
    rateLimit: DEFAULT_RATE_LIMIT,
    nameTag: null,
    theme: null,
    suspended: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, "servers", sid, "members", uid), { role: "owner", roleId: "owner", rank: OWNER_RANK, perms: ALL_PERMISSIONS, tags: [], joinedAt: serverTimestamp(), inviteCode: null });
  batch.set(doc(db, "users", uid, "servers", sid), { joinedAt: serverTimestamp() });
  for (const [rid, r] of Object.entries(BUILTIN_ROLES)) batch.set(doc(db, "servers", sid, "roles", rid), { ...r, createdAt: serverTimestamp() });
  batch.set(doc(db, "servers", sid, "channels", "announcements"), channelDoc("announcements", "News and updates from the team.", 0, "announcement", { postRoles: ["owner"] }));
  batch.set(doc(db, "servers", sid, "channels", "general"), channelDoc("general", "Say hello and talk about anything.", 1));
  batch.set(doc(db, "servers", sid, "channels", "feedback"), channelDoc("feedback", "Ideas, bugs and requests. Click a post to discuss it.", 2, "feedback"));
  await batch.commit();
  return sid;
}

export function updateServer(sid: string, patch: Partial<Pick<Server, "name" | "description" | "icon" | "banner" | "rateLimit" | "nameTag" | "theme">>) {
  if (patch.rateLimit !== undefined) {
    patch.rateLimit = Math.round(Math.min(MAX_RATE_LIMIT, Math.max(MIN_RATE_LIMIT, patch.rateLimit)));
  }
  return updateDoc(doc(db, "servers", sid), { ...patch, updatedAt: serverTimestamp() });
}

export function setServerNameTag(sid: string, tag: NameTag | null) {
  return updateServer(sid, { nameTag: tag });
}
export function setServerTheme(sid: string, theme: ServerTheme | null) {
  return updateServer(sid, { theme });
}

/** Owner-only: removes the server and everything inside it. */
export async function deleteServer(sid: string, ownerUid: string, onProgress?: (msg: string) => void) {
  const commitAll = async (refs: { ref: import("firebase/firestore").DocumentReference }[]) => {
    for (let i = 0; i < refs.length; i += 400) {
      const b = writeBatch(db);
      refs.slice(i, i + 400).forEach((r) => b.delete(r.ref));
      await b.commit();
    }
  };
  const channels = await getDocs(collection(db, "servers", sid, "channels"));
  for (const ch of channels.docs) {
    onProgress?.(`Clearing #${ch.id}…`);
    for (;;) {
      const msgs = await getDocs(query(collection(ch.ref, "messages"), limit(300)));
      if (msgs.empty) break;
      for (const m of msgs.docs) {
        await commitAll((await getDocs(collection(m.ref, "files"))).docs);
        await commitAll((await getDocs(collection(m.ref, "replies"))).docs);
      }
      await commitAll(msgs.docs);
    }
    // Typing docs belong to their authors and expire on their own.
  }
  await commitAll(channels.docs);
  onProgress?.("Removing invites…");
  const invites = await getDocs(collection(db, "servers", sid, "invites"));
  for (const inv of invites.docs) await deleteDoc(doc(db, "invites", inv.id)).catch(() => {});
  await commitAll(invites.docs);
  await commitAll((await getDocs(collection(db, "servers", sid, "bans"))).docs);
  await commitAll((await getDocs(collection(db, "servers", sid, "rate"))).docs).catch(() => {});
  await commitAll((await getDocs(collection(db, "servers", sid, "roles"))).docs).catch(() => {});
  await commitAll((await getDocs(collection(db, "servers", sid, "config"))).docs).catch(() => {});
  await deleteDoc(doc(db, "servers", sid, "media", "banner")).catch(() => {});
  onProgress?.("Removing members…");
  const members = await getDocs(collection(db, "servers", sid, "members"));
  const others = members.docs.filter((m) => m.id !== ownerUid);
  await commitAll(others);
  const final = writeBatch(db);
  final.delete(doc(db, "servers", sid, "members", ownerUid));
  final.delete(doc(db, "users", ownerUid, "servers", sid));
  final.delete(doc(db, "servers", sid));
  await final.commit();
}

/* ---------------- Channels ---------------- */

export function toChannel(sid: string, id: string, data: DocumentData): Channel {
  return {
    id,
    serverId: sid,
    name: typeof data.name === "string" && data.name ? data.name : id,
    description: data.description ?? "",
    position: data.position ?? 0,
    type: (["text", "announcement", "feedback"].includes(data.type) ? data.type : "text") as ChannelType,
    postRoles: Array.isArray(data.postRoles) ? data.postRoles : [],
    readPublic: data.readPublic ?? true,
    history: data.history === "since-open" ? "since-open" : "full",
    lastMessageAt: data.lastMessageAt ?? null,
  };
}

export function watchChannels(sid: string, cb: (channels: Channel[]) => void, onError?: () => void) {
  return resilientSnapshot(
    collection(db, "servers", sid, "channels"),
    (snap) => {
      const list = snap.docs.map((d) => toChannel(sid, d.id, d.data({ serverTimestamps: "estimate" })));
      list.sort((a, b) => a.position - b.position || a.name.localeCompare(b.name));
      cb(list);
    },
    (_, retry) => !retry && onError?.(),
  );
}

/** Same check as the rules' canPostIn(). */
export function canPostIn(m: ServerMember | null | undefined, ch: Channel | undefined) {
  if (!m || !ch) return false;
  if (m.rank >= OWNER_RANK || m.perms.includes("manageChannels")) return true;
  if (!ch.postRoles.length) return m.rank >= MEMBER_RANK;
  return ch.postRoles.some((r) => r === m.roleId || m.tags.includes(r));
}
export const canViewChannel = (m: ServerMember | null | undefined, ch: Channel | undefined) => !!m && !!ch && (ch.readPublic || canPostIn(m, ch));

export interface ChannelOptions {
  type: ChannelType;
  postRoles: string[];
  readPublic: boolean;
  history: ChannelHistory;
}

export async function createChannel(sid: string, rawName: string, description: string, position: number, opts: Partial<ChannelOptions> = {}) {
  const id = slugifyChannel(rawName);
  if (!id) throw new Error("Use letters, numbers, or dashes for the channel name.");
  const ref = doc(db, "servers", sid, "channels", id);
  const existing = await getDoc(ref).catch(() => null);
  if (existing?.exists()) throw new Error(`#${id} already exists.`);
  await setDoc(ref, channelDoc(id, description.trim().slice(0, 200), position, opts.type ?? "text", opts));
  return id;
}

export function updateChannel(sid: string, cid: string, patch: Partial<Pick<Channel, "description" | "position" | "type" | "postRoles" | "readPublic" | "history">>) {
  return updateDoc(doc(db, "servers", sid, "channels", cid), patch);
}

export async function deleteChannel(sid: string, cid: string) {
  const ref = doc(db, "servers", sid, "channels", cid);
  for (;;) {
    const msgs = await getDocs(query(collection(ref, "messages"), limit(300)));
    if (msgs.empty) break;
    const b = writeBatch(db);
    msgs.docs.forEach((m) => b.delete(m.ref));
    await b.commit();
  }
  await deleteDoc(ref);
}

/* ---------------- Members ---------------- */

export function watchMembers(sid: string, cb: (members: ServerMember[]) => void, onError?: () => void) {
  return resilientSnapshot(
    collection(db, "servers", sid, "members"),
    (snap) => cb(snap.docs.map((d) => toMember(d.id, d.data()))),
    (_, retry) => !retry && onError?.(),
  );
}

/** My own member doc; null once it's gone (left, kicked, or the server was deleted). */
export function watchMyMember(sid: string, uid: string, cb: (m: ServerMember | null) => void) {
  return resilientSnapshot(doc(db, "servers", sid, "members", uid), (s) => cb(s.exists() ? toMember(uid, s.data()) : null), (_, retry) => !retry && cb(null));
}

export async function kickMember(sid: string, uid: string) {
  const b = writeBatch(db);
  b.delete(doc(db, "servers", sid, "members", uid));
  b.delete(doc(db, "users", uid, "servers", sid));
  await b.commit();
}

export async function banMember(sid: string, uid: string, by: string) {
  const b = writeBatch(db);
  b.set(doc(db, "servers", sid, "bans", uid), { by, at: serverTimestamp() });
  b.delete(doc(db, "servers", sid, "members", uid));
  b.delete(doc(db, "users", uid, "servers", sid));
  await b.commit();
}

export const unbanMember = (sid: string, uid: string) => deleteDoc(doc(db, "servers", sid, "bans", uid));

export function watchBans(sid: string, cb: (uids: string[]) => void) {
  return resilientSnapshot(collection(db, "servers", sid, "bans"), (s) => cb(s.docs.map((d) => d.id)), () => cb([]), { retries: 1 });
}

export async function leaveServer(sid: string, uid: string) {
  const b = writeBatch(db);
  b.delete(doc(db, "servers", sid, "members", uid));
  b.delete(doc(db, "users", uid, "servers", sid));
  await b.commit();
}

/** Pick roles offered by the server's onboarding (max 3). */
export const setMyTags = (sid: string, uid: string, tags: string[]) => updateDoc(doc(db, "servers", sid, "members", uid), { tags: tags.slice(0, 3) });

/* ---------------- Roles ---------------- */

const toRole = (id: string, d: DocumentData): Role => ({
  id,
  name: d.name ?? id,
  color: d.color ?? "#9aa0b4",
  rank: typeof d.rank === "number" ? d.rank : MEMBER_RANK,
  perms: Array.isArray(d.perms) ? d.perms : [],
  icon: d.icon ?? null,
});

export function watchRoles(sid: string, cb: (roles: Role[]) => void) {
  return resilientSnapshot(
    collection(db, "servers", sid, "roles"),
    (snap) => cb(snap.docs.map((d) => toRole(d.id, d.data())).sort((a, b) => b.rank - a.rank || a.name.localeCompare(b.name))),
    (_, retry) => !retry && cb([]),
  );
}

/** v2 servers have no role documents yet; the owner creates the built-ins on first visit. */
export async function ensureBuiltinRoles(sid: string, existing: Role[]) {
  const b = writeBatch(db);
  let n = 0;
  for (const [rid, r] of Object.entries(BUILTIN_ROLES)) {
    if (existing.some((x) => x.id === rid)) continue;
    b.set(doc(db, "servers", sid, "roles", rid), { ...r, createdAt: serverTimestamp() });
    n++;
  }
  if (n) await b.commit();
}

const roleId = (name: string) => `${slugifyChannel(name).slice(0, 24) || "role"}-${Math.random().toString(36).slice(2, 7)}`;

export async function createRole(sid: string, r: Omit<Role, "id">) {
  const id = roleId(r.name);
  await setDoc(doc(db, "servers", sid, "roles", id), { name: r.name.trim().slice(0, 32), color: r.color, rank: r.rank, perms: r.perms, icon: r.icon, createdAt: serverTimestamp() });
  return id;
}

/** Saves a role and re-syncs the rank and permissions copied onto everyone who holds it. */
export async function updateRole(sid: string, r: Role, holders: ServerMember[]) {
  await updateDoc(doc(db, "servers", sid, "roles", r.id), { name: r.name.trim().slice(0, 32), color: r.color, rank: r.rank, perms: r.perms, icon: r.icon });
  for (let i = 0; i < holders.length; i += 400) {
    const b = writeBatch(db);
    holders.slice(i, i + 400).forEach((m) => b.update(doc(db, "servers", sid, "members", m.uid), { rank: r.rank, perms: r.perms }));
    await b.commit();
  }
}

/** Deletes a role; anyone who held it drops back to Member. */
export async function deleteRole(sid: string, rid: string, holders: ServerMember[], memberRole: Role | undefined) {
  for (const m of holders) await assignRole(sid, m.uid, memberRole ?? { id: "member", ...BUILTIN_ROLES.member });
  await deleteDoc(doc(db, "servers", sid, "roles", rid));
}

export const assignRole = (sid: string, uid: string, role: Role) =>
  updateDoc(doc(db, "servers", sid, "members", uid), { role: "member", roleId: role.id, rank: role.rank, perms: role.perms });

/* ---------------- Onboarding config ---------------- */

export const DEFAULT_ONBOARDING: ServerOnboarding = {
  enabled: false,
  rolesEnabled: true,
  rolesTitle: "What are you into?",
  roleOptions: [],
  maxRoles: 3,
  notificationsEnabled: true,
  customizationsEnabled: true,
};

export function watchOnboarding(sid: string, cb: (o: ServerOnboarding | null) => void) {
  return resilientSnapshot(
    doc(db, "servers", sid, "config", "onboarding"),
    (s) => cb(s.exists() ? { ...DEFAULT_ONBOARDING, ...(s.data() as Partial<ServerOnboarding>) } : null),
    (_, retry) => !retry && cb(null),
  );
}

export const saveOnboarding = (sid: string, o: ServerOnboarding) =>
  setDoc(doc(db, "servers", sid, "config", "onboarding"), {
    enabled: o.enabled,
    rolesEnabled: o.rolesEnabled,
    rolesTitle: o.rolesTitle.slice(0, 120),
    roleOptions: o.roleOptions.slice(0, 10),
    maxRoles: Math.min(3, Math.max(1, o.maxRoles)),
    notificationsEnabled: o.notificationsEnabled,
    customizationsEnabled: o.customizationsEnabled,
    updatedAt: serverTimestamp(),
  });

/* ---------------- My per-server preferences ---------------- */

export const DEFAULT_SERVER_PREFS: ServerPrefs = { notify: "all", useTag: true, useEmojis: true, useTheme: true, onboarded: false };

export function watchServerPrefs(uid: string, cb: (all: Map<string, ServerPrefs>) => void) {
  return resilientSnapshot(collection(db, "users", uid, "serverPrefs"), (snap) => {
    const m = new Map<string, ServerPrefs>();
    snap.forEach((d) => m.set(d.id, { ...DEFAULT_SERVER_PREFS, ...(d.data() as Partial<ServerPrefs>) }));
    cb(m);
  });
}

export const saveServerPrefs = (uid: string, sid: string, p: ServerPrefs) =>
  setDoc(doc(db, "users", uid, "serverPrefs", sid), { notify: p.notify, useTag: p.useTag, useEmojis: p.useEmojis, useTheme: p.useTheme, onboarded: p.onboarded, updatedAt: serverTimestamp() });

/* ---------------- Invites ---------------- */

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
function randomCode(len = 8) {
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  return Array.from(bytes, (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join("");
}

export const INVITE_BASE = "https://chatify-desktop.vercel.app/invite/";

export function parseInviteCode(input: string) {
  const t = input.trim();
  const m = /(?:invite\/|chatify:\/\/invite\/)?([A-Za-z0-9]{6,12})\/?$/.exec(t);
  return m ? m[1] : null;
}

export async function createInvite(sid: string, uid: string, expiresInHours: number | null) {
  const code = randomCode();
  const expiresAt = expiresInHours ? Timestamp.fromMillis(Date.now() + expiresInHours * 3_600_000) : null;
  const b = writeBatch(db);
  b.set(doc(db, "invites", code), { serverId: sid, createdBy: uid, createdAt: serverTimestamp(), expiresAt });
  b.set(doc(db, "servers", sid, "invites", code), { code, createdBy: uid, createdAt: serverTimestamp(), expiresAt });
  await b.commit();
  return code;
}

export function watchInvites(sid: string, cb: (invites: Invite[]) => void) {
  return resilientSnapshot(
    collection(db, "servers", sid, "invites"),
    (s) => cb(s.docs.map((d) => ({ code: d.id, serverId: sid, createdBy: d.data().createdBy, createdAt: d.data().createdAt ?? null, expiresAt: d.data().expiresAt ?? null }))),
    () => cb([]),
    { retries: 1 },
  );
}

export async function revokeInvite(sid: string, code: string) {
  const b = writeBatch(db);
  b.delete(doc(db, "invites", code));
  b.delete(doc(db, "servers", sid, "invites", code));
  await b.commit();
}

export interface InvitePreview {
  code: string;
  server: Server;
  expired: boolean;
  alreadyMember: boolean;
}

export async function resolveInvite(code: string, uid: string): Promise<InvitePreview> {
  const inv = await getDoc(doc(db, "invites", code)).catch(() => null);
  if (!inv?.exists()) throw new Error("This invite is invalid or has been revoked.");
  const sid = inv.data().serverId as string;
  const expiresAt = inv.data().expiresAt as Timestamp | null;
  const server = await getDoc(doc(db, "servers", sid));
  if (!server.exists()) throw new Error("This server no longer exists.");
  const member = await getDoc(doc(db, "servers", sid, "members", uid)).catch(() => null);
  return { code, server: toServer(sid, server.data()), expired: !!expiresAt && expiresAt.toMillis() < Date.now(), alreadyMember: !!member?.exists() };
}

export async function joinWithInvite(code: string, sid: string, uid: string) {
  // Non-members can't read the Member role, so join with no extra perms;
  // syncMyRank() copies the role's perms once the membership exists.
  // (Rules accept [] only when the server has no member role doc yet.)
  const attempt = async (perms: Permission[]) => {
    const batch = writeBatch(db);
    batch.set(doc(db, "servers", sid, "members", uid), { role: "member", roleId: "member", rank: MEMBER_RANK, perms, tags: [], joinedAt: serverTimestamp(), inviteCode: code });
    batch.set(doc(db, "users", uid, "servers", sid), { joinedAt: serverTimestamp() });
    await batch.commit();
  };
  try {
    await attempt([]);
  } catch (e) {
    if ((e as { code?: string }).code !== "permission-denied") throw e;
    throw new Error("You can't join this server. The invite may have expired, or you may be banned.");
  }
}

/** After joining, copy the Member role's permissions if the server customized them. */
export async function syncMyRank(sid: string, me: ServerMember, roles: Role[]) {
  const r = roles.find((x) => x.id === me.roleId);
  if (!r || me.roleId === "owner") return;
  if (r.rank === me.rank && JSON.stringify(r.perms) === JSON.stringify(me.perms)) return;
  await updateDoc(doc(db, "servers", sid, "members", me.uid), { rank: r.rank, perms: r.perms });
}

/* ---------------- Server banner media ---------------- */

export function setServerBannerImage(sid: string, data: string) {
  return setDoc(doc(db, "servers", sid, "media", "banner"), { data, updatedAt: serverTimestamp() });
}

const bannerCache = new Map<string, Promise<string | null>>();
export function loadServerBanner(sid: string, version: number) {
  const key = `${sid}/${version}`;
  if (!bannerCache.has(key)) {
    bannerCache.set(
      key,
      getDoc(doc(db, "servers", sid, "media", "banner"))
        .then((s) => (s.exists() ? (s.data().data as string) : null))
        .catch(() => null),
    );
  }
  return bannerCache.get(key)!;
}

/** Drops a server from my list when I'm no longer a member (kicked, or it was deleted). */
export const forgetServer = (sid: string, uid: string) => deleteDoc(doc(db, "users", uid, "servers", sid));
