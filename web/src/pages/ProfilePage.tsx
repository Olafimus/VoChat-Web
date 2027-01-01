import { Link, useLocation } from "react-router-dom";
import { useEffect, useState, type FormEvent } from "react";
import { LANG_CODES, LANGUAGES, levelOptions, type Cefr, type LangCode, type UserProfile } from "@vochat/shared";
import { api, ApiError, community, media } from "../api/client";
import { Avatar } from "../components/Avatar";
import { useSession, useSyncStatus } from "../session";
import { AuthForm } from "./AuthPage";
import { ACCENT_PRESETS, getAccent, getSecondary, getTheme, setAccent, setSecondary, setTheme, type Theme } from "../lib/theme";
import { readDisplay, writeDisplay, type DisplayPrefs } from "../lib/display";
import { WordView } from "../components/WordView";
import { AppVersion, InstallApp } from "../components/PwaBanner";
import { PushSettings } from "../components/PushSettings";
import { PackSettings } from "../components/LanguagePack";
import { UiLangSwitch } from "../components/ui";
import { IconFullscreen, IconFullscreenExit } from "../components/icons";
import { fullscreenSupported, toggleFullscreen, useFullscreen } from "../lib/fullscreen";
import { DEFAULT_NAV, placeInBar, resetNav, useNav, writeNav } from "../lib/nav";
import { MORE, TABS } from "../components/navItems";
import { isStandalone } from "../lib/pwa";
import { langName, num, t, tn, translateMessage, tx } from "../lib/i18n";

