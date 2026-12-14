import { collection, deleteDoc, doc, getDoc, onSnapshot, query, serverTimestamp, setDoc, where } from "firebase/firestore";
import groups from "unicode-emoji-json/data-by-group.json";
import { db } from "./firebase";
import type { CustomEmoji } from "./types";

/* ---------------- Unicode emoji ---------------- */

export interface EmojiEntry {
  char: string;
  /** Shortcode name, e.g. "grinning_face" */
  slug: string;
  name: string;
}

export interface EmojiCategory {
  id: string;
  label: string;
  icon: string;
  items: EmojiEntry[];
}

type RawGroup = { name: string; slug: string; emojis: { emoji: string; name: string; slug: string }[] };

const ICONS: Record<string, string> = {
  smileys_emotion: "😀",
  people_body: "👋",
  animals_nature: "🐻",
  food_drink: "🍕",
  travel_places: "✈️",
  activities: "⚽",
  objects: "💡",
  symbols: "❤️",
  flags: "🏁",
};

export const EMOJI_CATEGORIES: EmojiCategory[] = (groups as RawGroup[])
  .filter((g) => g.slug !== "component")
  .map((g) => ({
    id: g.slug,
    label: g.name.replace(" & ", " & "),
    icon: ICONS[g.slug] ?? g.emojis[0]?.emoji ?? "•",
    items: g.emojis.map((e) => ({ char: e.emoji, slug: e.slug, name: e.name })),
  }));

export const ALL_EMOJI: EmojiEntry[] = EMOJI_CATEGORIES.flatMap((c) => c.items);

/** Popular aliases people type out of habit. */
const ALIASES: Record<string, string> = {
  smile: "😄", grin: "😁", joy: "😂", laughing: "😆", wink: "😉", heart: "❤️", thumbsup: "👍", "+1": "👍", thumbsdown: "👎", "-1": "👎",
  fire: "🔥", tada: "🎉", party: "🥳", rocket: "🚀", eyes: "👀", thinking: "🤔", sob: "😭", cry: "😢", clap: "👏", pray: "🙏",
  ok: "👌", wave: "👋", sparkles: "✨", star: "⭐", "100": "💯", skull: "💀", sunglasses: "😎", heart_eyes: "😍", shrug: "🤷",
  check: "✅", x: "❌", warning: "⚠️", muscle: "💪", coffee: "☕", pizza: "🍕", beer: "🍺", poop: "💩", ghost: "👻", robot: "🤖",
};

const BY_SLUG = new Map<string, string>();
for (const e of ALL_EMOJI) BY_SLUG.set(e.slug, e.char);
for (const [k, v] of Object.entries(ALIASES)) if (!BY_SLUG.has(k)) BY_SLUG.set(k, v);

export const emojiForShortcode = (code: string) => BY_SLUG.get(code.toLowerCase()) ?? null;

export function searchEmoji(q: string, max = 80): EmojiEntry[] {
  const s = q.trim().toLowerCase().replace(/^:/, "").replace(/\s+/g, "_");
  if (!s) return [];
  const starts: EmojiEntry[] = [];
  const contains: EmojiEntry[] = [];
  for (const [alias, char] of Object.entries(ALIASES)) if (alias.startsWith(s)) starts.push({ char, slug: alias, name: alias });
  for (const e of ALL_EMOJI) {
    if (e.slug.startsWith(s)) starts.push(e);
    else if (e.slug.includes(s) || e.name.includes(q.trim().toLowerCase())) contains.push(e);
    if (starts.length >= max) break;
  }
  const seen = new Set<string>();
  return [...starts, ...contains].filter((e) => (seen.has(e.char) ? false : (seen.add(e.char), true))).slice(0, max);
}

export const QUICK_REACTIONS = ["👍", "❤️", "😂", "🎉", "😮", "🔥"];

