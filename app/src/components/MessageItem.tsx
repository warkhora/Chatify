import { AnimatePresence, motion } from "motion/react";
import { memo, useEffect, useState, type KeyboardEvent, type MouseEvent } from "react";
import ReactMarkdown, { defaultUrlTransform, type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import type { LinkPreviewData } from "../env";
import { formatBytes } from "../lib/attachments";
import { loadInlineFile } from "../lib/chat";
import { CUSTOM_TOKEN_RE, QUICK_REACTIONS } from "../lib/emoji";
import { useUser, visibleName } from "../lib/store";
import type { Attachment, ConvRef, Message } from "../lib/types";
import { Avatar, UserName } from "./Avatar";
import { CustomEmojiImg, EmojiGlyph, EmojiPicker, type EmojiGroup } from "./EmojiPicker";
import { CopyIcon, EditIcon, FileIcon, FlagIcon, ReplyIcon, SmileIcon, TrashIcon } from "./Icons";
import { dateFormat, formatFull } from "../lib/format";

const URL_RE = /https?:\/\/[^\s<>()]+[^\s<>().,!?;:'"]/i;
const EMOJI_ONLY = /^(?:\p{Extended_Pictographic}|\p{Emoji_Component}|‍|️|\s|<:[a-z0-9_]{2,32}:[A-Za-z0-9]{6,40}>){1,30}$/u;

export function openExternal(url: string) {
  if (window.chatify) void window.chatify.openExternal(url);
  else window.open(url, "_blank", "noopener,noreferrer");
}

const urlTransform = (url: string) => (url.startsWith("cemoji:") ? url : defaultUrlTransform(url));

function mdComponents(jumbo: boolean): Components {
  return {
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
    img: ({ src, alt }) => {
      if (typeof src === "string" && src.startsWith("cemoji:")) {
        return <CustomEmojiImg id={src.slice(7)} name={(alt ?? "").replace(/:/g, "")} size={jumbo ? 44 : 22} />;
      }
      return <span>{alt}</span>;
    },
  };
}

/** Swap <:name:id> tokens for markdown images handled by the img renderer above. */
const withCustomEmoji = (text: string) => text.replace(CUSTOM_TOKEN_RE, (_, name: string, id: string) => `![:${name}:](cemoji:${id})`);

export const Markdown = memo(function Markdown({ text }: { text: string }) {
  const trimmed = text.trim();
  const jumbo = !!trimmed && EMOJI_ONLY.test(trimmed) && !/\d/.test(trimmed.replace(CUSTOM_TOKEN_RE, ""));
  return (
    <div className="md">
      <div className={jumbo ? "jumbo" : undefined}>
        <ReactMarkdown remarkPlugins={[remarkGfm]} components={mdComponents(jumbo)} urlTransform={urlTransform} skipHtml>
          {withCustomEmoji(text)}
        </ReactMarkdown>
      </div>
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
  if (isImage && !src) {
    const ratio = a.width && a.height ? a.height / a.width : 0.6;
    return <div className="att-image skeleton" style={{ width: 280, height: Math.min(280, 280 * ratio) }} />;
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

function ReplyRefLine({ m, onJumpTo }: { m: Message; onJumpTo: (id: string) => void }) {
  const author = useUser(m.replyTo!.authorId);
  return (
    <div className="reply-ref" onClick={() => onJumpTo(m.replyTo!.id)}>
      <span className="bar" />
      <b>{visibleName(author)}</b>
      <span className="snip">{m.replyTo!.text.replace(CUSTOM_TOKEN_RE, ":$1:") || "Attachment"}</span>
    </div>
  );
}

function ReactionChip({ emoji, uids, me, onClick }: { emoji: string; uids: string[]; me: string; onClick: () => void }) {
  return (
    <motion.button
      layout
      className={`reaction ${uids.includes(me) ? "mine" : ""}`}
      title={`${uids.length} reaction${uids.length === 1 ? "" : "s"}`}
      onClick={onClick}
      initial={{ scale: 0.6, opacity: 0 }}
      animate={{ scale: 1, opacity: 1 }}
      exit={{ scale: 0.6, opacity: 0 }}
      whileTap={{ scale: 0.88 }}
      transition={{ type: "spring", stiffness: 600, damping: 26 }}
    >
      <EmojiGlyph value={emoji} size={18} />
      <motion.span key={uids.length} className="n" initial={{ y: -6, opacity: 0 }} animate={{ y: 0, opacity: 1 }}>
        {uids.length}
      </motion.span>
    </motion.button>
  );
}

export interface MessageItemProps {
  conv: ConvRef;
  message: Message;
  me: string;
  first: boolean;
  highlighted: boolean;
  editing: boolean;
  canModerate: boolean;
  emojiGroups: EmojiGroup[];
  onReact: (m: Message, emoji: string) => void;
  onReply: (m: Message) => void;
  onStartEdit: (m: Message) => void;
  onSaveEdit: (m: Message, text: string) => void;
  onCancelEdit: () => void;
  onDelete: (m: Message, skipConfirm: boolean) => void;
  onJumpTo: (id: string) => void;
  onZoom: (src: string) => void;
  onCopy: (text: string) => void;
  onOpenProfile: (uid: string, e: MouseEvent) => void;
  onReport: ((m: Message) => void) | null;
}

const timeFmt = dateFormat({ hour: "numeric", minute: "2-digit" });

export const MessageItem = memo(function MessageItem(p: MessageItemProps) {
  const { message: m, me, first } = p;
  const author = useUser(m.authorId);
  const [hover, setHover] = useState(false);
  const [picker, setPicker] = useState<{ top: number; right: number } | null>(null);
  const [draft, setDraft] = useState(m.text);
  const mine = m.authorId === me;
  const date = m.createdAt?.toDate();
  const url = m.text.match(URL_RE)?.[0];

  useEffect(() => {
    if (p.editing) setDraft(m.text);
  }, [p.editing, m.text]);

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

  const openProfile = (e: MouseEvent) => p.onOpenProfile(m.authorId, e);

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
      onMouseLeave={() => setHover(false)}
    >
      <div className="msg-gutter">
        {first ? (
          <button className="avatar-btn" onClick={openProfile} aria-label={`Open ${visibleName(author)}'s profile`}>
            <Avatar user={author} uid={m.authorId} size={38} />
          </button>
        ) : (
          <span className="time">{date ? timeFmt.format(date) : ""}</span>
        )}
      </div>
      <div className="msg-body">
        {m.replyTo && <ReplyRefLine m={m} onJumpTo={p.onJumpTo} />}
        {first && (
          <div className="msg-meta">
            <UserName user={author} onClick={openProfile} />
            <span className="when" title={date ? formatFull(date) : undefined}>
              {date ? timeFmt.format(date) : "Sending…"}
            </span>
          </div>
        )}
        {p.editing ? (
          <div className="edit-box">
            <textarea autoFocus rows={Math.min(8, draft.split("\n").length + 1)} value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={onEditKey} />
            <div className="hint">Enter to save · Esc to cancel</div>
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
                <ReactionChip key={emoji} emoji={emoji} uids={uids} me={me} onClick={() => p.onReact(m, emoji)} />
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
                const top = r.bottom + 420 > window.innerHeight ? Math.max(8, r.top - 418) : r.bottom + 6;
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
              <button title="Edit" onClick={() => p.onStartEdit(m)}>
                <EditIcon />
              </button>
            )}
            {(mine || p.canModerate) && (
              <button className="danger" title={mine ? "Delete (Shift-click to skip confirmation)" : "Delete as moderator"} onClick={(e) => p.onDelete(m, e.shiftKey)}>
                <TrashIcon />
              </button>
            )}
            {!mine && p.onReport && (
              <button title="Report message" onClick={() => p.onReport?.(m)}>
                <FlagIcon />
              </button>
            )}
          </motion.div>
        )}
      </AnimatePresence>
      <AnimatePresence>
        {picker && (
          <EmojiPicker
            custom={p.emojiGroups}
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