export function ProfilePage() {
  const { user, token, updateProfile, replaceProfile, connect, disconnect, collections } = useSession();
  const [theme, setThemeState] = useState(getTheme);
  const [bio, setBio] = useState(user.bio);
  const [visibilityMsg, setVisibilityMsg] = useState<string | null>(null);
  const [avatarOn, setAvatarOn] = useState<boolean | null>(null);
  const [avatarMsg, setAvatarMsg] = useState<string | null>(null);

  // Sprung aus Glocke und Neuigkeiten direkt zum Abschnitt.
  const { hash } = useLocation();
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView({ block: "start" });
  }, [hash]);

  useEffect(() => {
    media.features().then((f) => setAvatarOn(f.avatars)).catch(() => setAvatarOn(false));
  }, []);

  const uploadAvatar = async (file: File) => {
    if (!token) return;
    setAvatarMsg(null);
    try {
      const next = await media.uploadAvatar(token, file);
      replaceProfile(next);
      setAvatarMsg(t("Profilbild gespeichert."));
    } catch (err) {
      setAvatarMsg(
        err instanceof ApiError && err.status === 413 ? t("Das Bild ist zu groß (max. 2 MB).")
          : err instanceof ApiError && err.status === 415 ? t("Nur PNG, JPEG oder WebP.")
          : err instanceof ApiError && err.status === 503 ? t("Bildupload ist auf diesem Server noch nicht eingerichtet.")
          : t("Upload fehlgeschlagen."),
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
    setSaved(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user.id]);

  const toggle = (lang: LangCode) => {
    setLearn((prev) =>
      prev.some((l) => l.lang === lang) ? prev.filter((l) => l.lang !== lang) : [...prev, { lang, targetCefr: "B1", level: null }],
    );
  };

  const store = () => updateProfile({ name, nativeLang, learnLangs: learn, bio });
  const saveError = (err: unknown) =>
    err instanceof ApiError && err.status === 0 ? t("Offline – nicht gespeichert. Bitte erneut versuchen, sobald du online bist.") : t("Speichern fehlgeschlagen.");

  /** Schalter zur Sichtbarkeit wirken sofort, ohne „Speichern“ weiter oben. */
  const setVisibility = async (patch: { profilePublic?: boolean; showProgress?: boolean; allowMessages?: boolean }) => {
    setVisibilityMsg(null);
    const before = user;
    replaceProfile({ ...user, ...patch }); // Haken sofort setzen, nicht erst nach der Antwort
    try {
      await updateProfile(patch);
      setVisibilityMsg(t("Gespeichert."));
    } catch (err) {
      replaceProfile(before);
      setVisibilityMsg(saveError(err));
    }
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setSaved(null);
    try {
      await store();
      setSaved(t("Gespeichert."));
    } catch (err) {
      setSaved(saveError(err));
    }
  };

  /** Der Sprachwechsel lädt neu: Ungespeichertes vorher speichern, sonst nicht wechseln. */
  const saveBeforeSwitch = async () => {
    const dirty =
      name !== user.name || nativeLang !== user.nativeLang || bio !== user.bio ||
      JSON.stringify(learn) !== JSON.stringify(user.learnLangs);
    if (!dirty) return true;
    try {
      await store();
      return true;
    } catch (err) {
      window.alert(saveError(err));
      return false;
    }
  };

  const logout = () => {
    const pending = status.pending;
    if (pending > 0 && !window.confirm(tn(pending, "{n} Änderungen sind noch nicht synchronisiert. Trotzdem abmelden?", "{n} Änderungen sind noch nicht synchronisiert. Trotzdem abmelden?"))) return;
    const clearLocal = window.confirm(
      t("Auch die lokalen Daten dieses Kontos von diesem Gerät löschen?\n\nOK: löschen (empfohlen auf geteilten Geräten)\nAbbrechen: auf dem Gerät behalten"),
    );
    void disconnect({ clearLocal });
  };

  return (
    <div className="stack">
      <form className="card stack" onSubmit={save}>
        <h2>{t("Profil")}</h2>
        <label>
          {t("Name")}
          <input value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label>
          {t("Muttersprache")}
          <select value={nativeLang} onChange={(e) => setNativeLang(e.target.value as LangCode)}>
            {LANG_CODES.map((l) => (
              <option key={l} value={l}>{LANGUAGES[l].nativeName}</option>
            ))}
          </select>
        </label>
        <fieldset>
          <legend>{t("Sprachen, die ich lerne")}</legend>
          {LANG_CODES.filter((l) => l !== nativeLang).map((l) => {
            const entry = learn.find((x) => x.lang === l);
            return (
              <div key={l} className="row">
                <label className="inline">
                  <input type="checkbox" checked={!!entry} onChange={() => toggle(l)} /> {langName(l)}
                </label>
                {entry && (
                  <select
                    value={entry.level ?? ""}
                    onChange={(e) =>
                      setLearn((prev) => prev.map((x) => (x.lang === l ? { ...x, level: (e.target.value || null) as Cefr | null } : x)))
                    }
                    aria-label={t("Aktueller Stand {lang}", { lang: langName(l) })}
                  >
                    <option value="">{t("Ganz neu")}</option>
                    {levelOptions(l).map((o) => (
                      <option key={o.value} value={o.value}>{t("Stand {level}", { level: o.label })}</option>
                    ))}
                  </select>
                )}
                {entry && (
                  <select
                    value={entry.targetCefr ?? ""}
                    onChange={(e) =>
                      setLearn((prev) => prev.map((x) => (x.lang === l ? { ...x, targetCefr: (e.target.value || null) as Cefr | null } : x)))
                    }
                    aria-label={t("Ziel-Niveau {lang}", { lang: langName(l) })}
                  >
                    <option value="">{t("kein Ziel")}</option>
                    {levelOptions(l).map((o) => (
                      <option key={o.value} value={o.value}>{t("Ziel {level}", { level: o.label })}</option>
                    ))}
                  </select>
                )}
              </div>
            );
          })}
        </fieldset>
        {saved && <div className="muted small" role="status">{saved}</div>}
        <div className="row">
          <button className="primary">{t("Speichern")}</button>
          <Link to="/welcome" className="small">{t("Einführung erneut ansehen")}</Link>
        </div>
      </form>

      <section className="card stack">
        <h2>{t("Darstellung")}</h2>
        <div className="field">
          <span className="muted small">{t("Sprache der Oberfläche")}</span>
          <UiLangSwitch beforeSwitch={saveBeforeSwitch} />
        </div>
        <label>
          {t("Farbschema")}
          <select value={theme} onChange={(e) => { setTheme(e.target.value as Theme); setThemeState(e.target.value as Theme); }}>
            <option value="system">{t("wie im System")}</option>
            <option value="light">{t("hell")}</option>
            <option value="dark">{t("dunkel")}</option>
          </select>
        </label>
        <AccentPicker />
        <FullscreenSetting />
      </section>

      <PushSettings />

      <NavSettings />

      <PackSettings />

      <section className="card stack">
        <h2>{t("App")}</h2>
        <p className="muted small">{t("VoChat lässt sich wie eine App installieren: eigenes Symbol, startet ohne Browserleiste, funktioniert offline.")}</p>
        <InstallApp />
        <AppVersion />
      </section>

      <DisplaySettings />

      <ReputationCard />

      <section className="card stack">
        <h2>{t("Profilbild & Sichtbarkeit")}</h2>
        <div className="row">
          <Avatar name={user.name} url={user.avatarUrl} size={64} />
          {token && avatarOn === true && (
            <div className="row">
              <label className="file-btn">
                {t("Bild hochladen")}
                <input type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => e.target.files?.[0] && uploadAvatar(e.target.files[0])} />
              </label>
              {user.avatarUrl && <button className="small-btn" onClick={removeAvatar}>{t("Entfernen")}</button>}
            </div>
          )}
        </div>
        {!token && <div className="muted small">{t("Profilbilder gibt es mit Konto.")}</div>}
        {token && avatarOn === false && <div className="muted small">{t("Profilbilder werden aktiviert, sobald der Server einen Medienspeicher hat.")}</div>}
        {avatarMsg && <div className="muted small" role="status">{avatarMsg}</div>}
        <label>
          {t("Über mich")}
          <textarea value={bio} onChange={(e) => setBio(e.target.value)} maxLength={500} rows={2} />
        </label>
        <label className="inline">
          <input type="checkbox" checked={user.profilePublic} onChange={(e) => void setVisibility({ profilePublic: e.target.checked })} />
          {t("Öffentliches Profil (auffindbar, ohne Zustimmung folgbar)")}
        </label>
        <label className="inline">
          <input type="checkbox" checked={user.showProgress} onChange={(e) => void setVisibility({ showProgress: e.target.checked })} />
          {t("Lernfortschritt für Freunde sichtbar machen")}
        </label>
        <label className="inline">
          <input type="checkbox" checked={user.allowMessages ?? true} onChange={(e) => void setVisibility({ allowMessages: e.target.checked })} />
          {t("Nachrichten auch von Leuten erlauben, mit denen ich nicht befreundet bin")}
        </label>
        {visibilityMsg && <div className="muted small" role="status">{visibilityMsg}</div>}
      </section>

      <section className="card stack">
        <h2>{t("Konto & Sync")}</h2>
        {token ? (
          <>
            <div className="muted">{tx("Angemeldet als {email}. Deine Daten werden zwischen Geräten synchronisiert.", { email: <b dir="ltr">{user.email}</b> })}</div>
            {user.id && <a href={`/users/${user.id}`}>{t("Mein öffentliches Profil ansehen")}</a>}
            {user.roles?.some((r) => r.role === "admin") && <a href="/admin">{t("Verwaltung: Nutzer, Rollen & E-Mail")}</a>}
            <div className="small">
              {tn(status.pending, "Status: {state} · {n} Änderungen warten", "Status: {state} · {n} Änderungen warten", {
                state: status.error ? translateMessage(status.error) : status.online ? t("verbunden") : t("offline"),
              })}
            </div>
            <div className="row">
              <button className="danger" onClick={logout}>{t("Abmelden")}</button>
            </div>
          </>
        ) : (
          <>
            <div className="muted">
              {tx("Du nutzt VoChat gerade {local} auf diesem Gerät. Alles funktioniert ohne Konto. Mit Konto synchronisierst du Wortschatz, Lernfortschritt und Sammlungen zwischen Geräten und kannst Sammlungen teilen und bewerten.", { local: <b>{t("lokal")}</b> })}
            </div>
            <div className="small muted">{t("Lokal gespeichert: {what}", { what: collections ? t("Wortschatz & Fortschritt") : "" })}</div>
            <AuthForm
              onAuthenticated={(token, u) => {
                void connect(token, u);
              }}
            />
          </>
        )}
      </section>

      <section className="card small">
        {tx("{link} – woher Wörter, Niveau-Listen, Schrift und Aussprache kommen.", { link: <Link to="/about">{t("Quellen & Lizenzen")}</Link> })}
      </section>
    </div>
  );
}


