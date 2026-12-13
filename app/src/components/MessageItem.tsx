import { AnimatePresence, motion } from "motion/react";
import { memo, useEffect, useState, type KeyboardEvent } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import type { LinkPreviewData } from "../env";
import { formatBytes } from "../lib/attachments";
import { loadInlineFile } from "../lib/chat";
import { QUICK_REACTIONS } from "../lib/emoji";
import type { Attachment, ConvRef, Message, UserProfile } from "../lib/types";
import { Avatar } from "./Avatar";
import { EmojiPicker } from "./EmojiPicker";
import { CopyIcon, EditIcon, FileIcon, ReplyIcon, SmileIcon, TrashIcon } from "./Icons";

const URL_RE = /https?:\/\/[^\s<>()]+[^\s<>().,!?;:'"]/i;
const EMOJI_ONLY = /^(?:\p{Extended_Pictographic}|\p{Emoji_Component}|‍|️|\s){1,24}$/u;

export function openExternal(url: string) {
  if (window.chatify) void window.chatify.openExternal(url);
  else window.open(url, "_blank", "noopener,noreferrer");
}

const mdComponents: Components = {
  a: ({ href, children }) => (
    <a
      href={href}
      onClick={(e) => {
        e.preventDefault();
        if (href && /^(https?:|mailto:)/i.test(href)) openExternal(href);
      }}
    >
      {children}
    </a>
  ),
  img: ({ alt }) => <span>{alt}</span>,
};

export const Markdown = memo(function Markdown({ text }: { text: string }) {
  const trimmed = text.trim();
  if (trimmed && EMOJI_ONLY.test(trimmed) && !/\d/.test(trimmed)) {
    return (
      <div className="md">
        <p className="jumbo">{trimmed}</p>
      </div>
    );
  }
  return (
    <div className="md">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={mdComponents} skipHtml>
        {text}
      </ReactMarkdown>
    </div>
  );
});

function LinkPreviewCard({ url }: { url: string }) {
  const [data, setData] = useState<LinkPreviewData | null>(null);
  useEffect(() => {
    let alive = true;
    window.chatify?.linkPreview(url).then((d) => alive && setData(d)).catch(() => {});
    return () => {
      alive = false;
    };
  }, [url]);
  if (!data) return null;
  return (
    <motion.button className="link-card" onClick={() => openExternal(data.url)} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}>
      <div className="lc-text">
        {data.siteName && <div className="site">{data.siteName}</div>}
        <div className="t">{data.title}</div>
        {data.description && <div className="d">{data.description}</div>}
      </div>
      {data.image && <img src={data.image} alt="" referrerPolicy="no-referrer" onError={(e) => (e.currentTarget.style.display = "none")} />}
    </motion.button>
  );
}

function AttachmentView({ conv, messageId, a, onZoom }: { conv: ConvRef; messageId: string; a: Attachment; onZoom: (src: string) => void }) {
  const [src, setSrc] = useState<string | null>(a.url ?? null);
  useEffect(() => {
    if (a.inline && !a.url) void loadInlineFile(conv, messageId, a.id).then(setSrc);
  }, [a, conv, messageId]);

  const isImage = a.type.startsWith("image/");
  if (isImage && src) {
    return <img className="att-image" src={src} alt={a.name} onClick={() => onZoom(src)} draggable={false} />;
  }
  const download = () => {
    if (!src) return;
    if (a.url) return openExternal(a.url);
    const link = document.createElement("a");
    link.href = src;
    link.download = a.name;
    link.click();
  };
  return (
    <div className="att-file">
      <div className="ico">
        <FileIcon width={18} height={18} />
      </div>
      <div className="meta">
        <div className="fname" title={a.name}>
          {a.name}
        </div>
        <div className="fsize">{formatBytes(a.size)}</div>
      </div>
      <button className="ghost-btn" onClick={download} disabled={!src}>
        {src ? "Download" : "Loading…"}
      </button>
    </div>
  );
}

export interface MessageItemProps {
  conv: ConvRef;
  message: Message;
  author: UserProfile | undefined;
  me: string;
  first: boolean;
  highlighted: boolean;
  editing: boolean;
  users: Map<string, UserProfile>;
  onReact: (m: Message, emoji: string) => void;
  onReply: (m: Message) => void;
  onStartEdit: (m: Message) => void;
  onSaveEdit: (m: Message, text: string) => void;
  onCancelEdit: () => void;
  onDelete: (m: Message, skipConfirm: boolean) => void;
  onJumpTo: (id: string) => void;
  onZoom: (src: string) => void;
  onCopy: (text: string) => void;
}

const timeFmt = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });

