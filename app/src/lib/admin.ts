import type { User } from "firebase/auth";
import {
  collection,
  deleteDoc,
  doc,
  endAt,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAt,
  updateDoc,
  where,
  writeBatch,
} from "firebase/firestore";
import { db } from "./firebase";
import { toServer } from "./servers";
import type { AdminRecord, Report, ReportTargetType, Server, SupportTicket, TicketMessage, TicketStatus, TicketType } from "./types";

/**
 * Chatify's protected owner. This account is always a Super Admin; its admin
 * record is immutable in firestore.rules and the UI never offers to remove it.
 */
export const OWNER_EMAIL = "joseffretland@gmail.com";

export const isOwnerUser = (u: User | null | undefined) => !!u && u.email?.toLowerCase() === OWNER_EMAIL && u.emailVerified;

/** Creates the owner's permanent Super Admin record the first time they sign in. */
export async function syncOwnerRecord(u: User) {
  if (!isOwnerUser(u)) return;
  const ref = doc(db, "admins", u.uid);
  const snap = await getDoc(ref).catch(() => null);
  if (snap?.exists()) return;
  await setDoc(ref, { role: "super", email: OWNER_EMAIL, protected: true, addedBy: u.uid, addedAt: serverTimestamp() });
}

export function watchAdminRecord(uid: string, cb: (rec: AdminRecord | null) => void) {
  return onSnapshot(doc(db, "admins", uid), (s) => cb(s.exists() ? ({ uid: s.id, ...s.data() } as AdminRecord) : null), () => cb(null));
}

export function watchAdmins(cb: (list: AdminRecord[]) => void) {
  return onSnapshot(collection(db, "admins"), (s) => cb(s.docs.map((d) => ({ uid: d.id, ...d.data() }) as AdminRecord)), () => cb([]));
}

export function promoteAdmin(ownerUid: string, uid: string) {
  return setDoc(doc(db, "admins", uid), { role: "admin", email: null, protected: false, addedBy: ownerUid, addedAt: serverTimestamp() });
}

export function demoteAdmin(rec: AdminRecord) {
  // The UI never offers this for the protected owner; the rules reject it anyway.
  if (rec.protected || rec.role === "super") throw new Error("The Chatify owner can never be removed.");
  return deleteDoc(doc(db, "admins", rec.uid));
}

/* ---------------- Moderation ---------------- */

export const BADGES: Record<string, { label: string; icon: string }> = {
  owner: { label: "Chatify Owner", icon: "👑" },
  staff: { label: "Chatify Staff", icon: "🛡️" },
  verified: { label: "Verified", icon: "✔️" },
  early: { label: "Early Supporter", icon: "🌱" },
  bughunter: { label: "Bug Hunter", icon: "🐛" },
  creator: { label: "Creator", icon: "🎨" },
};

export function moderateProfile(uid: string, patch: { displayName?: string; bio?: string; statusText?: string; badges?: string[]; status?: "active" | "banned"; avatarThumb?: null; avatarPreset?: string }) {
  return updateDoc(doc(db, "users", uid), { ...patch, updatedAt: serverTimestamp() });
}

export async function readPrivateEmail(uid: string) {
  const s = await getDoc(doc(db, "usersPrivate", uid));
  return s.exists() ? ((s.data().email as string | null) ?? null) : null;
}

export async function searchServers(prefix: string): Promise<Server[]> {
  const p = prefix.trim();
  if (!p) {
    const snap = await getDocs(query(collection(db, "servers"), orderBy("createdAt", "desc"), limit(20)));
    return snap.docs.map((d) => toServer(d.id, d.data()));
  }
  const snap = await getDocs(query(collection(db, "servers"), orderBy("name"), startAt(p), endAt(`${p}`), limit(20)));
  const direct = await getDoc(doc(db, "servers", p)).catch(() => null);
  const list = snap.docs.map((d) => toServer(d.id, d.data()));
  if (direct?.exists() && !list.some((s) => s.id === direct.id)) list.unshift(toServer(direct.id, direct.data()));
  return list;
}

export function moderateServer(sid: string, patch: { name?: string; description?: string; icon?: null; suspended?: boolean }) {
  return updateDoc(doc(db, "servers", sid), { ...patch, updatedAt: serverTimestamp() });
}

