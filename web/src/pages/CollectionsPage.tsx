import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useLiveQuery } from "@tanstack/react-db";
import { Link, useSearchParams } from "react-router-dom";
import { coverage, glyphStatus, LANGUAGES, levelLabel, MEDIA_TYPES, type CatalogCollection, type LangCode, type LevelCheck } from "@vochat/shared";
import { api, ApiError } from "../api/client";
import { extract } from "../api/client";
import { useSession, useSyncStatus } from "../session";
import { useActiveLang } from "../lib/lang";
import { commonGlossLang, newMediaCollection, parseItemLines } from "../lib/collections";
import { useGlyphIndex, useGlyphProgress } from "../lib/glyphs";
import type { CardRow, MediaCollectionRow } from "../local/collections";
import { CefrBadge, Empty, Lemma } from "../components/ui";
import { CatalogDetail, Coverage, Difficulty, ItemList, LearnMissing, MEDIA_LABEL } from "../components/WordList";
import { IconBack, IconStar } from "../components/icons";
import { PageHeader } from "../components/PageHeader";
import { IconCollections } from "../components/icons";

type Tab = "entdecken" | "lernstand" | "meine";

/**
 * Sammlungen: Themen (Farben, Tiere …), Medien (Lieder, Bücher, Filme), Grundwortschatz-Listen und
 * eigene Sammlungen – jeweils mit Abgleich, was dir noch fehlt. Dazu „Lernstand“: dein Wortschatz
 * gegen ganze Niveaus (z. B. JLPT N5).
 */
export function CollectionsPage() {
  const { collections } = useSession();
  const openParam = useSearchParams()[0].get("open");
  const mine = (useLiveQuery(() => collections.collections).data ?? []) as MediaCollectionRow[];
  const ownOpen = !!openParam && mine.some((c) => c.id === openParam);
  const [tab, setTab] = useState<Tab>(ownOpen ? "meine" : "entdecken");
  useEffect(() => {
    if (ownOpen) setTab("meine");
  }, [ownOpen]);
  return (
    <div className="stack">
      <PageHeader icon={<IconCollections size={22} />} tone="qt-coral" title="Sammlungen" subtitle="Themen, Lieder, Grundwortschatz – sieh, was dir noch fehlt" />
      <div className="segmented three" role="tablist">
        <button className={tab === "entdecken" ? "on" : ""} onClick={() => setTab("entdecken")}>Entdecken</button>
        <button className={tab === "lernstand" ? "on" : ""} onClick={() => setTab("lernstand")}>Lernstand</button>
        <button className={tab === "meine" ? "on" : ""} onClick={() => setTab("meine")}>Meine</button>
      </div>
      {tab === "entdecken" && <Discover initialOpen={ownOpen ? null : openParam} />}
      {tab === "lernstand" && <LevelCheckView />}
      {tab === "meine" && <MyCollections initialOpen={ownOpen ? openParam : null} />}
    </div>
  );
}

/* ---------- Entdecken: Themen, Medien, Grundwortschatz ---------- */

const BASICS = "basics";

