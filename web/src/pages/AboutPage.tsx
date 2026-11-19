import { Link } from "react-router-dom";
import { PageHeader } from "../components/PageHeader";
import { IconInfo } from "../components/icons";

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
    title: "Wörterbuch",
    sources: [
      { name: "JMdict (über jmdict-simplified)", url: "https://www.edrdg.org/jmdict/j_jmdict.html", use: "Japanisch: Wörter, Lesungen, englische und deutsche Bedeutungen", license: "CC BY-SA 4.0, © Electronic Dictionary Research and Development Group", licenseUrl: BY_SA_4 },
      { name: "Tatoeba", url: "https://tatoeba.org", use: "Beispielsätze mit Übersetzung", license: "CC BY 2.0 FR", licenseUrl: "https://creativecommons.org/licenses/by/2.0/fr/" },
      { name: "wordhoard", url: "https://github.com/natema/wordhoard", use: "Deutsch, Englisch, Spanisch: Wortart, Genus, Formen, Niveau-Schätzung", license: "CC BY-SA 4.0", licenseUrl: BY_SA_4 },
      { name: "FreeDict spa-eng", url: "https://freedict.org", use: "Spanisch–Englisch", license: "GPL-2.0 oder neuer", licenseUrl: "https://www.gnu.org/licenses/old-licenses/gpl-2.0.html" },
      { name: "FrequencyWords (OpenSubtitles 2018, Japanisch 2016)", url: "https://github.com/hermitdave/FrequencyWords", use: "Häufigkeitsränge; Persisch: Niveau-Schätzung", license: "CC BY-SA 4.0 (Inhalt), MIT (Code)", licenseUrl: BY_SA_4 },
      { name: "Wiktionary über kaikki.org / wiktextract", url: "https://kaikki.org", use: "Persisch: Bedeutungen, Beispielsätze, Umschrift, Wortformen", license: "CC BY-SA 4.0 / GFDL", licenseUrl: BY_SA_4 },
      { name: "Persisch–Deutsch-Wörterbuch (FarsInGerman)", url: "#", use: "Persische Wörter mit Aussprache und deutschen Bedeutungen", license: "eigene Daten" },
      { name: "Ergänzungen (maschinell erzeugt)", url: "#", use: "Persisch und Japanisch: deutsche Bedeutungen, wo die Quellen keine haben, und einzelne fehlende Wörter", license: "eigene Daten", note: "Von einem Sprachmodell geschrieben und noch nicht von Muttersprachlern geprüft; nur dort, wo sonst keine Bedeutung stünde." },
    ],
  },
  {
    title: "Niveau-Listen (Lernstand)",
    intro: "Die Einstufungen sind Annäherungen. Für das JLPT gibt es keine offiziellen Wortlisten.",
    sources: [
      { name: "OpenJLPT", url: "https://github.com/evanclan/OpenJLPT", use: "Japanisch: Wörter je JLPT-Stufe N5–N1", license: "CC BY-SA 4.0", licenseUrl: BY_SA_4, note: "Stufen nach den Listen von Jonathan Waller (tanos.co.uk, CC BY)" },
      { name: "CEFR-J Vocabulary Profile 1.5", url: "https://github.com/openlanguageprofiles/olp-en-cefrj", use: "Englisch A1–B2", license: "frei für Forschung und kommerzielle Nutzung mit Quellenangabe, © Tono Laboratory, TUFS", note: "Zitiert nach: CEFR-J Wordlist Version 1.5, Tono Laboratory, Tokyo University of Foreign Studies" },
      { name: "Octanove Vocabulary Profile C1/C2 1.0", url: "https://github.com/openlanguageprofiles/olp-en-cefrj", use: "Englisch C1–C2", license: "CC BY-SA 4.0", licenseUrl: BY_SA_4 },
      { name: "iRead4Skills – Basic Lexicons per Complexity Level", url: "https://zenodo.org/records/10889986", use: "Spanisch A1–B1", license: "CC BY 4.0", licenseUrl: BY_4 },
      { name: "Leipzig Corpora Collection (pes_wikipedia_2021)", url: "https://wortschatz.uni-leipzig.de", use: "Persisch: Niveau-Schätzung nach Häufigkeit", license: "CC BY 4.0", licenseUrl: BY_4, note: "D. Goldhahn, T. Eckart, U. Quasthoff (2012): Building Large Monolingual Dictionaries at the Leipzig Corpora Collection. LREC" },
      { name: "DAFlex (CEFRLex)", url: "https://cental.uclouvain.be/cefrlex/daflex/", use: "Deutsch A1–C2", license: "CC BY-NC-SA 4.0", licenseUrl: BY_NC_SA_4, nc: true, note: "Pintard & François (2020), UCLouvain CENTAL" },
      { name: "ELELex (CEFRLex)", url: "https://cental.uclouvain.be/cefrlex/elelex/", use: "Spanisch B2–C1", license: "CC BY-NC-SA 4.0", licenseUrl: BY_NC_SA_4, nc: true, note: "François et al. (2016), UCLouvain CENTAL" },
    ],
  },
  {
    title: "Schrift, Aussprache, Kalender",
    sources: [
      { name: "KanjiVG", url: "https://kanjivg.tagaini.net", use: "Strichreihenfolge für Kana und Kanji", license: "CC BY-SA 3.0, © Ulrich Apel", licenseUrl: "https://creativecommons.org/licenses/by-sa/3.0/" },
      { name: "KANJIDIC2 (über kanji-data)", url: "https://www.edrdg.org/wiki/index.php/KANJIDIC_Project", use: "Kanji: Lesungen, Bedeutungen, Strichzahl, JLPT-Stufe", license: "CC BY-SA 4.0, © EDRDG", licenseUrl: BY_SA_4 },
      { name: "Lingua Libre / Wikimedia Commons", url: "https://lingualibre.org", use: "Echte Aussprache-Aufnahmen", license: "je Aufnahme angegeben, meist CC BY-SA 4.0", licenseUrl: BY_SA_4 },
      { name: "eSpeak NG (echogarden)", url: "https://github.com/espeak-ng/espeak-ng", use: "Erzeugte Aussprache und Lautschrift", license: "GPL-3.0", licenseUrl: "https://www.gnu.org/licenses/gpl-3.0.html" },
      { name: "Unicode CLDR", url: "https://cldr.unicode.org", use: "Wochentage und Monate (Themen-Sammlungen)", license: "Unicode License v3", licenseUrl: "https://www.unicode.org/license.txt" },
    ],
  },
];

