import { Link } from "react-router-dom";
import { useEffect, useState, type FormEvent } from "react";
import { LANGUAGES, LANG_CODES, levelOptions, type Cefr, type LangCode, type UserProfile } from "@vochat/shared";
import { api, ApiError, community, media } from "../api/client";
import { Avatar } from "../components/Avatar";
import { useSession, useSyncStatus } from "../session";
import { AuthForm } from "./AuthPage";
import { ACCENT_PRESETS, getAccent, getSecondary, getTheme, setAccent, setSecondary, setTheme, type Theme } from "../lib/theme";
import { readDisplay, writeDisplay, type DisplayPrefs } from "../lib/display";
import { WordView } from "../components/WordView";
import { InstallApp } from "../components/PwaBanner";
import { IconSpeak } from "../components/icons";

export function ProfilePage() {
  const { user, token, updateProfile, replaceProfile, connect, disconnect, collections } = useSession();
  const [theme, setThemeState] = useState(getTheme);
  const [bio, setBio] = useState(user.bio);
  const [profilePublic, setProfilePublic] = useState(user.profilePublic);
  const [showProgress, setShowProgress] = useState(user.showProgress);
  const [avatarOn, setAvatarOn] = useState<boolean | null>(null);
  const [avatarMsg, setAvatarMsg] = useState<string | null>(null);

  useEffect(() => {
    media.features().then((f) => setAvatarOn(f.avatars)).catch(() => setAvatarOn(false));
  }, []);

  const uploadAvatar = async (file: File) => {
    if (!token) return;
    setAvatarMsg(null);
    try {
      const next = await media.uploadAvatar(token, file);
      replaceProfile(next);
      setAvatarMsg("Profilbild gespeichert.");
    } catch (err) {
      setAvatarMsg(
        err instanceof ApiError && err.status === 413 ? "Das Bild ist zu groß (max. 2 MB)."
          : err instanceof ApiError && err.status === 415 ? "Nur PNG, JPEG oder WebP."
          : err instanceof ApiError && err.status === 503 ? "Bildupload ist auf diesem Server noch nicht eingerichtet."
          : "Upload fehlgeschlagen.",
      );
    }
  };

  const removeAvatar = async () => {
    if (!token) return;
    replaceProfile(await media.removeAvatar(token));
  };
  const status = useSyncStatus();
  const [name, setName] = useState(user.name);
  const [nativeLang, setNativeLang] = useState<LangCode>(user.nativeLang);
  const [learn, setLearn] = useState<UserProfile["learnLangs"]>(user.learnLangs);
  const [saved, setSaved] = useState<string | null>(null);

  // Nach An- oder Abmelden wechselt das Profil: Formular mit den Werten des neuen Profils füllen,
  // damit beim Speichern nicht die alten (lokalen) Werte ins Konto geschrieben werden.
  useEffect(() => {
    setName(user.name);
    setNativeLang(user.nativeLang);
    setLearn(user.learnLangs);
    setBio(user.bio);
    setProfilePublic(user.profilePublic);
    setShowProgress(user.showProgress);
    setSaved(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user.id]);

  const toggle = (lang: LangCode) => {
    setLearn((prev) =>
      prev.some((l) => l.lang === lang) ? prev.filter((l) => l.lang !== lang) : [...prev, { lang, targetCefr: "B1", level: null }],
    );
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setSaved(null);
    try {
      await updateProfile({ name, nativeLang, learnLangs: learn, bio, profilePublic, showProgress });
      setSaved("Gespeichert.");
    } catch (err) {
      setSaved(err instanceof ApiError && err.status === 0 ? "Offline – nicht gespeichert. Bitte erneut versuchen, sobald du online bist." : "Speichern fehlgeschlagen.");
    }
  };

  const logout = () => {
    const pending = status.pending;
    if (pending > 0 && !window.confirm(`${pending} Änderungen sind noch nicht synchronisiert. Trotzdem abmelden?`)) return;
    const clearLocal = window.confirm(
      "Auch die lokalen Daten dieses Kontos von diesem Gerät löschen?\n\nOK: löschen (empfohlen auf geteilten Geräten)\nAbbrechen: auf dem Gerät behalten",
    );
    void disconnect({ clearLocal });
  };

  return (
    <div className="stack">
      <form className="card stack" onSubmit={save}>
        <h2>Profil</h2>
        <label>
          Name
          <input value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label>
          Muttersprache
          <select value={nativeLang} onChange={(e) => setNativeLang(e.target.value as LangCode)}>
            {LANG_CODES.map((l) => (
              <option key={l} value={l}>{LANGUAGES[l].nativeName}</option>
            ))}
          </select>
        </label>
        <fieldset>
          <legend>Sprachen, die ich lerne</legend>
          {LANG_CODES.filter((l) => l !== nativeLang).map((l) => {
            const entry = learn.find((x) => x.lang === l);
            return (
              <div key={l} className="row">
                <label className="inline">
                  <input type="checkbox" checked={!!entry} onChange={() => toggle(l)} /> {LANGUAGES[l].name}
                </label>
                {entry && (
                  <select
                    value={entry.level ?? ""}
                    onChange={(e) =>
                      setLearn((prev) => prev.map((x) => (x.lang === l ? { ...x, level: (e.target.value || null) as Cefr | null } : x)))
                    }
                    aria-label={`Aktueller Stand ${LANGUAGES[l].name}`}
                  >
                    <option value="">Ganz neu</option>
                    {levelOptions(l).map((o) => (
                      <option key={o.value} value={o.value}>Stand {o.label}</option>
                    ))}
                  </select>
                )}
                {entry && (
                  <select
                    value={entry.targetCefr ?? ""}
                    onChange={(e) =>
                      setLearn((prev) => prev.map((x) => (x.lang === l ? { ...x, targetCefr: (e.target.value || null) as Cefr | null } : x)))
                    }
                    aria-label={`Ziel-Niveau ${LANGUAGES[l].name}`}
                  >
                    <option value="">kein Ziel</option>
                    {levelOptions(l).map((o) => (
                      <option key={o.value} value={o.value}>Ziel {o.label}</option>
                    ))}
                  </select>
                )}
              </div>
            );
          })}
        </fieldset>
        {saved && <div className="muted small" role="status">{saved}</div>}
        <div className="row">
          <button className="primary">Speichern</button>
          <Link to="/welcome" className="small">Einführung erneut ansehen</Link>
        </div>
      </form>

      <section className="card stack">
        <h2>App</h2>
        <p className="muted small">VoChat lässt sich wie eine App installieren: eigenes Symbol, startet ohne Browserleiste, funktioniert offline.</p>
        <InstallApp />
      </section>

      <DisplaySettings />

      <ReputationCard />

      <section className="card stack">
        <h2>Darstellung</h2>
        <label>
          Farbschema
          <select value={theme} onChange={(e) => { setTheme(e.target.value as Theme); setThemeState(e.target.value as Theme); }}>
            <option value="system">wie im System</option>
            <option value="light">hell</option>
            <option value="dark">dunkel</option>
          </select>
        </label>
        <AccentPicker />
      </section>

      <section className="card stack">
        <h2>Profilbild & Sichtbarkeit</h2>
        <div className="row">
          <Avatar name={user.name} url={user.avatarUrl} size={64} />
          {token && avatarOn === true && (
            <div className="row">
              <label className="file-btn">
                Bild hochladen
                <input type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => e.target.files?.[0] && uploadAvatar(e.target.files[0])} />
              </label>
              {user.avatarUrl && <button className="small-btn" onClick={removeAvatar}>Entfernen</button>}
            </div>
          )}
        </div>
        {!token && <div className="muted small">Profilbilder gibt es mit Konto.</div>}
        {token && avatarOn === false && <div className="muted small">Profilbilder werden aktiviert, sobald der Server einen Medienspeicher hat.</div>}
        {avatarMsg && <div className="muted small" role="status">{avatarMsg}</div>}
        <label>
          Über mich
          <textarea value={bio} onChange={(e) => setBio(e.target.value)} maxLength={500} rows={2} />
        </label>
        <label className="inline">
          <input type="checkbox" checked={profilePublic} onChange={(e) => setProfilePublic(e.target.checked)} />
          Öffentliches Profil (auffindbar, ohne Zustimmung folgbar)
        </label>
        <label className="inline">
          <input type="checkbox" checked={showProgress} onChange={(e) => setShowProgress(e.target.checked)} />
          Lernfortschritt für Freunde sichtbar machen
        </label>
      </section>

      <section className="card stack">
        <h2>Konto & Sync</h2>
        {token ? (
          <>
            <div className="muted">Angemeldet als <b>{user.email}</b>. Deine Daten werden zwischen Geräten synchronisiert.</div>
            {user.id && <a href={`/users/${user.id}`}>Mein öffentliches Profil ansehen</a>}
            {user.roles?.some((r) => r.role === "admin") && <a href="/admin">Verwaltung: Nutzer, Rollen & E-Mail</a>}
            <div className="small">Status: {status.error ?? (status.online ? "verbunden" : "offline")} · {status.pending} Änderungen warten</div>
            <div className="row">
              <button className="danger" onClick={logout}>Abmelden</button>
            </div>
          </>
        ) : (
          <>
            <div className="muted">
              Du nutzt VoChat gerade <b>lokal</b> auf diesem Gerät. Alles funktioniert ohne Konto. Mit Konto synchronisierst du
              Wortschatz, Lernfortschritt und Sammlungen zwischen Geräten und kannst Sammlungen teilen und bewerten.
            </div>
            <div className="small muted">Lokal gespeichert: {collections ? "Wortschatz & Fortschritt" : ""}</div>
            <AuthForm
              onAuthenticated={(t, u) => {
                void connect(t, u);
              }}
            />
          </>
        )}
      </section>

      <section className="card small">
        <Link to="/about">Quellen & Lizenzen</Link> – woher Wörter, Niveau-Listen, Schrift und Aussprache kommen.
      </section>
    </div>
  );
}


