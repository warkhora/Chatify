import type { Timestamp } from "firebase/firestore";

/* ---------------- Conversations ---------------- */

export type ConvRef =
  | { kind: "channel"; serverId: string; id: string }
  | { kind: "dm"; id: string }
  | { kind: "group"; id: string };

export type ConvKind = ConvRef["kind"];

export const convKey = (c: ConvRef) =>
  c.kind === "channel" ? `s_${c.serverId}~${c.id}` : `${c.kind === "dm" ? "d" : "g"}_${c.id}`;

export function parseConvKey(key: string): ConvRef | null {
  const m = /^(s|d|g)_(.+)$/.exec(key);
  if (!m) return null;
  if (m[1] === "s") {
    const [serverId, id] = m[2].split("~");
    return serverId && id ? { kind: "channel", serverId, id } : null;
  }
  return { kind: m[1] === "d" ? "dm" : "group", id: m[2] };
}

export const sameConv = (a: ConvRef | null | undefined, b: ConvRef | null | undefined) =>
  !!a && !!b && convKey(a) === convKey(b);

/* ---------------- Styling primitives ---------------- */

/** 1–4 hex colors plus a gradient angle (0–360). */
export interface GradientSpec {
  colors: string[];
  angle: number;
}

export interface NameStyle extends GradientSpec {
  font: string;
}

export interface BannerSpec extends GradientSpec {
  type: "gradient" | "image";
  /** Bumped whenever the banner image changes, to bust caches. */
  version: number;
}

export interface NameTag {
  text: string;
  colors: string[];
  icon: string | null;
}

export interface EquippedTag extends NameTag {
  serverId: string;
}

/* ---------------- Users ---------------- */

export type AccountStatus = "active" | "banned" | "deleting";

export interface UserProfile {
  uid: string;
  username: string;
  displayName: string;
  nameStyle: NameStyle;
  bio: string;
  statusText: string;
  /** Small WebP data URL for lists; the full avatar lives in userMedia. */
  avatarThumb: string | null;
  avatarPreset: string | null;
  avatarVersion: number;
  banner: BannerSpec;
  equippedTag: EquippedTag | null;
  badges: string[];
  status: AccountStatus;
  dmPolicy: "everyone" | "nobody";
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface PrivateAccount {
  email: string | null;
  deletionScheduledAt: Timestamp | null;
  createdAt?: Timestamp | null;
}

export type PresenceState = "online" | "away" | "offline";

export interface Presence {
  state: PresenceState;
  lastActive?: Timestamp | null;
}

/* ---------------- Servers ---------------- */

export type ServerRole = "owner" | "admin" | "moderator" | "member";

export interface Server {
  id: string;
  name: string;
  description: string;
  icon: string | null;
  banner: BannerSpec;
  ownerId: string;
  rateLimit: number;
  nameTag: NameTag | null;
  suspended: boolean;
  createdAt?: Timestamp | null;
}

export interface ServerMember {
  uid: string;
  role: ServerRole;
  joinedAt?: Timestamp | null;
}

export interface Channel {
  id: string;
  serverId: string;
  name: string;
  description: string;
  position: number;
  lastMessageAt?: Timestamp | null;
}

export interface Invite {
  code: string;
  serverId: string;
  createdBy: string;
  createdAt?: Timestamp | null;
  expiresAt: Timestamp | null;
}

export interface RateState {
  windowStart: Timestamp | null;
  count: number;
}

/* ---------------- Private conversations ---------------- */

export interface DirectMessage {
  id: string;
  members: [string, string];
  lastMessageAt?: Timestamp | null;
}

export interface GroupChat {
  id: string;
  name: string;
  icon: string | null;
  members: string[];
  ownerId: string;
  lastMessageAt?: Timestamp | null;
}

/* ---------------- Messages ---------------- */

export interface Attachment {
  id: string;
  name: string;
  type: string;
  size: number;
  /** Download URL when the file lives in Firebase Storage. */
  url?: string | null;
  /** True when the bytes are stored inline in Firestore (Storage fallback). */
  inline?: boolean;
  width?: number;
  height?: number;
}

export interface ReplyRef {
  id: string;
  authorId: string;
  text: string;
}

export interface Message {
  id: string;
  authorId: string;
  text: string;
  createdAt: Timestamp | null;
  editedAt?: Timestamp | null;
  replyTo?: ReplyRef | null;
  /** uid -> emojis (or custom emoji tokens) that user reacted with */
  reactions?: Record<string, string[]>;
  attachments?: Attachment[];
  pending?: boolean;
}

export interface TypingEntry {
  uid: string;
  name: string;
  at: Timestamp | null;
}

/* ---------------- Emoji ---------------- */

export interface CustomEmoji {
  id: string;
  name: string;
  ownerType: "user" | "server";
  ownerId: string;
  createdBy: string;
  data: string;
}

/* ---------------- Support & moderation ---------------- */

export type TicketStatus = "open" | "in-progress" | "resolved";
export type TicketType = "bug" | "report" | "question" | "feedback";

export interface SupportTicket {
  id: string;
  uid: string;
  type: TicketType;
  subject: string;
  status: TicketStatus;
  reportId: string | null;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
  lastMessageAt?: Timestamp | null;
  lastFromAdmin: boolean;
}

export interface TicketMessage {
  id: string;
  authorId: string;
  text: string;
  fromAdmin: boolean;
  createdAt?: Timestamp | null;
}

export type ReportTargetType = "user" | "server" | "message" | "bug" | "other";

export interface Report {
  id: string;
  reporterId: string;
  targetType: ReportTargetType;
  targetId: string;
  targetLabel: string;
  reason: string;
  details: string;
  excerpt: string;
  ticketId: string;
  status: TicketStatus;
  createdAt?: Timestamp | null;
}

export interface AdminRecord {
  uid: string;
  role: "super" | "admin";
  email: string | null;
  protected: boolean;
  addedBy: string;
}