function Discover({ initialOpen = null }: { initialOpen?: string | null }) {
  const { user, collections, token } = useSession();
  const [lang] = useActiveLang();
  const status = useSyncStatus();
  const [type, setType] = useState<string>("");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<"new" | "rating">("rating");
  const [allLangs, setAllLangs] = useState(false);
  const [list, setList] = useState<CatalogCollection[] | null>(null);
  const [open, setOpen] = useState<string | null>(initialOpen);
  const [basics, setBasics] = useState<CatalogCollection[] | null>(null);
  const [openBasic, setOpenBasic] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const cards = (useLiveQuery((q) => collections.cards).data ?? []) as CardRow[];

  // Grundwortschatz: eingebaute Listen nach Niveau (ohne die Einstiegsschritte des Lernpfads).
  useEffect(() => {
    if (type !== BASICS) return;
    setBasics(null);
    api.paths(lang).then((p) => setBasics(p.filter((x) => !x.step))).catch(() => setError("Laden fehlgeschlagen."));
  }, [type, lang]);

  useEffect(() => {
    if (type === BASICS) return;
    const t = setTimeout(() => {
      api
        .publicCollections({ kind: "media", mediaType: type, q, sort, lang: allLangs ? undefined : lang }, token)
        .then((r) => {
          setList(r);
          setError(null);
        })
        .catch((err) => setError(err instanceof ApiError && err.status === 0 ? "Offline – geteilte Medien brauchen eine Verbindung." : "Laden fehlgeschlagen."));
    }, 250);
    return () => clearTimeout(t);
  }, [type, q, sort, token, lang, allLangs]);

  if (open) return <MediaDetail id={open} cards={cards} onBack={() => setOpen(null)} />;
  if (openBasic) return <CatalogDetail id={openBasic} lang={lang} native={user.nativeLang} onBack={() => setOpenBasic(null)} cards={cards} />;

  return (
    <div className="stack">
      <div className="toolbar">
        <input type="search" placeholder="Thema, Lied, Buch suchen …" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Sammlungen suchen" />
        <select value={sort} onChange={(e) => setSort(e.target.value as "new" | "rating")} aria-label="Sortierung">
          <option value="rating">Beste Bewertung</option>
          <option value="new">Neueste</option>
        </select>
      </div>
      <div className="chips">
        <button className={`chip ${type === "" ? "on" : ""}`} onClick={() => setType("")}>Alle</button>
        {MEDIA_TYPES.map((t) => (
          <button key={t} className={`chip ${type === t ? "on" : ""}`} onClick={() => setType(t)}>{t === "topic" ? "Themen" : MEDIA_LABEL[t]}</button>
        ))}
        <button className={`chip ${type === BASICS ? "on" : ""}`} onClick={() => setType(BASICS)}>Grundwortschatz</button>
      </div>
      {!status.online && <div className="warn-box">Offline – geteilte Medien sind gerade nicht erreichbar.</div>}
      {error && <div className="error">{error}</div>}
      {type === BASICS && (
        <ul className="list">
          {basics === null && <li className="muted">Lade …</li>}
          {basics?.length === 0 && <Empty>Für {LANGUAGES[lang].name} gibt es noch keinen Grundwortschatz nach Niveau. Unter „Lernstand“ findest du die Niveau-Listen.</Empty>}
          {basics?.map((p) => (
            <li key={p.id} className="card row-card">
              <button className="link" onClick={() => setOpenBasic(p.id)}>{p.title}</button>
              <div className="muted small">{p.description}</div>
              {p.level && <CefrBadge level={p.level} lang={lang} />}
            </li>
          ))}
        </ul>
      )}
      {type !== BASICS && list && list.length === 0 && !error && <Empty>Hier gibt es noch nichts. Du kannst unter „Meine“ eine eigene Sammlung anlegen und teilen.</Empty>}
      <ul className="list" hidden={type === BASICS}>
        {list?.map((m) => (
          <li key={m.id} className="card row-card">
            <div className="row">
              <button className="link" onClick={() => setOpen(m.id)}>{m.title}</button>
              {m.mediaType && <span className="badge subtle">{MEDIA_LABEL[m.mediaType as keyof typeof MEDIA_LABEL]}</span>}
              <span className="badge">{LANGUAGES[m.lang].name}</span>
              <span className="spacer" />
              <Difficulty value={m.rating.average} count={m.rating.count} />
            </div>
            <div className="muted small">{m.itemCount} Wörter · von {m.ownerName}</div>
            {m.level && <CefrBadge level={m.level} lang={m.lang} />}
          </li>
        ))}
      </ul>
      <label className="inline small">
        <input type="checkbox" checked={allLangs} onChange={(e) => setAllLangs(e.target.checked)} />
        Alle Sprachen zeigen (sonst nur {LANGUAGES[lang].name})
      </label>
      {user.learnLangs.length === 0 && <div className="muted small">Tipp: Lernsprache im Profil wählen.</div>}
    </div>
  );
}

