import {
  arrayRemove,
  arrayUnion,
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
  type QueryDocumentSnapshot,
} from "firebase/firestore";
import { db } from "./firebase";
import type { Attachment, Channel, ConvRef, DirectMessage, Message, ReplyRef, TypingEntry, UserProfile, Presence } from "./types";
import { convKey } from "./types";

export const MAX_MESSAGE_LENGTH = 4000;
export const DEFAULT_CHANNELS: Array<Pick<Channel, "id" | "description">> = [
  { id: "general", description: "Say hello and talk about anything." },
  { id: "showcase", description: "Share what you're building, designing, or proud of." },
];

const convDoc = (c: ConvRef) => doc(db, c.kind === "channel" ? "channels" : "dms", c.id);
export const messagesCol = (c: ConvRef) => collection(convDoc(c), "messages");

export const dmIdFor = (a: string, b: string) => [a, b].sort().join("_");
export const otherMember = (dmId: string, me: string) => dmId.split("_").find((u) => u !== me) ?? me;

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

/* ---------------- Profiles ---------------- */

export async function ensureProfile(uid: string, displayName: string, photoURL: string | null) {
  const ref = doc(db, "users", uid);
  const snap = await getDoc(ref);
  if (snap.exists()) return;
  await setDoc(ref, {
    displayName: displayName.trim().slice(0, 40) || "New user",
    photoURL: photoURL && photoURL.length <= 2048 ? photoURL : null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
}

export function updateDisplayName(uid: string, displayName: string) {
  return updateDoc(doc(db, "users", uid), { displayName: displayName.trim().slice(0, 40), updatedAt: serverTimestamp() });
}

export function watchUsers(cb: (users: Map<string, UserProfile>) => void) {
  return onSnapshot(collection(db, "users"), (snap) => {
    const map = new Map<string, UserProfile>();
    snap.forEach((d) => map.set(d.id, { uid: d.id, ...(d.data() as Omit<UserProfile, "uid">) }));
    cb(map);
  });
}

/* ---------------- Presence ---------------- */

export function setPresence(uid: string, state: Presence["state"]) {
  return setDoc(doc(db, "presence", uid), { state, lastActive: serverTimestamp() });
}

export function watchPresence(cb: (p: Map<string, Presence>) => void) {
  return onSnapshot(collection(db, "presence"), (snap) => {
    const map = new Map<string, Presence>();
    snap.forEach((d) => map.set(d.id, d.data({ serverTimestamps: "estimate" }) as Presence));
    cb(map);
  });
}

/** Presence is heartbeat-based: anything older than 2.5 minutes is offline. */
export function effectivePresence(p: Presence | undefined): Presence["state"] {
  if (!p || p.state === "offline" || !p.lastActive) return "offline";
  return Date.now() - p.lastActive.toMillis() > 150_000 ? "offline" : p.state;
}

/* ---------------- Channels & DMs ---------------- */

export async function ensureDefaultChannels(uid: string) {
  for (const c of DEFAULT_CHANNELS) {
    const ref = doc(db, "channels", c.id);
    try {
      await runTransaction(db, async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists()) {
          tx.set(ref, { name: c.id, description: c.description, createdBy: uid, createdAt: serverTimestamp(), lastMessageAt: serverTimestamp() });
        }
      });
    } catch {
      // Another client created it first; safe to ignore.
    }
  }
}

export async function createChannel(uid: string, rawName: string, description: string) {
  const id = slugifyChannel(rawName);
  if (!id) throw new Error("Use letters, numbers, or dashes for the channel name.");
  const ref = doc(db, "channels", id);
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (snap.exists()) throw new Error(`#${id} already exists.`);
    tx.set(ref, {
      name: id,
      description: description.trim().slice(0, 200),
      createdBy: uid,
      createdAt: serverTimestamp(),
      lastMessageAt: serverTimestamp(),
    });
  });
  return id;
}

export function watchChannels(cb: (channels: Channel[]) => void) {
  return onSnapshot(query(collection(db, "channels"), orderBy("name")), (snap) => {
    cb(snap.docs.map((d) => ({ id: d.id, ...(d.data({ serverTimestamps: "estimate" }) as Omit<Channel, "id">) })));
  });
}

export async function openDm(me: string, other: string) {
  const id = dmIdFor(me, other);
  const ref = doc(db, "dms", id);
  const snap = await getDoc(ref);
  if (!snap.exists()) {
    await setDoc(ref, { members: id.split("_"), createdAt: serverTimestamp(), lastMessageAt: serverTimestamp() });
  }
  return id;
}

export function watchDms(uid: string, cb: (dms: DirectMessage[]) => void) {
  return onSnapshot(query(collection(db, "dms"), where("members", "array-contains", uid)), (snap) => {
    const list = snap.docs.map((d) => ({ id: d.id, ...(d.data({ serverTimestamps: "estimate" }) as Omit<DirectMessage, "id">) }));
    list.sort((a, b) => (b.lastMessageAt?.toMillis() ?? 0) - (a.lastMessageAt?.toMillis() ?? 0));
    cb(list);
  });
}

/* ---------------- Messages ---------------- */

function toMessage(d: QueryDocumentSnapshot<DocumentData>): Message {
  const data = d.data({ serverTimestamps: "estimate" });
  return {
    id: d.id,
    authorId: data.authorId,
    text: data.text ?? "",
    createdAt: data.createdAt ?? null,
    editedAt: data.editedAt ?? null,
    replyTo: data.replyTo ?? null,
    reactions: data.reactions ?? {},
    attachments: data.attachments ?? [],
    pending: d.metadata.hasPendingWrites,
  };
}