/* ---------------- Support tickets & reports ---------------- */

export interface NewTicket {
  type: TicketType;
  subject: string;
  message: string;
  report?: { targetType: ReportTargetType; targetId: string; targetLabel: string; reason: string; excerpt?: string };
}

export async function createTicket(uid: string, t: NewTicket) {
  const ticketRef = doc(collection(db, "supportTickets"));
  const reportRef = t.report ? doc(collection(db, "reports")) : null;
  const b = writeBatch(db);
  b.set(ticketRef, {
    uid,
    type: t.type,
    subject: t.subject.trim().slice(0, 120) || "Support request",
    status: "open",
    reportId: reportRef?.id ?? null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    lastMessageAt: serverTimestamp(),
    lastFromAdmin: false,
  });
  b.set(doc(collection(ticketRef, "messages")), { authorId: uid, text: t.message.trim().slice(0, 4000), fromAdmin: false, createdAt: serverTimestamp() });
  if (reportRef && t.report) {
    b.set(reportRef, {
      reporterId: uid,
      targetType: t.report.targetType,
      targetId: t.report.targetId.slice(0, 300),
      targetLabel: t.report.targetLabel.slice(0, 200),
      reason: t.report.reason.slice(0, 60),
      details: t.message.trim().slice(0, 2000),
      excerpt: (t.report.excerpt ?? "").slice(0, 500),
      ticketId: ticketRef.id,
      status: "open",
      createdAt: serverTimestamp(),
    });
  }
  await b.commit();
  return ticketRef.id;
}

const toTicket = (id: string, d: Record<string, unknown>) => ({ id, ...d }) as SupportTicket;

export function watchMyTickets(uid: string, cb: (t: SupportTicket[]) => void) {
  return onSnapshot(query(collection(db, "supportTickets"), where("uid", "==", uid)), (s) => {
    const list = s.docs.map((d) => toTicket(d.id, d.data({ serverTimestamps: "estimate" })));
    list.sort((a, b) => (b.lastMessageAt?.toMillis() ?? 0) - (a.lastMessageAt?.toMillis() ?? 0));
    cb(list);
  }, () => cb([]));
}

export function watchAllTickets(cb: (t: SupportTicket[]) => void) {
  return onSnapshot(query(collection(db, "supportTickets"), orderBy("lastMessageAt", "desc"), limit(200)), (s) => {
    cb(s.docs.map((d) => toTicket(d.id, d.data({ serverTimestamps: "estimate" }))));
  }, () => cb([]));
}

export function watchTicketMessages(tid: string, cb: (m: TicketMessage[]) => void) {
  return onSnapshot(query(collection(db, "supportTickets", tid, "messages"), orderBy("createdAt")), (s) => {
    cb(s.docs.map((d) => ({ id: d.id, ...d.data({ serverTimestamps: "estimate" }) }) as TicketMessage));
  }, () => cb([]));
}

export async function replyToTicket(ticket: SupportTicket, uid: string, text: string, asAdmin: boolean) {
  const b = writeBatch(db);
  b.set(doc(collection(db, "supportTickets", ticket.id, "messages")), { authorId: uid, text: text.trim().slice(0, 4000), fromAdmin: asAdmin, createdAt: serverTimestamp() });
  const status: TicketStatus = asAdmin ? (ticket.status === "open" ? "in-progress" : ticket.status) : ticket.status === "resolved" ? "open" : ticket.status;
  b.update(doc(db, "supportTickets", ticket.id), { status, updatedAt: serverTimestamp(), lastMessageAt: serverTimestamp(), lastFromAdmin: asAdmin });
  await b.commit();
}

export async function setTicketStatus(ticket: SupportTicket, status: TicketStatus, asAdmin: boolean) {
  await updateDoc(doc(db, "supportTickets", ticket.id), { status, updatedAt: serverTimestamp(), ...(asAdmin ? {} : { lastFromAdmin: false }) });
  if (asAdmin && ticket.reportId) await updateDoc(doc(db, "reports", ticket.reportId), { status }).catch(() => {});
}

export async function getReport(id: string): Promise<Report | null> {
  const s = await getDoc(doc(db, "reports", id)).catch(() => null);
  return s?.exists() ? ({ id: s.id, ...s.data() } as Report) : null;
}

