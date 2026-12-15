import { collection, deleteDoc, doc, getDoc, query, serverTimestamp, setDoc, updateDoc, where, writeBatch } from "firebase/firestore";
import { useEffect, useState } from "react";
import { db } from "./firebase";
import { resilientSnapshot } from "./live";
import type { Friendship } from "./types";

export const pairId = (a: string, b: string) => [a, b].sort().join("_");

export type FriendState = "none" | "friends" | "outgoing" | "incoming";

export function friendState(f: Friendship | undefined, me: string): FriendState {
  if (!f) return "none";
  if (f.status === "accepted") return "friends";
  return f.requester === me ? "outgoing" : "incoming";
}

export function watchFriendships(uid: string, cb: (all: Map<string, Friendship>) => void) {
  return resilientSnapshot(query(collection(db, "friendships"), where("members", "array-contains", uid)), (snap) => {
    const m = new Map<string, Friendship>();
    snap.forEach((d) => {
      const data = d.data({ serverTimestamps: "estimate" });
      m.set(d.id, { id: d.id, members: data.members, requester: data.requester, status: data.status, createdAt: data.createdAt ?? null, updatedAt: data.updatedAt ?? null });
    });
    cb(m);
  });
}

/** Sends a friend request and opens the (pending) DM so the requester can queue messages. */
export async function sendFriendRequest(me: string, other: string) {
  const id = pairId(me, other);
  const existing = await getDoc(doc(db, "friendships", id)).catch(() => null);
  if (existing?.exists()) {
    const f = existing.data();
    // They already asked us: sending a request back accepts it.
    if (f.status === "pending" && f.requester !== me) await acceptFriend(id);
    return id;
  }
  try {
    await setDoc(doc(db, "friendships", id), { members: id.split("_"), requester: me, status: "pending", createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
  } catch (e) {
    if ((e as { code?: string }).code === "permission-denied") throw new Error("This person isn't accepting friend requests.");
    throw e;
  }
  return id;
}

export const acceptFriend = (id: string) => updateDoc(doc(db, "friendships", id), { status: "accepted", updatedAt: serverTimestamp() });

/** Declines, cancels or unfriends. Held messages stay hidden for the other person. */
export const removeFriend = (id: string) => deleteDoc(doc(db, "friendships", id));

/* ---------------- Blocking ---------------- */

/** Blocks someone: they can't message, befriend, or type to you, and any friendship ends. */
export async function blockUser(me: string, other: string) {
  const b = writeBatch(db);
  b.set(doc(db, "users", me, "blocked", other), { at: serverTimestamp() });
  await b.commit();
  await deleteDoc(doc(db, "friendships", pairId(me, other))).catch(() => {});
}
export const unblockUser = (me: string, other: string) => deleteDoc(doc(db, "users", me, "blocked", other));

export function watchBlocked(uid: string, cb: (ids: Set<string>) => void) {
  return resilientSnapshot(collection(db, "users", uid, "blocked"), (s) => cb(new Set(s.docs.map((d) => d.id))), (_, retry) => !retry && cb(new Set()));
}

/* ---------------- Shared React state ---------------- */

let friendsCache = new Map<string, Friendship>();
let blockedCache = new Set<string>();
const subs = new Set<() => void>();
let started: string | null = null;
let stop: (() => void) | null = null;

/** Starts the shared friends/blocked listeners for the signed-in user. */
export function startSocial(uid: string) {
  if (started === uid) return stop!;
  stop?.();
  started = uid;
  const a = watchFriendships(uid, (m) => {
    friendsCache = m;
    subs.forEach((f) => f());
  });
  const b = watchBlocked(uid, (s) => {
    blockedCache = s;
    subs.forEach((f) => f());
  });
  stop = () => {
    a();
    b();
    started = null;
    stop = null;
    friendsCache = new Map();
    blockedCache = new Set();
  };
  return stop;
}

export function useSocial() {
  const [, force] = useState(0);
  useEffect(() => {
    const f = () => force((n) => n + 1);
    subs.add(f);
    return () => void subs.delete(f);
  }, []);
  return { friends: friendsCache, blocked: blockedCache };
}
