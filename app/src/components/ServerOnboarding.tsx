import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useState } from "react";
import { setPref, usePrefs } from "../lib/prefs";
import { updateProfile } from "../lib/profile";
import { DEFAULT_SERVER_PREFS, saveServerPrefs, setMyTags } from "../lib/servers";
import type { CustomEmoji, Role, Server, ServerMember, ServerNotifyLevel, ServerOnboarding, ServerPrefs, UserProfile } from "../lib/types";
import { NameTagChip } from "./Avatar";
import { CustomEmojiImg } from "./EmojiPicker";
import { BellIcon, CheckIcon, PaletteIcon, TagIcon, UsersIcon } from "./Icons";
import { Modal, ServerIcon } from "./Modals";
import { useToast } from "./Toasts";
import { gradientCss } from "../theme/themes";

type Step = "roles" | "notify" | "custom";

const NOTIFY: { id: ServerNotifyLevel; label: string; desc: string }[] = [
  { id: "all", label: "All messages", desc: "Notify me about every new message in channels I can read." },
  { id: "announcements", label: "Announcements & events only", desc: "Only notify me about new posts in announcement channels." },
  { id: "none", label: "Nothing", desc: "Never notify me about this server. Unread counts still show." },
];

/**
 * Runs the server's onboarding the first time someone opens it, and doubles
 * as "My server preferences" afterwards.
 */
