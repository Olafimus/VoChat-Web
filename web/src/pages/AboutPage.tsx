import { Link } from "react-router-dom";
import { PageHeader } from "../components/PageHeader";
import { IconInfo } from "../components/icons";
import { t, tx } from "../lib/i18n";

type Source = { name: string; url: string; use: string; license: string; licenseUrl?: string; nc?: boolean; note?: string };

const BY_SA_4 = "https://creativecommons.org/licenses/by-sa/4.0/";
const BY_4 = "https://creativecommons.org/licenses/by/4.0/";
const BY_NC_SA_4 = "https://creativecommons.org/licenses/by-nc-sa/4.0/";

/**
 * Quellen und Lizenzen. Pflicht für die eingebundenen Daten (Namensnennung, Share-Alike-Hinweis);
 * neue Quellen bitte hier UND in docs/DICTIONARY_SOURCES.md eintragen.
 */
const SECTIONS: { title: string; intro?: string; sources: Source[] }[] = [
  {
    title: t("Wörterbuch"),
    sources: [
      { name: t("JMdict (über jmdict-simplified)"), url: "https://www.edrdg.org/jmdict/j_jmdict.html", use: t("Japanisch: Wörter, Lesungen, englische und deutsche Bedeutungen"), license: "CC BY-SA 4.0, © Electronic Dictionary Research and Development Group", licenseUrl: BY_SA_4 },
      { name: "Tatoeba", url: "https://tatoeba.org", use: t("Beispielsätze mit Übersetzung"), license: "CC BY 2.0 FR", licenseUrl: "https://creativecommons.org/licenses/by/2.0/fr/" },
      { name: "wordhoard", url: "https://github.com/natema/wordhoard", use: t("Deutsch, Englisch, Spanisch: Wortart, Genus, Formen, Niveau-Schätzung"), license: "CC BY-SA 4.0", licenseUrl: BY_SA_4 },
      { name: "FreeDict spa-eng", url: "https://freedict.org", use: t("Spanisch–Englisch"), license: t("GPL-2.0 oder neuer"), licenseUrl: "https://www.gnu.org/licenses/old-licenses/gpl-2.0.html" },
      { name: t("FrequencyWords (OpenSubtitles 2018, Japanisch 2016)"), url: "https://github.com/hermitdave/FrequencyWords", use: t("Häufigkeitsränge; Persisch: Niveau-Schätzung"), license: t("CC BY-SA 4.0 (Inhalt), MIT (Code)"), licenseUrl: BY_SA_4 },
      { name: t("Wiktionary über kaikki.org / wiktextract"), url: "https://kaikki.org", use: t("Persisch und Deutsch: Bedeutungen, Beispielsätze, Umschrift, Genus, Wortformen"), license: "CC BY-SA 4.0 / GFDL", licenseUrl: BY_SA_4 },
      { name: t("Persisch–Deutsch-Wörterbuch (FarsInGerman)"), url: "#", use: t("Persische Wörter mit Aussprache und deutschen Bedeutungen"), license: t("eigene Daten") },
      { name: t("Ergänzungen (maschinell erzeugt)"), url: "#", use: t("Persisch und Japanisch: deutsche Bedeutungen, wo die Quellen keine haben, und einzelne fehlende Wörter"), license: t("eigene Daten"), note: t("Von einem Sprachmodell geschrieben und noch nicht von Muttersprachlern geprüft; nur dort, wo sonst keine Bedeutung stünde.") },
    ],
  },
  {
    title: t("Niveau-Listen (Lernstand)"),
    intro: t("Die Einstufungen sind Annäherungen. Für das JLPT gibt es keine offiziellen Wortlisten."),
    sources: [
      { name: "OpenJLPT", url: "https://github.com/evanclan/OpenJLPT", use: t("Japanisch: Wörter je JLPT-Stufe N5–N1"), license: "CC BY-SA 4.0", licenseUrl: BY_SA_4, note: t("Stufen nach den Listen von Jonathan Waller (tanos.co.uk, CC BY)") },
      { name: "CEFR-J Vocabulary Profile 1.5", url: "https://github.com/openlanguageprofiles/olp-en-cefrj", use: t("Englisch A1–B2"), license: t("frei für Forschung und kommerzielle Nutzung mit Quellenangabe, © Tono Laboratory, TUFS"), note: t("Zitiert nach: {source}", { source: "CEFR-J Wordlist Version 1.5, Tono Laboratory, Tokyo University of Foreign Studies" }) },
      { name: "Octanove Vocabulary Profile C1/C2 1.0", url: "https://github.com/openlanguageprofiles/olp-en-cefrj", use: t("Englisch C1–C2"), license: "CC BY-SA 4.0", licenseUrl: BY_SA_4 },
      { name: "iRead4Skills – Basic Lexicons per Complexity Level", url: "https://zenodo.org/records/10889986", use: t("Spanisch A1–B1"), license: "CC BY 4.0", licenseUrl: BY_4 },
      { name: "Leipzig Corpora Collection (pes_wikipedia_2021)", url: "https://wortschatz.uni-leipzig.de", use: t("Persisch: Niveau-Schätzung nach Häufigkeit"), license: "CC BY 4.0", licenseUrl: BY_4, note: "D. Goldhahn, T. Eckart, U. Quasthoff (2012): Building Large Monolingual Dictionaries at the Leipzig Corpora Collection. LREC" },
      { name: "DAFlex (CEFRLex)", url: "https://cental.uclouvain.be/cefrlex/daflex/", use: t("Deutsch A1–C2"), license: "CC BY-NC-SA 4.0", licenseUrl: BY_NC_SA_4, nc: true, note: "Pintard & François (2020), UCLouvain CENTAL" },
      { name: "ELELex (CEFRLex)", url: "https://cental.uclouvain.be/cefrlex/elelex/", use: t("Spanisch B2–C1"), license: "CC BY-NC-SA 4.0", licenseUrl: BY_NC_SA_4, nc: true, note: "François et al. (2016), UCLouvain CENTAL" },
    ],
  },
  {
    title: t("Schrift, Aussprache, Kalender"),
    sources: [
      { name: "KanjiVG", url: "https://kanjivg.tagaini.net", use: t("Strichreihenfolge für Kana und Kanji"), license: "CC BY-SA 3.0, © Ulrich Apel", licenseUrl: "https://creativecommons.org/licenses/by-sa/3.0/" },
      { name: t("KANJIDIC2 (über kanji-data)"), url: "https://www.edrdg.org/wiki/index.php/KANJIDIC_Project", use: t("Kanji: Lesungen, Bedeutungen, Strichzahl, JLPT-Stufe"), license: "CC BY-SA 4.0, © EDRDG", licenseUrl: BY_SA_4 },
      { name: "kuromoji.js / IPADIC", url: "https://github.com/takuyaa/kuromoji.js", use: t("Umschrift (Romaji) der japanischen Sätze, einmalig erzeugt"), license: "Apache-2.0, IPADIC © NAIST", licenseUrl: "https://www.apache.org/licenses/LICENSE-2.0" },
      { name: "Lingua Libre / Wikimedia Commons", url: "https://lingualibre.org", use: t("Echte Aussprache-Aufnahmen"), license: t("je Aufnahme angegeben, meist CC BY-SA 4.0"), licenseUrl: BY_SA_4 },
      { name: "eSpeak NG (echogarden)", url: "https://github.com/espeak-ng/espeak-ng", use: t("Erzeugte Aussprache und Lautschrift"), license: "GPL-3.0", licenseUrl: "https://www.gnu.org/licenses/gpl-3.0.html" },
      { name: "Unicode CLDR", url: "https://cldr.unicode.org", use: t("Wochentage und Monate (Themen-Sammlungen)"), license: "Unicode License v3", licenseUrl: "https://www.unicode.org/license.txt" },
    ],
  },
];

