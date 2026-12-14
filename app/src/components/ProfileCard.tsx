import { doc, onSnapshot } from "firebase/firestore";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useState } from "react";
import { db } from "../lib/firebase";
import { blockUser, loadUserMedia, unblockUser } from "../lib/profile";
import { toServer, watchServerIds } from "../lib/servers";
import { effectivePresence, useLiveDocs, usePresence, useUser } from "../lib/store";
import { bannerCss } from "../lib/style";
import { Avatar, AvatarFrame, BadgeRow, NameTagChip, StyledName } from "./Avatar";
import { CopyIcon, EditIcon, FlagIcon, LockIcon, XIcon } from "./Icons";
import { ServerIcon } from "./Modals";
import { useToast } from "./Toasts";
import { BADGES } from "../lib/admin";
import { dateFormat } from "../lib/format";

const since = dateFormat({ month: "long", year: "numeric" });

export function ProfileDrawer({
  uid,
  me,
  myServerIds,
  onClose,
  onOpenServer,
  onMessage,
  onReport,
  onEditProfile,
}: {
  uid: string | null;
  me: string;
  myServerIds: string[];
  onClose: () => void;
  onOpenServer: (sid: string) => void;
  onMessage: (uid: string) => void;
  onReport: (uid: string) => void;
  onEditProfile: () => void;
}) {
  useEffect(() => {
    if (!uid) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [uid, onClose]);

  return (
    <AnimatePresence>
      {uid && (
        <>
          <motion.div key="pd-scrim" className="drawer-scrim" onClick={onClose} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} />
          <motion.aside
            key={`pd-${uid}`}
            className="profile-drawer glass specular"
            initial={{ x: 420, opacity: 0.4 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: 420, opacity: 0 }}
            transition={{ type: "spring", stiffness: 380, damping: 38 }}
          >
            <ProfileBody uid={uid} me={me} myServerIds={myServerIds} onClose={onClose} onOpenServer={onOpenServer} onMessage={onMessage} onReport={onReport} onEditProfile={onEditProfile} />
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}

function ProfileBody({
  uid,
  me,
  myServerIds,
  onClose,
  onOpenServer,
  onMessage,
  onReport,
  onEditProfile,
}: {
  uid: string;
  me: string;
  myServerIds: string[];
  onClose: () => void;
  onOpenServer: (sid: string) => void;
  onMessage: (uid: string) => void;
  onReport: (uid: string) => void;
  onEditProfile: () => void;
}) {
  const toast = useToast();
  const user = useUser(uid);
  const presence = usePresence(uid);
  const [fullAvatar, setFullAvatar] = useState<string | null>(null);
  const [bannerImage, setBannerImage] = useState<string | null>(null);
  const [serverIds, setServerIds] = useState<string[]>([]);
  const [blocked, setBlocked] = useState(false);
  const isMe = uid === me;
  const hidden = user?.status === "deleting";

  useEffect(() => watchServerIds(uid, setServerIds), [uid]);
  useEffect(() => (isMe ? undefined : onSnapshot(doc(db, "users", me, "blocked", uid), (s) => setBlocked(s.exists()), () => {})), [uid, me, isMe]);
  useEffect(() => {
    setFullAvatar(null);
    if (user && user.avatarVersion > 0 && user.avatarThumb && !hidden) void loadUserMedia(uid, "avatar", user.avatarVersion).then(setFullAvatar);
  }, [uid, user?.avatarVersion, user?.avatarThumb, hidden]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    setBannerImage(null);
    if (user?.banner.type === "image" && !hidden) void loadUserMedia(uid, "banner", user.banner.version).then(setBannerImage);
  }, [uid, user?.banner.type, user?.banner.version, hidden]); // eslint-disable-line react-hooks/exhaustive-deps

  const servers = useLiveDocs(serverIds.map((s) => `servers/${s}`), toServer);
  const ordered = useMemo(() => {
    const mine = new Set(myServerIds);
    return serverIds
      .map((id) => servers.get(id))
      .filter((s): s is NonNullable<typeof s> => !!s && !s.suspended)
      .sort((a, b) => Number(mine.has(b.id)) - Number(mine.has(a.id)));
  }, [serverIds, servers, myServerIds]);
  const mutualCount = ordered.filter((s) => myServerIds.includes(s.id)).length;

  if (user === undefined) return <div className="pd-loading"><span className="spinner" /></div>;
  if (user === null) {
    return (
      <div className="pd-empty">
        <button className="icon-btn pd-close" onClick={onClose} aria-label="Close">
          <XIcon />
        </button>
        <p>This account no longer exists.</p>
      </div>
    );
  }

  const st = effectivePresence(presence);
  const frameColors = user.nameStyle.colors.length > 1 ? user.nameStyle.colors : user.banner.colors.length > 1 ? user.banner.colors : ["#7c5cff", "#22d3ee", "#f472b6"];

  return (
    <div className="pd">
      <div className="pd-banner" style={bannerImage ? { backgroundImage: `url(${bannerImage})` } : bannerCss(user.banner)}>
        <motion.div className="pd-shine" initial={{ x: "-120%" }} animate={{ x: "120%" }} transition={{ duration: 1.4, ease: [0.22, 1, 0.36, 1], delay: 0.15 }} />
        <button className="icon-btn pd-close" onClick={onClose} aria-label="Close profile">
          <XIcon />
        </button>
      </div>
      <div className="pd-avatar">
        <AvatarFrame colors={frameColors}>
          <Avatar user={user} size={96} src={fullAvatar} presence={hidden ? undefined : st} />
        </AvatarFrame>
      </div>
      <motion.div className="pd-body" initial="hide" animate="show" variants={{ show: { transition: { staggerChildren: 0.05, delayChildren: 0.12 } } }}>
        <motion.div className="pd-name" variants={item}>
          <StyledName user={user} size={26} />
          {!hidden && user.equippedTag && <NameTagChip tag={user.equippedTag} size="md" />}
        </motion.div>
        <motion.div className="pd-handle" variants={item}>
          {hidden ? "This account is scheduled for deletion." : `@${user.username}`}
          {!hidden && (
            <button
              className="icon-btn"
              title="Copy username"
              onClick={() => void navigator.clipboard.writeText(`@${user.username}`).then(() => toast("Username copied"))}
            >
              <CopyIcon width={14} height={14} />
            </button>
          )}
        </motion.div>
        {user.status === "banned" && (
          <motion.div className="pd-banned" variants={item}>
            <LockIcon width={14} height={14} /> This account is suspended.
          </motion.div>
        )}
        {!hidden && user.badges.length > 0 && (
          <motion.div className="pd-badges" variants={item}>
            {user.badges.filter((b) => BADGES[b]).map((b) => (
              <span key={b} className="pd-badge">
                <BadgeRow badges={[b]} size={14} /> {BADGES[b].label}
              </span>
            ))}
          </motion.div>
        )}
        {!hidden && (user.statusText || user.bio) && (
          <motion.div className="pd-section" variants={item}>
            {user.statusText && <div className="pd-status">{user.statusText}</div>}
            {user.bio && <p className="pd-bio">{user.bio}</p>}
          </motion.div>
        )}
        {!hidden && (
          <motion.div className="pd-section" variants={item}>
            <div className="pd-label">
              Servers {ordered.length > 0 && <span className="dim">· {isMe ? ordered.length : `${mutualCount} mutual`}</span>}
            </div>
            {ordered.length === 0 ? (
              <p className="dim">{isMe ? "You haven't joined any servers yet." : "No public servers."}</p>
            ) : (
              <div className="pd-servers">
                {ordered.map((s) => {
                  const joined = myServerIds.includes(s.id);
                  return (
                    <motion.button
                      key={s.id}
                      className={`pd-server ${joined ? "" : "locked"}`}
                      whileHover={{ y: -2 }}
                      whileTap={{ scale: 0.96 }}
                      title={joined ? `Open ${s.name}` : `${s.name} — you need an invite to join`}
                      onClick={() => {
                        if (joined) {
                          onOpenServer(s.id);
                          onClose();
                        } else toast(`You need an invite to join ${s.name}.`);
                      }}
                    >
                      <ServerIcon server={s} size={34} />
                      <span className="nm">{s.name}</span>
                      {s.nameTag && <NameTagChip tag={s.nameTag} />}
                      {joined && !isMe && <span className="mutual">Mutual</span>}
                    </motion.button>
                  );
                })}
              </div>
            )}
          </motion.div>
        )}
        {user.createdAt && !hidden && (
          <motion.div className="pd-section dim small" variants={item}>
            Member since {since.format(user.createdAt.toDate())}
          </motion.div>
        )}
        <motion.div className="pd-actions" variants={item}>
          {isMe ? (
            <button className="btn primary" onClick={onEditProfile}>
              <EditIcon width={16} height={16} /> Edit profile
            </button>
          ) : (
            !hidden && (
              <>
                <button className="btn primary" onClick={() => onMessage(uid)} disabled={blocked}>
                  Message
                </button>
                <button
                  className="btn secondary"
                  onClick={() =>
                    void (blocked ? unblockUser(me, uid) : blockUser(me, uid))
                      .then(() => toast(blocked ? "Unblocked" : "Blocked. They can't message you anymore."))
                      .catch(() => toast("Couldn't update your block list.", "error"))
                  }
                >
                  {blocked ? "Unblock" : "Block"}
                </button>
                <button className="icon-btn big" title="Report user" onClick={() => onReport(uid)}>
                  <FlagIcon />
                </button>
              </>
            )
          )}
        </motion.div>
      </motion.div>
    </div>
  );
}

const item = { hide: { opacity: 0, y: 10 }, show: { opacity: 1, y: 0, transition: { duration: 0.42, ease: [0.22, 1, 0.36, 1] as const } } };
