import { AnimatePresence, motion } from "motion/react";
import { memo, useEffect, useState, type KeyboardEvent, type MouseEvent } from "react";
import ReactMarkdown, { defaultUrlTransform, type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import type { LinkPreviewData } from "../env";
import { formatBytes } from "../lib/attachments";
import { loadInlineFile } from "../lib/chat";
import { CUSTOM_TOKEN_RE, QUICK_REACTIONS } from "../lib/emoji";
import { dateFormat, formatFull } from "../lib/format";
import { linkDomain, openExternal as openTrusted, openLink } from "../lib/links";
import { useUser, visibleName } from "../lib/store";
import type { Attachment, ConvRef, Message } from "../lib/types";
import { Avatar, UserName } from "./Avatar";
import { CustomEmojiImg, EmojiGlyph, EmojiPicker, type EmojiGroup } from "./EmojiPicker";
import { CopyIcon, EditIcon, FileIcon, FlagIcon, LinkIcon, ReplyIcon, SmileIcon, TrashIcon, XIcon } from "./Icons";

const URL_RE = /https?:\/\/[^\s<>()]+[^\s<>().,!?;:'"]/i;
const EMOJI_ONLY = /^(?:\p{Extended_Pictographic}|\p{Emoji_Component}|‍|️|\s|<:[a-z0-9_]{2,32}:[A-Za-z0-9]{6,40}>){1,30}$/u;

/** Chatify's own links (updates, invites) open directly. Links people post go through openLink(). */
export const openExternal = openTrusted;

const urlTransform = (url: string) => (url.startsWith("cemoji:") ? url : defaultUrlTransform(url));

function mdComponents(jumbo: boolean): Components {
  return {
    a: ({ href, children }) => (
      <a
        className="md-link"
        href={href}
        title={href}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (href) openLink(href);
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

export function LinkPreviewCard({ url, always }: { url: string; always?: boolean }) {
  const [data, setData] = useState<LinkPreviewData | null>(null);
  useEffect(() => {
    let alive = true;
    window.chatify?.linkPreview(url).then((d) => alive && setData(d)).catch(() => {});
    return () => {
      alive = false;
    };
  }, [url]);
  if (!data) {
    if (!always) return null;
    return (
      <button className="link-card plain" onClick={() => openLink(url)}>
        <LinkIcon width={16} height={16} />
        <span className="md-link">{linkDomain(url) || url}</span>
      </button>
    );
  }
  return (
    <motion.button className="link-card" onClick={() => openLink(data.url)} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}>
      <div className="lc-text">
        {data.siteName && <div className="site">{data.siteName}</div>}
        <div className="t">{data.title}</div>
        {data.description && <div className="d">{data.description}</div>}
      </div>
      {data.image && <img src={data.image} alt="" referrerPolicy="no-referrer" onError={(e) => (e.currentTarget.style.display = "none")} />}
    </motion.button>
  );
}

export function AttachmentView({ conv, messageId, a, onZoom, large }: { conv: ConvRef; messageId: string; a: Attachment; onZoom: (src: string) => void; large?: boolean }) {
  const [src, setSrc] = useState<string | null>(a.url ?? null);
  useEffect(() => {
    if (a.inline && !a.url) void loadInlineFile(conv, messageId, a.id).then(setSrc);
  }, [a, conv, messageId]);

  const isImage = a.type.startsWith("image/");
  const isVideo = a.type.startsWith("video/");
  if (isImage && src) {
    return <img className={`att-image ${large ? "large" : ""}`} src={src} alt={a.name} onClick={(e) => (e.stopPropagation(), onZoom(src))} draggable={false} />;
  }
  if (isVideo && src) {
    return <video className={`att-video ${large ? "large" : ""}`} src={src} controls preload="metadata" onClick={(e) => e.stopPropagation()} />;
  }
  if ((isImage || isVideo) && !src) {
    const ratio = a.width && a.height ? a.height / a.width : 0.6;
    return <div className="att-image skeleton" style={{ width: 280, height: Math.min(280, 280 * ratio) }} />;
  }
  const download = () => {
    if (!src) return;
    if (a.url) return openTrusted(a.url);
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
      onClick={(e) => (e.stopPropagation(), onClick())}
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

/** What a moderator may do to someone else's message (already checked against ranks). */
export interface ModRights {
  delete: boolean;
  edit: boolean;
  images: boolean;
}
export const NO_MOD: ModRights = { delete: false, edit: false, images: false };

export interface MessageItemProps {
  conv: ConvRef;
  message: Message;
  me: string;
  first: boolean;
  highlighted: boolean;
  editing: boolean;
  mod: ModRights;
  /** msg: a chat line · post: announcement frame · feedback: compact card that opens a thread. */
  variant?: "msg" | "post" | "feedback";
  selected?: boolean;
  /** Replies in a feedback thread can't carry inline files. */
  inThread?: boolean;
  /** I blocked the author: collapse the message until clicked. */
  blockedAuthor?: boolean;
  emojiGroups: EmojiGroup[];
  onReact: (m: Message, emoji: string) => void;
  onReply: (m: Message) => void;
  onStartEdit: (m: Message) => void;
  onSaveEdit: (m: Message, text: string) => void;
  onCancelEdit: () => void;
  onDelete: (m: Message, skipConfirm: boolean) => void;
  onRemoveImages?: (m: Message) => void;
  onOpenThread?: (m: Message) => void;
  onJumpTo: (id: string) => void;
  onZoom: (src: string) => void;
  onCopy: (text: string) => void;
  onOpenProfile: (uid: string, e: MouseEvent) => void;
  onReport: ((m: Message) => void) | null;
}

const timeFmt = dateFormat({ hour: "numeric", minute: "2-digit" });
const shortFmt = dateFormat({ month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

export const MessageItem = memo(function MessageItem(p: MessageItemProps) {
  const { message: m, me } = p;
  const variant = p.variant ?? "msg";
  const first = variant !== "msg" || p.first;
  const author = useUser(m.authorId);
  const [hover, setHover] = useState(false);
  const [reveal, setReveal] = useState(false);
  const [picker, setPicker] = useState<{ top: number; right: number } | null>(null);
  const [draft, setDraft] = useState(m.text);
  const mine = m.authorId === me;
  const date = m.createdAt?.toDate();
  const inlineUrl = variant === "msg" ? m.text.match(URL_RE)?.[0] : undefined;

  useEffect(() => {
    if (p.editing) setDraft(m.text);
  }, [p.editing, m.text]);

  if (p.blockedAuthor && !reveal) {
    return (
      <div className="msg-row blocked-row">
        <div className="msg-gutter" />
        <button className="blocked-note" onClick={() => setReveal(true)}>
          Message from someone you blocked · Show
        </button>
      </div>
    );
  }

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

  const openProfile = (e: MouseEvent) => {
    e.stopPropagation();
    p.onOpenProfile(m.authorId, e);
  };
  const canEdit = mine || p.mod.edit;
  const canDelete = mine || p.mod.delete;
  const canStripImages = !mine && p.mod.images && !!m.attachments?.length && !!p.onRemoveImages;

  const body = p.editing ? (
    <div className="edit-box" onClick={(e) => e.stopPropagation()}>
      <textarea autoFocus rows={Math.min(8, draft.split("\n").length + 1)} value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={onEditKey} />
      <div className="hint">Enter to save · Esc to cancel{!mine ? " · editing as a moderator" : ""}</div>
    </div>
  ) : (
    (m.text || !m.attachments?.length) && (
      <div className={variant === "feedback" ? "msg-text clamp3" : "msg-text"}>
        <Markdown text={m.text} />
        {m.editedAt && <span className="edited">(edited)</span>}
      </div>
    )
  );

  const attachments = !!m.attachments?.length && (
    <div className={`attachments ${variant !== "msg" ? "post-media" : ""}`}>
      {(variant === "feedback" ? m.attachments.slice(0, 1) : m.attachments).map((a) => (
        <AttachmentView key={a.id} conv={p.conv} messageId={m.id} a={a} onZoom={p.onZoom} large={variant === "post"} />
      ))}
      {variant === "feedback" && m.attachments.length > 1 && <span className="more-media">+{m.attachments.length - 1}</span>}
    </div>
  );

  const reactions = counts.size > 0 && (
    <div className="reactions">
      <AnimatePresence initial={false}>
        {[...counts.entries()].map(([emoji, uids]) => (
          <ReactionChip key={emoji} emoji={emoji} uids={uids} me={me} onClick={() => p.onReact(m, emoji)} />
        ))}
      </AnimatePresence>
    </div>
  );

  const meta = (
    <div className="msg-meta">
      <UserName user={author} onClick={openProfile} />
      <span className="when" title={date ? formatFull(date) : undefined}>
        {date ? (variant === "msg" ? timeFmt.format(date) : shortFmt.format(date)) : "Sending…"}
      </span>
      {m.held && <span className="held-pill">Not delivered · waiting for them to accept your friend request</span>}
    </div>
  );

  let content;
  if (variant === "post") {
    content = (
      <div className="post-frame large">
        <div className="post-head">
          <button className="avatar-btn" onClick={openProfile} aria-label={`Open ${visibleName(author)}'s profile`}>
            <Avatar user={author} uid={m.authorId} size={36} />
          </button>
          {meta}
        </div>
        {m.title && <h2 className="post-title">{m.title}</h2>}
        {body}
        {attachments}
        {m.url && <LinkPreviewCard url={m.url} always />}
        {reactions}
      </div>
    );
  } else if (variant === "feedback") {
    content = (
      <div className={`post-frame card ${p.selected ? "selected" : ""}`} onClick={() => p.onOpenThread?.(m)} role="button" tabIndex={0} onKeyDown={(e) => e.key === "Enter" && p.onOpenThread?.(m)}>
        <div className="card-main">
          <div className="post-head small">
            <Avatar user={author} uid={m.authorId} size={22} />
            {meta}
          </div>
          {m.title && <h3 className="post-title">{m.title}</h3>}
          {body}
          {m.url && <span className="card-url md-link">{linkDomain(m.url)}</span>}
          <div className="card-foot">
            <span className="replies">
              <ReplyIcon width={14} height={14} /> {m.replyCount ? `${m.replyCount} ${m.replyCount === 1 ? "reply" : "replies"}` : "Start the discussion"}
            </span>
            {reactions}
          </div>
        </div>
        {attachments}
      </div>
    );
  } else {
    content = (
      <>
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
          {first && meta}
          {!first && m.held && <span className="held-pill">Not delivered yet</span>}
          {body}
          {attachments}
          {inlineUrl && !p.editing && <LinkPreviewCard url={inlineUrl} />}
          {reactions}
        </div>
      </>
    );
  }

  return (
    <motion.div
      id={`msg-${m.id}`}
      className={`msg-row v-${variant} ${first ? "first" : ""} ${mine ? "mine" : ""} ${m.pending ? "pending" : ""} ${m.held ? "held" : ""} ${p.highlighted ? "highlight" : ""}`}
      layout="position"
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, height: 0, transition: { duration: 0.2 } }}
      transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
    >
      {content}

      <AnimatePresence>
        {(hover || !!picker) && !p.editing && (
          <motion.div
            className="msg-tools"
            onClick={(e) => e.stopPropagation()}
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
            {variant === "msg" && (
              <button title="Reply" onClick={() => p.onReply(m)}>
                <ReplyIcon />
              </button>
            )}
            {variant === "feedback" && p.onOpenThread && (
              <button title="Open discussion" onClick={() => p.onOpenThread?.(m)}>
                <ReplyIcon />
              </button>
            )}
            {m.text && (
              <button title="Copy text" onClick={() => p.onCopy(m.text)}>
                <CopyIcon />
              </button>
            )}
            {canEdit && (
              <button title={mine ? "Edit" : "Edit as moderator"} onClick={() => p.onStartEdit(m)}>
                <EditIcon />
              </button>
            )}
            {canStripImages && (
              <button className="danger" title="Remove images and files" onClick={() => p.onRemoveImages?.(m)}>
                <XIcon />
              </button>
            )}
            {canDelete && (
              <button className="danger" title={mine ? "Delete (Shift-click to skip confirmation)" : "Delete as moderator"} onClick={(e) => p.onDelete(m, e.shiftKey && mine)}>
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
