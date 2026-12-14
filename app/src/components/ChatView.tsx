import { AnimatePresence, motion } from "motion/react";
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ClipboardEvent, type DragEvent, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { prepareUpload } from "../lib/attachments";
import {
  MAX_MESSAGE_LENGTH,
  RATE_WINDOW_MS,
  RateLimitError,
  clearTyping,
  deleteMessage,
  editMessage,
  markRead,
  newMessageId,
  saveInlineFile,
  sendMessage,
  setTyping,
  toggleReaction,
  watchMessages,
  watchRate,
  watchTyping,
} from "../lib/chat";
import { customToken, expandShortcodes, searchEmoji } from "../lib/emoji";
import { useUser, useUsers, visibleName } from "../lib/store";
import type { Attachment, ConvRef, CustomEmoji, Message, RateState, TypingEntry, UserProfile } from "../lib/types";
import { CustomEmojiImg, EmojiPicker, type EmojiGroup } from "./EmojiPicker";
import { ClockIcon, PaperclipIcon, SendIcon, SmileIcon, XIcon } from "./Icons";
import { MessageItem } from "./MessageItem";
import { Modal } from "./Modals";
import { useToast } from "./Toasts";
import { dateFormat, formatNumber } from "../lib/format";

const PAGE = 50;
const GROUP_WINDOW_MS = 5 * 60_000;
const dayFmt = dateFormat({ weekday: "long", month: "long", day: "numeric" });

function dayLabel(d: Date) {
  const today = new Date();
  const yest = new Date();
  yest.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return "Today";
  if (d.toDateString() === yest.toDateString()) return "Yesterday";
  return dayFmt.format(d);
}

interface Suggestion {
  key: string;
  insert: string;
  label: string;
  render: ReactNode;
}

interface Props {
  conv: ConvRef;
  me: UserProfile;
  title: string;
  header: ReactNode;
  welcome: { orb: ReactNode; title: string; text: string };
  windowFocused: boolean;
  /** Messages per minute for server channels. */
  rateLimit?: number;
  canModerate: boolean;
  readOnly?: string | null;
  emojiGroups: EmojiGroup[];
  customEmojis: CustomEmoji[];
  onOpenProfile: (uid: string, e: MouseEvent) => void;
  onReport: ((m: Message) => void) | null;
}

function TypingLine({ entries, me }: { entries: TypingEntry[]; me: string }) {
  const active = entries.filter((t) => t.uid !== me && t.at && Date.now() - t.at.toMillis() < 8000);
  const users = useUsers(active.map((t) => t.uid));
  const names = active.map((t) => (users.get(t.uid) ? visibleName(users.get(t.uid)) : t.name));
  return (
    <div className="typing" aria-live="polite">
      <AnimatePresence>
        {names.length > 0 && (
          <motion.span style={{ display: "flex", alignItems: "center", gap: 8 }} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
            <span className="dots">
              <i />
              <i />
              <i />
            </span>
            {names.length === 1 ? `${names[0]} is typing…` : names.length === 2 ? `${names[0]} and ${names[1]} are typing…` : "Several people are typing…"}
          </motion.span>
        )}
      </AnimatePresence>
    </div>
  );
}

function ReplyContext({ m, onCancel }: { m: Message; onCancel: () => void }) {
  const author = useUser(m.authorId);
  return (
    <motion.div className="context" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }}>
      <span>
        Replying to <b>{visibleName(author)}</b>
      </span>
      <button className="icon-btn x" aria-label="Cancel reply" onClick={onCancel}>
        <XIcon />
      </button>
    </motion.div>
  );
}