function MediaDetail({ id, cards, onBack }: { id: string; cards: CardRow[]; onBack: () => void }) {
  const { collections, user, token } = useSession();
  const [detail, setDetail] = useState<(CatalogCollection & { myRating: number | null }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = () =>
    api
      .publicCollection(id, user.nativeLang, token)
      .then(setDetail)
      .catch(() => setError("Medium nicht verfügbar."));

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, token, user.nativeLang]);

  if (error) return <div className="error">{error}</div>;
  if (!detail?.items) return <div className="muted">Lade …</div>;
  const detailItems = detail.items;
  const cov = coverage(detailItems, cards);
  const missing = cov.missing;

  const copyToOwn = () => {
    const row = newMediaCollection({
      kind: "media",
      mediaType: detail.mediaType as MediaCollectionRow["mediaType"],
      title: detail.title,
      description: detail.description,
      lang: detail.lang,
      level: detail.level,
      visibility: "private",
      ownerName: user.name,
      glossLang: commonGlossLang(detailItems, detail.glossLang ?? null),
      items: detailItems.map((i) => ({ lemma: i.lemma, lang: i.lang, lexemeId: i.lexemeId, gloss: i.gloss, glossLang: i.glossLang ?? detail.glossLang ?? null, pronunciation: i.pronunciation ?? null, cefr: i.cefr })),
    });
    void collections.collections.insert(row);
  };

  const rate = async (difficulty: number) => {
    if (!token) return;
    setSaving(true);
    try {
      await api.rate(token, id, difficulty);
      await load();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="stack">
      <button onClick={onBack}><IconBack size={16} aria-hidden /> Zurück</button>
      <div className="card stack">
        <div className="row">
          <h2>{detail.title}</h2>
          {detail.mediaType && <span className="badge subtle">{MEDIA_LABEL[detail.mediaType as keyof typeof MEDIA_LABEL]}</span>}
        </div>
        <p className="muted">{detail.description}</p>
        <div className="muted small">von {detail.ownerName} · {detail.itemCount} Wörter</div>
        <Coverage ratio={cov.ratio} known={cov.known} learning={cov.learning} total={cov.total} />
        <div className="row">
          <LearnMissing missing={missing} lang={detail.lang} />
          <button onClick={copyToOwn}>Als eigene Sammlung übernehmen</button>
        </div>
        <div className="stack">
          <div className="row">
            <span className="muted">Schwierigkeit:</span>
            <Difficulty value={detail.rating.average} count={detail.rating.count} />
          </div>
          {token ? (
            <div className="row" role="radiogroup" aria-label="Schwierigkeit bewerten">
              {[1, 2, 3, 4, 5].map((d) => (
                <button key={d} className={`star ${detail.myRating && d <= detail.myRating ? "on" : ""}`} disabled={saving} onClick={() => rate(d)} aria-label={`${d} von 5`}>
                  <IconStar size={18} fill="currentColor" aria-hidden />
                </button>
              ))}
              <span className="muted small">{detail.myRating ? `Deine Bewertung: ${detail.myRating}` : "Bewerte die Schwierigkeit"}</span>
            </div>
          ) : (
            <div className="muted small">Zum Bewerten bitte unter Profil ein Konto anlegen.</div>
          )}
        </div>
      </div>
      <ItemList items={detailItems} lang={detail.lang} cards={cards} />
    </div>
  );
}


/* ---------- Meine Sammlungen ---------- */

function MyCollections({ initialOpen = null }: { initialOpen?: string | null }) {
  const { collections, token, engine } = useSession();
  const [lang] = useActiveLang();
  const cards = (useLiveQuery((q) => collections.cards).data ?? []) as CardRow[];
  const mine = (useLiveQuery((q) => collections.collections).data ?? []) as MediaCollectionRow[];
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState<string | null>(initialOpen);
  const visible = mine.filter((c) => !c.deleted).sort((a, b) => b.createdAt - a.createdAt);
  const open = visible.find((c) => c.id === openId);

  if (creating) return <CreateCollection onDone={() => setCreating(false)} defaultLang={lang} />;
  if (open) return <OwnDetail c={open} cards={cards} onBack={() => setOpenId(null)} engine={engine} token={token} />;

  return (
    <div className="stack">
      <div className="row">
        <span className="muted small">{visible.length} eigene Sammlungen{token ? "" : " (lokal, ohne Konto)"}</span>
        <span className="spacer" />
        <button className="primary" onClick={() => setCreating(true)}>+ Neue Sammlung</button>
      </div>
      {visible.length === 0 && <Empty>Lege eine Sammlung für ein Lied, Buch oder einen Film an – oder einen eigenen Lernpfad.</Empty>}
      <ul className="list">
        {visible.map((c) => {
          const cov = coverage(c.items, cards);
          return (
            <li key={c.id} className="card row-card">
              <div className="row">
                <button className="link" onClick={() => setOpenId(c.id)}>{c.title}</button>
                <span className="badge subtle">{c.kind === "path" ? "Lernpfad" : MEDIA_LABEL[(c.mediaType ?? "other") as keyof typeof MEDIA_LABEL]}</span>
                {c.visibility === "public" && <span className="badge">geteilt</span>}
                <span className="spacer" />
                <span className="muted small">{Math.round(cov.ratio * 100)} % bekannt</span>
              </div>
            </li>
          );
        })}
      </ul>
      {!token && visible.some((c) => c.visibility === "public") && (
        <div className="muted small">Geteilte Sammlungen werden erst mit Konto veröffentlicht.</div>
      )}
    </div>
  );
}

