import type { Timestamp } from "firebase/firestore";

export type ConvKind = "channel" | "dm";

export interface ConvRef {
  kind: ConvKind;
  id: string;
}

export const convKey = (c: ConvRef) => `${c.kind === "channel" ? "c" : "d"}_${c.id}`;
export const sameConv = (a: ConvRef | null, b: ConvRef | null) => !!a && !!b && a.kind === b.kind && a.id === b.id;

export interface UserProfile {
  uid: string;
  displayName: string;
  photoURL?: string | null;
  createdAt?: Timestamp | null;
}

export type PresenceState = "online" | "away" | "offline";

export interface Presence {
  state: PresenceState;
  lastActive?: Timestamp | null;
}

export interface Channel {
  id: string;
  name: string;
  description: string;
  createdBy: string;
  createdAt?: Timestamp | null;
  lastMessageAt?: Timestamp | null;
}

export interface DirectMessage {
  id: string;
  members: [string, string];
  createdAt?: Timestamp | null;
  lastMessageAt?: Timestamp | null;
}

export interface Attachment {
  id: string;
  name: string;
  type: string;
  size: number;
  /** Download URL when the file lives in Firebase Storage. */
  url?: string | null;
  /** True when the bytes are stored inline in Firestore (Storage fallback). */
  inline?: boolean;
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
  /** uid -> emojis that user reacted with */
  reactions?: Record<string, string[]>;
  attachments?: Attachment[];
  pending?: boolean;
}

export interface TypingEntry {
  uid: string;
  name: string;
  at: Timestamp | null;
}
