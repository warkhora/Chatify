import { AnimatePresence, motion } from "motion/react";
import { useMemo, useState, type MouseEvent, type ReactNode } from "react";
import { acceptFriend, blockUser, friendState, pairId, removeFriend, sendFriendRequest, unblockUser, useSocial } from "../lib/friends";
import { linkDomain, resolveLink, usePendingLink } from "../lib/links";
import { effectivePresence, PRESENCE_LABEL, usePresences, useUser, useUsers, visibleName } from "../lib/store";
import type { UserProfile } from "../lib/types";
import { Avatar, UserName } from "./Avatar";
import { BlockIcon, ChatBubbleIcon, CheckIcon, LinkIcon, SearchIcon, UserPlusIcon, XIcon } from "./Icons";
import { Modal, PersonRow, usePeopleSearch } from "./Modals";
import { useToast } from "./Toasts";

type Tab = "online" | "all" | "pending" | "blocked" | "add";

const errText = (e: unknown, fallback: string) => (e instanceof Error && !e.message.startsWith("Firebase") ? e.message : fallback);

/** Home → Friends: friends, requests, blocked people, and adding someone by username. */
export function FriendsPanel({ me, onMessage, onOpenProfile }: { me: string; onMessage: (uid: string) => void; onOpenProfile: (uid: string, e: MouseEvent) => void }) {
  const toast = useToast();
  const { friends, blocked } = useSocial();
  const [tab, setTab] = useState<Tab>("online");
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  const entries = useMemo(() => [...friends.values()].map((f) => ({ f, uid: f.members.find((m) => m !== me) ?? me, state: friendState(f, me) })), [friends, me]);
  const accepted = entries.filter((e) => e.state === "friends");
  const incoming = entries.filter((e) => e.state === "incoming");
  const outgoing = entries.filter((e) => e.state === "outgoing");
  const blockedIds = [...blocked];
  const allIds = [...new Set([...entries.map((e) => e.uid), ...blockedIds])];
  const users = useUsers(allIds);
  const presence = usePresences(accepted.map((e) => e.uid));
  const isOnline = (uid: string) => effectivePresence(presence.get(uid)) !== "offline";
  const { results, loading } = usePeopleSearch(tab === "add" ? q : "", [me]);

  const run = (key: string, fn: () => Promise<unknown>, ok: string) => {
    setBusy(key);
    void fn()
      .then(() => toast(ok))
      .catch((e) => toast(errText(e, "That didn't work. Try again."), "error"))
      .finally(() => setBusy(null));
  };

  const shown = tab === "online" ? accepted.filter((e) => isOnline(e.uid)) : tab === "all" ? accepted : [];
  const byName = (a: { uid: string }, b: { uid: string }) => visibleName(users.get(a.uid)).localeCompare(visibleName(users.get(b.uid)));

  const tabs: { id: Tab; label: string; n?: number }[] = [
    { id: "online", label: "Online" },
    { id: "all", label: "All" },
    { id: "pending", label: "Pending", n: incoming.length },
    { id: "blocked", label: "Blocked" },
  ];

  return (
    <section className="chat friends-view">
      <header className="chat-header">
        <span className="title-icon">
          <UserPlusIcon width={18} height={18} />
        </span>
        <span className="title">Friends</span>
        <nav className="tabs-inline">
          {tabs.map((t) => (
            <button key={t.id} className={tab === t.id ? "on" : ""} onClick={() => setTab(t.id)}>
              {t.label}
              {!!t.n && <span className="badge">{t.n}</span>}
            </button>
          ))}
          <button className={`add ${tab === "add" ? "on" : ""}`} onClick={() => setTab("add")}>
            Add friend
          </button>
        </nav>
      </header>
      <div className="friends-body">
        {tab === "add" && (
          <div className="add-friend">
            <h3>Add a friend</h3>
            <p className="dim">Send a friend request by username. You can only message people who are your friends. Messages you send before they accept are held until they do.</p>
            <label className="search-field">
              <SearchIcon width={16} height={16} />
              <input className="input" autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by @username" />
            </label>
            <div className="people">
              {q.trim() && !loading && !results.length && <p className="dim">No one with a username starting with “{q.trim()}”.</p>}
              {results.map((u) => {
                const st = friendState(friends.get(pairId(me, u.uid)), me);
                return (
                  <PersonRow
                    key={u.uid}
                    u={u}
                    onClick={() => {}}
                    right={
                      <span className="row-actions">
                        {blocked.has(u.uid) ? (
                          <span className="dim small">Blocked</span>
                        ) : st === "friends" ? (
                          <span className="dim small">Friends</span>
                        ) : st === "outgoing" ? (
                          <span className="dim small">Request sent</span>
                        ) : st === "incoming" ? (
                          <button className="btn primary slim" disabled={busy === u.uid} onClick={() => run(u.uid, () => acceptFriend(pairId(me, u.uid)), "You're now friends")}>
                            Accept
                          </button>
                        ) : (
                          <button className="btn primary slim" disabled={busy === u.uid} onClick={() => run(u.uid, () => sendFriendRequest(me, u.uid), `Friend request sent to @${u.username}`)}>
                            Send request
                          </button>
                        )}
                      </span>
                    }
                  />
                );
              })}
            </div>
          </div>
        )}

        {(tab === "online" || tab === "all") && (
          <>
            <div className="section-head">
              {tab === "online" ? "Online" : "All friends"} — {shown.length}
            </div>
            {shown.length === 0 && (
              <div className="friends-empty">
                <p>{accepted.length ? "None of your friends are online right now." : "No friends yet. Add someone by their username to start chatting."}</p>
                {!accepted.length && (
                  <button className="btn primary" onClick={() => setTab("add")}>
                    Add friend
                  </button>
                )}
              </div>
            )}
            {[...shown].sort(byName).map((e) => (
              <FriendRow key={e.uid} uid={e.uid} user={users.get(e.uid)} presence={effectivePresence(presence.get(e.uid))} onOpenProfile={onOpenProfile}>
                <button className="icon-btn" title="Message" onClick={() => onMessage(e.uid)}>
                  <ChatBubbleIcon />
                </button>
                <button className="icon-btn danger" title="Remove friend" disabled={busy === e.uid} onClick={() => run(e.uid, () => removeFriend(e.f.id), "Removed from friends")}>
                  <XIcon />
                </button>
              </FriendRow>
            ))}
          </>
        )}

        {tab === "pending" && (
          <>
            <div className="section-head">Incoming — {incoming.length}</div>
            {incoming.length === 0 && <p className="dim pad">No friend requests waiting for you.</p>}
            {incoming.map((e) => (
              <FriendRow key={e.uid} uid={e.uid} user={users.get(e.uid)} sub="Wants to be your friend" onOpenProfile={onOpenProfile}>
                <button className="icon-btn ok" title="Accept" disabled={busy === e.uid} onClick={() => run(e.uid, () => acceptFriend(e.f.id), "You're now friends")}>
                  <CheckIcon />
                </button>
                <button className="icon-btn danger" title="Decline" disabled={busy === e.uid} onClick={() => run(e.uid, () => removeFriend(e.f.id), "Request declined")}>
                  <XIcon />
                </button>
                <button className="icon-btn danger" title="Block" disabled={busy === e.uid} onClick={() => run(e.uid, () => blockUser(me, e.uid), "Blocked")}>
                  <BlockIcon />
                </button>
              </FriendRow>
            ))}
            <div className="section-head">Sent — {outgoing.length}</div>
            {outgoing.length === 0 && <p className="dim pad">You have no requests waiting.</p>}
            {outgoing.map((e) => (
              <FriendRow key={e.uid} uid={e.uid} user={users.get(e.uid)} sub="Request sent · messages you send are held until they accept" onOpenProfile={onOpenProfile}>
                <button className="icon-btn" title="Open chat" onClick={() => onMessage(e.uid)}>
                  <ChatBubbleIcon />
                </button>
                <button className="icon-btn danger" title="Cancel request" disabled={busy === e.uid} onClick={() => run(e.uid, () => removeFriend(e.f.id), "Friend request cancelled")}>
                  <XIcon />
                </button>
              </FriendRow>
            ))}
          </>
        )}

        {tab === "blocked" && (
          <>
            <div className="section-head">Blocked — {blockedIds.length}</div>
            {blockedIds.length === 0 && <p className="dim pad">You haven't blocked anyone.</p>}
            {blockedIds.map((uid) => (
              <FriendRow key={uid} uid={uid} user={users.get(uid)} sub="Can't message you, befriend you, or see you typing" onOpenProfile={onOpenProfile}>
                <button className="btn secondary slim" disabled={busy === uid} onClick={() => run(uid, () => unblockUser(me, uid), "Unblocked")}>
                  Unblock
                </button>
              </FriendRow>
            ))}
          </>
        )}
      </div>
    </section>
  );
}

function FriendRow({
  uid,
  user,
  presence,
  sub,
  onOpenProfile,
  children,
}: {
  uid: string;
  user: UserProfile | undefined;
  presence?: ReturnType<typeof effectivePresence>;
  sub?: string;
  onOpenProfile: (uid: string, e: MouseEvent) => void;
  children: ReactNode;
}) {
  return (
    <motion.div className="friend-row" layout initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}>
      <button className="fr-who" onClick={(e) => onOpenProfile(uid, e)}>
        <Avatar user={user} uid={uid} size={36} presence={presence} />
        <span className="fr-text">
          <UserName user={user} />
          <span className="dim small">{sub ?? (presence ? `${PRESENCE_LABEL[presence]}${user?.statusText ? ` · ${user.statusText}` : ""}` : `@${user?.username ?? "…"}`)}</span>
        </span>
      </button>
      <span className="fr-actions">{children}</span>
    </motion.div>
  );
}

