import { AnimatePresence, motion } from "motion/react";
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ClipboardEvent, type DragEvent, type KeyboardEvent } from "react";
import { prepareUpload } from "../lib/attachments";
import {
  MAX_MESSAGE_LENGTH,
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
  watchTyping,
  effectivePresence,
} from "../lib/chat";
import type { Attachment, Channel, ConvRef, Message, Presence, TypingEntry, UserProfile } from "../lib/types";
import { Avatar } from "./Avatar";
import { EmojiPicker } from "./EmojiPicker";
import { PaperclipIcon, SendIcon, SmileIcon, XIcon } from "./Icons";
import { MessageItem } from "./MessageItem";
import { Modal } from "./Modals";
import { useToast } from "./Toasts";

const PAGE = 50;
const GROUP_WINDOW_MS = 5 * 60_000;
const dayFmt = new Intl.DateTimeFormat(undefined, { weekday: "long", month: "long", day: "numeric" });

function dayLabel(d: Date) {
  const today = new Date();
  const yest = new Date();
  yest.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return "Today";
  if (d.toDateString() === yest.toDateString()) return "Yesterday";
  return dayFmt.format(d);
}

interface Props {
  conv: ConvRef;
  me: UserProfile;
  users: Map<string, UserProfile>;
  presence: Map<string, Presence>;
  channel?: Channel;
  dmPartner?: UserProfile;
  windowFocused: boolean;
}

