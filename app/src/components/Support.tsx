import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { createTicket, getReport, replyToTicket, setTicketStatus, watchMyTickets, watchTicketMessages, type NewTicket } from "../lib/admin";
import { useUser, visibleName } from "../lib/store";
import type { Report, ReportTargetType, SupportTicket, TicketMessage, TicketStatus, TicketType } from "../lib/types";
import { Avatar } from "./Avatar";
import { ArrowLeftIcon, SendIcon } from "./Icons";
import { Modal } from "./Modals";
import { useToast } from "./Toasts";
import { dateFormat } from "../lib/format";

const when = dateFormat({ month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

export const TYPE_LABEL: Record<TicketType, string> = { bug: "Bug report", report: "Abuse report", question: "Question", feedback: "Feedback" };
export const STATUS_LABEL: Record<TicketStatus, string> = { open: "Open", "in-progress": "In progress", resolved: "Resolved" };

export const REPORT_REASONS = ["Spam or scam", "Harassment or bullying", "Hate speech", "Nudity or sexual content", "Violence or threats", "Impersonation", "Self-harm concern", "Something else"];

export interface ReportTarget {
  targetType: ReportTargetType;
  targetId: string;
  targetLabel: string;
  excerpt?: string;
}

/** Quick report dialog for a user, server, or server-channel message. */
export function ReportModal({ target, onClose, uid }: { target: ReportTarget | null; onClose: () => void; uid: string }) {
  const toast = useToast();
  const [reason, setReason] = useState(REPORT_REASONS[0]);
  const [details, setDetails] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (target) {
      setReason(REPORT_REASONS[0]);
      setDetails("");
      setError("");
    }
  }, [target]);

  async function submit() {
    if (!target) return;
    setBusy(true);
    setError("");
    try {
      await createTicket(uid, {
        type: "report",
        subject: `${reason}: ${target.targetLabel}`.slice(0, 120),
        message: details.trim() || `Reported for: ${reason}`,
        report: { ...target, reason },
      });
      toast("Thanks — your report was sent to the Chatify team. You'll find replies under Settings → Support.");
      onClose();
    } catch {
      setError("Couldn't send your report. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={!!target} onClose={onClose}>
      <h3>Report {target?.targetType === "message" ? "message" : target?.targetType === "server" ? "server" : "user"}</h3>
      <p className="sub">Reports go privately to the Chatify team. {target?.targetLabel && <b>{target.targetLabel}</b>}</p>
      {target?.excerpt && <div className="bubble report-excerpt">{target.excerpt}</div>}
      <div className="reason-grid">
        {REPORT_REASONS.map((r) => (
          <button key={r} className={`chip-btn ${reason === r ? "on" : ""}`} onClick={() => setReason(r)}>
            {r}
          </button>
        ))}
      </div>
      <div className="field" style={{ marginTop: 12 }}>
        <label htmlFor="rep-details">Details (optional)</label>
        <textarea id="rep-details" className="input textarea" rows={3} maxLength={2000} value={details} onChange={(e) => setDetails(e.target.value)} placeholder="Anything that helps us understand what happened" />
      </div>
      {error && <p className="error-text">{error}</p>}
      <div className="actions">
        <button className="btn secondary" onClick={onClose}>
          Cancel
        </button>
        <button className="btn danger" disabled={busy} onClick={() => void submit()}>
          {busy ? "Sending…" : "Send report"}
        </button>
      </div>
    </Modal>
  );
}

/* ---------------- Ticket thread (shared by users and admins) ---------------- */

function TicketBubble({ m, mine }: { m: TicketMessage; mine: boolean }) {
  const author = useUser(m.authorId);
  return (
    <div className={`tk-msg ${mine ? "mine" : ""} ${m.fromAdmin ? "admin" : ""}`}>
      <Avatar user={author} uid={m.authorId} size={28} />
      <div>
        <div className="tk-meta">
          <b>{m.fromAdmin ? "Chatify Support" : visibleName(author)}</b>
          {m.fromAdmin && <span className="staff-pill">Staff</span>}
          <span>{m.createdAt ? when.format(m.createdAt.toDate()) : "Sending…"}</span>
        </div>
        <div className="bubble">{m.text}</div>
      </div>
    </div>
  );
}

export function TicketThread({ ticket, me, asAdmin, onBack }: { ticket: SupportTicket; me: string; asAdmin: boolean; onBack: () => void }) {
  const toast = useToast();
  const [messages, setMessages] = useState<TicketMessage[]>([]);
  const [report, setReport] = useState<Report | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => watchTicketMessages(ticket.id, setMessages), [ticket.id]);
  useEffect(() => {
    setReport(null);
    if (ticket.reportId) void getReport(ticket.reportId).then(setReport);
  }, [ticket.reportId]);
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages.length]);

  async function send() {
    if (!text.trim()) return;
    setBusy(true);
    try {
      await replyToTicket(ticket, me, text, asAdmin);
      setText("");
    } catch {
      toast("Couldn't send your reply.", "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="ticket-thread">
      <div className="tk-head">
        <button className="icon-btn" onClick={onBack} aria-label="Back">
          <ArrowLeftIcon />
        </button>
        <div className="tk-title">
          <div className="t">{ticket.subject}</div>
          <div className="s">
            {TYPE_LABEL[ticket.type]} · opened {ticket.createdAt ? when.format(ticket.createdAt.toDate()) : "just now"}
          </div>
        </div>
        <div className="seg small">
          {(asAdmin ? (["open", "in-progress", "resolved"] as TicketStatus[]) : (["open", "resolved"] as TicketStatus[])).map((s) => (
            <button
              key={s}
              className={ticket.status === s ? "on" : ""}
              onClick={() => ticket.status !== s && void setTicketStatus(ticket, s, asAdmin).catch(() => toast("Couldn't update the status.", "error"))}
            >
              {STATUS_LABEL[s]}
            </button>
          ))}
        </div>
      </div>
      {report && (
        <div className="report-card">
          <div className="rc-row">
            <span className="pill">{report.targetType}</span>
            <b>{report.targetLabel}</b>
            <span className="dim">· {report.reason}</span>
          </div>
          {report.excerpt && <div className="bubble report-excerpt">{report.excerpt}</div>}
          {asAdmin && <div className="dim small">Target id: {report.targetId}</div>}
        </div>
      )}
      <div className="tk-messages">
        {messages.map((m) => (
          <TicketBubble key={m.id} m={m} mine={m.authorId === me} />
        ))}
        <div ref={endRef} />
      </div>
      <div className="tk-compose">
        <textarea
          className="input textarea"
          rows={2}
          value={text}
          maxLength={4000}
          placeholder={asAdmin ? "Reply as Chatify Support…" : "Add a reply…"}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) void send();
          }}
        />
        <button className="send-btn" disabled={busy || !text.trim()} onClick={() => void send()} title="Send (Ctrl+Enter)">
          <SendIcon />
        </button>
      </div>
    </div>
  );
}