export function ServerOnboardingModal({
  open,
  onClose,
  server,
  me,
  member,
  config,
  roles,
  members,
  prefs,
  emojis,
  firstRun,
}: {
  open: boolean;
  onClose: () => void;
  server: Server;
  me: UserProfile;
  member: ServerMember | null;
  config: ServerOnboarding | null;
  roles: Role[];
  members: ServerMember[];
  prefs: ServerPrefs | undefined;
  emojis: CustomEmoji[];
  firstRun: boolean;
}) {
  const toast = useToast();
  const global = usePrefs();
  const options = useMemo(() => (config?.roleOptions ?? []).map((id) => roles.find((r) => r.id === id)).filter((r): r is Role => !!r), [config, roles]);
  const showRoles = !!config?.enabled && config.rolesEnabled && options.length > 0;
  const showNotify = !config?.enabled || config.notificationsEnabled;
  const showCustom = !config?.enabled || config.customizationsEnabled;
  const steps = useMemo(() => (["roles", "notify", "custom"] as Step[]).filter((s) => (s === "roles" ? showRoles : s === "notify" ? showNotify : showCustom)), [showRoles, showNotify, showCustom]);

  const [step, setStep] = useState(0);
  const [tags, setTags] = useState<string[]>([]);
  const [p, setP] = useState<ServerPrefs>(DEFAULT_SERVER_PREFS);
  const [busy, setBusy] = useState(false);
  const tagEquipped = me.equippedTag?.serverId === server.id;

  useEffect(() => {
    if (!open) return;
    setStep(0);
    setTags(member?.tags ?? []);
    setP({ ...DEFAULT_SERVER_PREFS, ...prefs, useTag: prefs ? prefs.useTag : !!server.nameTag && !me.equippedTag });
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const mem of members) if (mem.uid !== me.uid) for (const t of mem.tags) m.set(t, (m.get(t) ?? 0) + 1);
    return m;
  }, [members, me.uid]);
  const max = Math.min(3, Math.max(1, config?.maxRoles ?? 3));

  const toggleTag = (id: string) =>
    setTags((t) => (t.includes(id) ? t.filter((x) => x !== id) : t.length >= max ? (max === 1 ? [id] : t) : [...t, id]));

  async function finish() {
    setBusy(true);
    try {
      if (showRoles && JSON.stringify([...tags].sort()) !== JSON.stringify([...(member?.tags ?? [])].sort())) await setMyTags(server.id, me.uid, tags);
      await saveServerPrefs(me.uid, server.id, { ...p, onboarded: true });
      if (server.nameTag && p.useTag && !tagEquipped) {
        await updateProfile(me.uid, { equippedTag: { serverId: server.id, ...server.nameTag } }).catch(() => {});
      } else if (!p.useTag && tagEquipped) {
        await updateProfile(me.uid, { equippedTag: null }).catch(() => {});
      }
      if (p.notify !== "none" && !global.desktopNotifications) setPref("desktopNotifications", true);
      toast(firstRun ? `Welcome to ${server.name}!` : "Server preferences saved");
      onClose();
    } catch {
      toast("Couldn't save your choices. Try again.", "error");
    } finally {
      setBusy(false);
    }
  }

  const current = steps[step];
  const last = step >= steps.length - 1;

  return (
    <Modal open={open} onClose={() => (firstRun ? void finish() : onClose())} className="modal wide onboarding-modal">
      <div className="ob-head">
        <ServerIcon server={server} size={44} />
        <div>
          <h3>{firstRun ? `Welcome to ${server.name}` : `${server.name} · your preferences`}</h3>
          <p className="sub">{firstRun ? "A few quick choices to set this server up the way you like." : "Change how this server shows up for you."}</p>
        </div>
      </div>
      {steps.length > 1 && (
        <div className="ob-steps">
          {steps.map((s, i) => (
            <button key={s} className={`ob-step ${i === step ? "on" : ""} ${i < step ? "done" : ""}`} onClick={() => setStep(i)}>
              {s === "roles" ? <UsersIcon width={14} height={14} /> : s === "notify" ? <BellIcon width={14} height={14} /> : <PaletteIcon width={14} height={14} />}
              {s === "roles" ? "Roles" : s === "notify" ? "Notifications" : "Customize"}
            </button>
          ))}
        </div>
      )}
      <AnimatePresence mode="wait">
        <motion.div key={current} className="ob-panel" initial={{ opacity: 0, x: 14 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -14 }} transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}>
          {current === "roles" && (
            <>
              <h4>{config?.rolesTitle || "Pick your roles"}</h4>
              <p className="dim small">
                Choose up to {max}. They show next to your name in the member list{tags.length ? ` · ${tags.length}/${max} picked` : ""}.
              </p>
              <div className="ob-roles">
                {options.map((r) => {
                  const on = tags.includes(r.id);
                  const n = counts.get(r.id) ?? 0;
                  return (
                    <motion.button key={r.id} className={`ob-role ${on ? "on" : ""}`} style={{ ["--rc" as string]: r.color }} onClick={() => toggleTag(r.id)} whileTap={{ scale: 0.97 }}>
                      <span className="ob-check">{on && <CheckIcon width={13} height={13} />}</span>
                      {r.icon && <span className="ob-ico">{r.icon}</span>}
                      <span className="ob-name">@{r.name}</span>
                      <span className="ob-count" title={`${n} other ${n === 1 ? "member" : "members"} picked this`}>
                        {n}
                      </span>
                    </motion.button>
                  );
                })}
              </div>
            </>
          )}
          {current === "notify" && (
            <>
              <h4>Notifications</h4>
              <div className="ob-radios">
                {NOTIFY.map((o) => (
                  <label key={o.id} className={`ob-radio ${p.notify === o.id ? "on" : ""}`}>
                    <input type="radio" name="notify" checked={p.notify === o.id} onChange={() => setP({ ...p, notify: o.id })} />
                    <span>
                      <b>{o.label}</b>
                      <span className="dim small">{o.desc}</span>
                    </span>
                  </label>
                ))}
              </div>
              <label className="ob-toggle">
                <input type="checkbox" checked={global.desktopNotifications} onChange={(e) => setPref("desktopNotifications", e.target.checked)} />
                <span>
                  <b>System notifications</b>
                  <span className="dim small">Show native {navigator.userAgent.includes("Mac") ? "macOS" : navigator.userAgent.includes("Linux") ? "Linux" : "Windows"} notifications when Chatify is in the background. On by default.</span>
                </span>
              </label>
            </>
          )}
          {current === "custom" && (
            <>
              <h4>Server customizations</h4>
              <div className="ob-toggles">
                <label className={`ob-toggle ${server.nameTag ? "" : "disabled"}`}>
                  <input type="checkbox" disabled={!server.nameTag} checked={!!server.nameTag && p.useTag} onChange={(e) => setP({ ...p, useTag: e.target.checked })} />
                  <span>
                    <b>
                      <TagIcon width={14} height={14} /> Name Tag {server.nameTag && <NameTagChip tag={server.nameTag} />}
                    </b>
                    <span className="dim small">{server.nameTag ? "Wear this server's tag next to your name everywhere in Chatify." : "This server doesn't have a Name Tag yet."}</span>
                  </span>
                </label>
                <label className={`ob-toggle ${emojis.length ? "" : "disabled"}`}>
                  <input type="checkbox" disabled={!emojis.length} checked={!!emojis.length && p.useEmojis} onChange={(e) => setP({ ...p, useEmojis: e.target.checked })} />
                  <span>
                    <b>Custom emojis</b>
                    <span className="dim small">
                      {emojis.length ? (
                        <span className="ob-emojis">
                          {emojis.slice(0, 8).map((e) => (
                            <CustomEmojiImg key={e.id} id={e.id} name={e.name} size={20} />
                          ))}
                          {emojis.length > 8 && ` +${emojis.length - 8}`}
                        </span>
                      ) : (
                        "This server has no custom emojis yet."
                      )}
                    </span>
                  </span>
                </label>
                <label className={`ob-toggle ${server.theme ? "" : "disabled"}`}>
                  <input type="checkbox" disabled={!server.theme} checked={!!server.theme && p.useTheme} onChange={(e) => setP({ ...p, useTheme: e.target.checked })} />
                  <span>
                    <b>Color theme</b>
                    <span className="dim small">
                      {server.theme ? (
                        <span className="ob-theme">
                          <span className="swatch" style={{ background: gradientCss(server.theme.colors, server.theme.angle) }} /> Use the server's colors while you're in it.
                        </span>
                      ) : (
                        "This server hasn't made a color theme."
                      )}
                    </span>
                  </span>
                </label>
              </div>
            </>
          )}
        </motion.div>
      </AnimatePresence>
      <div className="actions">
        {step > 0 && (
          <button className="btn secondary" onClick={() => setStep((s) => s - 1)}>
            Back
          </button>
        )}
        <span style={{ flex: 1 }} />
        {!firstRun && (
          <button className="btn secondary" onClick={onClose}>
            Cancel
          </button>
        )}
        {last ? (
          <button className="btn primary" disabled={busy} onClick={() => void finish()}>
            {busy ? "Saving…" : firstRun ? "Finish" : "Save"}
          </button>
        ) : (
          <button className="btn primary" onClick={() => setStep((s) => s + 1)}>
            Next
          </button>
        )}
      </div>
    </Modal>
  );
}