function CreateCollection({ onDone, defaultLang }: { onDone: () => void; defaultLang: LangCode }) {
  const { collections, user, token } = useSession();
  const [kind, setKind] = useState<"path" | "media">("media");
  const [mediaType, setMediaType] = useState<(typeof MEDIA_TYPES)[number]>("song");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const lang = defaultLang; // Fokussprache
  const [level, setLevel] = useState<string>("");
  const [text, setText] = useState("");
  const [share, setShare] = useState(false);
  /** Bedeutungen aus dem Wörterbuch-Abgleich samt ihrer Sprache (Lemma → Bedeutung); die Textzeilen tragen die Sprache nicht. */
  const [extracted, setExtracted] = useState<Record<string, { gloss: string; glossLang: string }>>({});
  // Unveränderte Abgleich-Zeilen behalten die Sprache ihres Treffers (z. B. englischer Rückfall);
  // getippte oder geänderte Bedeutungen gelten als Muttersprache.
  const items = useMemo(
    () =>
      parseItemLines(text, lang).map((i) => ({
        ...i,
        glossLang: i.gloss ? (extracted[i.lemma]?.gloss === i.gloss ? extracted[i.lemma].glossLang : user.nativeLang) : null,
      })),
    [text, lang, extracted, user.nativeLang],
  );
  const [extractInfo, setExtractInfo] = useState<string | null>(null);

  /** Ersetzt den Text durch die im Wörterbuch gefundenen Wörter (mit Bedeutung), unbekannte bleiben als Hinweis. */
  const [source, setSource] = useState("");

  /**
   * Text (z. B. Liedtext, Buchkapitel) einmalig auswerten: alle vorkommenden Wörter werden als
   * Wortliste übernommen, der Text selbst wird verworfen und nie gespeichert. Wörter ohne
   * Wörterbucheintrag bleiben in der Liste und verknüpfen sich später automatisch.
   */
  const extractFromSource = async () => {
    try {
      const { matches, unknown } = await extract(lang, source, user.nativeLang);
      const lines = [
        ...matches.map((m) => {
          const pron = m.romanization ? ` [${m.romanization}]` : "";
          return m.gloss ? `${m.lemma}${pron} = ${m.gloss}` : `${m.lemma}${pron}`;
        }),
        ...unknown,
      ];
      setExtracted((prev) => {
        const next = { ...prev };
        for (const m of matches) if (m.gloss) next[m.lemma] = { gloss: m.gloss, glossLang: m.glossLang ?? user.nativeLang };
        return next;
      });
      setText((prev) => [prev.trim(), ...lines].filter(Boolean).join("\n"));
      setSource("");
      setExtractInfo(
        `${matches.length + unknown.length} Wörter übernommen: ${matches.length} aus dem Wörterbuch` +
          (unknown.length ? `, ${unknown.length} noch ohne Eintrag (werden verknüpft, sobald es sie gibt)` : "") +
          ". Der Text selbst wurde nicht gespeichert.",
      );
    } catch {
      setExtractInfo("Auswertung fehlgeschlagen (offline?).");
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim() || items.length === 0) return;
    const row = newMediaCollection({
      kind,
      mediaType: kind === "media" ? mediaType : null,
      title: title.trim(),
      description: description.trim(),
      lang,
      level: level || null,
      visibility: share ? "public" : "private",
      ownerName: user.name,
      glossLang: commonGlossLang(items, user.nativeLang), // getippt = Muttersprache, Wörterbuch-Treffer behalten ihre Sprache
      items,
    });
    void collections.collections.insert(row);
    onDone();
  };

  return (
    <form className="card stack" onSubmit={submit}>
      <h2>Neue Sammlung</h2>
      <div className="segmented">
        <button type="button" className={kind === "media" ? "on" : ""} onClick={() => setKind("media")}>Medium</button>
        <button type="button" className={kind === "path" ? "on" : ""} onClick={() => setKind("path")}>Lernpfad</button>
      </div>
      {kind === "media" && (
        <label>
          Art
          <select value={mediaType} onChange={(e) => setMediaType(e.target.value as (typeof MEDIA_TYPES)[number])}>
            {MEDIA_TYPES.map((t) => (
              <option key={t} value={t}>{MEDIA_LABEL[t]}</option>
            ))}
          </select>
        </label>
      )}
      <label>
        Titel
        <input required value={title} onChange={(e) => setTitle(e.target.value)} maxLength={160} />
      </label>
      <label>
        Niveau (optional) · Sprache: {LANGUAGES[lang].name}
        <select value={level} onChange={(e) => setLevel(e.target.value)}>
          <option value="">–</option>
          {["A1", "A2", "B1", "B2", "C1", "C2"].map((l) => (
            <option key={l} value={l}>{l}</option>
          ))}
        </select>
      </label>
      <label>
        Beschreibung
        <textarea value={description} onChange={(e) => setDescription(e.target.value)} maxLength={2000} rows={2} />
      </label>
      <label>
        Text auswerten (optional, z. B. ein Liedtext, den du besitzt)
        <textarea
          value={source}
          onChange={(e) => setSource(e.target.value)}
          rows={5}
          placeholder="Text einfügen – es werden nur die vorkommenden Wörter übernommen, der Text wird nicht gespeichert."
          dir={lang === "fa" ? "rtl" : "ltr"}
        />
      </label>
      <div className="row">
        <button type="button" onClick={extractFromSource} disabled={!source.trim()}>
          Wörter aus Text übernehmen
        </button>
      </div>
      <label>
        Wortliste (eine Zeile pro Wort, optional „wort [aussprache] = bedeutung“)
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={8} placeholder={"Haus = house\nآب [āb] = Wasser\nHund"} />
      </label>
      <div className="muted small">{items.length} Wörter in der Liste</div>
      {extractInfo && <div className="muted small" role="status">{extractInfo}</div>}
      <label className="inline">
        <input type="checkbox" checked={share} onChange={(e) => setShare(e.target.checked)} disabled={!token} />
        Mit anderen teilen {token ? "" : "(Konto nötig)"}
      </label>
      <div className="row">
        <button className="primary" disabled={!title.trim() || items.length === 0}>Speichern</button>
        <button type="button" onClick={onDone}>Abbrechen</button>
      </div>
    </form>
  );
}

