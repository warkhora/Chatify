import { motion } from "motion/react";
import { useMemo, type MouseEvent } from "react";
import { effectivePresence, usePresences, useUsers } from "../lib/store";
import type { Role } from "../lib/types";
import { Avatar, UserName } from "./Avatar";

export interface MemberEntry {
  uid: string;
  /** Role shown as the member's section (servers only). */
  role?: Role;
  /** Onboarding picks, shown as small chips. */
  tags?: string[];
}

/**
 * Members grouped like Discord: every role ranked above Member gets its own
 * section (highest rank first), everyone else is split into Online / Offline.
 */
export function MemberList({ members, roles, onOpenProfile }: { members: MemberEntry[]; roles?: Map<string, Role>; onOpenProfile: (uid: string, e: MouseEvent) => void }) {
  const capped = members.slice(0, 300);
  const ids = capped.map((m) => m.uid);
  const users = useUsers(ids);
  const presence = usePresences(ids);

  const sections = useMemo(() => {
    const online = (uid: string) => effectivePresence(presence.get(uid)) !== "offline";
    const byName = (a: MemberEntry, b: MemberEntry) => (users.get(a.uid)?.displayName ?? "").localeCompare(users.get(b.uid)?.displayName ?? "");
    const out: { key: string; label: string; color?: string; list: MemberEntry[] }[] = [];
    const ranked = capped.filter((m) => m.role && m.role.rank > 1);
    const byRole = new Map<string, { role: Role; list: MemberEntry[] }>();
    for (const m of ranked) {
      const g = byRole.get(m.role!.id) ?? { role: m.role!, list: [] };
      g.list.push(m);
      byRole.set(m.role!.id, g);
    }
    for (const g of [...byRole.values()].sort((a, b) => b.role.rank - a.role.rank)) {
      out.push({ key: `r-${g.role.id}`, label: g.role.name, color: g.role.color, list: g.list.sort(byName) });
    }
    const rest = capped.filter((m) => !m.role || m.role.rank <= 1);
    const on = rest.filter((m) => online(m.uid)).sort(byName);
    const off = rest.filter((m) => !online(m.uid)).sort(byName);
    if (on.length) out.push({ key: "on", label: "Online", list: on });
    if (off.length) out.push({ key: "off", label: "Offline", list: off });
    return out;
  }, [capped, users, presence]);

  return (
    <motion.aside className="members" initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 16 }} transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}>
      <div className="scroll">
        {sections.map((s) => (
          <div key={s.key}>
            <div className="section-head" style={s.color ? { color: s.color } : undefined}>
              {s.label} — {s.list.length}
            </div>
            {s.list.map((m) => {
              const u = users.get(m.uid);
              const st = effectivePresence(presence.get(m.uid));
              return (
                <button key={m.uid} className={`member ${st === "offline" ? "off" : ""}`} onClick={(e) => onOpenProfile(m.uid, e)}>
                  <Avatar user={u} uid={m.uid} size={32} presence={st} />
                  <span className="mi">
                    <UserName user={u} showBadges={false} style={m.role && m.role.rank > 1 ? { color: m.role.color } : undefined} />
                    {m.tags && m.tags.length > 0 && roles ? (
                      <span className="ms tags">
                        {m.tags
                          .map((t) => roles.get(t))
                          .filter((r): r is Role => !!r)
                          .map((r) => (
                            <span key={r.id} className="tag-chip" style={{ ["--tc" as string]: r.color }}>
                              @{r.name}
                            </span>
                          ))}
                      </span>
                    ) : (
                      u?.statusText && u.status !== "deleting" && <span className="ms">{u.statusText}</span>
                    )}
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
