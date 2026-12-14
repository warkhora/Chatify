import { motion } from "motion/react";
import type { CSSProperties, MouseEvent, ReactNode } from "react";
import { BADGES } from "../lib/admin";
import { visibleName } from "../lib/store";
import { hashColors, initials, nameStyleCss, presetFor, tagCss } from "../lib/style";
import type { NameTag, PresenceState, UserProfile } from "../lib/types";

/** Round avatar: uploaded picture, curated preset, or generated initials. */
export function Avatar({
  user,
  uid,
  name,
  size = 32,
  presence,
  src,
  className = "",
}: {
  user?: UserProfile | null;
  uid?: string;
  name?: string;
  size?: number;
  presence?: PresenceState;
  /** Overrides the thumbnail (e.g. a full-size image or a local preview). */
  src?: string | null;
  className?: string;
}) {
  const hidden = user?.status === "deleting";
  const seed = user?.uid ?? uid ?? name ?? "?";
  const label = name ?? visibleName(user);
  const preset = hidden ? null : presetFor(user?.avatarPreset);
  const image = hidden ? null : src ?? user?.avatarThumb ?? null;
  const [a, b] = preset?.colors ?? (hidden ? ["#3a3d4a", "#1d1f29"] : hashColors(seed));
  return (
    <div className={`avatar ${className}`} style={{ width: size, height: size, fontSize: Math.round(size * (preset ? 0.46 : 0.38)) }}>
      <div className="face" style={{ background: `linear-gradient(135deg, ${a}, ${b})` }}>
        {image ? <img src={image} alt="" draggable={false} /> : preset ? <span className="glyph">{preset.glyph}</span> : hidden ? "?" : initials(label)}
      </div>
      {presence && <span className={`dot ${presence}`} />}
    </div>
  );
}

/** A display name in the user's chosen font and color/gradient. */
export function StyledName({ user, size, className = "", fallback }: { user: UserProfile | null | undefined; size?: number; className?: string; fallback?: string }) {
  if (!user) return <span className={`styled-name ${className}`}>{fallback ?? "Unknown user"}</span>;
  if (user.status === "deleting") return <span className={`styled-name muted ${className}`}>Deleted account</span>;
  return (
    <span className={`styled-name ${className}`} style={nameStyleCss(user.nameStyle, size)}>
      {user.displayName}
    </span>
  );
}

export function NameTagChip({ tag, size = "sm", onClick }: { tag: NameTag; size?: "sm" | "md" | "lg"; onClick?: (e: MouseEvent) => void }) {
  return (
    <span className={`name-tag ${size} ${onClick ? "clickable" : ""}`} style={tagCss(tag)} onClick={onClick} title={`${tag.text} name tag`}>
      {tag.icon && <span className="ti">{tag.icon}</span>}
      {tag.text}
    </span>
  );
}

export function BadgeRow({ badges, size = 14 }: { badges: string[]; size?: number }) {
  if (!badges.length) return null;
  return (
    <span className="badges-row">
      {badges.map((b) =>
        BADGES[b] ? (
          <span key={b} className="u-badge" title={BADGES[b].label} style={{ fontSize: size }}>
            {BADGES[b].icon}
          </span>
        ) : null,
      )}
    </span>
  );
}

/** `[DisplayName] [NameTag]` with optional badges, used in messages and lists. */
export function UserName({
  user,
  size,
  showTag = true,
  showBadges = true,
  onClick,
  style,
  after,
}: {
  user: UserProfile | null | undefined;
  size?: number;
  showTag?: boolean;
  showBadges?: boolean;
  onClick?: (e: MouseEvent) => void;
  style?: CSSProperties;
  after?: ReactNode;
}) {
  const visible = user && user.status !== "deleting";
  return (
    <span className={`user-name ${onClick ? "clickable" : ""}`} onClick={onClick} style={style}>
      <StyledName user={user} size={size} />
      {visible && showTag && user.equippedTag && <NameTagChip tag={user.equippedTag} />}
      {visible && showBadges && <BadgeRow badges={user.badges} size={13} />}
      {after}
    </span>
  );
}

/** Animated entrance ring used on profile cards. */
export function AvatarFrame({ children, colors }: { children: ReactNode; colors: string[] }) {
  return (
    <motion.div
      className="avatar-frame"
      style={{ background: `conic-gradient(from 0deg, ${[...colors, colors[0]].join(", ")})` }}
      initial={{ scale: 0.6, rotate: -40, opacity: 0 }}
      animate={{ scale: 1, rotate: 0, opacity: 1 }}
      transition={{ type: "spring", stiffness: 320, damping: 22, delay: 0.08 }}
    >
      {children}
    </motion.div>
  );
}