/** Leiste unten, Symbole in der Kopfzeile und Inhalt der Glocke. Wirkt sofort, gilt für dieses Gerät. */
function NavSettings() {
  const nav = useNav();
  const box = (key: "search" | "bell" | "scan" | "bellChats" | "bellCommunity" | "bellApp" | "chatToasts", label: string, disabled = false) => (
    <label className="inline">
      <input type="checkbox" checked={nav[key]} disabled={disabled} onChange={(e) => writeNav({ [key]: e.target.checked })} />
      {label}
    </label>
  );
  return (
    <section className="card stack" id="navigation">
      <h2>{t("Navigation")}</h2>
      <fieldset>
        <legend>{t("Leiste unten auf dem Handy")}</legend>
        <div className="nav-slots">
          {nav.bar.map((to, i) => (
            <label key={i}>
              {t("Platz {n}", { n: i + 1 })}
              <select value={to} onChange={(e) => writeNav({ bar: placeInBar(nav.bar, i, e.target.value) })}>
                {[...TABS, ...MORE].map((x) => <option key={x.to} value={x.to}>{x.label}</option>)}
              </select>
            </label>
          ))}
        </div>
        <div className="muted small">{t("Alles andere findest du unter „Mehr“.")}</div>
      </fieldset>
      <fieldset>
        <legend>{t("Symbole im Kopf")}</legend>
        {box("search", t("Lupe: Wort suchen"))}
        {box("bell", t("Glocke: Benachrichtigungen"))}
        {box("scan", t("Foto scannen"))}
      </fieldset>
      <fieldset>
        <legend>{t("Die Glocke meldet")}</legend>
        {box("bellChats", t("Neue Nachrichten"), !nav.bell)}
        {box("bellCommunity", t("Freunde, Challenges und Kommentare"), !nav.bell)}
        {box("bellApp", t("Neues in der App"), !nav.bell)}
        <div className="muted small">{t("Was die Glocke nicht meldet, steht auf der Startseite.")}</div>
      </fieldset>
      {box("chatToasts", t("Neue Nachrichten in der App einblenden"))}
      <div className="row">
        <button type="button" className="small-btn" disabled={nav === DEFAULT_NAV} onClick={resetNav}>{t("Zurücksetzen")}</button>
      </div>
    </section>
  );
}

