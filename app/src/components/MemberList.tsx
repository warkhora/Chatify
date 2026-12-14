import { motion } from "motion/react";
import { useMemo, type MouseEvent } from "react";
import { effectivePresence, usePresences, useUsers } from "../lib/store";
import type { ServerRole } from "../lib/types";
import { Avatar, UserName } from "./Avatar";

const ROLE_LABEL: Record<ServerRole, string> = { owner: "Owner", admin: "Admins", moderator: "Moderators", member: "Members" };
const ROLE_ORDER: ServerRole[] = ["owner", "admin", "moderator", "member"];

export function MemberList({ members, onOpenProfile }: { members: { uid: string; role?: ServerRole }[]; onOpenProfile: (uid: string, e: MouseEvent) => void }) {
  const capped = members.slice(0, 300);
  const ids = capped.map((m) => m.uid);
  const users = useUsers(ids);
  const presence = usePresences(ids);

  const sections = useMemo(() => {
    const hasRoles = capped.some((m) => m.role && m.role !== "member");
    const online = (uid: string) => effectivePresence(presence.get(uid)) !== "offline";
    const byName = (a: string, b: string) => (users.get(a)?.displayName ?? "").localeCompare(users.get(b)?.displayName ?? "");
    const out: { label: string; uids: string[] }[] = [];
    if (hasRoles) {
      for (const r of ROLE_ORDER.slice(0, 3)) {
        const list = capped.filter((m) => m.role === r).map((m) => m.uid).sort(byName);
        if (list.length) out.push({ label: ROLE_LABEL[r], uids: list });
      }
      const rest = capped.filter((m) => !m.role || m.role === "member").map((m) => m.uid);
      const on = rest.filter(online).sort(byName);
      const off = rest.filter((u) => !online(u)).sort(byName);
      if (on.length) out.push({ label: "Online", uids: on });
      if (off.length) out.push({ label: "Offline", uids: off });
    } else {
      const on = ids.filter(online).sort(byName);
      const off = ids.filter((u) => !online(u)).sort(byName);
      if (on.length) out.push({ label: "Online", uids: on });
      if (off.length) out.push({ label: "Offline", uids: off });
    }
    return out;
  }, [capped, ids, users, presence]);

  return (
    <motion.aside className="members glass specular" initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 16 }} transition={{ type: "spring", stiffness: 420, damping: 36 }}>
      <div className="scroll">
        {sections.map((s) => (
          <div key={s.label}>
            <div className="section-head">
              {s.label} — {s.uids.length}
            </div>
            {s.uids.map((uid) => {
              const u = users.get(uid);
              const st = effectivePresence(presence.get(uid));
              return (
                <button key={uid} className={`member ${st === "offline" ? "off" : ""}`} onClick={(e) => onOpenProfile(uid, e)}>
                  <Avatar user={u} uid={uid} size={32} presence={st} />
                  <span className="mi">
                    <UserName user={u} showBadges={false} />
                    {u?.statusText && u.status !== "deleting" && <span className="ms">{u.statusText}</span>}
                  </span>
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </motion.aside>
  );
}
