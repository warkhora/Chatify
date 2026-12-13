import type { PresenceState } from "../lib/types";

const PALETTE = [
  ["#7c5cff", "#22d3ee"],
  ["#f472b6", "#fb923c"],
  ["#34d399", "#06b6d4"],
  ["#f59e0b", "#ef4444"],
  ["#6366f1", "#a855f7"],
  ["#14b8a6", "#84cc16"],
  ["#e879f9", "#6366f1"],
  ["#38bdf8", "#818cf8"],
];

function hash(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

export function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}

export function Avatar({
  uid,
  name,
  photoURL,
  size = 32,
  presence,
}: {
  uid: string;
  name: string;
  photoURL?: string | null;
  size?: number;
  presence?: PresenceState;
}) {
  const [a, b] = PALETTE[hash(uid) % PALETTE.length];
  return (
    <div className="avatar" style={{ width: size, height: size, fontSize: Math.round(size * 0.38) }}>
      <div className="face" style={{ background: `linear-gradient(135deg, ${a}, ${b})` }}>
        {photoURL ? <img src={photoURL} alt="" referrerPolicy="no-referrer" draggable={false} /> : initials(name)}
      </div>
      {presence && <span className={`dot ${presence}`} />}
    </div>
  );
}
