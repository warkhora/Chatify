import { motion } from "motion/react";
import { memo, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { EMOJI_CATEGORIES, customToken, loadCustomEmoji, parseCustomToken, peekCustomEmoji, pushRecentEmoji, recentEmoji, searchEmoji } from "../lib/emoji";
import type { CustomEmoji } from "../lib/types";

/** Renders a custom emoji image by id (loads it on demand). */
export const CustomEmojiImg = memo(function CustomEmojiImg({ id, name, size = 22, className = "" }: { id: string; name: string; size?: number; className?: string }) {
  const [e, setE] = useState<CustomEmoji | null | undefined>(() => peekCustomEmoji(id));
  useEffect(() => {
    if (e === undefined) void loadCustomEmoji(id).then(setE);
  }, [id, e]);
  if (!e) return <span className={`cemoji missing ${className}`} title={`:${name}:`}>:{name}:</span>;
  return <img className={`cemoji ${className}`} src={e.data} alt={`:${name}:`} title={`:${name}:`} style={{ width: size, height: size }} draggable={false} />;
});

/** An emoji string that may be a Unicode emoji or a <:name:id> token. */
export function EmojiGlyph({ value, size }: { value: string; size?: number }) {
  const c = parseCustomToken(value);
  if (c) return <CustomEmojiImg id={c.id} name={c.name} size={size} />;
  return <span>{value}</span>;
}

export interface EmojiGroup {
  label: string;
  emojis: CustomEmoji[];
}

export function EmojiPicker({ onPick, onClose, style, custom = [] }: { onPick: (emoji: string) => void; onClose: () => void; style?: CSSProperties; custom?: EmojiGroup[] }) {
  const [q, setQ] = useState("");
  const [hoverName, setHoverName] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const recent = useMemo(recentEmoji, []);
  const customAll = useMemo(() => custom.flatMap((g) => g.emojis), [custom]);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [onClose]);

  const results = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return null;
    return {
      custom: customAll.filter((e) => e.name.includes(s.replace(/^:/, ""))),
      unicode: searchEmoji(s, 120),
    };
  }, [q, customAll]);

  const pick = (e: string) => {
    pushRecentEmoji(e);
    onPick(e);
  };

  const UnicodeGrid = ({ items }: { items: { char: string; slug: string }[] }) => (
    <div className="grid">
      {items.map((e) => (
        <button key={e.char} onClick={() => pick(e.char)} onMouseEnter={() => setHoverName(`:${e.slug}:`)} aria-label={e.slug.replace(/_/g, " ")}>
          {e.char}
        </button>
      ))}
    </div>
  );
  const CustomGrid = ({ items }: { items: CustomEmoji[] }) => (
    <div className="grid">
      {items.map((e) => (
        <button key={e.id} onClick={() => pick(customToken(e))} onMouseEnter={() => setHoverName(`:${e.name}:`)} aria-label={e.name}>
          <img className="cemoji" src={e.data} alt={e.name} />
        </button>
      ))}
    </div>
  );

  return (
    <motion.div
      ref={ref}
      className="popover emoji-picker glass specular"
      style={style}
      initial={{ opacity: 0, y: 10, scale: 0.96 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 8, scale: 0.97 }}
      transition={{ type: "spring", stiffness: 460, damping: 34 }}
    >
      <div className="search">
        <input className="input" autoFocus placeholder="Search emoji, or type :name" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="grid-wrap" ref={gridRef}>
        {results ? (
          results.custom.length || results.unicode.length ? (
            <>
              {results.custom.length > 0 && <CustomGrid items={results.custom} />}
              <UnicodeGrid items={results.unicode} />
            </>
          ) : (
            <div className="cat">No matches</div>
          )
        ) : (
          <>
            {recent.length > 0 && (
              <>
                <div className="cat">Recent</div>
                <div className="grid">
                  {recent.map((e) => (
                    <button key={e} onClick={() => pick(e)}>
                      <EmojiGlyph value={e} size={26} />
                    </button>
                  ))}
                </div>
              </>
            )}
            {custom.map(
              (g) =>
                g.emojis.length > 0 && (
                  <div key={g.label} id={`emoji-cat-custom-${g.label}`}>
                    <div className="cat">{g.label}</div>
                    <CustomGrid items={g.emojis} />
                  </div>
                ),
            )}
            {EMOJI_CATEGORIES.map((c) => (
              <div key={c.id} id={`emoji-cat-${c.id}`}>
                <div className="cat">{c.label}</div>
                <UnicodeGrid items={c.items} />
              </div>
            ))}
          </>
        )}
      </div>
      <div className="picker-foot">{hoverName || "Tip: type :name: in a message"}</div>
      {!results && (
        <div className="tabs">
          {customAll.length > 0 && (
            <button title="Custom" onClick={() => gridRef.current?.querySelector(`[id^="emoji-cat-custom-"]`)?.scrollIntoView({ behavior: "smooth" })}>
              ⭐
            </button>
          )}
          {EMOJI_CATEGORIES.map((c) => (
            <button key={c.id} title={c.label} onClick={() => gridRef.current?.querySelector(`#emoji-cat-${c.id}`)?.scrollIntoView({ behavior: "smooth" })}>
              {c.icon}
            </button>
          ))}
        </div>
      )}
    </motion.div>
  );
}
