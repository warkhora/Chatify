import {
  arrayRemove,
  arrayUnion,
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
  type DocumentReference,
  type QueryDocumentSnapshot,
} from "firebase/firestore";
import { db } from "./firebase";
import type { Attachment, ConvRef, DirectMessage, GroupChat, Message, RateState, ReplyRef, TypingEntry } from "./types";
import { convKey } from "./types";

export const MAX_MESSAGE_LENGTH = 4000;
export const MAX_GROUP_MEMBERS = 10;

/* ---------------- Paths ---------------- */

export function convDoc(c: ConvRef): DocumentReference {
  if (c.kind === "channel") return doc(db, "servers", c.serverId, "channels", c.id);
  return doc(db, c.kind === "dm" ? "dms" : "groupChats", c.id);
}
export const messagesCol = (c: ConvRef) => collection(convDoc(c), "messages");
const typingCol = (c: ConvRef) => collection(convDoc(c), "typing");

export const dmIdFor = (a: string, b: string) => [a, b].sort().join("_");
export const otherMember = (dmId: string, me: string) => dmId.split("_").find((u) => u !== me) ?? me;

/* ---------------- Presence ---------------- */

export function setPresence(uid: string, state: "online" | "away" | "offline") {
  return setDoc(doc(db, "presence", uid), { state, lastActive: serverTimestamp() });
}

/* ---------------- DMs ---------------- */

export async function openDm(me: string, other: string) {
  const id = dmIdFor(me, other);
  const ref = doc(db, "dms", id);
  const snap = await getDoc(ref).catch(() => null);
  if (!snap?.exists()) {
    try {
      await setDoc(ref, { members: id.split("_"), createdAt: serverTimestamp(), lastMessageAt: serverTimestamp() });
    } catch (e) {
      if ((e as { code?: string }).code === "permission-denied") throw new Error("This person isn't accepting direct messages.");
      throw e;
    }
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

/* ---------------- Group chats (2–10 members) ---------------- */

export function watchGroups(uid: string, cb: (groups: GroupChat[]) => void) {
  return onSnapshot(query(collection(db, "groupChats"), where("members", "array-contains", uid)), (snap) => {
    const list = snap.docs.map((d) => ({ id: d.id, ...(d.data({ serverTimestamps: "estimate" }) as Omit<GroupChat, "id">) }));
    list.sort((a, b) => (b.lastMessageAt?.toMillis() ?? 0) - (a.lastMessageAt?.toMillis() ?? 0));
    cb(list);
  });
}

export async function createGroup(me: string, members: string[], name: string, icon: string | null) {
  const all = [...new Set([me, ...members])];
  if (all.length < 2) throw new Error("Pick at least one other person.");
  if (all.length > MAX_GROUP_MEMBERS) throw new Error(`Group chats can have up to ${MAX_GROUP_MEMBERS} people.`);
  const ref = doc(collection(db, "groupChats"));
  await setDoc(ref, {
    name: name.trim().slice(0, 50),
    icon,
    members: all,
    ownerId: me,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    lastMessageAt: serverTimestamp(),
  });
  return ref.id;
}

export function updateGroup(g: GroupChat, patch: Partial<Pick<GroupChat, "name" | "icon" | "members" | "ownerId">>) {
  const members = patch.members ?? g.members;
  if (members.length > MAX_GROUP_MEMBERS) throw new Error(`Group chats can have up to ${MAX_GROUP_MEMBERS} people.`);
  return updateDoc(doc(db, "groupChats", g.id), { ...patch, updatedAt: serverTimestamp() });
}

export async function leaveGroup(g: GroupChat, me: string) {
  const rest = g.members.filter((m) => m !== me);
  if (rest.length < 2) {
    if (g.ownerId === me) return deleteDoc(doc(db, "groupChats", g.id));
    throw new Error("Groups need at least two people. Ask the owner to close it instead.");
  }
  const patch: Partial<GroupChat> = { members: rest };
  if (g.ownerId === me) patch.ownerId = rest[0];
  return updateDoc(doc(db, "groupChats", g.id), { ...patch, updatedAt: serverTimestamp() });
}

export const deleteGroup = (g: GroupChat) => deleteDoc(doc(db, "groupChats", g.id));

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
      cb(docs.slice(0, max).reverse(), docs.length > max);
    },
    (e) => onError?.(e),
  );
}

export const newMessageId = (c: ConvRef) => doc(messagesCol(c)).id;

/* ---------------- Anti-spam ---------------- */

export const RATE_WINDOW_MS = 60_000;
/** Client-side burst guard on top of the per-server limit: at most 5 messages per 4 seconds. */
const BURST_MAX = 5;
const BURST_WINDOW_MS = 4_000;
const burst: number[] = [];