function OwnDetail({ c, cards, onBack, engine, token }: { c: MediaCollectionRow; cards: CardRow[]; onBack: () => void; engine: { getStatus: () => { enabled: boolean } }; token: string | null }) {
  const { collections } = useSession();
  const cov = coverage(c.items, cards);
  const missing = cov.missing;
  const remove = () => {
    collections.collections.update(c.id, (d) => {
      d.deleted = true;
      d.updatedAt = Date.now();
    });
    onBack();
  };
  const toggleShare = () => {
    collections.collections.update(c.id, (d) => {
      d.visibility = d.visibility === "public" ? "private" : "public";
      d.updatedAt = Date.now();
    });
  };
  return (
    <div className="stack">
      <button onClick={onBack}><IconBack size={16} aria-hidden /> Zurück</button>
      <div className="card stack">
        <h2>{c.title}</h2>
        {c.description && <p className="muted">{c.description}</p>}
        <Coverage ratio={cov.ratio} known={cov.known} learning={cov.learning} total={cov.total} />
        <div className="row">
          <LearnMissing missing={missing} lang={c.lang as LangCode} />
          <button onClick={toggleShare} disabled={!token || engine.getStatus().enabled === false}>
            {c.visibility === "public" ? "Nicht mehr teilen" : "Teilen"}
          </button>
          <span className="spacer" />
          <button className="danger" onClick={remove}>Löschen</button>
        </div>
        {!token && <div className="muted small">Teilen ist mit Konto möglich.</div>}
      </div>
      <ItemList items={c.items} lang={c.lang as LangCode} cards={cards} defaultGlossLang={c.glossLang ?? null} />
    </div>
  );
}


/* ---------- Lernstand: dein Wortschatz gegen ganze Niveaus ---------- */