/** Info-Seite: woher die Daten kommen und unter welchen Bedingungen sie genutzt werden. */
export function AboutPage() {
  const hasNc = SECTIONS.some((s) => s.sources.some((x) => x.nc));
  return (
    <div className="stack">
      <PageHeader icon={<IconInfo size={22} />} title="Quellen & Lizenzen" subtitle="Woher Wörter, Niveaus, Schrift und Aussprache kommen" />
      <p className="small">
        VoChat baut auf offenen Daten auf. Herzlichen Dank an alle, die sie erstellen und pflegen. Daten unter „CC BY-SA“ (Share-Alike) dürfen
        nur unter derselben Lizenz weitergegeben werden. Das gilt auch für daraus abgeleitete Wortlisten.
      </p>
      {hasNc && (
        <div className="warn-box small">
          Mit <b>nicht kommerziell</b> markierte Listen (CC BY-NC-SA) dürfen nur genutzt werden, solange VoChat nicht kommerziell betrieben wird.
          Für einen kommerziellen Betrieb müssen sie entfernt werden (Server-Einstellung <code>LEVELS_NONCOMMERCIAL=off</code>) oder es braucht eine
          Lizenz der Rechteinhaber.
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
                  {x.nc && <span className="badge subtle">nicht kommerziell</span>}
                </div>
                <div className="small">{x.use}</div>
                <div className="muted small">
                  Lizenz: {x.licenseUrl ? <a href={x.licenseUrl} target="_blank" rel="noreferrer">{x.license}</a> : x.license}
                  {x.note && <> · {x.note}</>}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <section className="card stack small">
        <h3>Eigene Inhalte</h3>
        <p>
          Einstiegsschritte, Lernpfade und Themen-Sammlungen sind von VoChat zusammengestellt und mit den Quellen oben abgeglichen. Fehler gefunden?
          Schlag eine Korrektur in der <Link to="/community">Community</Link> vor.
        </p>
      </section>
    </div>
  );
}