export function ChatView({ conv, me, title, header, welcome, windowFocused, rateLimit, canModerate, readOnly, emojiGroups, customEmojis, onOpenProfile, onReport }: Props) {
  const toast = useToast();
  const [messages, setMessages] = useState<Message[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [max, setMax] = useState(PAGE);
  const [loaded, setLoaded] = useState(false);
  const [typing, setTypingList] = useState<TypingEntry[]>([]);
  const [text, setText] = useState("");
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [sending, setSending] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [zoom, setZoom] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Message | null>(null);
  const [highlight, setHighlight] = useState<string | null>(null);
  const [rate, setRate] = useState<RateState | null>(null);
  const [cooldown, setCooldown] = useState<{ until: number; from: number; reason: string } | null>(null);
  const [sugIndex, setSugIndex] = useState(0);
  const [caret, setCaret] = useState(0);
  const [, setTick] = useState(0);

  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const stickToBottom = useRef(true);
  const prevScrollHeight = useRef<number | null>(null);
  const lastTypingPing = useRef(0);
  const dragDepth = useRef(0);
  const draftKey = `chatify.draft.${conv.kind === "channel" ? `${conv.serverId}.${conv.id}` : conv.id}`;

  /* ----- Reset per conversation ----- */
  useEffect(() => {
    setMessages([]);
    setLoaded(false);
    setMax(PAGE);
    setReplyTo(null);
    setEditingId(null);
    setFiles([]);
    setText(localStorage.getItem(draftKey) ?? "");
    stickToBottom.current = true;
    inputRef.current?.focus();
  }, [draftKey]);

  useEffect(() => {
    if (text) localStorage.setItem(draftKey, text);
    else localStorage.removeItem(draftKey);
  }, [text, draftKey]);

  /* ----- Live messages, typing & rate ----- */
  useEffect(
    () =>
      watchMessages(
        conv,
        max,
        (msgs, more) => {
          setMessages(msgs);
          setHasMore(more);
          setLoaded(true);
        },
        () => toast("Couldn't load messages. Check your connection.", "error"),
      ),
    [conv, max, toast],
  );
  useEffect(() => watchTyping(conv, setTypingList), [conv]);
  useEffect(() => (conv.kind === "channel" ? watchRate(conv.serverId, me.uid, setRate) : setRate(null)), [conv, me.uid]);
  useEffect(() => {
    const t = setInterval(() => setTick((x) => x + 1), cooldown ? 250 : 3000);
    return () => clearInterval(t);
  }, [cooldown]);
  useEffect(() => {
    if (cooldown && Date.now() >= cooldown.until) setCooldown(null);
  });
  useEffect(() => () => void clearTyping(conv, me.uid), [conv, me.uid]);

  /* ----- Mark as read ----- */
  const lastId = messages[messages.length - 1]?.id;
  useEffect(() => {
    if (!windowFocused || !loaded) return;
    const t = setTimeout(() => void markRead(me.uid, conv).catch(() => {}), 400);
    return () => clearTimeout(t);
  }, [lastId, windowFocused, loaded, conv, me.uid]);

  /* ----- Scrolling ----- */
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (prevScrollHeight.current !== null) {
      el.scrollTop = el.scrollHeight - prevScrollHeight.current + el.scrollTop;
      prevScrollHeight.current = null;
    } else if (stickToBottom.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages]);

  const loadOlder = useCallback(() => {
    const el = scrollRef.current;
    if (el) prevScrollHeight.current = el.scrollHeight;
    setMax((m) => m + PAGE);
  }, []);

  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
    if (el.scrollTop < 40 && hasMore && prevScrollHeight.current === null) loadOlder();
  };

  /* ----- Message actions ----- */
  const onReact = useCallback(
    (m: Message, emoji: string) => void toggleReaction(conv, m, me.uid, emoji).catch(() => toast("Couldn't add that reaction.", "error")),
    [conv, me.uid, toast],
  );
  const onReply = useCallback((m: Message) => {
    setReplyTo(m);
    inputRef.current?.focus();
  }, []);
  const onStartEdit = useCallback((m: Message) => setEditingId(m.id), []);
  const onCancelEdit = useCallback(() => {
    setEditingId(null);
    inputRef.current?.focus();
  }, []);
  const onSaveEdit = useCallback(
    (m: Message, next: string) => {
      setEditingId(null);
      inputRef.current?.focus();
      const trimmed = expandShortcodes(next.trim(), customEmojis);
      if (!trimmed && !m.attachments?.length) {
        setConfirmDelete(m);
        return;
      }
      if (trimmed === m.text.trim()) return;
      void editMessage(conv, m.id, trimmed).catch(() => toast("Couldn't save your edit.", "error"));
    },
    [conv, toast, customEmojis],
  );
  const doDelete = useCallback((m: Message) => void deleteMessage(conv, m).catch(() => toast("Couldn't delete that message.", "error")), [conv, toast]);
  const onDelete = useCallback((m: Message, skip: boolean) => (skip ? doDelete(m) : setConfirmDelete(m)), [doDelete]);
  const onJumpTo = useCallback(
    (id: string) => {
      const el = document.getElementById(`msg-${id}`);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        setHighlight(id);
        setTimeout(() => setHighlight(null), 1600);
      } else toast("That message is further back in history.");
    },
    [toast],
  );
  const onCopy = useCallback((t: string) => void navigator.clipboard.writeText(t).then(() => toast("Copied to clipboard")), [toast]);

  /* ----- Composer ----- */
  function pingTyping(value: string) {
    if (!value.trim()) {
      lastTypingPing.current = 0;
      void clearTyping(conv, me.uid);
      return;
    }
    if (Date.now() - lastTypingPing.current > 3500) {
      lastTypingPing.current = Date.now();
      void setTyping(conv, me.uid, me.displayName).catch(() => {});
    }
  }

  function addFiles(list: FileList | File[] | null) {
    if (!list) return;
    const arr = Array.from(list).slice(0, 10 - files.length);
    if (arr.length) setFiles((f) => [...f, ...arr]);
  }

  // :shortcode autocomplete
  const shortcode = useMemo(() => {
    const before = text.slice(0, caret);
    const m = /(?:^|[\s(]):([a-z0-9_+-]{2,32})$/i.exec(before);
    return m ? { query: m[1].toLowerCase(), start: before.length - m[1].length - 1 } : null;
  }, [text, caret]);

  const suggestions = useMemo<Suggestion[]>(() => {
    if (!shortcode) return [];
    const q = shortcode.query;
    const custom = customEmojis
      .filter((e) => e.name.includes(q))
      .slice(0, 4)
      .map((e) => ({ key: `c-${e.id}`, insert: customToken(e), label: `:${e.name}:`, render: <CustomEmojiImg id={e.id} name={e.name} size={20} /> }));
    const uni = searchEmoji(q, 8 - custom.length).map((e) => ({ key: `u-${e.char}`, insert: e.char, label: `:${e.slug}:`, render: <span>{e.char}</span> }));
    return [...custom, ...uni];
  }, [shortcode, customEmojis]);

  useEffect(() => setSugIndex(0), [shortcode?.query]);

  function insertAt(start: number, end: number, value: string) {
    const next = text.slice(0, start) + value + text.slice(end);
    setText(next);
    const pos = start + value.length;
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.setSelectionRange(pos, pos);
      setCaret(pos);
    });
  }

  function applySuggestion(s: Suggestion) {
    if (!shortcode) return;
    insertAt(shortcode.start, caret, `${s.insert} `);
  }

  const cooling = !!cooldown && Date.now() < cooldown.until;
  const left = rateLimit && rate?.windowStart && Date.now() - rate.windowStart.toMillis() < RATE_WINDOW_MS ? Math.max(0, rateLimit - rate.count) : null;

  async function send() {
    const body = expandShortcodes(text.trim(), customEmojis);
    if ((!body && files.length === 0) || sending || cooling) return;
    if (body.length > MAX_MESSAGE_LENGTH) {
      toast(`Messages can be up to ${formatNumber(MAX_MESSAGE_LENGTH)} characters.`, "error");
      return;
    }
    setSending(true);
    const reply = replyTo ? { id: replyTo.id, authorId: replyTo.authorId, text: replyTo.text.slice(0, 140) } : null;
    const pendingFiles = files;
    const prevText = text;
    try {
      const id = newMessageId(conv);
      const uploads: { attachment: Attachment; inlineData?: string }[] = [];
      for (const f of pendingFiles) uploads.push(await prepareUpload(conv, me.uid, f));
      setText("");
      setReplyTo(null);
      setFiles([]);
      stickToBottom.current = true;
      lastTypingPing.current = 0;
      void clearTyping(conv, me.uid);
      await Promise.all(uploads.filter((u) => u.inlineData).map((u) => saveInlineFile(conv, id, me.uid, u.attachment, u.inlineData!)));
      await sendMessage(conv, me.uid, body, {
        id,
        replyTo: reply,
        attachments: uploads.map((u) => u.attachment),
        rate: conv.kind === "channel" ? { state: rate, limit: rateLimit ?? 96 } : undefined,
      });
    } catch (err) {
      if (err instanceof RateLimitError) {
        setCooldown({ until: err.retryAt, from: Date.now(), reason: err.message });
      } else {
        toast(err instanceof Error && !err.message.startsWith("Firebase") ? err.message : "Your message couldn't be sent. Try again.", "error");
      }
      setText((t) => t || prevText);
      setFiles((f) => (f.length ? f : pendingFiles));
    } finally {
      setSending(false);
      inputRef.current?.focus();
    }
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (suggestions.length) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        setSugIndex((i) => (i + (e.key === "ArrowDown" ? 1 : -1) + suggestions.length) % suggestions.length);
        return;
      }
      if (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey)) {
        e.preventDefault();
        applySuggestion(suggestions[sugIndex]);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setCaret(-1);
        return;
      }
    }
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void send();
    } else if (e.key === "ArrowUp" && !text) {
      const mine = [...messages].reverse().find((m) => m.authorId === me.uid && m.text);
      if (mine) {
        e.preventDefault();
        setEditingId(mine.id);
      }
    } else if (e.key === "Escape") {
      if (replyTo) setReplyTo(null);
      else if (files.length) setFiles([]);
    }
  }

  function onPaste(e: ClipboardEvent<HTMLTextAreaElement>) {
    if (e.clipboardData.files.length) {
      e.preventDefault();
      addFiles(e.clipboardData.files);
    }
  }

  const dragHandlers = {
    onDragEnter: (e: DragEvent) => {
      if (!e.dataTransfer.types.includes("Files") || readOnly) return;
      dragDepth.current++;
      setDragging(true);
    },
    onDragLeave: () => {
      dragDepth.current = Math.max(0, dragDepth.current - 1);
      if (!dragDepth.current) setDragging(false);
    },
    onDragOver: (e: DragEvent) => e.preventDefault(),
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      dragDepth.current = 0;
      setDragging(false);
      if (!readOnly) addFiles(e.dataTransfer.files);
    },
  };

  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${Math.min(220, el.scrollHeight)}px`;
  }, [text]);

  const filePreviews = useMemo(() => files.map((f) => (f.type.startsWith("image/") ? URL.createObjectURL(f) : null)), [files]);
  useEffect(() => () => filePreviews.forEach((u) => u && URL.revokeObjectURL(u)), [filePreviews]);

  /* ----- Render ----- */
  let prev: Message | undefined;
  return (
    <section className="chat glass specular" {...dragHandlers}>
      <header className="chat-header liquid">{header}</header>

      <div className="messages" ref={scrollRef} onScroll={onScroll}>
        {hasMore ? (
          <div className="load-more">
            <button className="ghost-btn" onClick={loadOlder}>
              Load older messages
            </button>
          </div>
        ) : (
          loaded && (
            <motion.div className="welcome" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}>
              <div className="orb">{welcome.orb}</div>
              <h2>{welcome.title}</h2>
              <p>{welcome.text}</p>
            </motion.div>
          )
        )}

        <AnimatePresence initial={false}>
          {messages.map((m) => {
            const d = m.createdAt?.toDate() ?? new Date();
            const prevDate = prev?.createdAt?.toDate();
            const newDay = !prevDate || prevDate.toDateString() !== d.toDateString();
            const first = newDay || !prev || prev.authorId !== m.authorId || !!m.replyTo || d.getTime() - (prevDate?.getTime() ?? 0) > GROUP_WINDOW_MS;
            prev = m;
            return (
              <Fragment key={m.id}>
                {newDay && <div className="day-divider">{dayLabel(d)}</div>}
                <MessageItem
                  conv={conv}
                  message={m}
                  me={me.uid}
                  first={first}
                  highlighted={highlight === m.id}
                  editing={editingId === m.id}
                  canModerate={canModerate}
                  emojiGroups={emojiGroups}
                  onReact={onReact}
                  onReply={onReply}
                  onStartEdit={onStartEdit}
                  onSaveEdit={onSaveEdit}
                  onCancelEdit={onCancelEdit}
                  onDelete={onDelete}
                  onJumpTo={onJumpTo}
                  onZoom={setZoom}
                  onCopy={onCopy}
                  onOpenProfile={onOpenProfile}
                  onReport={onReport}
                />
              </Fragment>
            );
          })}
        </AnimatePresence>
      </div>

      <TypingLine entries={typing} me={me.uid} />

      <div className="composer-wrap">
        {readOnly ? (
          <div className="composer read-only glass">{readOnly}</div>
        ) : (
          <motion.div className="composer glass specular liquid" layout transition={{ type: "spring", stiffness: 500, damping: 40 }}>
            <AnimatePresence initial={false}>
              {replyTo && <ReplyContext m={replyTo} onCancel={() => setReplyTo(null)} />}
              {cooling && cooldown && (
                <motion.div className="context cooldown" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }}>
                  <ClockIcon width={15} height={15} />
                  <span>
                    {cooldown.reason} You can send again in <b>{Math.max(1, Math.ceil((cooldown.until - Date.now()) / 1000))}s</b>.
                  </span>
                  <span className="cool-bar" style={{ transform: `scaleX(${Math.max(0, (cooldown.until - Date.now()) / Math.max(1, cooldown.until - cooldown.from))})` }} />
                </motion.div>
              )}
            </AnimatePresence>
            <AnimatePresence>
              {suggestions.length > 0 && (
                <motion.div className="suggestions glass specular" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 4 }} transition={{ duration: 0.16 }}>
                  <div className="sug-head">Emoji matching :{shortcode?.query}</div>
                  {suggestions.map((s, i) => (
                    <button key={s.key} className={i === sugIndex ? "sel" : ""} onMouseEnter={() => setSugIndex(i)} onMouseDown={(e) => (e.preventDefault(), applySuggestion(s))}>
                      <span className="sg">{s.render}</span>
                      {s.label}
                    </button>
                  ))}
                </motion.div>
              )}
            </AnimatePresence>
            {files.length > 0 && (
              <div className="pending-files">
                {files.map((f, i) => (
                  <motion.div key={`${f.name}-${i}`} className="pending-file" initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }}>
                    {filePreviews[i] && <img src={filePreviews[i]!} alt="" />}
                    <span style={{ maxWidth: 160, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{f.name}</span>
                    <button className="icon-btn" aria-label={`Remove ${f.name}`} onClick={() => setFiles((x) => x.filter((_, j) => j !== i))}>
                      <XIcon />
                    </button>
                  </motion.div>
                ))}
              </div>
            )}
            <div className="row">
              <button className="tool" title="Attach files" onClick={() => fileRef.current?.click()}>
                <PaperclipIcon />
              </button>
              <input
                ref={fileRef}
                type="file"
                multiple
                hidden
                onChange={(e) => {
                  addFiles(e.target.files);
                  e.target.value = "";
                }}
              />
              <textarea
                ref={inputRef}
                rows={1}
                value={text}
                placeholder={`Message ${title}`}
                onChange={(e) => {
                  setText(e.target.value);
                  setCaret(e.target.selectionStart ?? e.target.value.length);
                  pingTyping(e.target.value);
                }}
                onSelect={(e) => setCaret(e.currentTarget.selectionStart ?? 0)}
                onKeyDown={onKeyDown}
                onPaste={onPaste}
                onBlur={() => !text.trim() && void clearTyping(conv, me.uid)}
                maxLength={MAX_MESSAGE_LENGTH + 100}
              />
              {left !== null && left <= 10 && (
                <span className={`rate-left ${left === 0 ? "zero" : ""}`} title={`This server allows ${rateLimit} messages per minute`}>
                  {left} left
                </span>
              )}
              <div style={{ position: "relative" }}>
                <button className="tool" title="Emoji" onClick={() => setEmojiOpen((v) => !v)}>
                  <SmileIcon />
                </button>
                <AnimatePresence>
                  {emojiOpen && (
                    <EmojiPicker
                      custom={emojiGroups}
                      style={{ right: 0, bottom: 48 }}
                      onClose={() => setEmojiOpen(false)}
                      onPick={(e) => {
                        const el = inputRef.current;
                        insertAt(el?.selectionStart ?? text.length, el?.selectionEnd ?? text.length, e);
                      }}
                    />
                  )}
                </AnimatePresence>
              </div>
              <motion.button className="send-btn" title="Send (Enter)" disabled={(!text.trim() && !files.length) || sending || cooling} onClick={() => void send()} whileTap={{ scale: 0.9 }} whileHover={{ scale: 1.04 }}>
                <SendIcon />
              </motion.button>
            </div>
          </motion.div>
        )}
      </div>

      <AnimatePresence>
        {dragging && (
          <motion.div className="drop-overlay" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            Drop files to share in {title}
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {zoom && (
          <motion.div className="lightbox" onClick={() => setZoom(null)} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <motion.img src={zoom} alt="" initial={{ scale: 0.92 }} animate={{ scale: 1 }} exit={{ scale: 0.95 }} transition={{ type: "spring", stiffness: 380, damping: 32 }} />
          </motion.div>
        )}
      </AnimatePresence>

      <Modal open={!!confirmDelete} onClose={() => setConfirmDelete(null)}>
        <h3>Delete message?</h3>
        <p className="sub">
          This removes it for everyone and can't be undone.{confirmDelete?.authorId === me.uid ? " Tip: hold Shift while clicking delete to skip this." : " You're deleting it as a moderator."}
        </p>
        {confirmDelete?.text && (
          <div className="bubble" style={{ maxHeight: 140, overflow: "hidden", opacity: 0.85 }}>
            {confirmDelete.text}
          </div>
        )}
        <div className="actions">
          <button className="btn secondary" onClick={() => setConfirmDelete(null)}>
            Cancel
          </button>
          <button
            className="btn danger"
            autoFocus
            onClick={() => {
              if (confirmDelete) doDelete(confirmDelete);
              setConfirmDelete(null);
            }}
          >
            Delete
          </button>
        </div>
      </Modal>
    </section>
  );
}