/** Welche Angaben zu einem Wort erscheinen. Gilt überall in der App. */
function DisplaySettings() {
  const [d, setD] = useState<DisplayPrefs>(() => readDisplay());
  const update = (patch: Partial<DisplayPrefs>) => {
    const next = { ...d, ...patch };
    setD(next);
    writeDisplay(next);
  };
  const box = (key: keyof DisplayPrefs, label: string) => (
    <label className="inline">
      <input type="checkbox" checked={d[key] as boolean} onChange={(e) => update({ [key]: e.target.checked } as Partial<DisplayPrefs>)} />
      {label}
    </label>
  );
  return (
    <section className="card stack">
      <h2>Wortanzeige</h2>
      <div className="muted small">Gilt überall: Chat, Wortschatz, Lernen, Lernpfade und Sammlungen.</div>
      <div className="stack" style={{ gap: "0.4rem" }}>
        {box("pronunciation", "Aussprache anzeigen (Persisch, Japanisch)")}
        {box("pronunciationInline", "Aussprache neben dem Wort (sonst darunter)")}
        {box("gloss", "Bedeutung")}
        {box("cefr", "Niveau (A1–C2)")}
        {box("gender", "Genus")}
        {box("pos", "Wortart")}
        {box("audio", "Aussprache-Knopf zum Anhören")}
        {box("autoplay", "Beim Lernen automatisch vorlesen")}
      </div>
      <label>
        Stimme, wenn es keine Aufnahme gibt
        <select value={d.voice} onChange={(e) => update({ voice: e.target.value as DisplayPrefs["voice"] })}>
          <option value="auto">automatisch: Aufnahme → Gerätestimme → erzeugt</option>
          <option value="device">nur Gerätestimme (offline)</option>
          <option value="generated">immer erzeugte Aussprache (eSpeak NG)</option>
        </select>
      </label>
      <label>
        Schriftgröße
        <select value={d.size} onChange={(e) => update({ size: e.target.value as DisplayPrefs["size"] })}>
          <option value="normal">normal</option>
          <option value="large">groß</option>
        </select>
      </label>
      <div className="card" style={{ boxShadow: "none" }}>
        <div className="muted small">Vorschau</div>
        <WordView lemma="آب" lang="fa" pronunciation="āb" gloss="Wasser" cefr="A1" pos="noun" gender="n" />
      </div>
    </section>
  );
}