export function StatusPill({ status }: { status: TicketStatus }) {
  return <span className={`status-pill ${status}`}>{STATUS_LABEL[status]}</span>;
}

/* ---------------- Settings tab: Support & Report ---------------- */

export function SupportPanel({ uid }: { uid: string }) {
  const toast = useToast();
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [compose, setCompose] = useState(false);
  const [type, setType] = useState<TicketType>("question");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => watchMyTickets(uid, setTickets), [uid]);
  const current = tickets.find((t) => t.id === open);

  async function submit() {
    if (!subject.trim() || !message.trim()) return;
    setBusy(true);
    try {
      const t: NewTicket = { type, subject, message };
      if (type === "bug") t.report = { targetType: "bug", targetId: "", targetLabel: subject.trim(), reason: "Bug" };
      const id = await createTicket(uid, t);
      setCompose(false);
      setSubject("");
      setMessage("");
      setOpen(id);
      toast("Your ticket was sent. We'll reply right here.");
    } catch {
      toast("Couldn't send your ticket. Try again.", "error");
    } finally {
      setBusy(false);
    }
  }

  if (current) return <TicketThread ticket={current} me={uid} asAdmin={false} onBack={() => setOpen(null)} />;

  return (
    <div>
      <p className="sub">Report a bug, ask a question, or share feedback. Replies from the Chatify team appear in each ticket's thread.</p>
      <AnimatePresence initial={false}>
        {compose ? (
          <motion.div className="compose-ticket" key="compose" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }}>
            <div className="seg">
              {(["question", "bug", "feedback", "report"] as TicketType[]).map((t) => (
                <button key={t} className={type === t ? "on" : ""} onClick={() => setType(t)}>
                  {TYPE_LABEL[t]}
                </button>
              ))}
            </div>
            <div className="field" style={{ marginTop: 12 }}>
              <label htmlFor="tk-subject">Subject</label>
              <input id="tk-subject" className="input" value={subject} maxLength={120} onChange={(e) => setSubject(e.target.value)} placeholder="Short summary" />
            </div>
            <div className="field">
              <label htmlFor="tk-msg">Message</label>
              <textarea id="tk-msg" className="input textarea" rows={4} value={message} maxLength={4000} onChange={(e) => setMessage(e.target.value)} placeholder={type === "bug" ? "What happened, and what did you expect?" : "How can we help?"} />
            </div>
            <div className="actions">
              <button className="btn secondary" onClick={() => setCompose(false)}>
                Cancel
              </button>
              <button className="btn primary" disabled={busy || !subject.trim() || !message.trim()} onClick={() => void submit()}>
                {busy ? "Sending…" : "Send to Chatify Support"}
              </button>
            </div>
          </motion.div>
        ) : (
          <motion.button key="new" className="btn primary" onClick={() => setCompose(true)} initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
            New ticket
          </motion.button>
        )}
      </AnimatePresence>
      <div className="ticket-list">
        {tickets.length === 0 && !compose && <p className="dim" style={{ marginTop: 14 }}>You haven't contacted support yet.</p>}
        {tickets.map((t) => (
          <button key={t.id} className="ticket-row" onClick={() => setOpen(t.id)}>
            <div className="tr-main">
              <div className="tr-subject">
                {t.lastFromAdmin && t.status !== "resolved" && <span className="new-dot" title="New reply" />}
                {t.subject}
              </div>
              <div className="tr-sub">
                {TYPE_LABEL[t.type]} · {t.lastMessageAt ? when.format(t.lastMessageAt.toDate()) : ""}
              </div>
            </div>
            <StatusPill status={t.status} />
          </button>
        ))}
      </div>
    </div>
  );
}
