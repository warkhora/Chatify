import type { User } from "firebase/auth";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { AVATAR_FULL, AVATAR_THUMB, BANNER_IMAGE, compressImage, pickImageFile } from "../lib/images";
import { completeOnboarding, isUsernameAvailable, normalizeUsername, suggestUsernames, validateUsername } from "../lib/profile";
import { DEFAULT_BANNER } from "../lib/store";
import { AVATAR_PRESETS, NAME_FONTS, bannerCss, fontFor } from "../lib/style";
import type { BannerSpec, NameStyle, UserProfile } from "../lib/types";
import { Avatar, StyledName } from "./Avatar";
import { GradientEditor } from "./GradientEditor";
import { ArrowLeftIcon, CheckIcon, ImageIcon } from "./Icons";

const EASE = [0.22, 1, 0.36, 1] as const;
type Check = { state: "idle" | "checking" | "ok" | "taken" | "invalid" | "error"; msg: string };

const STEPS = ["Username", "Display name", "Avatar & banner"];

export function Onboarding({ user, onDone, onSignOut }: { user: User; onDone: () => void; onSignOut: () => void }) {
  const [step, setStep] = useState(0);
  const [dir, setDir] = useState(1);

  const seed = user.displayName || user.email?.split("@")[0] || "";
  const [username, setUsername] = useState("");
  const [check, setCheck] = useState<Check>({ state: "idle", msg: "" });
  const [suggestions, setSuggestions] = useState<string[]>([]);

  const [displayName, setDisplayName] = useState(seed.slice(0, 32));
  const [nameStyle, setNameStyle] = useState<NameStyle>({ font: "system", colors: ["#f4f5fb"], angle: 90 });
  const [bio, setBio] = useState("");

  const [preset, setPreset] = useState<string | null>(AVATAR_PRESETS[Math.floor(Math.random() * 8)].id);
  const [avatar, setAvatar] = useState<{ full: string; thumb: string } | null>(null);
  const [banner, setBanner] = useState<BannerSpec>({ ...DEFAULT_BANNER, colors: ["#7c5cff", "#22d3ee", "#f472b6"] });
  const [bannerImage, setBannerImage] = useState<string | null>(null);
  const [busy, setBusy] = useState<"" | "avatar" | "banner" | "finish">("");
  const [error, setError] = useState("");

  /* ----- Live username check ----- */
  const checkSeq = useRef(0);
  useEffect(() => {
    void suggestUsernames(seed).then(setSuggestions).catch(() => {});
  }, [seed]);

  useEffect(() => {
    const name = normalizeUsername(username);
    if (!name) return setCheck({ state: "idle", msg: "" });
    const invalid = validateUsername(name);
    if (invalid) return setCheck({ state: "invalid", msg: invalid });
    setCheck({ state: "checking", msg: "Checking availability…" });
    const seq = ++checkSeq.current;
    const t = setTimeout(() => {
      isUsernameAvailable(name, user.uid)
        .then((free) => seq === checkSeq.current && setCheck(free ? { state: "ok", msg: `@${name} is available` } : { state: "taken", msg: `@${name} is already taken` }))
        .catch(() => seq === checkSeq.current && setCheck({ state: "error", msg: "Couldn't check right now. Try again." }));
    }, 350);
    return () => clearTimeout(t);
  }, [username, user.uid]);

  const preview: UserProfile = useMemo(
    () => ({
      uid: user.uid,
      username: normalizeUsername(username) || "username",
      displayName: displayName.trim() || "Your name",
      nameStyle,
      bio,
      statusText: "",
      avatarThumb: avatar?.thumb ?? null,
      avatarPreset: avatar ? null : preset,
      avatarVersion: 0,
      banner,
      equippedTag: null,
      badges: [],
      status: "active",
      dmPolicy: "everyone",
    }),
    [user.uid, username, displayName, nameStyle, bio, avatar, preset, banner],
  );

  const canNext = step === 0 ? check.state === "ok" : step === 1 ? displayName.trim().length >= 1 : true;

  function go(n: number) {
    setDir(n > step ? 1 : -1);
    setError("");
    setStep(n);
  }

  async function uploadAvatar() {
    const f = await pickImageFile();
    if (!f) return;
    setBusy("avatar");
    setError("");
    try {
      const [full, thumb] = await Promise.all([compressImage(f, AVATAR_FULL), compressImage(f, AVATAR_THUMB)]);
      setAvatar({ full: full.dataUrl, thumb: thumb.dataUrl });
    } catch (e) {
      setError(e instanceof Error ? e.message : "That image couldn't be used.");
    } finally {
      setBusy("");
    }
  }

  async function uploadBanner() {
    const f = await pickImageFile();
    if (!f) return;
    setBusy("banner");
    setError("");
    try {
      const img = await compressImage(f, BANNER_IMAGE);
      setBannerImage(img.dataUrl);
    } catch (e) {
      setError(e instanceof Error ? e.message : "That image couldn't be used.");
    } finally {
      setBusy("");
    }
  }

  async function finish() {
    setBusy("finish");
    setError("");
    try {
      const name = normalizeUsername(username);
      if (!(await isUsernameAvailable(name, user.uid))) {
        setCheck({ state: "taken", msg: `@${name} was just taken. Pick another.` });
        go(0);
        return;
      }
      await completeOnboarding(
        user,
        {
          username: name,
          displayName,
          nameStyle,
          bio,
          avatarPreset: preset,
          avatarFull: avatar?.full ?? null,
          avatarThumb: avatar?.thumb ?? null,
          banner,
          bannerImage,
        },
      );
      onDone();
    } catch (e) {
      const code = (e as { code?: string }).code;
      setError(code === "permission-denied" ? "That username can't be used. Try a different one." : "Couldn't save your profile. Check your connection and try again.");
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="onboarding">
      <motion.div className="ob-card glass specular" initial={{ opacity: 0, y: 24, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ duration: 0.6, ease: EASE }}>
        <div className="ob-head">
          <div className="ob-steps">
            {STEPS.map((s, i) => (
              <button key={s} className={`ob-step ${i === step ? "active" : ""} ${i < step ? "done" : ""}`} onClick={() => i < step && go(i)} disabled={i > step}>
                <span className="n">{i < step ? <CheckIcon width={12} height={12} /> : i + 1}</span>
                {s}
                {i === step && <motion.span layoutId="ob-pill" className="ob-pill" transition={{ type: "spring", stiffness: 500, damping: 38 }} />}
              </button>
            ))}
          </div>
          <button className="link-btn subtle" onClick={onSignOut}>
            Sign out
          </button>
        </div>

        <div className="ob-body">
          <div className="ob-form">
            <AnimatePresence mode="wait" custom={dir}>
              <motion.div
                key={step}
                custom={dir}
                initial={{ opacity: 0, x: dir * 36 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: dir * -36 }}
                transition={{ duration: 0.38, ease: EASE }}
              >
                {step === 0 && (
                  <>
                    <h2>Pick your username</h2>
                    <p className="sub">It's unique to you, and it's how people find you. You can change it later in Settings.</p>
                    <div className={`username-field ${check.state}`}>
                      <span className="at">@</span>
                      <input
                        autoFocus
                        className="input"
                        value={username}
                        maxLength={20}
                        placeholder="your.name"
                        spellCheck={false}
                        onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/\s/g, ""))}
                        onKeyDown={(e) => e.key === "Enter" && canNext && go(1)}
                      />
                      <span className="state-icon">{check.state === "checking" ? <span className="spinner" /> : check.state === "ok" ? <CheckIcon width={16} height={16} /> : null}</span>
                    </div>
                    <p className={`check-msg ${check.state}`}>{check.msg || "3–20 characters: lowercase letters, numbers, _ and ."}</p>
                    {suggestions.length > 0 && (
                      <div className="suggest">
                        <span>Suggestions:</span>
                        {suggestions.map((s) => (
                          <button key={s} className="chip-btn" onClick={() => setUsername(s)}>
                            @{s}
                          </button>
                        ))}
                      </div>
                    )}
                  </>
                )}

                {step === 1 && (
                  <>
                    <h2>Style your display name</h2>
                    <p className="sub">Your display name doesn't need to be unique. Pick a font and a color or gradient. It shows everywhere you appear.</p>
                    <div className="field">
                      <label htmlFor="ob-dn">Display name</label>
                      <input id="ob-dn" className="input" autoFocus value={displayName} maxLength={32} onChange={(e) => setDisplayName(e.target.value)} />
                    </div>
                    <div className="field">
                      <label>Font</label>
                      <div className="font-grid">
                        {NAME_FONTS.map((f) => (
                          <button key={f.id} className={`font-opt ${nameStyle.font === f.id ? "sel" : ""}`} onClick={() => setNameStyle({ ...nameStyle, font: f.id })} style={{ fontFamily: f.family, fontWeight: f.weight }}>
                            {f.label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="field">
                      <label>Color or gradient (1–4 colors)</label>
                      <GradientEditor
                        compact
                        colors={nameStyle.colors}
                        angle={nameStyle.angle}
                        onColors={(colors) => setNameStyle({ ...nameStyle, colors })}
                        onAngle={(angle) => setNameStyle({ ...nameStyle, angle })}
                      />
                    </div>
                  </>
                )}

                {step === 2 && (
                  <>
                    <h2>Avatar & banner</h2>
                    <p className="sub">Upload your own or pick a default. Big photos are compressed automatically.</p>
                    <div className="field">
                      <label>Avatar</label>
                      <div className="preset-grid">
                        <button className={`preset upload ${avatar ? "sel" : ""}`} onClick={() => void uploadAvatar()} title="Upload a picture">
                          {avatar ? <img src={avatar.thumb} alt="" /> : busy === "avatar" ? <span className="spinner" /> : <ImageIcon width={20} height={20} />}
                        </button>
                        {AVATAR_PRESETS.map((p) => (
                          <button
                            key={p.id}
                            className={`preset ${!avatar && preset === p.id ? "sel" : ""}`}
                            style={{ background: `linear-gradient(135deg, ${p.colors[0]}, ${p.colors[1]})` }}
                            onClick={() => {
                              setAvatar(null);
                              setPreset(p.id);
                            }}
                          >
                            {p.glyph}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="field">
                      <label>
                        Banner
                        <span className="seg">
                          <button className={!bannerImage ? "on" : ""} onClick={() => setBannerImage(null)}>
                            Gradient
                          </button>
                          <button className={bannerImage ? "on" : ""} onClick={() => void uploadBanner()}>
                            {busy === "banner" ? "Compressing…" : "Upload image"}
                          </button>
                        </span>
                      </label>
                      {!bannerImage && (
                        <GradientEditor compact colors={banner.colors} angle={banner.angle} onColors={(colors) => setBanner({ ...banner, colors })} onAngle={(angle) => setBanner({ ...banner, angle })} />
                      )}
                    </div>
                    <div className="field">
                      <label htmlFor="ob-bio">About me (optional)</label>
                      <textarea id="ob-bio" className="input textarea" rows={2} maxLength={190} value={bio} onChange={(e) => setBio(e.target.value)} placeholder="A line or two about you" />
                    </div>
                  </>
                )}
              </motion.div>
            </AnimatePresence>
            {error && <p className="error-text">{error}</p>}
          </div>

          <div className="ob-preview">
            <div className="label">Preview</div>
            <div className="mini-card glass">
              <div className="mc-banner" style={bannerImage ? { backgroundImage: `url(${bannerImage})`, backgroundSize: "cover", backgroundPosition: "center" } : bannerCss(banner)} />
              <div className="mc-avatar">
                <Avatar user={preview} size={72} />
              </div>
              <div className="mc-body">
                <StyledName user={preview} size={22} />
                <div className="handle">@{preview.username}</div>
                {bio && <p className="bio">{bio}</p>}
              </div>
            </div>
            <div className="mini-msg">
              <Avatar user={preview} size={32} />
              <div>
                <StyledName user={preview} size={14} />
                <div className="bubble small">Hey everyone 👋</div>
              </div>
            </div>
            <div className="font-note" style={{ fontFamily: fontFor(nameStyle.font).family }}>
              {fontFor(nameStyle.font).label}
            </div>
          </div>
        </div>

        <div className="ob-foot">
          {step > 0 ? (
            <button className="btn secondary" onClick={() => go(step - 1)}>
              <ArrowLeftIcon width={16} height={16} /> Back
            </button>
          ) : (
            <span />
          )}
          {step < 2 ? (
            <button className="btn primary" disabled={!canNext} onClick={() => go(step + 1)}>
              Continue
            </button>
          ) : (
            <button className="btn primary" disabled={busy !== ""} onClick={() => void finish()}>
              {busy === "finish" ? "Setting things up…" : "Enter Chatify"}
            </button>
          )}
        </div>
      </motion.div>
    </div>
  );
}