/** Community-Punkte: verifizierte Beiträge, Zustimmung, Kommentar-Bewertungen und Expertenarbeit. */
function ReputationCard() {
  const { token } = useSession();
  const [rep, setRep] = useState<Awaited<ReturnType<typeof community.me>>["reputation"] | null>(null);
  useEffect(() => {
    if (token) community.me(token).then((m) => setRep(m.reputation)).catch(() => setRep(null));
  }, [token]);
  if (!token || !rep) return null;
  return (
    <section className="card stack">
      <h2>Community-Punkte: {rep.score}</h2>
      <div className="muted small">
        {rep.verifiedContributions} verifizierte Beiträge · {rep.agreeingVotes} passende Bewertungen · Kommentare {rep.commentScore >= 0 ? "+" : ""}
        {rep.commentScore} · {rep.expertActions} Expertenprüfungen
      </div>
    </section>
  );
}

/** Hauptfarbe wählen: Vorlagen oder eigene Farbe. Alle anderen Farben leiten sich daraus ab. */
function AccentPicker() {
  const [accent, setAccentState] = useState(getAccent);
  const pick = (color: string) => {
    setAccent(color);
    setAccentState(color.toLowerCase());
  };
  const custom = !ACCENT_PRESETS.some((p) => p.color === accent);
  const [secondary, setSecondaryState] = useState(getSecondary);
  const pickSecondary = (color: string | null) => {
    setSecondary(color);
    setSecondaryState(color?.toLowerCase() ?? null);
  };
  const secondaryPresets = ACCENT_PRESETS.filter((p) => p.name !== "Graphit");
  const customSecondary = secondary !== null && !secondaryPresets.some((p) => p.color === secondary);
  return (
    <div className="stack">
      <span className="muted small">Hauptfarbe – Zweitfarbe, Hintergründe und Diagramme passen sich an.</span>
      <div className="swatches" role="radiogroup" aria-label="Hauptfarbe">
        {ACCENT_PRESETS.map((p) => (
          <button
            key={p.color}
            type="button"
            role="radio"
            aria-checked={accent === p.color}
            className={`swatch ${accent === p.color ? "on" : ""}`}
            style={{ background: p.color }}
            title={p.name}
            aria-label={p.name}
            onClick={() => pick(p.color)}
          />
        ))}
        <label className={`swatch custom ${custom ? "on" : ""}`} title="Eigene Farbe" style={custom ? { background: accent } : undefined}>
          <span aria-hidden>+</span>
          <input type="color" value={accent} onChange={(e) => pick(e.target.value)} aria-label="Eigene Farbe" />
        </label>
      </div>
      <span className="muted small">Zweitfarbe – für Hervorhebungen, Serien-Abzeichen und Warmtöne. „Auto“ passt sie zur Hauptfarbe an.</span>
      <div className="swatches" role="radiogroup" aria-label="Zweitfarbe">
        <button type="button" role="radio" aria-checked={secondary === null} className={`swatch auto ${secondary === null ? "on" : ""}`} onClick={() => pickSecondary(null)} title="Automatisch">
          Auto
        </button>
        {secondaryPresets.map((p) => (
          <button
            key={p.color}
            type="button"
            role="radio"
            aria-checked={secondary === p.color}
            className={`swatch ${secondary === p.color ? "on" : ""}`}
            style={{ background: p.color }}
            title={p.name}
            aria-label={p.name}
            onClick={() => pickSecondary(p.color)}
          />
        ))}
        <label className={`swatch custom ${customSecondary ? "on" : ""}`} title="Eigene Farbe" style={customSecondary ? { background: secondary } : undefined}>
          <span aria-hidden>+</span>
          <input type="color" value={secondary ?? "#ff6b4a"} onChange={(e) => pickSecondary(e.target.value)} aria-label="Eigene Zweitfarbe" />
        </label>
      </div>
    </div>
  );
}
