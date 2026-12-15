import type { ReactNode } from "react";
import type { ChannelOptions } from "../lib/servers";
import { HISTORY_CAP, type ChannelType, type Role } from "../lib/types";
import { ChatBubbleIcon, MegaphoneIcon } from "./Icons";

export const DEFAULT_CHANNEL_OPTIONS: ChannelOptions = { type: "text", postRoles: [], readPublic: true, history: "full" };

const TYPES: { id: ChannelType; label: string; desc: string; icon: ReactNode }[] = [
  { id: "text", label: "Text", desc: "Regular chat.", icon: <span className="hash-glyph big">#</span> },
  { id: "announcement", label: "Announcement", desc: "Large posts with a title, media and a link.", icon: <MegaphoneIcon width={20} height={20} /> },
  { id: "feedback", label: "Feedback", desc: "Post cards; each opens its own discussion.", icon: <ChatBubbleIcon width={20} height={20} /> },
];

/** Type, who can post, who can read, and how much history to show. */
export function ChannelOptionsFields({ value, onChange, roles, disabled }: { value: ChannelOptions; onChange: (v: ChannelOptions) => void; roles: Role[]; disabled?: boolean }) {
  const set = (patch: Partial<ChannelOptions>) => onChange({ ...value, ...patch });
  // The owner always can; "member" here means every member ranked 1+.
  const pickable = roles.filter((r) => r.id !== "explorer" || value.postRoles.includes("explorer"));
  const everyone = value.postRoles.length === 0;
  const toggleRole = (id: string) => set({ postRoles: value.postRoles.includes(id) ? value.postRoles.filter((r) => r !== id) : [...value.postRoles, id].slice(0, 20) });
  return (
    <div className="ch-options">
      <div className="field">
        <label>Channel type</label>
        <div className="type-pick">
          {TYPES.map((t) => (
            <button type="button" key={t.id} disabled={disabled} className={`type-card ${value.type === t.id ? "on" : ""}`} onClick={() => set({ type: t.id })}>
              <span className="tc-ico">{t.icon}</span>
              <b>{t.label}</b>
              <span className="dim small">{t.desc}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="field">
        <label>Who can post</label>
        <div className="role-pick">
          <button type="button" disabled={disabled} className={`role-chip ${everyone ? "on" : ""}`} onClick={() => set({ postRoles: [] })}>
            Every member
          </button>
          {pickable.map((r) => (
            <button type="button" key={r.id} disabled={disabled} className={`role-chip ${value.postRoles.includes(r.id) ? "on" : ""}`} style={{ ["--rc" as string]: r.color }} onClick={() => toggleRole(r.id)}>
              {r.icon && <span>{r.icon}</span>}@{r.name}
            </button>
          ))}
        </div>
        <span className="info-dim">{everyone ? "Everyone ranked Member or higher can post. Explorers can only read." : "Only these roles (and anyone who can manage channels) can post."}</span>
      </div>
      {!everyone && (
        <label className="check">
          <input type="checkbox" disabled={disabled} checked={value.readPublic} onChange={(e) => set({ readPublic: e.target.checked })} />
          <span>Everyone else can still read this channel</span>
        </label>
      )}
      <div className="field">
        <label>History</label>
        <div className="seg">
          <button type="button" disabled={disabled} className={value.history === "full" ? "on" : ""} onClick={() => set({ history: "full" })}>
            Full history
          </button>
          <button type="button" disabled={disabled} className={value.history === "since-open" ? "on" : ""} onClick={() => set({ history: "since-open" })}>
            Since first opened
          </button>
        </div>
        <span className="info-dim">
          {value.history === "full"
            ? `Members can scroll back through the last ${HISTORY_CAP[value.type]} ${value.type === "announcement" ? "announcements" : value.type === "feedback" ? "feedback posts" : "messages"}.`
            : "Each member only sees what was posted after they first opened the channel."}
        </span>
      </div>
    </div>
  );
}