const RECENT_KEY = "chatify.recentEmoji.v2";
export function recentEmoji(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(v) ? v.slice(0, 24) : [];
  } catch {
    return [];
  }
}
export function pushRecentEmoji(e: string) {
  const list = [e, ...recentEmoji().filter((x) => x !== e)].slice(0, 24);
  localStorage.setItem(RECENT_KEY, JSON.stringify(list));
}

/* ---------------- Custom emoji ---------------- */

/** Custom emoji are stored in text as <:name:id> tokens. */
export const CUSTOM_TOKEN_RE = /<:([a-z0-9_]{2,32}):([A-Za-z0-9]{6,40})>/g;
export const customToken = (e: Pick<CustomEmoji, "name" | "id">) => `<:${e.name}:${e.id}>`;
export function parseCustomToken(s: string): { name: string; id: string } | null {
  const m = /^<:([a-z0-9_]{2,32}):([A-Za-z0-9]{6,40})>$/.exec(s);
  return m ? { name: m[1], id: m[2] } : null;
}
export const EMOJI_NAME_RE = /^[a-z0-9_]{2,32}$/;

export function toCustomEmoji(id: string, d: Record<string, unknown>): CustomEmoji {
  return { id, name: String(d.name), ownerType: d.ownerType as CustomEmoji["ownerType"], ownerId: String(d.ownerId), createdBy: String(d.createdBy), data: String(d.data) };
}

const emojiCache = new Map<string, Promise<CustomEmoji | null>>();
const resolved = new Map<string, CustomEmoji | null>();

export function primeEmoji(list: CustomEmoji[]) {
  for (const e of list) {
    resolved.set(e.id, e);
    emojiCache.set(e.id, Promise.resolve(e));
  }
}
export const peekCustomEmoji = (id: string) => resolved.get(id);

export function loadCustomEmoji(id: string) {
  if (!emojiCache.has(id)) {
    emojiCache.set(
      id,
      getDoc(doc(db, "customEmojis", id))
        .then((s) => {
          const v = s.exists() ? toCustomEmoji(s.id, s.data()) : null;
          resolved.set(id, v);
          return v;
        })
        .catch(() => null),
    );
  }
  return emojiCache.get(id)!;
}

export function watchCustomEmojis(ownerType: "user" | "server", ownerId: string, cb: (list: CustomEmoji[]) => void) {
  return onSnapshot(
    query(collection(db, "customEmojis"), where("ownerType", "==", ownerType), where("ownerId", "==", ownerId)),
    (s) => {
      const list = s.docs.map((d) => toCustomEmoji(d.id, d.data())).sort((a, b) => a.name.localeCompare(b.name));
      primeEmoji(list);
      cb(list);
    },
    () => cb([]),
  );
}

export async function createCustomEmoji(uid: string, ownerType: "user" | "server", ownerId: string, name: string, data: string) {
  if (!EMOJI_NAME_RE.test(name)) throw new Error("Emoji names use 2–32 lowercase letters, numbers, or underscores.");
  const ref = doc(collection(db, "customEmojis"));
  await setDoc(ref, { name, ownerType, ownerId, createdBy: uid, data, createdAt: serverTimestamp() });
  return ref.id;
}

export const deleteCustomEmoji = (id: string) => deleteDoc(doc(db, "customEmojis", id));

/**
 * Converts :shortcodes: in outgoing text into Unicode emoji or custom tokens.
 * Code spans and code blocks are left alone.
 */
export function expandShortcodes(text: string, custom: CustomEmoji[]) {
  const byName = new Map(custom.map((e) => [e.name, e]));
  return text
    .split(/(```[\s\S]*?```|`[^`\n]*`)/g)
    .map((part, i) => {
      if (i % 2 === 1) return part;
      return part.replace(/(^|[^<\w]):([a-z0-9_+-]{2,40}):/gi, (all, pre: string, code: string) => {
        const c = byName.get(code.toLowerCase());
        if (c) return `${pre}${customToken(c)}`;
        const u = emojiForShortcode(code);
        return u ? `${pre}${u}` : all;
      });
    })
    .join("");
}
