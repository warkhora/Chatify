import { AnimatePresence, LayoutGroup, motion } from "motion/react";
import { useState, type ReactNode } from "react";

const EASE = [0.22, 1, 0.36, 1] as const;
const spring = { type: "spring", stiffness: 480, damping: 34 } as const;

/* ------------------------------------------------------------------ */
/* Demo data                                                           */
/* ------------------------------------------------------------------ */
type Tag = { text: string; icon: string; colors: string[] };
const TAGS: Record<string, Tag> = {
  pix: { text: "PIX", icon: "🎨", colors: ["#f472b6", "#fb923c"] },
  dev: { text: "DEV", icon: "⚡", colors: ["#7c5cff", "#22d3ee"] },
  lofi: { text: "LOFI", icon: "🎵", colors: ["#34d399", "#0ea5e9"] },
};
const SERVERS = [
  { id: "pix", name: "Pixel Guild", icon: "PG", banner: ["#f472b6", "#fb923c", "#facc15"], channels: ["welcome", "critique", "showcase", "resources"], members: 1284, desc: "Designers sharing work in progress." },
  { id: "dev", name: "Night Shift Devs", icon: "ND", banner: ["#7c5cff", "#22d3ee", "#34d399"], channels: ["general", "help", "ship-it", "off-topic"], members: 642, desc: "Builders who code after dark." },
  { id: "lofi", name: "Lo-fi Lounge", icon: "LL", banner: ["#0ea5e9", "#34d399", "#a855f7"], channels: ["listening", "requests", "study-room"], members: 3120, desc: "Beats to chat and study to." },
];
const PEOPLE = [
  { id: "ava", name: "Ava Lin", user: "ava", font: "'Pacifico', cursive", colors: ["#f472b6", "#fb923c"], av: ["#f472b6", "#fb923c"], tag: TAGS.pix, bio: "Illustrator. Collects gradients.", status: "Sketching a new zine ✏️", servers: ["pix", "lofi"] },
  { id: "leo", name: "Leo Park", user: "leo.p", font: "'Space Grotesk', sans-serif", colors: ["#34d399", "#22d3ee"], av: ["#34d399", "#06b6d4"], tag: TAGS.dev, bio: "Backend person. Ships on Fridays.", status: "Debugging in prod 🫠", servers: ["dev", "lofi"] },
  { id: "mia", name: "Mia Torres", user: "mia_t", font: "'Playfair Display', serif", colors: ["#a855f7", "#7c5cff"], av: ["#a855f7", "#6366f1"], tag: TAGS.lofi, bio: "Producer and part-time DJ.", status: "New mix tonight 🎧", servers: ["lofi", "pix", "dev"] },
];
const grad = (c: string[], a = 135) => (c.length === 1 ? c[0] : `linear-gradient(${a}deg, ${c.join(", ")})`);