export const MessageItem = memo(function MessageItem(p: MessageItemProps) {
  const { message: m, me, first, author } = p;
  const [hover, setHover] = useState(false);
  const [picker, setPicker] = useState<{ top: number; right: number } | null>(null);
  const [draft, setDraft] = useState(m.text);
  const mine = m.authorId === me;
  const date = m.createdAt?.toDate();
  const name = author?.displayName ?? "Unknown user";
  const url = m.text.match(URL_RE)?.[0];

  useEffect(() => {
    if (p.editing) setDraft(m.text);
  }, [p.editing, m.text]);

  // Aggregate reactions: emoji -> uids
  const counts = new Map<string, string[]>();
  for (const [uid, list] of Object.entries(m.reactions ?? {})) {
    for (const e of list) counts.set(e, [...(counts.get(e) ?? []), uid]);
  }

  const onEditKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      p.onSaveEdit(m, draft);
    } else if (e.key === "Escape") {
      e.preventDefault();
      p.onCancelEdit();
    }
  };

  return (
    <motion.div
      id={`msg-${m.id}`}
      className={`msg-row ${first ? "first" : ""} ${mine ? "mine" : ""} ${m.pending ? "pending" : ""} ${p.highlighted ? "highlight" : ""}`}
      layout="position"
      initial={{ opacity: 0, y: 14, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, scale: 0.96, height: 0, transition: { duration: 0.22 } }}
      transition={{ type: "spring", stiffness: 520, damping: 38, mass: 0.8 }}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => {
        setHover(false);
      }}
    >
      <div className="msg-gutter">
        {first ? (
          <Avatar uid={m.authorId} name={name} photoURL={author?.photoURL} size={36} />
        ) : (
          <span className="time">{date ? timeFmt.format(date) : ""}</span>
        )}
      </div>
      <div className="msg-body">
        {m.replyTo && (
          <div className="reply-ref" onClick={() => p.onJumpTo(m.replyTo!.id)}>
            <span className="bar" />
            <b>{p.users.get(m.replyTo.authorId)?.displayName ?? "Someone"}</b>
            <span className="snip">{m.replyTo.text || "Attachment"}</span>
          </div>
        )}
        {first && (
          <div className="msg-meta">
            <span className="author">{name}</span>
            <span className="when" title={date?.toLocaleString()}>
              {date ? timeFmt.format(date) : "Sending…"}
            </span>
          </div>
        )}
        {p.editing ? (
          <div className="edit-box">
            <textarea autoFocus rows={Math.min(8, draft.split("\n").length + 1)} value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={onEditKey} />
            <div className="hint">
              Enter to save · Esc to cancel
            </div>
          </div>
        ) : (
          (m.text || !m.attachments?.length) && (
            <div className="bubble">
              <Markdown text={m.text} />
              {m.editedAt && <span className="edited">(edited)</span>}
            </div>
          )
        )}
        {!!m.attachments?.length && (
          <div className="attachments">
            {m.attachments.map((a) => (
              <AttachmentView key={a.id} conv={p.conv} messageId={m.id} a={a} onZoom={p.onZoom} />
            ))}
          </div>
        )}
        {url && !p.editing && <LinkPreviewCard url={url} />}
        {counts.size > 0 && (
          <div className="reactions">
            <AnimatePresence initial={false}>
              {[...counts.entries()].map(([emoji, uids]) => (
                <motion.button
                  key={emoji}
                  layout
                  className={`reaction ${uids.includes(me) ? "mine" : ""}`}
                  title={uids.map((u) => p.users.get(u)?.displayName ?? "Someone").join(", ")}
                  onClick={() => p.onReact(m, emoji)}
                  initial={{ scale: 0.6, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  exit={{ scale: 0.6, opacity: 0 }}
                  whileTap={{ scale: 0.88 }}
                  transition={{ type: "spring", stiffness: 600, damping: 26 }}
                >
                  <span>{emoji}</span>
                  <motion.span key={uids.length} className="n" initial={{ y: -6, opacity: 0 }} animate={{ y: 0, opacity: 1 }}>
                    {uids.length}
                  </motion.span>
                </motion.button>
              ))}
            </AnimatePresence>
          </div>
        )}
      </div>

      <AnimatePresence>
        {(hover || !!picker) && !p.editing && (
          <motion.div
            className="msg-tools glass specular"
            initial={{ opacity: 0, y: 4, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 4, scale: 0.96 }}
            transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
          >
            {QUICK_REACTIONS.slice(0, 4).map((e) => (
              <button key={e} title={`React with ${e}`} onClick={() => p.onReact(m, e)}>
                {e}
              </button>
            ))}
            <button
              title="Add reaction"
              onClick={(e) => {
                if (picker) return setPicker(null);
                const r = e.currentTarget.getBoundingClientRect();
                const top = r.bottom + 390 > window.innerHeight ? Math.max(8, r.top - 388) : r.bottom + 6;
                setPicker({ top, right: Math.max(8, window.innerWidth - r.right) });
              }}
            >
              <SmileIcon />
            </button>
            <span className="sep" />
            <button title="Reply" onClick={() => p.onReply(m)}>
              <ReplyIcon />
            </button>
            {m.text && (
              <button title="Copy text" onClick={() => p.onCopy(m.text)}>
                <CopyIcon />
              </button>
            )}
            {mine && (
              <>
                <button title="Edit" onClick={() => p.onStartEdit(m)}>
                  <EditIcon />
                </button>
                <button className="danger" title="Delete (Shift-click to skip confirmation)" onClick={(e) => p.onDelete(m, e.shiftKey)}>
                  <TrashIcon />
                </button>
              </>
            )}
          </motion.div>
        )}
      </AnimatePresence>
      <AnimatePresence>
        {picker && (
          <EmojiPicker
            style={{ position: "fixed", right: picker.right, top: picker.top }}
            onClose={() => setPicker(null)}
            onPick={(e) => {
              p.onReact(m, e);
              setPicker(null);
            }}
          />
        )}
      </AnimatePresence>
    </motion.div>
  );
});