/** Info-Seite: woher die Daten kommen und unter welchen Bedingungen sie genutzt werden. */
export function AboutPage() {
  const hasNc = SECTIONS.some((s) => s.sources.some((x) => x.nc));
  return (
    <div className="stack">
      <PageHeader icon={<IconInfo size={22} />} title={t("Quellen & Lizenzen")} subtitle={t("Woher Wörter, Niveaus, Schrift und Aussprache kommen")} />
      <p className="small">
        {t("VoChat baut auf offenen Daten auf. Herzlichen Dank an alle, die sie erstellen und pflegen. Daten unter „CC BY-SA“ (Share-Alike) dürfen nur unter derselben Lizenz weitergegeben werden. Das gilt auch für daraus abgeleitete Wortlisten.")}
      </p>
      {hasNc && (
        <div className="warn-box small">
          {tx("Mit {nc} markierte Listen (CC BY-NC-SA) dürfen nur genutzt werden, solange VoChat nicht kommerziell betrieben wird. Für einen kommerziellen Betrieb müssen sie entfernt werden (Server-Einstellung {setting}) oder es braucht eine Lizenz der Rechteinhaber.", {
            nc: <b>{t("nicht kommerziell")}</b>,
            setting: <code dir="ltr">LEVELS_NONCOMMERCIAL=off</code>,
          })}
        </div>
      )}
      {SECTIONS.map((s) => (
        <section key={s.title} className="card stack">
          <h3>{s.title}</h3>
          {s.intro && <p className="muted small">{s.intro}</p>}
          <ul className="source-list">
            {s.sources.map((x) => (
              <li key={x.name}>
                <div className="row wrap">
                  {x.url === "#" ? <b>{x.name}</b> : <a href={x.url} target="_blank" rel="noreferrer"><b>{x.name}</b></a>}
                  {x.nc && <span className="badge subtle">{t("nicht kommerziell")}</span>}
                </div>
                <div className="small">{x.use}</div>
                <div className="muted small">
                  {tx("Lizenz: {license}", { license: x.licenseUrl ? <a href={x.licenseUrl} target="_blank" rel="noreferrer">{x.license}</a> : x.license })}
                  {x.note && <> · {x.note}</>}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <section className="card stack small">
        <h3>{t("Eigene Inhalte")}</h3>
        <p>
          {tx("Einstiegsschritte, Lernpfade und Themen-Sammlungen sind von VoChat zusammengestellt und mit den Quellen oben abgeglichen. Fehler gefunden? Schlag eine Korrektur in der {community} vor.", { community: <Link to="/community">{t("Community")}</Link> })}
        </p>
      </section>
    </div>
  );
}