export function TagChip({ tag, size = "sm" }: { tag: Tag; size?: "sm" | "lg" }) {
  return (
    <span className={`ntag ${size}`} style={{ background: grad(tag.colors, 90) }}>
      {tag.icon && <span>{tag.icon}</span>}
      {tag.text}
    </span>
  );
}
function Av({ c, label, size = 32 }: { c: string[]; label: string; size?: number }) {
  return (
    <span className="sav" style={{ background: grad(c), width: size, height: size, fontSize: size * 0.38 }}>
      {label}
    </span>
  );
}
function StyledName({ p }: { p: (typeof PEOPLE)[number] }) {
  return (
    <span className="sname" style={{ fontFamily: p.font, background: grad(p.colors, 90), WebkitBackgroundClip: "text", backgroundClip: "text", color: "transparent" }}>
      {p.name}
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* 1. Servers                                                          */
/* ------------------------------------------------------------------ */
function ServersDemo() {
  const [sid, setSid] = useState("pix");
  const [cid, setCid] = useState(0);
  const [copied, setCopied] = useState(false);
  const s = SERVERS.find((x) => x.id === sid)!;
  return (
    <div className="demo servers">
      <div className="rail">
        <LayoutGroup id="srv">
          {SERVERS.map((x) => (
            <button key={x.id} className={`ri ${x.id === sid ? "on" : ""}`} onClick={() => (setSid(x.id), setCid(0))} style={{ background: grad(x.banner) }} aria-label={x.name}>
              {x.id === sid && <motion.span layoutId="srv-pill" className="rpill" transition={spring} />}
              {x.icon}
            </button>
          ))}
        </LayoutGroup>
        <span className="ri add">+</span>
      </div>
      <div className="chans">
        <AnimatePresence mode="wait">
          <motion.div key={sid} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 8 }} transition={{ duration: 0.25 }}>
            <div className="sbanner" style={{ background: grad(s.banner) }}>
              <b>{s.name}</b>
              <small>{s.members.toLocaleString("en")} members</small>
            </div>
            <div className="ch-h">Text channels</div>
            {s.channels.map((c, i) => (
              <button key={c} className={`ch ${i === cid ? "on" : ""}`} onClick={() => setCid(i)}>
                <span>#</span> {c}
              </button>
            ))}
          </motion.div>
        </AnimatePresence>
      </div>
      <div className="smain">
        <div className="sm-head">
          # {s.channels[cid]}
          <button
            className="invite"
            onClick={() => {
              setCopied(true);
              setTimeout(() => setCopied(false), 1600);
            }}
          >
            {copied ? "Link copied ✓" : "🔗 Invite"}
          </button>
        </div>
        <p className="sm-desc">{s.desc}</p>
        <div className="perks">
          <span>Roles &amp; moderators</span>
          <span>Invite links with expiry</span>
          <span>Anti-spam: 10–256 msgs/min</span>
          <span>Custom emoji &amp; Name Tag</span>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 2. Group chats                                                      */
/* ------------------------------------------------------------------ */
const POOL = [
  { n: "Ava", c: ["#f472b6", "#fb923c"] },
  { n: "Leo", c: ["#34d399", "#06b6d4"] },
  { n: "Mia", c: ["#a855f7", "#6366f1"] },
  { n: "Kai", c: ["#facc15", "#f97316"] },
  { n: "Noa", c: ["#22d3ee", "#7c5cff"] },
  { n: "Eli", c: ["#84cc16", "#10b981"] },
  { n: "Zoe", c: ["#fb7185", "#e879f9"] },
  { n: "Max", c: ["#38bdf8", "#6366f1"] },
  { n: "Ivy", c: ["#f59e0b", "#ef4444"] },
];
function GroupsDemo() {
  const [members, setMembers] = useState(2);
  const [name, setName] = useState("Weekend trip 🏕️");
  const list = POOL.slice(0, members);
  return (
    <div className="demo groups">
      <div className="g-card glass">
        <div className="g-head">
          <div className="g-stack">
            {list.slice(0, 4).map((m, i) => (
              <motion.span key={m.n} layout initial={{ scale: 0 }} animate={{ scale: 1 }} style={{ zIndex: 5 - i }}>
                <Av c={m.c} label={m.n[0]} size={30} />
              </motion.span>
            ))}
          </div>
          <input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} aria-label="Group name" />
          <span className="g-count">{members + 1} / 10</span>
        </div>
        <div className="g-members">
          <span className="chip you">You</span>
          <AnimatePresence initial={false}>
            {list.map((m) => (
              <motion.span key={m.n} className="chip" layout initial={{ opacity: 0, scale: 0.6 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.6 }} transition={spring}>
                <Av c={m.c} label={m.n[0]} size={18} /> {m.n}
                <button onClick={() => setMembers((n) => Math.max(1, n - 1))} aria-label={`Remove ${m.n}`} disabled={m !== list[list.length - 1]}>
                  ×
                </button>
              </motion.span>
            ))}
          </AnimatePresence>
          <button className="chip add" disabled={members >= 9} onClick={() => setMembers((n) => Math.min(9, n + 1))}>
            {members >= 9 ? "Full (10 max)" : "+ Add person"}
          </button>
        </div>
        <div className="g-typing">
          <span className="dots">
            <i />
            <i />
            <i />
          </span>
          {list.length > 1 ? `${list[0].n} and ${list[1].n} are typing…` : `${list[0].n} is typing…`}
          <span className="unread">3 unread</span>
        </div>
      </div>
      <p className="demo-note">Groups of 2 to 10 people, with a name and icon, typing indicators and unread counts. Only members can ever read them — not even Chatify staff.</p>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 3. Name Tags                                                        */
/* ------------------------------------------------------------------ */
function TagsDemo() {
  const [eq, setEq] = useState<string | null>("dev");
  const owned = Object.entries(TAGS);
  return (
    <div className="demo tags">
      <div className="t-preview glass">
        <Av c={["#7c5cff", "#22d3ee"]} label="Y" size={40} />
        <div>
          <div className="t-name">
            <span>You</span>
            <AnimatePresence mode="popLayout">
              {eq && (
                <motion.span key={eq} initial={{ scale: 0.5, opacity: 0, rotate: -8 }} animate={{ scale: 1, opacity: 1, rotate: 0 }} exit={{ scale: 0.5, opacity: 0 }} transition={spring}>
                  <TagChip tag={TAGS[eq]} />
                </motion.span>
              )}
            </AnimatePresence>
          </div>
          <div className="t-msg">shipped it 🚀</div>
        </div>
      </div>
      <div className="t-grid">
        <button className={`t-opt ${eq === null ? "on" : ""}`} onClick={() => setEq(null)}>
          <span className="none">None</span>
          <small>Show no tag</small>
        </button>
        {owned.map(([k, t]) => (
          <button key={k} className={`t-opt ${eq === k ? "on" : ""}`} onClick={() => setEq(k)}>
            <TagChip tag={t} size="lg" />
            <small>from {SERVERS.find((s) => s.id === k)!.name}</small>
          </button>
        ))}
      </div>
      <p className="demo-note">Every server can design a 2–6 character tag with its own gradient and icon. Join to collect it, then equip one to show it next to your name everywhere.</p>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 4. Custom emojis                                                    */
/* ------------------------------------------------------------------ */
const CUSTOM = [
  { code: "party_blob", c: ["#f472b6", "#facc15"], face: "🥳" },
  { code: "ship_it", c: ["#7c5cff", "#22d3ee"], face: "🚀" },
  { code: "big_brain", c: ["#34d399", "#06b6d4"], face: "🧠" },
  { code: "vibe", c: ["#a855f7", "#fb7185"], face: "✨" },
  { code: "nod", c: ["#fb923c", "#ef4444"], face: "👍" },
];
function CEmoji({ e, size = 22 }: { e: (typeof CUSTOM)[number]; size?: number }) {
  return (
    <span className="cemoji" style={{ background: grad(e.c), width: size, height: size, fontSize: size * 0.62 }} title={`:${e.code}:`}>
      {e.face}
    </span>
  );
}
function EmojiDemo() {
  const [text, setText] = useState("this release is :ship_it: ");
  const [rx, setRx] = useState<Record<string, number>>({ big_brain: 4 });
  const parts = text.split(/(:[a-z_]+:)/g);
  return (
    <div className="demo emoji">
      <div className="e-msg glass">
        <Av c={["#7c5cff", "#22d3ee"]} label="Y" />
        <div>
          <div className="e-text">
            {parts.map((p, i) => {
              const hit = CUSTOM.find((c) => `:${c.code}:` === p);
              return hit ? <CEmoji key={i} e={hit} /> : <span key={i}>{p}</span>;
            })}
          </div>
          <div className="e-rx">
            {Object.entries(rx).map(([k, n]) => (
              <motion.button key={k} layout className="mine" onClick={() => setRx((r) => ({ ...r, [k]: n + 1 }))} whileTap={{ scale: 0.85 }}>
                <CEmoji e={CUSTOM.find((c) => c.code === k)!} size={16} /> {n}
              </motion.button>
            ))}
          </div>
        </div>
      </div>
      <div className="e-picker glass">
        <div className="e-h">Server emoji · click to type, right-click to react</div>
        <div className="e-grid">
          {CUSTOM.map((e) => (
            <motion.button
              key={e.code}
              whileHover={{ scale: 1.15 }}
              whileTap={{ scale: 0.9 }}
              onClick={() => setText((t) => `${t}:${e.code}: `.slice(-120))}
              onContextMenu={(ev) => {
                ev.preventDefault();
                setRx((r) => ({ ...r, [e.code]: (r[e.code] ?? 0) + 1 }));
              }}
              aria-label={`:${e.code}:`}
            >
              <CEmoji e={e} size={34} />
            </motion.button>
          ))}
        </div>
        <code className="e-raw">{text.trim() || "…"}</code>
      </div>
      <p className="demo-note">Upload your own emoji for yourself or your server — images are compressed automatically — and use them anywhere with :shortcodes:, in messages and reactions.</p>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 5. Profile cards                                                    */
/* ------------------------------------------------------------------ */
function ProfilesDemo() {
  const [open, setOpen] = useState<string | null>("ava");
  const p = PEOPLE.find((x) => x.id === open);
  const mine = ["pix", "lofi"];
  return (
    <div className="demo profiles">
      <div className="p-members glass">
        <div className="e-h">Members — click one</div>
        {PEOPLE.map((x) => (
          <button key={x.id} className={`p-row ${open === x.id ? "on" : ""}`} onClick={() => setOpen(open === x.id ? null : x.id)}>
            <Av c={x.av} label={x.name[0]} />
            <StyledName p={x} />
            <TagChip tag={x.tag} />
          </button>
        ))}
      </div>
      <div className="p-stage">
        <AnimatePresence mode="wait">
          {p && (
            <motion.div key={p.id} className="p-card glass specular" initial={{ x: 60, opacity: 0, rotate: 2 }} animate={{ x: 0, opacity: 1, rotate: 0 }} exit={{ x: 40, opacity: 0 }} transition={{ type: "spring", stiffness: 380, damping: 32 }}>
              <div className="p-banner" style={{ background: grad([...p.colors, "#22d3ee"]) }}>
                <span className="shine" />
              </div>
              <div className="p-av" style={{ background: grad(p.av) }}>
                {p.name[0]}
                <i />
              </div>
              <div className="p-body">
                <div className="p-name">
                  <StyledName p={p} /> <TagChip tag={p.tag} />
                </div>
                <div className="p-user">@{p.user}</div>
                <div className="p-status">{p.status}</div>
                <p className="p-bio">{p.bio}</p>
                <div className="e-h">Servers</div>
                {p.servers.map((sid) => {
                  const s = SERVERS.find((x) => x.id === sid)!;
                  return (
                    <div key={sid} className="p-srv">
                      <span className="si" style={{ background: grad(s.banner) }}>
                        {s.icon}
                      </span>
                      {s.name}
                      {mine.includes(sid) && <em>Mutual</em>}
                    </div>
                  );
                })}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Section                                                             */
/* ------------------------------------------------------------------ */
const TABS: { id: string; label: string; title: string; render: () => ReactNode }[] = [
  { id: "servers", label: "Servers", title: "Your communities, organized.", render: () => <ServersDemo /> },
  { id: "groups", label: "Group Chats", title: "Small groups, big energy.", render: () => <GroupsDemo /> },
  { id: "tags", label: "Name Tags", title: "Wear your crew's badge.", render: () => <TagsDemo /> },
  { id: "emoji", label: "Custom Emojis", title: "Say it your way.", render: () => <EmojiDemo /> },
  { id: "profiles", label: "Profile Cards", title: "Profiles with personality.", render: () => <ProfilesDemo /> },
];

export function FeatureTabs() {
  const [tab, setTab] = useState(TABS[0].id);
  const t = TABS.find((x) => x.id === tab)!;
  return (
    <section className="block" id="v2">
      <div className="wrap">
        <motion.div className="center" initial={{ opacity: 0, y: 30 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: "-80px" }} transition={{ duration: 0.9, ease: EASE }}>
          <div className="kicker grad-text">New in Chatify 2.0</div>
          <h2 className="h2">Servers, groups and a lot more you.</h2>
          <p className="sub">Everything below is interactive — click around.</p>
        </motion.div>
        <div className="ftabs glass">
          <LayoutGroup id="ftabs">
            {TABS.map((x) => (
              <button key={x.id} className={x.id === tab ? "on" : ""} onClick={() => setTab(x.id)}>
                {x.id === tab && <motion.span layoutId="ftab-pill" className="fpill" transition={spring} />}
                <span>{x.label}</span>
              </button>
            ))}
          </LayoutGroup>
        </div>
        <div className="fstage glass specular">
          <AnimatePresence mode="wait">
            <motion.div key={tab} initial={{ opacity: 0, y: 14, filter: "blur(6px)" }} animate={{ opacity: 1, y: 0, filter: "blur(0px)" }} exit={{ opacity: 0, y: -10, filter: "blur(6px)" }} transition={{ duration: 0.35, ease: EASE }}>
              <h3 className="fs-title">{t.title}</h3>
              {t.render()}
            </motion.div>
          </AnimatePresence>
        </div>
      </div>
    </section>
  );
}
