import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { SearchIcon } from "./Icons";

export interface SwitcherItem {
  id: string;
  group: "Servers" | "Channels" | "People" | "Themes" | "Actions";
  label: string;
  hint?: string;
  icon: ReactNode;
  keywords?: string;
  run: () => void;
}

function score(item: SwitcherItem, q: string) {
  if (!q) return 1;
  const hay = `${item.label} ${item.keywords ?? ""}`.toLowerCase();
  const idx = hay.indexOf(q);
  if (idx === 0) return 3;
  if (idx > 0) return 2;
  // loose subsequence match
  let i = 0;
  for (const ch of hay) if (ch === q[i]) i++;
  return i === q.length ? 1 : 0;
}

export function QuickSwitcher({ open, onClose, items }: { open: boolean; onClose: () => void; items: SwitcherItem[] }) {
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      setQ("");
      setSel(0);
    }
  }, [open]);

  const results = useMemo(() => {
    const s = q.trim().toLowerCase();
    const order = ["Servers", "Channels", "People", "Themes", "Actions"];
    return items
      .map((it) => ({ it, s: score(it, s) }))
      .filter((x) => x.s > 0)
      .sort((a, b) => (s ? b.s - a.s : 0) || order.indexOf(a.it.group) - order.indexOf(b.it.group))
      .map((x) => x.it)
      .slice(0, 40);
  }, [items, q]);

  useEffect(() => setSel(0), [q]);
  useEffect(() => {
    listRef.current?.querySelector(`[data-idx="${sel}"]`)?.scrollIntoView({ block: "nearest" });
  }, [sel]);

  const run = (it: SwitcherItem | undefined) => {
    if (!it) return;
    onClose();
    it.run();
  };

  let lastGroup = "";
  return (
    <AnimatePresence>
      {open && (
        <motion.div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}>
          <motion.div
            className="switcher glass specular liquid"
            initial={{ opacity: 0, y: -12, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.98 }}
            transition={{ type: "spring", stiffness: 480, damping: 36 }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setSel((s) => Math.min(s + 1, results.length - 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setSel((s) => Math.max(s - 1, 0));
              } else if (e.key === "Enter") {
                e.preventDefault();
                run(results[sel]);
              } else if (e.key === "Escape") {
                e.preventDefault();
                onClose();
              }
            }}
          >
            <div className="q">
              <SearchIcon />
              <input autoFocus placeholder="Jump to a server, channel, person, or theme…" value={q} onChange={(e) => setQ(e.target.value)} />
              <span className="kbd">Esc</span>
            </div>
            <div className="results" ref={listRef}>
              {results.length === 0 && <div className="group">No results</div>}
              {results.map((it, i) => {
                const header = it.group !== lastGroup ? it.group : null;
                lastGroup = it.group;
                return (
                  <div key={it.id}>
                    {header && <div className="group">{header}</div>}
                    <button data-idx={i} className={`item ${i === sel ? "sel" : ""}`} onMouseMove={() => setSel(i)} onClick={() => run(it)}>
                      {i === sel && <motion.span layoutId="switcher-sel" className="sel-bg" transition={{ type: "spring", stiffness: 600, damping: 42 }} />}
                      {it.icon}
                      <span>{it.label}</span>
                      {it.hint && <span className="hint">{it.hint}</span>}
                    </button>
                  </div>
                );
              })}
            </div>
            <div className="foot">
              <span>
                <span className="kbd">↑</span> <span className="kbd">↓</span> to navigate
              </span>
              <span>
                <span className="kbd">Enter</span> to open
              </span>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