export function ChatView({ conv, me, users, presence, channel, dmPartner, windowFocused }: Props) {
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
  const [, setTick] = useState(0);

  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const stickToBottom = useRef(true);
  const prevScrollHeight = useRef<number | null>(null);
  const lastTypingPing = useRef(0);
  const dragDepth = useRef(0);

  const title = conv.kind === "channel" ? `#${channel?.name ?? conv.id}` : dmPartner?.displayName ?? "Direct message";

  /* ----- Reset per conversation ----- */
  useEffect(() => {
    setMessages([]);
    setLoaded(false);
    setMax(PAGE);
    setReplyTo(null);
    setEditingId(null);
    setFiles([]);
    setText(localStorage.getItem(`chatify.draft.${conv.kind}.${conv.id}`) ?? "");
    stickToBottom.current = true;
    inputRef.current?.focus();
  }, [conv.kind, conv.id]);

  // Persist drafts per conversation (QoL).
  useEffect(() => {
    const key = `chatify.draft.${conv.kind}.${conv.id}`;
    if (text) localStorage.setItem(key, text);
    else localStorage.removeItem(key);
  }, [text, conv.kind, conv.id]);

  /* ----- Live messages ----- */
  useEffect(() => {
    return watchMessages(
      conv,
      max,
      (msgs, more) => {
        setMessages(msgs);
        setHasMore(more);
        setLoaded(true);
      },
      () => toast("Couldn't load messages. Check your connection.", "error"),
    );
  }, [conv, max, toast]);

  /* ----- Typing ----- */
  useEffect(() => watchTyping(conv, setTypingList), [conv]);
  useEffect(() => {
    const t = setInterval(() => setTick((x) => x + 1), 3000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    return () => {
      void clearTyping(conv, me.uid);
    };
  }, [conv, me.uid]);

  const typingNames = typing
    .filter((t) => t.uid !== me.uid && t.at && Date.now() - t.at.toMillis() < 8000)
    .map((t) => users.get(t.uid)?.displayName ?? t.name);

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

  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
    if (el.scrollTop < 40 && hasMore && prevScrollHeight.current === null) loadOlder();
  };

  const loadOlder = useCallback(() => {
    const el = scrollRef.current;
    if (el) prevScrollHeight.current = el.scrollHeight;
    setMax((m) => m + PAGE);
  }, []);

  /* ----- Actions ----- */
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
      const trimmed = next.trim();
      if (!trimmed && !m.attachments?.length) {
        setConfirmDelete(m);
        return;
      }
      if (trimmed === m.text.trim()) return;
      void editMessage(conv, m.id, trimmed).catch(() => toast("Couldn't save your edit.", "error"));
    },
    [conv, toast],
  );
  const doDelete = useCallback(
    (m: Message) => void deleteMessage(conv, m).catch(() => toast("Couldn't delete that message.", "error")),
    [conv, toast],
  );
  const onDelete = useCallback((m: Message, skip: boolean) => (skip ? doDelete(m) : setConfirmDelete(m)), [doDelete]);
  const onJumpTo = useCallback((id: string) => {
    const el = document.getElementById(`msg-${id}`);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      setHighlight(id);
      setTimeout(() => setHighlight(null), 1600);
    } else {
      toast("That message is further back in history.");
    }
  }, [toast]);
  const onCopy = useCallback(
    (t: string) => {
      void navigator.clipboard.writeText(t).then(() => toast("Copied to clipboard"));
    },
    [toast],
  );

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

  async function send() {
    const body = text.trim();
    if ((!body && files.length === 0) || sending) return;
    if (body.length > MAX_MESSAGE_LENGTH) {
      toast(`Messages can be up to ${MAX_MESSAGE_LENGTH.toLocaleString()} characters.`, "error");
      return;
    }
    setSending(true);
    const reply = replyTo ? { id: replyTo.id, authorId: replyTo.authorId, text: replyTo.text.slice(0, 140) } : null;
    const pendingFiles = files;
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
      // Inline files go first so they exist by the time anyone renders the message.
      await Promise.all(uploads.filter((u) => u.inlineData).map((u) => saveInlineFile(conv, id, me.uid, u.attachment, u.inlineData!)));
      await sendMessage(conv, me.uid, body, { id, replyTo: reply, attachments: uploads.map((u) => u.attachment) });
    } catch (err) {
      toast(err instanceof Error && !err.message.startsWith("Firebase") ? err.message : "Your message couldn't be sent. Try again.", "error");
      if (!text) setText(body);
    } finally {
      setSending(false);
      inputRef.current?.focus();
    }
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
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
      if (!e.dataTransfer.types.includes("Files")) return;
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
      addFiles(e.dataTransfer.files);
    },
  };

  // Auto-grow the composer.
  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${Math.min(220, el.scrollHeight)}px`;
  }, [text]);

  const filePreviews = useMemo(() => files.map((f) => (f.type.startsWith("image/") ? URL.createObjectURL(f) : null)), [files]);
  useEffect(() => () => filePreviews.forEach((u) => u && URL.revokeObjectURL(u)), [filePreviews]);

  const partnerPresence = dmPartner ? effectivePresence(presence.get(dmPartner.uid)) : undefined;

  /* ----- Render ----- */
  let prev: Message | undefined;
  return (
    <section className="chat glass specular" {...dragHandlers}>
      <header className="chat-header liquid">
        {conv.kind === "dm" && dmPartner ? (
          <>
            <Avatar uid={dmPartner.uid} name={dmPartner.displayName} photoURL={dmPartner.photoURL} size={30} presence={partnerPresence} />
            <div className="title">{dmPartner.displayName}</div>
            <div className="desc">{partnerPresence === "online" ? "Online" : partnerPresence === "away" ? "Away" : "Offline"}</div>
          </>
        ) : (
          <>
            <div className="title">
              <span className="hash">#</span>
              {channel?.name ?? conv.id}
            </div>
            {channel?.description && <div className="desc">{channel.description}</div>}
          </>
        )}
        <span className="spacer" />
      </header>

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
              <div className="orb">{conv.kind === "channel" ? "#" : (dmPartner?.displayName ?? "?")[0]?.toUpperCase()}</div>
              <h2>{conv.kind === "channel" ? `Welcome to ${title}` : title}</h2>
              <p>
                {conv.kind === "channel"
                  ? channel?.description || "This is the very beginning of the channel."
                  : `This is the beginning of your direct messages with ${dmPartner?.displayName ?? "this person"}.`}
              </p>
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
                  author={users.get(m.authorId)}
                  me={me.uid}
                  first={first}
                  highlighted={highlight === m.id}
                  editing={editingId === m.id}
                  users={users}
                  onReact={onReact}
                  onReply={onReply}
                  onStartEdit={onStartEdit}
                  onSaveEdit={onSaveEdit}
                  onCancelEdit={onCancelEdit}
                  onDelete={onDelete}
                  onJumpTo={onJumpTo}
                  onZoom={setZoom}
                  onCopy={onCopy}
                />
              </Fragment>
            );
          })}
        </AnimatePresence>
      </div>

      <div className="typing" aria-live="polite">
        <AnimatePresence>
          {typingNames.length > 0 && (
            <motion.span style={{ display: "flex", alignItems: "center", gap: 8 }} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
              <span className="dots">
                <i />
                <i />
                <i />
              </span>
              {typingNames.length === 1
                ? `${typingNames[0]} is typing…`
                : typingNames.length === 2
                  ? `${typingNames[0]} and ${typingNames[1]} are typing…`
                  : "Several people are typing…"}
            </motion.span>
          )}
        </AnimatePresence>
      </div>

      <div className="composer-wrap">
        <motion.div className="composer glass specular liquid" layout transition={{ type: "spring", stiffness: 500, damping: 40 }}>
          <AnimatePresence initial={false}>
            {replyTo && (
              <motion.div className="context" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }}>
                <span>
                  Replying to <b>{users.get(replyTo.authorId)?.displayName ?? "someone"}</b>
                </span>
                <button className="icon-btn x" aria-label="Cancel reply" onClick={() => setReplyTo(null)}>
                  <XIcon />
                </button>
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
            <input ref={fileRef} type="file" multiple hidden onChange={(e) => {
              addFiles(e.target.files);
              e.target.value = "";
            }} />
            <textarea
              ref={inputRef}
              rows={1}
              value={text}
              placeholder={`Message ${title}`}
              onChange={(e) => {
                setText(e.target.value);
                pingTyping(e.target.value);
              }}
              onKeyDown={onKeyDown}
              onPaste={onPaste}
              onBlur={() => !text.trim() && void clearTyping(conv, me.uid)}
              maxLength={MAX_MESSAGE_LENGTH + 100}
            />
            <div style={{ position: "relative" }}>
              <button className="tool" title="Emoji" onClick={() => setEmojiOpen((v) => !v)}>
                <SmileIcon />
              </button>
              <AnimatePresence>
                {emojiOpen && (
                  <EmojiPicker
                    style={{ right: 0, bottom: 48 }}
                    onClose={() => setEmojiOpen(false)}
                    onPick={(e) => {
                      const el = inputRef.current;
                      const start = el?.selectionStart ?? text.length;
                      const end = el?.selectionEnd ?? text.length;
                      const next = text.slice(0, start) + e + text.slice(end);
                      setText(next);
                      requestAnimationFrame(() => {
                        el?.focus();
                        el?.setSelectionRange(start + e.length, start + e.length);
                      });
                    }}
                  />
                )}
              </AnimatePresence>
            </div>
            <motion.button className="send-btn" title="Send (Enter)" disabled={(!text.trim() && !files.length) || sending} onClick={() => void send()} whileTap={{ scale: 0.9 }} whileHover={{ scale: 1.04 }}>
              <SendIcon />
            </motion.button>
          </div>
        </motion.div>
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
        <p className="sub">This removes it for everyone and can't be undone. Tip: hold Shift while clicking delete to skip this.</p>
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