export class RateLimitError extends Error {
  constructor(public retryAt: number, message: string) {
    super(message);
  }
}

/** Throws RateLimitError when sending now would exceed a limit. */
export function checkRate(rate: RateState | null, serverLimit: number | null) {
  const now = Date.now();
  while (burst.length && now - burst[0] > BURST_WINDOW_MS) burst.shift();
  if (burst.length >= BURST_MAX) {
    throw new RateLimitError(burst[0] + BURST_WINDOW_MS, "Slow down a little — you're sending messages very quickly.");
  }
  if (serverLimit && rate?.windowStart) {
    const start = rate.windowStart.toMillis();
    if (now - start < RATE_WINDOW_MS && rate.count >= serverLimit) {
      throw new RateLimitError(start + RATE_WINDOW_MS + 1000, `This server allows ${serverLimit} messages per minute.`);
    }
  }
}

export function watchRate(serverId: string, uid: string, cb: (r: RateState | null) => void) {
  return onSnapshot(doc(db, "servers", serverId, "rate", uid), (s) => {
    if (!s.exists()) return cb(null);
    const d = s.data({ serverTimestamps: "estimate" });
    cb({ windowStart: d.windowStart ?? null, count: d.count ?? 0 });
  }, () => cb(null));
}

/* ---------------- Sending & editing ---------------- */

export interface SendOptions {
  id?: string;
  replyTo?: ReplyRef | null;
  attachments?: Attachment[];
  /** Required for server channels: the current rate state and server limit. */
  rate?: { state: RateState | null; limit: number };
}

export async function sendMessage(c: ConvRef, uid: string, text: string, opts: SendOptions = {}) {
  const ref = opts.id ? doc(messagesCol(c), opts.id) : doc(messagesCol(c));
  checkRate(opts.rate?.state ?? null, opts.rate?.limit ?? null);

  const build = (freshWindow: boolean) => {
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
    if (c.kind === "channel") {
      const rateRef = doc(db, "servers", c.serverId, "rate", uid);
      const lastMessage = `${c.id}/${ref.id}`;
      if (freshWindow) batch.set(rateRef, { windowStart: serverTimestamp(), count: 1, last: serverTimestamp(), lastMessage });
      else batch.set(rateRef, { count: increment(1), last: serverTimestamp(), lastMessage }, { merge: true });
    }
    return batch;
  };

  let fresh = false;
  if (c.kind === "channel") {
    const st = opts.rate?.state;
    // Start a new window when there's none, or the last one ended (with margin for clock skew).
    fresh = !st?.windowStart || Date.now() - st.windowStart.toMillis() > RATE_WINDOW_MS + 5_000;
  }
  burst.push(Date.now());
  try {
    await build(fresh).commit();
  } catch (e) {
    // If our clock disagreed with the server about the window, retry the other way once.
    if (c.kind === "channel" && (e as { code?: string }).code === "permission-denied" && opts.rate?.state?.windowStart) {
      const st = opts.rate.state;
      if (!fresh && st.count >= (opts.rate.limit ?? 0)) throw new RateLimitError(Date.now() + 10_000, "You're sending messages too quickly. Try again in a moment.");
      try {
        await build(!fresh).commit();
        return ref.id;
      } catch {
        throw new RateLimitError(Date.now() + 10_000, "You're sending messages too quickly. Try again in a moment.");
      }
    }
    throw e;
  }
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
          if (v === null) inlineCache.delete(key);
          return v;
        }),
    );
  }
  return inlineCache.get(key)!;
}

/* ---------------- Typing ---------------- */

export function setTyping(c: ConvRef, uid: string, name: string) {
  return setDoc(doc(typingCol(c), uid), { name: name.slice(0, 40), at: serverTimestamp() });
}
export function clearTyping(c: ConvRef, uid: string) {
  return deleteDoc(doc(typingCol(c), uid)).catch(() => {});
}
export function watchTyping(c: ConvRef, cb: (entries: TypingEntry[]) => void) {
  return onSnapshot(typingCol(c), (snap) => {
    cb(snap.docs.map((d) => ({ uid: d.id, ...(d.data({ serverTimestamps: "estimate" }) as Omit<TypingEntry, "uid">) })));
  }, () => cb([]));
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
  return onSnapshot(q, (snap) => cb(snap.docs.map(toMessage)), () => cb([]));
}

export function previewText(m: Message) {
  const t = m.text.replace(/<:([a-z0-9_]+):[A-Za-z0-9]+>/g, ":$1:");
  if (t) return t.length > 140 ? `${t.slice(0, 140)}…` : t;
  return m.attachments?.length ? "Sent an attachment" : "New message";
}