function LevelCheckView() {
  const { user, collections } = useSession();
  const [lang, , learning] = useActiveLang();
  const [checks, setChecks] = useState<LevelCheck[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<LevelCheck | null>(null);
  const [onlyMissing, setOnlyMissing] = useState(true);
  const cards = (useLiveQuery(() => collections.cards).data ?? []) as CardRow[];
  const { glyphs } = useGlyphIndex(lang);
  const glyphProgress = useGlyphProgress(lang);

  useEffect(() => {
    setChecks(null);
    setOpen(null);
    setError(null);
    api.levels(lang, user.nativeLang).then(setChecks).catch(() => setError("Niveau-Listen konnten nicht geladen werden."));
  }, [lang, user.nativeLang]);

  const results = useMemo(() => (checks ?? []).map((c) => ({ check: c, cov: coverage(c.items, cards) })), [checks, cards]);

  // Kanji je JLPT-Stufe (aus dem Zeichen-Index): „sicher“ = Lesen wird schon wiederholt.
  const kanji = useMemo(() => {
    if (!glyphs || lang !== "ja") return [];
    return [5, 4, 3, 2, 1].map((n) => {
      const list = glyphs.filter((g) => g.script === "kanji" && g.jlpt === n);
      let known = 0;
      let seen = 0;
      for (const g of list) {
        const row = glyphProgress.get(g.c);
        if (!row?.read && !row?.write) continue;
        seen++;
        const s = glyphStatus(row.read ?? row.write);
        if (s === "review" || s === "mastered") known++;
      }
      return { level: `N${n}`, total: list.length, known, seen };
    });
  }, [glyphs, glyphProgress, lang]);

  if (learning.length === 0) return <Empty>Wähle unter Profil eine Lernsprache.</Empty>;

  if (open) {
    const cov = coverage(open.items, cards);
    const shown = onlyMissing ? cov.missing : open.items;
    return (
      <div className="stack">
        <button onClick={() => setOpen(null)}><IconBack size={16} aria-hidden /> Zurück</button>
        <div className="card stack">
          <h2>{open.label}</h2>
          <p className="muted small">{open.description}</p>
          <Coverage ratio={cov.ratio} known={cov.known} learning={cov.learning} total={cov.total} />
          <div className="row wrap">
            <LearnMissing missing={cov.missing} lang={lang} />
          </div>
          <label className="inline small">
            <input type="checkbox" checked={onlyMissing} onChange={(e) => setOnlyMissing(e.target.checked)} /> nur fehlende Wörter zeigen ({cov.missing.length})
          </label>
        </div>
        <ItemList items={shown.slice(0, 500)} lang={lang} cards={cards} />
        {shown.length > 500 && <div className="muted small">… und {shown.length - 500} weitere. Übernimm erst einen Teil, dann wird die Liste kürzer.</div>}
      </div>
    );
  }

  return (
    <div className="stack">
      <div className="muted small">
        Wie viel kannst du schon von einem Niveau? Abgeglichen werden alle Wörter in deinem Wortschatz.
      </div>
      {error && <div className="error">{error}</div>}
      {checks === null && !error && <div className="muted">Lade …</div>}
      {checks?.length === 0 && <Empty>Für {LANGUAGES[lang].name} gibt es noch keine Niveau-Listen.</Empty>}
      <ul className="list">
        {results.map(({ check, cov }) => (
          <li key={check.id} className="card row-card">
            <div className="row">
              <button className="link" onClick={() => setOpen(check)}><b>{check.label}</b></button>
              {check.estimated && <span className="badge subtle" title="Stufen nach Häufigkeit geschätzt">geschätzt</span>}
              {check.nonCommercial && <span className="badge subtle" title="Quelle nur für nicht-kommerzielle Nutzung lizenziert">nicht kommerziell</span>}
              <span className="spacer" />
              <span className="small"><b>{Math.round(cov.ratio * 100)} %</b> sicher</span>
            </div>
            <Coverage ratio={cov.ratio} known={cov.known} learning={cov.learning} total={cov.total} />
          </li>
        ))}
      </ul>
      {kanji.length > 0 && (
        <section className="stack">
          <h3 className="section-title">Kanji nach JLPT-Stufe</h3>
          <ul className="list">
            {kanji.map((k) => (
              <li key={k.level} className="card row-card">
                <div className="row">
                  <b>{levelLabel("ja", k.level === "N5" ? "A1" : k.level === "N4" ? "A2" : k.level === "N3" ? "B1" : k.level === "N2" ? "B2" : "C1")} · {k.total} Kanji</b>
                  <span className="spacer" />
                  <span className="small">{k.known} sicher · {k.seen} geübt</span>
                </div>
                <div className="coverage"><div className="bar"><span style={{ width: `${k.total ? Math.round((k.known / k.total) * 100) : 0}%` }} /></div></div>
              </li>
            ))}
          </ul>
        </section>
      )}
      {checks && checks.length > 0 && (
        <div className="muted small">
          Quellen:{" "}
          {[...new Set(checks.filter((c) => c.id.startsWith("file:")).map((c) => c.description))].map((d) => (
            <p key={d}>{d}</p>
          ))}
          <Link to="/about">Alle Quellen und Lizenzen</Link>
        </div>
      )}
    </div>
  );
}
