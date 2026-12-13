import { motion } from "motion/react";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { ALL_EMOJI, EMOJI_CATEGORIES, pushRecentEmoji, recentEmoji } from "../lib/emoji";

export function EmojiPicker({ onPick, onClose, style }: { onPick: (emoji: string) => void; onClose: () => void; style?: CSSProperties }) {
  const [q, setQ] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const recent = useMemo(recentEmoji, []);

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
    return s ? ALL_EMOJI.filter((e) => e.keywords.includes(s)).map((e) => e.char) : null;
  }, [q]);

  const pick = (e: string) => {
    pushRecentEmoji(e);
    onPick(e);
  };

  const Grid = ({ items }: { items: string[] }) => (
    <div className="grid">
      {items.map((e) => (
        <button key={e} onClick={() => pick(e)} title={e}>
          {e}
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
        <input className="input" autoFocus placeholder="Search emoji" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="grid-wrap" ref={gridRef}>
        {results ? (
          results.length ? <Grid items={results} /> : <div className="cat">No matches</div>
        ) : (
          <>
            {recent.length > 0 && (
              <>
                <div className="cat">Recent</div>
                <Grid items={recent} />
              </>
            )}
            {EMOJI_CATEGORIES.map((c) => (
              <div key={c.id} id={`emoji-cat-${c.id}`}>
                <div className="cat">{c.label}</div>
                <Grid items={c.items.map((i) => i.split(" ")[0])} />
              </div>
            ))}
          </>
        )}
      </div>
      {!results && (
        <div className="tabs">
          {EMOJI_CATEGORIES.map((c) => (
            <button key={c.id} title={c.label} onClick={() => gridRef.current?.querySelector(`#emoji-cat-${c.id}`)?.scrollIntoView({ behavior: "smooth" })}>
              {c.items[0].split(" ")[0]}
            </button>
          ))}
        </div>
      )}
    </motion.div>
  );
}