/** Welche Angaben zu einem Wort erscheinen. Gilt überall in der App. */
function DisplaySettings() {
  const { user } = useSession();
  const learnsJapanese = user.learnLangs.some((l) => l.lang === "ja");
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
      <h2>{t("Wortanzeige")}</h2>
      <div className="muted small">{t("Gilt überall: Chat, Wortschatz, Lernen, Lernpfade und Sammlungen.")}</div>
      <div className="stack" style={{ gap: "0.4rem" }}>
        {box("pronunciation", t("Aussprache anzeigen (Persisch, Japanisch)"))}
        {box("pronunciationInline", t("Aussprache neben dem Wort (sonst darunter)"))}
        {learnsJapanese && box("furigana", t("Furigana anzeigen (kleine Hiragana über den Kanji)"))}
        {learnsJapanese && box("romaji", t("Romaji anzeigen (lateinische Umschrift)"))}
        {box("gloss", t("Bedeutung"))}
        {box("cefr", t("Niveau (A1–C2)"))}
        {box("gender", t("Genus"))}
        {box("pos", t("Wortart"))}
        {box("audio", t("Aussprache-Knopf zum Anhören"))}
        {box("autoplay", t("Beim Lernen automatisch vorlesen"))}
      </div>
      <label>
        {t("Stimme, wenn es keine Aufnahme gibt")}
        <select value={d.voice} onChange={(e) => update({ voice: e.target.value as DisplayPrefs["voice"] })}>
          <option value="auto">{t("automatisch: Aufnahme → Gerätestimme → erzeugt")}</option>
          <option value="device">{t("nur Gerätestimme (offline)")}</option>
          <option value="generated">{t("immer erzeugte Aussprache (eSpeak NG)")}</option>
        </select>
      </label>
      <label>
        {t("Schriftgröße")}
        <select value={d.size} onChange={(e) => update({ size: e.target.value as DisplayPrefs["size"] })}>
          <option value="normal">{t("normal")}</option>
          <option value="large">{t("groß")}</option>
        </select>
      </label>
      <div className="card" style={{ boxShadow: "none" }}>
        <div className="muted small">{t("Vorschau")}</div>
        <WordView lemma="آب" lang="fa" pronunciation="āb" gloss={t("Wasser")} cefr="A1" pos="noun" gender="n" />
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
      <h2>{t("Community-Punkte: {score}", { score: rep.score })}</h2>
      <div className="muted small">
        {[
          tn(rep.verifiedContributions, "{n} verifizierte Beiträge", "{n} verifizierte Beiträge"),
          tn(rep.agreeingVotes, "{n} passende Bewertungen", "{n} passende Bewertungen"),
          t("Kommentare {score}", { score: `${rep.commentScore >= 0 ? "+" : ""}${num(rep.commentScore)}` }),
          tn(rep.expertActions, "{n} Expertenprüfungen", "{n} Expertenprüfungen"),
        ].join(" · ")}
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
  const secondaryPresets = ACCENT_PRESETS.filter((p) => p.name !== "Graphit"); // i18n-ok: Vergleich mit dem unübersetzten Namen
  const customSecondary = secondary !== null && !secondaryPresets.some((p) => p.color === secondary);
  return (
    <div className="stack">
      <span className="muted small">{t("Hauptfarbe – Zweitfarbe, Hintergründe und Diagramme passen sich an.")}</span>
      <div className="swatches" role="radiogroup" aria-label={t("Hauptfarbe")}>
        {ACCENT_PRESETS.map((p) => (
          <button
            key={p.color}
            type="button"
            role="radio"
            aria-checked={accent === p.color}
            className={`swatch ${accent === p.color ? "on" : ""}`}
            style={{ background: p.color }}
            title={t(p.name)}
            aria-label={t(p.name)}
            onClick={() => pick(p.color)}
          />
        ))}
        <label className={`swatch custom ${custom ? "on" : ""}`} title={t("Eigene Farbe")} style={custom ? { background: accent } : undefined}>
          <span aria-hidden>+</span>
          <input type="color" value={accent} onChange={(e) => pick(e.target.value)} aria-label={t("Eigene Farbe")} />
        </label>
      </div>
      <span className="muted small">{t("Zweitfarbe – für Hervorhebungen, Serien-Abzeichen und Warmtöne. „Auto“ passt sie zur Hauptfarbe an.")}</span>
      <div className="swatches" role="radiogroup" aria-label={t("Zweitfarbe")}>
        <button type="button" role="radio" aria-checked={secondary === null} className={`swatch auto ${secondary === null ? "on" : ""}`} onClick={() => pickSecondary(null)} title={t("Automatisch")}>
          {t("Auto")}
        </button>
        {secondaryPresets.map((p) => (
          <button
            key={p.color}
            type="button"
            role="radio"
            aria-checked={secondary === p.color}
            className={`swatch ${secondary === p.color ? "on" : ""}`}
            style={{ background: p.color }}
            title={t(p.name)}
            aria-label={t(p.name)}
            onClick={() => pickSecondary(p.color)}
          />
        ))}
        <label className={`swatch custom ${customSecondary ? "on" : ""}`} title={t("Eigene Farbe")} style={customSecondary ? { background: secondary } : undefined}>
          <span aria-hidden>+</span>
          <input type="color" value={secondary ?? "#ff6b4a"} onChange={(e) => pickSecondary(e.target.value)} aria-label={t("Eigene Zweitfarbe")} />
        </label>
      </div>
    </div>
  );
}

function FullscreenSetting() {
  const on = useFullscreen();
  return (
    <div className="field">
      <span className="muted small">{t("Vollbild")}</span>
      {fullscreenSupported ? (
        <>
          <button type="button" className="fullscreen-btn" onClick={() => void toggleFullscreen()}>
            {on ? <IconFullscreenExit size={17} aria-hidden /> : <IconFullscreen size={17} aria-hidden />} {on ? t("Vollbild beenden") : t("Vollbild einschalten")}
          </button>
          <span className="muted small">{t("Blendet die Leisten von Browser und Gerät aus. Bleibt gemerkt und startet nach dem Öffnen mit dem ersten Tippen.")}</span>
        </>
      ) : (
        <span className="small">{isStandalone() ? t("Die installierte App läuft hier schon ohne Browserleiste. Mehr Vollbild erlaubt dieses Gerät nicht.") : t("Dieser Browser kann kein Vollbild. Installiere VoChat als App, dann verschwindet die Browserleiste.")}</span>
      )}
    </div>
  );
}
