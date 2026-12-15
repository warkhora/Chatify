import { deleteUser, type User } from "firebase/auth";
import {
  collection,
  deleteDoc,
  doc,
  endAt,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAt,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from "firebase/firestore";
import { db } from "./firebase";
import { DEFAULT_BANNER, toProfile } from "./store";
import type { BannerSpec, EquippedTag, NameStyle, PrivateAccount, UserProfile } from "./types";

/* ---------------- Usernames ---------------- */

export const USERNAME_RE = /^[a-z0-9_.]{3,20}$/;

/** Reserved words and abusive terms. Matched anywhere in the name, ignoring . and _ */
const BLOCKED_FRAGMENTS = [
  // reserved
  "admin", "administrator", "chatify", "support", "system", "moderator", "official", "staff", "webify", "root",
  "security", "helpdesk", "everyone", "here", "null", "undefined", "anthropic", "claude", "owner", "team",
  "verified", "mod", "sysop", "billing", "noreply", "abuse", "trustandsafety", "safety",
  // abusive
  "fuck", "fuk", "shit", "bitch", "cunt", "nigg", "nigga", "fagg", "faggot", "retard", "rape", "nazi", "hitler",
  "whore", "slut", "kike", "spic", "chink", "tranny", "porn", "pedo", "dick", "cock", "pussy", "twat", "wank",
  "bastard", "molest", "kkk", "isis", "jihad", "killyourself", "kys", "coon", "gook", "wetback", "beaner", "dyke",
];
// Short fragments only block exact names, so ordinary words still work ("modern", "teamwork"...).
const EXACT_ONLY = new Set(["mod", "team", "here", "owner", "kys", "kkk", "null", "isis"]);

const ABUSIVE = BLOCKED_FRAGMENTS.slice(BLOCKED_FRAGMENTS.indexOf("fuck"));
/** Short words that only matter in tiny labels such as 2–6 character Name Tags. */
const SHORT_ABUSIVE = ["anal", "anus", "ass", "cum", "fag", "nig", "sex", "tit", "tits", "jizz", "milf", "piss", "poop", "porn", "nsfw", "kys", "kkk", "fu", "stfu", "wtf"];

/** True when a short public label (e.g. a Name Tag) contains an abusive word. */
export function isOffensiveText(raw: string) {
  const t = raw.toLowerCase().replace(/[^a-z0-9]/g, "");
  const leet = t.replace(/0/g, "o").replace(/1/g, "i").replace(/3/g, "e").replace(/4/g, "a").replace(/5/g, "s").replace(/7/g, "t");
  return ABUSIVE.some((w) => t.includes(w) || leet.includes(w)) || SHORT_ABUSIVE.some((w) => t === w || leet === w || (w.length >= 4 && (t.includes(w) || leet.includes(w))));
}

/** A clean default Name Tag for a server name: initials for multi-word names, else the first letters. */
export function defaultTagText(serverName: string) {
  const words = serverName.split(/[^A-Za-z0-9]+/).filter(Boolean);
  const initials = words.map((w) => w[0]).join("").slice(0, 6);
  const candidates = [initials.length >= 2 ? initials : "", words.join("").slice(0, 4), words.join("").slice(0, 3)].map((c) => c.toUpperCase());
  return candidates.find((c) => /^[A-Z0-9]{2,6}$/.test(c) && !isOffensiveText(c)) ?? "CHAT";
}

export function normalizeUsername(raw: string) {
  return raw.trim().toLowerCase().replace(/^@/, "");
}

/** Returns an English error, or null when the username is allowed. */
export function validateUsername(name: string): string | null {
  if (name.length < 3) return "Usernames need at least 3 characters.";
  if (name.length > 20) return "Usernames can be up to 20 characters.";
  if (!USERNAME_RE.test(name)) return "Use lowercase letters, numbers, underscores, and periods.";
  if (/^[._]|[._]$/.test(name)) return "Usernames can't start or end with a period or underscore.";
  if (/[._]{2}/.test(name)) return "Avoid two periods or underscores in a row.";
  const squashed = name.replace(/[._0-9]/g, "");
  const leet = name.replace(/0/g, "o").replace(/1/g, "i").replace(/3/g, "e").replace(/4/g, "a").replace(/5/g, "s").replace(/7/g, "t").replace(/[._]/g, "");
  for (const bad of BLOCKED_FRAGMENTS) {
    const hit = EXACT_ONLY.has(bad) ? squashed === bad || name === bad : squashed.includes(bad) || leet.includes(bad);
    if (hit) return "That username isn't available.";
  }
  return null;
}

export async function isUsernameAvailable(name: string, myUid?: string) {
  const snap = await getDoc(doc(db, "usernames", name));
  return !snap.exists() || snap.data().uid === myUid;
}

/** Suggest a few free usernames based on a display name or email. */
export async function suggestUsernames(seed: string): Promise<string[]> {
  const base = normalizeUsername(seed).replace(/[^a-z0-9_.]/g, "").replace(/^[._]+|[._]+$/g, "").slice(0, 14) || "user";
  const candidates = [base, `${base}${Math.floor(Math.random() * 90 + 10)}`, `${base}.${Math.floor(Math.random() * 900 + 100)}`, `the.${base}`].filter(
    (c) => !validateUsername(c),
  );
  const free: string[] = [];
  for (const c of candidates) {
    if (await isUsernameAvailable(c).catch(() => false)) free.push(c);
    if (free.length >= 3) break;
  }
  return free;
}

/* ---------------- Onboarding ---------------- */

export interface OnboardingData {
  username: string;
  displayName: string;
  nameStyle: NameStyle;
  bio: string;
  avatarPreset: string | null;
  avatarFull: string | null;
  avatarThumb: string | null;
  banner: BannerSpec;
  bannerImage: string | null;
}

export async function completeOnboarding(user: User, d: OnboardingData) {
  const uid = user.uid;
  const batch = writeBatch(db);
  const profile = {
    username: d.username,
    displayName: d.displayName.trim().slice(0, 32),
    nameStyle: d.nameStyle,
    bio: d.bio.trim().slice(0, 190),
    statusText: "",
    avatarThumb: d.avatarThumb,
    avatarPreset: d.avatarThumb ? null : d.avatarPreset,
    avatarVersion: d.avatarFull ? 1 : 0,
    banner: { ...d.banner, type: d.bannerImage ? "image" : "gradient", version: d.bannerImage ? 1 : 0 },
    equippedTag: null,
    badges: [],
    status: "active",
    dmPolicy: "everyone",
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  batch.set(doc(db, "users", uid), profile);
  batch.set(doc(db, "usernames", d.username), { uid, createdAt: serverTimestamp() });
  // usersPrivate is created at sign-in by ensurePrivateAccount, before onboarding starts.
  if (d.avatarFull) batch.set(doc(db, "userMedia", uid, "items", "avatar"), { data: d.avatarFull, updatedAt: serverTimestamp() });
  if (d.bannerImage) batch.set(doc(db, "userMedia", uid, "items", "banner"), { data: d.bannerImage, updatedAt: serverTimestamp() });
  await batch.commit();
}

/** Ensures the private account record exists (and its email matches the signed-in account). */
export async function ensurePrivateAccount(user: User): Promise<PrivateAccount> {
  const ref = doc(db, "usersPrivate", user.uid);
  const snap = await getDoc(ref);
  if (!snap.exists()) {
    await setDoc(ref, { email: user.email ?? null, deletionScheduledAt: null, createdAt: serverTimestamp() });
    return { email: user.email ?? null, deletionScheduledAt: null };
  }
  const data = snap.data() as PrivateAccount;
  if ((data.email ?? null) !== (user.email ?? null)) {
    await updateDoc(ref, { email: user.email ?? null }).catch(() => {});
  }
  return data;
}

/* ---------------- Profile edits ---------------- */

export type ProfilePatch = Partial<Pick<UserProfile, "displayName" | "nameStyle" | "bio" | "statusText" | "avatarThumb" | "avatarPreset" | "avatarVersion" | "banner" | "dmPolicy">> & {
  equippedTag?: EquippedTag | null;
};

export function updateProfile(uid: string, patch: ProfilePatch) {
  return updateDoc(doc(db, "users", uid), { ...patch, updatedAt: serverTimestamp() });
}

export async function changeUsername(uid: string, oldName: string, next: string) {
  const batch = writeBatch(db);
  batch.set(doc(db, "usernames", next), { uid, createdAt: serverTimestamp() });
  batch.update(doc(db, "users", uid), { username: next, updatedAt: serverTimestamp() });
  if (oldName) batch.delete(doc(db, "usernames", oldName));
  await batch.commit();
}

export async function setAvatar(uid: string, full: string | null, thumb: string | null, preset: string | null, version: number) {
  const batch = writeBatch(db);
  if (full) batch.set(doc(db, "userMedia", uid, "items", "avatar"), { data: full, updatedAt: serverTimestamp() });
  else batch.delete(doc(db, "userMedia", uid, "items", "avatar"));
  batch.update(doc(db, "users", uid), { avatarThumb: thumb, avatarPreset: thumb ? null : preset, avatarVersion: version, updatedAt: serverTimestamp() });
  await batch.commit();
}

export async function setBanner(uid: string, banner: BannerSpec, image: string | null) {
  const batch = writeBatch(db);
  if (banner.type === "image" && image) batch.set(doc(db, "userMedia", uid, "items", "banner"), { data: image, updatedAt: serverTimestamp() });
  if (banner.type === "gradient") batch.delete(doc(db, "userMedia", uid, "items", "banner"));
  batch.update(doc(db, "users", uid), { banner, updatedAt: serverTimestamp() });
  await batch.commit();
}

const mediaCache = new Map<string, Promise<string | null>>();
/** Loads a full-size avatar or banner image (cached per version). */
export function loadUserMedia(uid: string, kind: "avatar" | "banner", version: number) {
  const key = `${uid}/${kind}/${version}`;
  if (!mediaCache.has(key)) {
    mediaCache.set(
      key,
      getDoc(doc(db, "userMedia", uid, "items", kind))
        .then((s) => (s.exists() ? (s.data().data as string) : null))
        .catch(() => {
          mediaCache.delete(key);
          return null;
        }),
    );
  }
  return mediaCache.get(key)!;
}

/* ---------------- Search ---------------- */

export async function searchUsersByUsername(prefix: string, max = 12): Promise<UserProfile[]> {
  const p = normalizeUsername(prefix).replace(/[^a-z0-9_.]/g, "");
  if (!p) return [];
  const snap = await getDocs(query(collection(db, "users"), orderBy("username"), startAt(p), endAt(`${p}`), limit(max)));
  return snap.docs.map((d) => toProfile(d.id, d.data())).filter((u) => u.status !== "deleting");
}

export async function getUserByUsername(name: string): Promise<UserProfile | null> {
  const n = normalizeUsername(name);
  if (!USERNAME_RE.test(n)) return null;
  const claim = await getDoc(doc(db, "usernames", n));
  if (!claim.exists()) return null;
  const snap = await getDoc(doc(db, "users", claim.data().uid));
  return snap.exists() ? toProfile(snap.id, snap.data()) : null;
}

/* ---------------- Blocking & privacy ---------------- */

export { blockUser, unblockUser } from "./friends";

/* ---------------- 14-day account deletion ---------------- */

export const DELETION_GRACE_DAYS = 14;

export async function scheduleDeletion(uid: string) {
  const when = Timestamp.fromMillis(Date.now() + DELETION_GRACE_DAYS * 86_400_000);
  const batch = writeBatch(db);
  batch.update(doc(db, "usersPrivate", uid), { deletionScheduledAt: when });
  batch.update(doc(db, "users", uid), { status: "deleting", updatedAt: serverTimestamp() });
  await batch.commit();
  return when;
}

export async function cancelDeletion(uid: string) {
  const batch = writeBatch(db);
  batch.update(doc(db, "usersPrivate", uid), { deletionScheduledAt: null });
  batch.update(doc(db, "users", uid), { status: "active", updatedAt: serverTimestamp() });
  await batch.commit();
}

/**
 * Runs at sign-in once the grace period is over: removes the user's profile,
 * username, media, memberships, and finally the auth account itself.
 * Messages they sent stay in conversations but show as "Deleted account".
 */
export async function purgeAccount(user: User) {
  const uid = user.uid;
  const profileSnap = await getDoc(doc(db, "users", uid));
  const username = profileSnap.exists() ? (profileSnap.data().username as string | undefined) : undefined;

  // Leave every server (owners keep their servers until they delete them; ownership can't be orphaned).
  const memberships = await getDocs(collection(db, "users", uid, "servers")).catch(() => null);
  for (const m of memberships?.docs ?? []) {
    const sid = m.id;
    const server = await getDoc(doc(db, "servers", sid)).catch(() => null);
    if (server?.exists() && server.data().ownerId !== uid) {
      await deleteDoc(doc(db, "servers", sid, "members", uid)).catch(() => {});
    }
    await deleteDoc(m.ref).catch(() => {});
  }
  const friendships = await getDocs(query(collection(db, "friendships"), where("members", "array-contains", uid))).catch(() => null);
  for (const f of friendships?.docs ?? []) await deleteDoc(f.ref).catch(() => {});
  for (const sub of ["reads", "blocked", "opened", "serverPrefs"]) {
    const snap = await getDocs(collection(db, "users", uid, sub)).catch(() => null);
    for (const d of snap?.docs ?? []) await deleteDoc(d.ref).catch(() => {});
  }
  const batch = writeBatch(db);
  batch.delete(doc(db, "userMedia", uid, "items", "avatar"));
  batch.delete(doc(db, "userMedia", uid, "items", "banner"));
  batch.delete(doc(db, "presence", uid));
  batch.delete(doc(db, "users", uid));
  if (username) batch.delete(doc(db, "usernames", username));
  batch.delete(doc(db, "usersPrivate", uid));
  await batch.commit();
  await deleteUser(user);
}

export const DEFAULT_PROFILE_BANNER = DEFAULT_BANNER;
