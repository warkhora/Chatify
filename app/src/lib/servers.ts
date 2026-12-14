import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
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
import { DEFAULT_BANNER } from "./store";
import type { BannerSpec, Channel, Invite, NameTag, Server, ServerMember, ServerRole } from "./types";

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
    suspended: !!data.suspended,
    createdAt: data.createdAt ?? null,
  };
}

export function slugifyChannel(name: string) {
  return name
    .toLowerCase()
    .trim()
    .replace(/^#/, "")
    .replace(/[^a-z0-9-\s]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 32);
}

export const canManage = (role: ServerRole | null | undefined) => role === "owner" || role === "admin";
export const canModerate = (role: ServerRole | null | undefined) => role === "owner" || role === "admin" || role === "moderator";

/* ---------------- Membership index ---------------- */

/** The ids of servers a user belongs to (public, used for mutual servers too). */
export function watchServerIds(uid: string, cb: (ids: string[]) => void) {
  return onSnapshot(query(collection(db, "users", uid, "servers"), orderBy("joinedAt")), (snap) => cb(snap.docs.map((d) => d.id)), () => cb([]));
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
    suspended: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, "servers", sid, "members", uid), { role: "owner", joinedAt: serverTimestamp(), inviteCode: null });
  batch.set(doc(db, "users", uid, "servers", sid), { joinedAt: serverTimestamp() });
  batch.set(doc(db, "servers", sid, "channels", "general"), {
    name: "general",
    description: "Say hello and talk about anything.",
    position: 0,
    createdAt: serverTimestamp(),
    lastMessageAt: serverTimestamp(),
  });
  batch.set(doc(db, "servers", sid, "channels", "showcase"), {
    name: "showcase",
    description: "Share what you're building, designing, or proud of.",
    position: 1,
    createdAt: serverTimestamp(),
    lastMessageAt: serverTimestamp(),
  });
  await batch.commit();
  return sid;
}

export function updateServer(sid: string, patch: Partial<Pick<Server, "name" | "description" | "icon" | "banner" | "rateLimit" | "nameTag">>) {
  if (patch.rateLimit !== undefined) {
    patch.rateLimit = Math.round(Math.min(MAX_RATE_LIMIT, Math.max(MIN_RATE_LIMIT, patch.rateLimit)));
  }
  return updateDoc(doc(db, "servers", sid), { ...patch, updatedAt: serverTimestamp() });
}

export function setServerNameTag(sid: string, tag: NameTag | null) {
  return updateServer(sid, { nameTag: tag });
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
        const files = await getDocs(collection(m.ref, "files"));
        await commitAll(files.docs);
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

export function watchChannels(sid: string, cb: (channels: Channel[]) => void, onError?: () => void) {
  return onSnapshot(
    collection(db, "servers", sid, "channels"),
    (snap) => {
      const list = snap.docs.map((d) => {
        const data = d.data({ serverTimestamps: "estimate" });
        return { id: d.id, serverId: sid, name: data.name ?? d.id, description: data.description ?? "", position: data.position ?? 0, lastMessageAt: data.lastMessageAt ?? null } as Channel;
      });
      list.sort((a, b) => a.position - b.position || a.name.localeCompare(b.name));
      cb(list);
    },
    () => onError?.(),
  );
}

export async function createChannel(sid: string, rawName: string, description: string, position: number) {
  const id = slugifyChannel(rawName);
  if (!id) throw new Error("Use letters, numbers, or dashes for the channel name.");
  const ref = doc(db, "servers", sid, "channels", id);
  if ((await getDoc(ref)).exists()) throw new Error(`#${id} already exists.`);
  await setDoc(ref, { name: id, description: description.trim().slice(0, 200), position, createdAt: serverTimestamp(), lastMessageAt: serverTimestamp() });
  return id;
}

export function updateChannel(sid: string, cid: string, patch: { description?: string; position?: number }) {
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

/* ---------------- Members & roles ---------------- */

export function watchMembers(sid: string, cb: (members: ServerMember[]) => void, onError?: () => void) {
  return onSnapshot(
    collection(db, "servers", sid, "members"),
    (snap) => cb(snap.docs.map((d) => ({ uid: d.id, role: d.data().role as ServerRole, joinedAt: d.data().joinedAt ?? null }))),
    () => onError?.(),
  );
}

export function watchMyRole(sid: string, uid: string, cb: (role: ServerRole | null) => void) {
  return onSnapshot(doc(db, "servers", sid, "members", uid), (s) => cb(s.exists() ? (s.data().role as ServerRole) : null), () => cb(null));
}

export const setRole = (sid: string, uid: string, role: Exclude<ServerRole, "owner">) => updateDoc(doc(db, "servers", sid, "members", uid), { role });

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
  return onSnapshot(collection(db, "servers", sid, "bans"), (s) => cb(s.docs.map((d) => d.id)), () => cb([]));
}

export async function leaveServer(sid: string, uid: string) {
  const b = writeBatch(db);
  b.delete(doc(db, "servers", sid, "members", uid));
  b.delete(doc(db, "users", uid, "servers", sid));
  await b.commit();
}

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
  return onSnapshot(
    collection(db, "servers", sid, "invites"),
    (s) => cb(s.docs.map((d) => ({ code: d.id, serverId: sid, createdBy: d.data().createdBy, createdAt: d.data().createdAt ?? null, expiresAt: d.data().expiresAt ?? null }))),
    () => cb([]),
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
  const b = writeBatch(db);
  b.set(doc(db, "servers", sid, "members", uid), { role: "member", joinedAt: serverTimestamp(), inviteCode: code });
  b.set(doc(db, "users", uid, "servers", sid), { joinedAt: serverTimestamp() });
  try {
    await b.commit();
  } catch (e) {
    if ((e as { code?: string }).code === "permission-denied") throw new Error("You can't join this server. The invite may have expired, or you may be banned.");
    throw e;
  }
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