export function watchMessages(c: ConvRef, max: number, cb: (messages: Message[], hasMore: boolean) => void, onError?: (e: Error) => void) {
  const q = query(messagesCol(c), orderBy("createdAt", "desc"), limit(max + 1));
  return onSnapshot(
    q,
    { includeMetadataChanges: true },
    (snap) => {
      const docs = snap.docs.map(toMessage);
      const hasMore = docs.length > max;
      cb(docs.slice(0, max).reverse(), hasMore);
    },
    (e) => onError?.(e),
  );
}

export function newMessageId(c: ConvRef) {
  return doc(messagesCol(c)).id;
}

export async function sendMessage(c: ConvRef, uid: string, text: string, opts: { id?: string; replyTo?: ReplyRef | null; attachments?: Attachment[] } = {}) {
  const ref = opts.id ? doc(messagesCol(c), opts.id) : doc(messagesCol(c));
  const batch = writeBatch(db);
  batch.set(ref, {
    authorId: uid,
    text: text.slice(0, MAX_MESSAGE_LENGTH),
    createdAt: serverTimestamp(),
    editedAt: null,
    replyTo: opts.replyTo ?? null,
    reactions: {},
    attachments: opts.attachments ?? [],
  });
  batch.update(convDoc(c), { lastMessageAt: serverTimestamp() });
  await batch.commit();
  return ref.id;
}

export function editMessage(c: ConvRef, id: string, text: string) {
  return updateDoc(doc(messagesCol(c), id), { text: text.slice(0, MAX_MESSAGE_LENGTH), editedAt: serverTimestamp() });
}

export async function deleteMessage(c: ConvRef, message: Message) {
  const batch = writeBatch(db);
  for (const a of message.attachments ?? []) {
    if (a.inline) batch.delete(doc(messagesCol(c), message.id, "files", a.id));
  }
  batch.delete(doc(messagesCol(c), message.id));
  await batch.commit();
}

export function toggleReaction(c: ConvRef, message: Message, uid: string, emoji: string) {
  const mine = message.reactions?.[uid] ?? [];
  const ref = doc(messagesCol(c), message.id);
  if (mine.includes(emoji)) {
    return mine.length === 1
      ? updateDoc(ref, { [`reactions.${uid}`]: deleteField() })
      : updateDoc(ref, { [`reactions.${uid}`]: arrayRemove(emoji) });
  }
  if (mine.length >= 20) return Promise.resolve();
  return updateDoc(ref, { [`reactions.${uid}`]: arrayUnion(emoji) });
}

/* ---------------- Inline attachments (Storage fallback) ---------------- */

export function saveInlineFile(c: ConvRef, messageId: string, uid: string, a: Attachment, data: string) {
  return setDoc(doc(messagesCol(c), messageId, "files", a.id), { authorId: uid, name: a.name, type: a.type, size: a.size, data });
}

const inlineCache = new Map<string, Promise<string | null>>();
export function loadInlineFile(c: ConvRef, messageId: string, fileId: string) {
  const key = `${convKey(c)}/${messageId}/${fileId}`;
  if (!inlineCache.has(key)) {
    inlineCache.set(
      key,
      getDoc(doc(messagesCol(c), messageId, "files", fileId))
        .then((s) => (s.exists() ? (s.data().data as string) : null))
        .catch(() => null)
        .then((v) => {
          if (v === null) inlineCache.delete(key); // allow a retry later
          return v;
        }),
    );
  }
  return inlineCache.get(key)!;
}

/* ---------------- Typing indicators ---------------- */

const typingCol = (c: ConvRef) => collection(convDoc(c), "typing");

export function setTyping(c: ConvRef, uid: string, name: string) {
  return setDoc(doc(typingCol(c), uid), { name: name.slice(0, 40), at: serverTimestamp() });
}

export function clearTyping(c: ConvRef, uid: string) {
  return deleteDoc(doc(typingCol(c), uid)).catch(() => {});
}

export function watchTyping(c: ConvRef, cb: (entries: TypingEntry[]) => void) {
  return onSnapshot(typingCol(c), (snap) => {
    cb(snap.docs.map((d) => ({ uid: d.id, ...(d.data({ serverTimestamps: "estimate" }) as Omit<TypingEntry, "uid">) })));
  });
}

/* ---------------- Read state & unread counts ---------------- */

export function markRead(uid: string, c: ConvRef) {
  return setDoc(doc(db, "users", uid, "reads", convKey(c)), { at: serverTimestamp() });
}

export function watchReads(uid: string, cb: (reads: Map<string, Timestamp>) => void) {
  return onSnapshot(collection(db, "users", uid, "reads"), (snap) => {
    const map = new Map<string, Timestamp>();
    snap.forEach((d) => {
      const at = d.data({ serverTimestamps: "estimate" }).at as Timestamp | null;
      if (at) map.set(d.id, at);
    });
    cb(map);
  });
}

export const UNREAD_CAP = 50;

export function watchUnread(c: ConvRef, since: Timestamp, cb: (newMessages: Message[]) => void) {
  const q = query(messagesCol(c), where("createdAt", ">", since), orderBy("createdAt", "asc"), limit(UNREAD_CAP));
  return onSnapshot(q, (snap) => cb(snap.docs.map(toMessage)));
}
