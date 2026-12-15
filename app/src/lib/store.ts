import { doc, onSnapshot, type DocumentData } from "firebase/firestore";
import { useMemo, useSyncExternalStore } from "react";
import { db } from "./firebase";
import type { Presence, UserProfile } from "./types";

/**
 * A tiny live-document cache: the first component that asks for a path
 * starts one onSnapshot listener, every other reader shares it, and the
 * listener stops a little while after the last reader unmounts.
 */
type Entry = { value: unknown; loaded: boolean; refs: number; unsub: (() => void) | null; stopTimer: number | null; listeners: Set<() => void> };

const entries = new Map<string, Entry>();
const STOP_DELAY = 30_000;

function entry(path: string, map: (id: string, data: DocumentData | undefined) => unknown): Entry {
  let e = entries.get(path);
  if (!e) {
    e = { value: undefined, loaded: false, refs: 0, unsub: null, stopTimer: null, listeners: new Set() };
    entries.set(path, e);
  }
  if (!e.unsub) {
    const id = path.split("/").pop()!;
    const target = e;
    target.unsub = onSnapshot(
      doc(db, path),
      (snap) => {
        target.value = snap.exists() ? map(id, snap.data({ serverTimestamps: "estimate" })) : null;
        target.loaded = true;
        target.listeners.forEach((l) => l());
      },
      () => {
        target.value = null;
        target.loaded = true;
        target.listeners.forEach((l) => l());
      },
    );
  }
  return e;
}

function subscribe(path: string, map: (id: string, d: DocumentData | undefined) => unknown, cb: () => void) {
  const e = entry(path, map);
  e.refs++;
  e.listeners.add(cb);
  if (e.stopTimer) {
    clearTimeout(e.stopTimer);
    e.stopTimer = null;
  }
  return () => {
    e.refs--;
    e.listeners.delete(cb);
    if (e.refs <= 0) {
      e.stopTimer = window.setTimeout(() => {
        e.unsub?.();
        e.unsub = null;
        e.loaded = false;
        e.stopTimer = null;
      }, STOP_DELAY);
    }
  };
}

/** Read the current cached value without subscribing (undefined = not loaded yet). */
export function peekDoc<T>(path: string): T | null | undefined {
  const e = entries.get(path);
  return e?.loaded ? (e.value as T | null) : undefined;
}

export function useLiveDoc<T>(path: string | null, map: (id: string, d: DocumentData | undefined) => T): T | null | undefined {
  return useSyncExternalStore(
    (cb) => (path ? subscribe(path, map, cb) : () => {}),
    () => (path ? peekDoc<T>(path) : null),
  );
}

/** Many docs of the same collection at once (stable order = input order). */
export function useLiveDocs<T>(paths: string[], map: (id: string, d: DocumentData | undefined) => T): Map<string, T> {
  const key = paths.join("|");
  const snapshotRef = useMemo(() => ({ last: new Map<string, T>(), sig: "" }), []);
  return useSyncExternalStore(
    (cb) => {
      const offs = paths.map((p) => subscribe(p, map, cb));
      return () => offs.forEach((o) => o());
    },
    () => {
      // Build a signature from loaded values so React sees a stable snapshot.
      let sig = key;
      for (const p of paths) {
        const e = entries.get(p);
        sig += e?.loaded ? `#${p}:${e.value === null ? "0" : "1"}` : `#${p}:?`;
      }
      const values = paths.map((p) => entries.get(p)?.value);
      // Missing docs are null in the cache but absent from the map: compare them as "no value".
      const changed = sig !== snapshotRef.sig || values.some((v, i) => snapshotRef.last.get(paths[i].split("/").pop()!) !== (v || undefined));
      if (changed) {
        const next = new Map<string, T>();
        paths.forEach((p, i) => {
          const v = values[i];
          if (v) next.set(p.split("/").pop()!, v as T);
        });
        snapshotRef.last = next;
        snapshotRef.sig = sig;
      }
      return snapshotRef.last;
    },
  );
}

/* ---------------- Profiles & presence ---------------- */

export const DEFAULT_NAME_STYLE = { font: "system", colors: ["#f4f5fb"], angle: 90 };
export const DEFAULT_BANNER = { type: "gradient" as const, colors: ["#7c5cff", "#22d3ee"], angle: 135, version: 0 };

export function toProfile(uid: string, d: DocumentData | undefined): UserProfile {
  const data = d ?? {};
  return {
    uid,
    username: data.username ?? "",
    displayName: data.displayName ?? "Unknown user",
    nameStyle: data.nameStyle ?? DEFAULT_NAME_STYLE,
    bio: data.bio ?? "",
    statusText: data.statusText ?? "",
    avatarThumb: data.avatarThumb ?? null,
    avatarPreset: data.avatarPreset ?? null,
    avatarVersion: data.avatarVersion ?? 0,
    banner: data.banner ?? DEFAULT_BANNER,
    equippedTag: data.equippedTag ?? null,
    badges: data.badges ?? [],
    status: data.status ?? "active",
    dmPolicy: data.dmPolicy ?? "everyone",
    createdAt: data.createdAt ?? null,
    updatedAt: data.updatedAt ?? null,
  };
}

const toPresence = (_: string, d: DocumentData | undefined) => (d ?? { state: "offline" }) as Presence;

export const useUser = (uid: string | null | undefined) => useLiveDoc<UserProfile>(uid ? `users/${uid}` : null, toProfile);
export const useUsers = (uids: string[]) => useLiveDocs<UserProfile>(uids.map((u) => `users/${u}`), toProfile);
/* A shared clock so presence dots turn gray on their own when heartbeats stop. */
let clockNow = Date.now();
const clockSubs = new Set<() => void>();
let clockTimer: number | null = null;
function subscribeClock(cb: () => void) {
  clockSubs.add(cb);
  if (clockTimer === null) {
    clockTimer = window.setInterval(() => {
      clockNow = Date.now();
      clockSubs.forEach((f) => f());
    }, 10_000);
  }
  return () => {
    clockSubs.delete(cb);
    if (!clockSubs.size && clockTimer !== null) {
      clearInterval(clockTimer);
      clockTimer = null;
    }
  };
}
/** Re-renders the caller every 10 seconds. */
export const useClock = () => useSyncExternalStore(subscribeClock, () => clockNow);

export const usePresence = (uid: string | null | undefined) => {
  useClock();
  return useLiveDoc<Presence>(uid ? `presence/${uid}` : null, toPresence);
};
export const usePresences = (uids: string[]) => {
  useClock();
  return useLiveDocs<Presence>(uids.map((u) => `presence/${u}`), toPresence);
};

/** Clients heartbeat every 30 s; after this long without one the user counts as offline. */
export const PRESENCE_STALE_MS = 80_000;

/**
 * Presence is heartbeat-based: a manual Online/Inactive choice only shows
 * while the app is actually connected and heartbeating. Closed, crashed,
 * asleep or offline means gray.
 */
export function effectivePresence(p: Presence | null | undefined): Presence["state"] {
  if (!p || p.state === "offline" || !p.lastActive) return "offline";
  return Date.now() - p.lastActive.toMillis() > PRESENCE_STALE_MS ? "offline" : p.state;
}

export const PRESENCE_LABEL: Record<Presence["state"], string> = { online: "Online", away: "Inactive", offline: "Offline" };

/** How a profile should be shown to others (deleted / banned accounts are masked). */
export function visibleName(p: UserProfile | null | undefined) {
  if (!p) return "Unknown user";
  if (p.status === "deleting") return "Deleted account";
  return p.displayName;
}