/**
 * Shown instead of a DM's messages when we aren't friends yet: the other
 * person asked (accept/decline), or nobody has (send a request).
 */
export function DmGate({ me, other, header }: { me: string; other: string; header: ReactNode }) {
  const toast = useToast();
  const { friends, blocked } = useSocial();
  const user = useUser(other);
  const state = friendState(friends.get(pairId(me, other)), me);
  const [busy, setBusy] = useState(false);
  const run = (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    void fn()
      .then(() => toast(ok))
      .catch((e) => toast(errText(e, "That didn't work. Try again."), "error"))
      .finally(() => setBusy(false));
  };
  const name = visibleName(user);
  return (
    <section className="chat dm-gate">
      <header className="chat-header">{header}</header>
      <div className="gate-body">
        <motion.div className="gate-card" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}>
          <Avatar user={user} uid={other} size={72} />
          <h2>{name}</h2>
          {blocked.has(other) ? (
            <>
              <p>You blocked {name}. Unblock them to send a friend request.</p>
              <button className="btn secondary" disabled={busy} onClick={() => run(() => unblockUser(me, other), "Unblocked")}>
                Unblock
              </button>
            </>
          ) : state === "incoming" ? (
            <>
              <p>
                {name} sent you a friend request. Accept it to read anything they've already sent and to start chatting.
              </p>
              <div className="row-inline center">
                <button className="btn primary" disabled={busy} onClick={() => run(() => acceptFriend(pairId(me, other)), "You're now friends")}>
                  Accept
                </button>
                <button className="btn secondary" disabled={busy} onClick={() => run(() => removeFriend(pairId(me, other)), "Request declined")}>
                  Decline
                </button>
                <button className="btn danger" disabled={busy} onClick={() => run(() => blockUser(me, other), "Blocked")}>
                  Block
                </button>
              </div>
            </>
          ) : (
            <>
              <p>Direct messages are for friends. Send {name} a friend request; you can write to them right away and they'll get your messages when they accept.</p>
              <button className="btn primary" disabled={busy} onClick={() => run(() => sendFriendRequest(me, other), "Friend request sent")}>
                <UserPlusIcon width={16} height={16} /> Send friend request
              </button>
            </>
          )}
        </motion.div>
      </div>
    </section>
  );
}

/** "Leave Chatify?" confirmation for links people post. */
export function LinkGuard() {
  const url = usePendingLink();
  const [trust, setTrust] = useState(false);
  const domain = url ? linkDomain(url) : "";
  return (
    <Modal open={!!url} onClose={() => (setTrust(false), resolveLink(false))} className="modal link-guard">
      <AnimatePresence>
        {url && (
          <>
            <div className="lg-icon">
              <LinkIcon width={22} height={22} />
            </div>
            <h3>Open this link?</h3>
            <p className="sub">This link leaves Chatify and opens in your browser. Make sure you trust where it goes.</p>
            <div className="lg-url" title={url}>
              <b>{domain}</b>
              <span>{url}</span>
            </div>
            <label className="check">
              <input type="checkbox" checked={trust} onChange={(e) => setTrust(e.target.checked)} />
              <span>Always trust links to {domain} in Chatify</span>
            </label>
            <div className="actions">
              <button className="btn secondary" onClick={() => (setTrust(false), resolveLink(false))}>
                Go back
              </button>
              <button className="btn primary" autoFocus onClick={() => (resolveLink(true, trust), setTrust(false))}>
                Continue
              </button>
            </div>
          </>
        )}
      </AnimatePresence>
    </Modal>
  );
}
