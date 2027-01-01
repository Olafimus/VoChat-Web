/**
 * Deutsche Verbbeugung: starke und unregelmäßige Verben aus einer Tabelle, alle übrigen schwach. Was sich nicht sicher
 * zuordnen lässt (unbekannte Vorsilbe, doppeldeutige Beugung), ergibt null. Sprachdaten: i18n-ok
 */

/** Je Zeile: Infinitiv, du-Form, er-Form, Präteritum (ich), Partizip II, Imperativ du; „-“ = regelmäßig. */
const STRONG_ROWS = `
sein bist ist war gewesen sei
haben hast hat hatte gehabt -
werden wirst wird wurde geworden werde
können kannst kann konnte gekonnt -
müssen musst muss musste gemusst -
dürfen darfst darf durfte gedurft -
sollen sollst soll sollte gesollt -
wollen willst will wollte gewollt -
mögen magst mag mochte gemocht -
wissen weißt weiß wusste gewusst wisse
tun - - tat getan -
backen - - backte gebacken -
befehlen befiehlst befiehlt befahl befohlen befiehl
beginnen - - begann begonnen -
beißen - - biss gebissen -
bergen birgst birgt barg geborgen birg
bersten birst birst barst geborsten birst
biegen - - bog gebogen -
bieten - - bot geboten -
binden - - band gebunden -
bitten - - bat gebeten -
blasen bläst bläst blies geblasen -
bleiben - - blieb geblieben -
braten brätst brät briet gebraten -
brechen brichst bricht brach gebrochen brich
brennen - - brannte gebrannt -
bringen - - brachte gebracht -
denken - - dachte gedacht -
dreschen drischst drischt drosch gedroschen drisch
dringen - - drang gedrungen -
empfehlen empfiehlst empfiehlt empfahl empfohlen empfiehl
essen isst isst aß gegessen iss
fahren fährst fährt fuhr gefahren -
fallen fällst fällt fiel gefallen -
fangen fängst fängt fing gefangen -
fechten fichtst ficht focht gefochten ficht
finden - - fand gefunden -
flechten flichtst flicht flocht geflochten flicht
fliegen - - flog geflogen -
fliehen - - floh geflohen -
fließen - - floss geflossen -
fressen frisst frisst fraß gefressen friss
frieren - - fror gefroren -
gären - - gor gegoren -
gebären gebärst gebärt gebar geboren -
geben gibst gibt gab gegeben gib
gedeihen - - gedieh gediehen -
gehen - - ging gegangen -
gelingen - - gelang gelungen -
gelten giltst gilt galt gegolten gilt
genesen - - genas genesen -
genießen - - genoss genossen -
geschehen geschiehst geschieht geschah geschehen -
gewinnen - - gewann gewonnen -
gießen - - goss gegossen -
gleichen - - glich geglichen -
gleiten - - glitt geglitten -
graben gräbst gräbt grub gegraben -
greifen - - griff gegriffen -
halten hältst hält hielt gehalten -
hängen - - hing gehangen -
hauen - - haute gehauen -
heben - - hob gehoben -
heißen - - hieß geheißen -
helfen hilfst hilft half geholfen hilf
kennen - - kannte gekannt -
klingen - - klang geklungen -
kneifen - - kniff gekniffen -
kommen - - kam gekommen -
kriechen - - kroch gekrochen -
laden lädst lädt lud geladen -
lassen lässt lässt ließ gelassen -
laufen läufst läuft lief gelaufen -
leiden - - litt gelitten -
leihen - - lieh geliehen -
lesen liest liest las gelesen lies
liegen - - lag gelegen -
lügen - - log gelogen -
mahlen - - mahlte gemahlen -
meiden - - mied gemieden -
messen misst misst maß gemessen miss
nehmen nimmst nimmt nahm genommen nimm
nennen - - nannte genannt -
pfeifen - - pfiff gepfiffen -
preisen - - pries gepriesen -
quellen quillst quillt quoll gequollen quill
raten rätst rät riet geraten -
reiben - - rieb gerieben -
reißen - - riss gerissen -
reiten - - ritt geritten -
rennen - - rannte gerannt -
riechen - - roch gerochen -
ringen - - rang gerungen -
rinnen - - rann geronnen -
rufen - - rief gerufen -
salzen - - salzte gesalzen -
saufen säufst säuft soff gesoffen -
scheiden - - schied geschieden -
scheinen - - schien geschienen -
scheißen - - schiss geschissen -
schelten schiltst schilt schalt gescholten schilt
schieben - - schob geschoben -
schießen - - schoss geschossen -
schlafen schläfst schläft schlief geschlafen -
schlagen schlägst schlägt schlug geschlagen -
schleichen - - schlich geschlichen -
schließen - - schloss geschlossen -
schlingen - - schlang geschlungen -
schmeißen - - schmiss geschmissen -
verschleißen - - verschliss verschlissen -
schmelzen schmilzt schmilzt schmolz geschmolzen schmilz
schneiden - - schnitt geschnitten -
schreiben - - schrieb geschrieben -
schreien - - schrie geschrien -
schreiten - - schritt geschritten -
schweigen - - schwieg geschwiegen -
schwellen schwillst schwillt schwoll geschwollen schwill
schwimmen - - schwamm geschwommen -
schwinden - - schwand geschwunden -
schwingen - - schwang geschwungen -
schwören - - schwor geschworen -
sehen siehst sieht sah gesehen sieh
singen - - sang gesungen -
sinken - - sank gesunken -
sinnen - - sann gesonnen -
sitzen - - saß gesessen -
spalten - - spaltete gespalten -
speien - - spie gespien -
spinnen - - spann gesponnen -
sprechen sprichst spricht sprach gesprochen sprich
sprießen - - spross gesprossen -
springen - - sprang gesprungen -
stechen stichst sticht stach gestochen stich
stehen - - stand gestanden -
stehlen stiehlst stiehlt stahl gestohlen stiehl
steigen - - stieg gestiegen -
sterben stirbst stirbt starb gestorben stirb
stinken - - stank gestunken -
stoßen stößt stößt stieß gestoßen -
streichen - - strich gestrichen -
streiten - - stritt gestritten -
tragen trägst trägt trug getragen -
treffen triffst trifft traf getroffen triff
treiben - - trieb getrieben -
treten trittst tritt trat getreten tritt
trinken - - trank getrunken -
trügen - - trog getrogen -
verderben verdirbst verdirbt verdarb verdorben verdirb
verdrießen - - verdross verdrossen -
vergessen vergisst vergisst vergaß vergessen vergiss
verlieren - - verlor verloren -
verzeihen - - verzieh verziehen -
wachsen wächst wächst wuchs gewachsen -
waschen wäschst wäscht wusch gewaschen -
weichen - - wich gewichen -
weisen - - wies gewiesen -
werben wirbst wirbt warb geworben wirb
werfen wirfst wirft warf geworfen wirf
wiegen - - wog gewogen -
winden - - wand gewunden -
ziehen - - zog gezogen -
zwingen - - zwang gezwungen -
`;

interface Strong {
  du: string | null;
  er: string | null;
  past: string;
  part: string;
  imp: string | null;
}

const STRONG = new Map<string, Strong>(
  STRONG_ROWS.trim()
    .split("\n")
    .map((row) => {
      const [inf, du, er, past, part, imp] = row.split(" ").map((x) => (x === "-" ? null : x));
      return [inf!, { du: du!, er: er!, past: past!, part: part!, imp: imp! }];
    }),
);

/** Häufige schwache Grundverben: nur vor ihnen gilt ein Wortanfang wie „an“ sicher als trennbare Vorsilbe. */
const WEAK = new Set(
  `achten ändern arbeiten atmen bauen beben beißen bereiten bessern beten biegen bilden blicken blühen brauchen bremsen brüllen
buchen bügeln bürsten checken danken dauern decken dehnen dienen drehen drucken drücken ducken dunkeln duschen ecken eilen eisen
erben fahnden färben fassen fegen fehlen feiern fertigen filmen fliesen fragen freuen führen füllen gähnen gewöhnen glauben
gliedern gucken haken hängen hauchen häufen heften heilen heizen hellen hetzen hindern hören holen horchen hüllen hüten impfen
kämmen kämpfen kaufen kehren kippen klagen klappen kleben kleiden klicken klingeln klopfen knipsen knöpfen kochen koppeln kosten
kratzen kreuzen kriegen kühlen kündigen kürzen lachen lagern landen langen lärmen lasten lauern lauschen läuten leben lecken
leeren legen lehnen lehren leiten lenken lernen liefern loben lochen locken lohnen löschen lösen lüften machen malen melden
merken mieten mischen münden nagen nähen nähern neigen nicken nutzen nützen öffnen ordnen packen parken passen pflanzen pflegen
pflücken planen platzen plaudern prägen prüfen pumpen putzen quälen räumen rauchen rechnen reden regen reichen reihen reinigen
reisen reizen retten richten rollen rücken rudern ruhen rühren rüsten rutschen sagen sammeln saugen säumen schaffen schalten
schätzen schauen schaukeln schenken scherzen schicken schimpfen schirmen schleppen schleudern schmecken schmieren schminken
schmücken schnallen schnappen schnaufen schnitzen schöpfen schrauben schrecken schütteln schütten schützen schwächen schwärmen
schwatzen schweben segeln setzen seufzen sichern sieben sorgen spannen sparen spazieren speichern sperren spielen spitzen
spotten sprengen spritzen spülen spüren stammen stapeln starren starten statten stauen staunen stecken steigern stellen stempeln
steuern stimmen stocken stolpern stopfen stoppen stören strahlen strecken streicheln streifen streuen stricken strömen stufen
stürmen stürzen stützen suchen tanken tanzen tauchen tauschen teilen tippen toben töten trauen trauern träumen trennen trocknen
tropfen trösten turnen üben urteilen wachen wagen wählen wähnen wandeln wandern wärmen warnen warten wechseln wecken wedeln
wehren weichen weigern weinen weitern wenden werten wickeln widmen wirken wischen wohnen wundern wünschen würdigen würfeln zahlen
zählen zäunen zeichnen zeigen zielen zittern zögern zollen zweifeln senden wandern bummeln joggen kuscheln klettern schmuggeln
stöbern wuchern sperren schieren antworten weisen sichten willigen sammeln schwindeln
ahmen bohren dösen feuchten feuern flirten baggern fummeln fügen hocken hüllen keimen klären klaren koppeln kippen leben mauern
merzen messen nässen prallen rasten renken rosten rotten rühren schnauzen schüchtern seifen siedeln spießen spulen stauben
stopfen stürzen tauchen tollen tönen tränken ufern wallen wandeln zoomen zünden blähen dichten dicken strengen fachen
blättern drucksen zwinkern schlürfen rempeln prangern schäumen fädeln plappern schlucken handeln deuten würgen stillen bürgern
händigen lüften plündern handeln sorgen spiegeln kauen käuen sondern zäunen cremen stampfen würdigen schätzen reden
reichen zeichnen arbeiten schütten wachen mitteln sagen leben setzen stellen legen machen täuschen richten grenzen streben harren rauben hacken flehen seihen`.split(/\s+/),
);

/** Schwache Verben, die wie eine Zusammensetzung mit einem starken Verb oder wie eine Vorsilbe aussehen. */
const SIMPLE = new Set(
  `heiraten kleiden breiten bereiten begleiten verbreiten veranlassen beantragen beauftragen beratschlagen ratschlagen umringen
antworten angeln ahnen ankern abonnieren absorbieren abstrahieren einigen zucken hindern hinken herrschen losen teilen beißen beten
betten betteln beben bellen beugen beichten bessern erben ernten entern erden gellen geigen geizen herzen umarmen festigen
einen zuckern frühstücken handwerken wetteifern kennzeichnen rechtfertigen langweilen argwöhnen schlussfolgern
dauern danken hinken heilen heizen rauschen dampfen beanstanden verabschieden verwunden borgen staubsaugen anästhesieren analysieren`.split(/\s+/),
);

/** Mit Vorsilbe, aber ohne „ge“ im Partizip, obwohl sie als ganzes schwaches Verb geführt werden. */
const NO_GE = new Set("begleiten bereiten verbreiten veranlassen beantragen beauftragen beratschlagen gewöhnen verwunden verabschieden beanstanden umarmen retweeten".split(" "));
const OWN_GE = new Set("gebären gedeihen gelingen genesen genießen geschehen gewinnen".split(" "));
const BASES = ["tun", ...[...STRONG.keys(), ...WEAK, ...SIMPLE].filter((b) => b.length >= 4)];
/** Keine Verben, obwohl sie wie Infinitive aussehen (stehen so in Wörterbuch-Bedeutungen). */
const NOT_VERBS = new Set("wegen deinetwegen entgegen gegen offen außen draußen neben zwischen oben unten innen willen gestern ungern morgen unmodern soeben goldfarben rosafarben golden seiden steinern gläsern eisern silbern hölzern sturzbesoffen inbegriffen entlegen verborgen bisschen fotogen kleien verschollen modern trocken schüchtern sondern wohlerzogen erhaben gediegen unzufrieden nüchtern eben uneben notgedrungen gezwungenermaßen türkisfarben cremefarben rosenfarben binnen diejenigen selten lüstern".split(" "));
/** Beugung unklar oder je nach Bedeutung verschieden: lieber keine Form. */
const AMBIGUOUS = new Set("erschrecken handhaben schleifen übersiedeln knien wahrsagen seilspringen outsourcen versetzten überlaufen übertreten umgehen durchdringen durchbohren".split(" "));
/** Schwach, obwohl ein gleich geschriebenes starkes Grundverb existiert. */
const WEAK_COMPOUNDS = new Set("aufhängen umhängen einhängen aushängen erhängen einweichen aufweichen radeln".split(" "));

const SEPARABLE = [
  ..."gegenüber zusammen entgegen hinterher herunter hinunter herüber hinüber voraus vorüber vorbei zurück weiter hinaus herein heraus hinein herauf hinauf hervor herbei hinzu herum dazu davon dabei runter rüber".split(" "),
  ..."raus rein rauf rum statt fest fort teil fern heim hoch nieder weg her hin los nach auf aus bei ein mit vor ab an zu kennen".split(" "),
  ..."weh fertig klar irre dar bereit empor bekannt frei übrig kaputt sauber leicht schwer richtig zurecht voran heran umher durcheinander".split(" "),
  ..."auseinander aneinander miteinander einher beiseite zufrieden herab hinab hindurch überein vorwärts rückwärts entlang beisammen anheim fehl preis stand acht tief kurz klein groß tot gleich gut wach satt da".split(" "),
].sort((a, b) => b.length - a.length);
const INSEPARABLE = ["miss", "emp", "ent", "ver", "zer", "be", "er", "ge"];
/** Vorsilben, die trennbar oder untrennbar sein können: nur die sicheren Fälle. */
const EITHER = ["wieder", "wider", "hinter", "durch", "über", "unter", "voll", "um"];
const EITHER_SEPARABLE = new Set("umziehen umsteigen umfallen umkehren umbringen umtauschen umräumen umdrehen umschalten umrühren umsetzen umstellen umkippen umwandeln umblättern umsiedeln umkommen umstürzen umgraben umbauen umfüllen durchhalten durchsetzen durchstehen durchschlagen durchgreifen durchgehen durchseihen widerspiegeln wiedergeben wiedererkennen wiederkäuen untertauchen vollstopfen durchfallen durchlesen durchführen durchstreichen durchmachen überkochen untergehen unterbringen wiedersehen wiederkommen wiederbringen wiederfinden vollmachen volltanken".split(" "));
const EITHER_INSEPARABLE = new Set("überlegen übersetzen überraschen übernehmen überweisen überholen übernachten überzeugen überqueren überfallen übertreiben überwinden übergeben überprüfen überstehen überschreiten unterhalten unterschreiben unterrichten unterstützen untersuchen unterbrechen unternehmen unterscheiden überreden unterschätzen übertragen übertreffen überreichen unterzeichnen überarbeiten unterliegen überfahren überleben überwachen überwiegen überschütten übermitteln untersagen unterweisen widerfahren umhüllen umzingeln umkreisen durchsuchen durchnässen durchtränken hinterlegen hinterziehen hintergehen unterdrücken unterlassen umarmen umgeben umfassen durchqueren wiederholen widersprechen widerstehen widerlegen vollenden vollziehen hinterlassen hinterfragen".split(" "));

/** Mit „sein“ im Perfekt; „hs“/„sh“ = beides, zuerst das übliche. */
const AUX_OF: Record<string, "s" | "sh" | "hs"> = Object.fromEntries(
  (
    [
      ["s", "sein bleiben gehen kommen laufen rennen fallen steigen springen sterben wachsen werden reisen wandern kriechen sinken schleichen gleiten weichen fliehen folgen geschehen gelingen misslingen passieren wachen landen klettern rutschen platzen bersten schreiten genesen gedeihen fließen quellen schmelzen prallen rasten keimen wallen rosten ufern dösen tauchen"],
      ["sh", "fahren fliegen schwimmen reiten stürzen segeln joggen bummeln rudern starten kippen"],
    ] as const
  ).flatMap(([aux, verbs]) => verbs.split(" ").map((v) => [v, aux])),
);
/** Abweichend von der Regel „wie das Grundverb“ (mit Vorsilbe). */
const AUX_PREFIXED: Record<string, "s" | "h" | "hs" | "sh"> = {
  aufstehen: "s", einschlafen: "s", auftauchen: "s", aussterben: "s", umziehen: "sh", ausziehen: "sh", einziehen: "sh", eintreten: "hs",
  entstehen: "s", erscheinen: "s", verschwinden: "s", vergehen: "s", erfrieren: "s", ertrinken: "s", zerfallen: "s", entkommen: "s",
  entfliehen: "s", verreisen: "s", erwachen: "s", entlaufen: "s", versinken: "s", begegnen: "s", zerbrechen: "hs", verbrennen: "hs",
  anfahren: "hs", ausfahren: "hs", abbrechen: "hs", anfallen: "s", befallen: "h", unterliegen: "sh", untertauchen: "s", auftauen: "s",
};

const IMPERSONAL = new Set("geschehen regnen schneien gelingen misslingen donnern blitzen hageln".split(" "));
const MODALS = new Set("können müssen dürfen sollen wollen mögen möchten".split(" "));
/** Eigener Konjunktiv II statt „würde“ + Infinitiv. */
const K2: Record<string, string> = {
  sein: "wäre", haben: "hätte", werden: "würde", können: "könnte", müssen: "müsste", dürfen: "dürfte", sollen: "sollte",
  wollen: "wollte", mögen: "möchte", wissen: "wüsste", kommen: "käme", gehen: "ginge", geben: "gäbe", lassen: "ließe",
};
const IRREGULAR_PRESENT: Record<string, string> = {
  sein: "bin bist ist sind seid sind",
  haben: "habe hast hat haben habt haben",
  werden: "werde wirst wird werden werdet werden",
  wissen: "weiß weißt weiß wissen wisst wissen",
  tun: "tue tust tut tun tut tun",
  möchten: "möchte möchtest möchte möchten möchtet möchten",
};

/** Ein gebeugtes Verb: jede Form als Liste, die übliche Schreibung zuerst. Ohne trennbare Vorsilbe. */
export interface GermanVerb {
  infinitive: string;
  /** Trennbare Vorsilbe („an“), sonst leer. */
  prefix: string;
  present: (person: number) => string[];
  past: ((person: number) => string[]) | null;
  subjunctive2: ((person: number) => string[]) | null;
  /** Mit Vorsilbe („angekommen“). */
  participle: string | null;
  aux: ("haben" | "sein")[];
  /** du, ihr. */
  imperative: [string[], string[]] | null;
  modal: boolean;
  impersonal: boolean;
}

/** Bindungs-e nach d, t und Konsonant + m/n (wartet, öffnet, atmet; aber lernt, wohnt, filmt). */
const needsE = (stem: string) => /[dt]$|(?:[^aeiouäöüylrmnh]|ch)[mn]$/.test(stem);

function conjugate(base: string): Omit<GermanVerb, "prefix" | "aux" | "impersonal"> & { participleBase: string | null } {
  const strong = STRONG.get(base);
  const eln = /(el|er)n$/.test(base);
  const stem = base.slice(0, base.endsWith("en") && !eln ? -2 : -1);
  const e = !eln && needsE(stem) ? "e" : "";
  const hissing = /[sßzx]$/.test(stem);
  const irregular = IRREGULAR_PRESENT[base]?.split(" ");
  const singular = MODALS.has(base) && base !== "möchten" ? STRONG.get(base)! : null;

  const present = (i: number): string[] => {
    if (irregular) return [irregular[i]!];
    if (singular && i < 3) return [i === 1 ? singular.du! : singular.er!];
    if (i === 3 || i === 5) return [base];
    if (i === 4) return [`${stem}${e}t`];
    if (i === 1 && strong?.du) return [strong.du];
    if (i === 2 && strong?.er) return [strong.er];
    if (i === 0) {
      if (base.endsWith("eln")) return [`${stem.slice(0, -2)}le`, `${stem}e`];
      if (base.endsWith("ern")) return [`${stem}e`];
      return [`${stem}e`];
    }
    if (i === 1) return [hissing && !e ? `${stem}t` : `${stem}${e}st`];
    return [`${stem}${e}t`];
  };

  let past: (i: number) => string[];
  let participleBase: string;
  if (strong) {
    const p = strong.past;
    past = (i) => {
      if (i === 0 || i === 2) return [p];
      // Auf ‑e endende Stämme (hatte, brachte, schrie) nehmen die kurzen Endungen.
      if (p.endsWith("e")) return [p + ["", "st", "", "n", "t", "n"][i]!];
      if (i === 3 || i === 5) return [`${p}en`];
      if (i === 4) return [/[dt]$/.test(p) ? `${p}et` : `${p}t`];
      if (/[sßz]$/.test(p)) return [`${p}t`, `${p}est`];
      return /[dt]$/.test(p) ? [`${p}est`, `${p}st`] : [`${p}st`];
    };
    participleBase = strong.part;
  } else {
    const p = `${stem}${e}te`;
    past = (i) => [p + ["", "st", "", "n", "t", "n"][i]!];
    participleBase = /[aeiouäöüy][a-zäöüß]*ieren$|^agieren$/.test(base) ? `${stem}t` : `ge${stem}${e}t`;
  }

  const k2 = K2[base];
  const subjunctive2 = k2
    ? (i: number) => {
        const form = k2 + ["", "st", "", "n", "t", "n"][i]!;
        return base === "sein" && (i === 1 || i === 4) ? [i === 1 ? "wärst" : "wärt", form] : [form];
      }
    : null;

  let du: string[];
  if (base === "sein") du = ["sei"];
  else if (base === "haben") du = ["hab", "habe"];
  else if (strong?.imp) du = [strong.imp];
  else if (base.endsWith("eln")) du = [`${stem.slice(0, -2)}le`, stem];
  else if (base.endsWith("ern")) du = [`${stem}e`, stem];
  else if (e || /ig$/.test(stem)) du = [`${stem}e`];
  else if (hissing) du = [`${stem}e`, stem];
  else du = [stem, `${stem}e`];
  const ihr = [base === "sein" ? "seid" : base === "haben" ? "habt" : base === "werden" ? "werdet" : `${stem}${e}t`];

  const modal = MODALS.has(base);
  return {
    infinitive: base,
    present,
    past: base === "möchten" ? null : past,
    subjunctive2: base === "möchten" ? null : subjunctive2,
    participle: null,
    participleBase: base === "möchten" ? null : participleBase,
    imperative: modal ? null : [du, ihr],
    modal,
  };
}

const auxList = (aux: "s" | "h" | "sh" | "hs" | undefined): GermanVerb["aux"] =>
  [...(aux ?? "h")].map((a) => (a === "s" ? "sein" : "haben"));

const PARTICIPLES = new Set([...STRONG.values()].flatMap((s) => (s.part.startsWith("ge") ? [s.part, s.part.slice(2)] : [s.part])));

/** Starkes Partizip, ggf. mit Vorsilben davor, das nicht zugleich Infinitiv ist. */
function isParticiple(word: string): boolean {
  if (STRONG.has(word) || WEAK.has(word) || SIMPLE.has(word)) return false;
  if (PARTICIPLES.has(word)) return true;
  return [...SEPARABLE, ...INSEPARABLE, ...EITHER, "un"].some((p) => word.startsWith(p) && isParticiple(word.slice(p.length)));
}

/** Zerlegt einen Infinitiv und beugt ihn; null, wenn die Beugung nicht sicher ist. */
export function germanVerb(infinitive: string): GermanVerb | null {
  // Nur ‑en, ‑eln, ‑ern sowie „sein“ und „tun“: „aknun“ oder „allein“ sind keine Infinitive.
  if (!/^[a-zäöüß]+(en|eln|ern)$|^(sein|[a-zäöüß]*tun)$/.test(infinitive) || AMBIGUOUS.has(infinitive) || NOT_VERBS.has(infinitive)) return null;
  if (isParticiple(infinitive)) return null;
  const finish = (verb: ReturnType<typeof conjugate>, prefix: string, participle: string | null, aux: GermanVerb["aux"]): GermanVerb => {
    const { participleBase: _, ...rest } = verb;
    return { ...rest, prefix, participle, aux, impersonal: IMPERSONAL.has(infinitive) };
  };
  const simple = (auxFrom?: "s" | "h" | "sh" | "hs") => {
    const v = conjugate(infinitive);
    return finish(v, "", NO_GE.has(infinitive) ? v.participleBase!.slice(2) : v.participleBase, auxList(auxFrom ?? AUX_OF[infinitive]));
  };
  if (WEAK_COMPOUNDS.has(infinitive)) {
    // Schwach trotz starkem Grundverb: wie ein schwaches Verb hinter der Vorsilbe.
    const prefix = SEPARABLE.find((p) => infinitive.startsWith(p)) ?? "";
    const rest = infinitive.slice(prefix.length);
    const stem = rest.slice(0, rest.endsWith("eln") ? -1 : -2);
    const v = conjugate(`${stem}${rest.endsWith("eln") ? "n" : "en"}`);
    if (!STRONG.has(rest)) return finish(v, prefix, prefix + v.participleBase, ["haben"]);
    const past = (i: number) => [`${stem}te${["", "st", "", "n", "t", "n"][i]}`];
    const present = (i: number) => [i === 3 || i === 5 ? rest : `${stem}${["e", "st", "t", "", "t"][i]}`];
    return { ...finish(v, prefix, `${prefix}ge${stem}t`, ["haben"]), infinitive: rest, present, past, imperative: [[stem, `${stem}e`], [`${stem}t`]] };
  }
  if (STRONG.has(infinitive) || infinitive === "möchten" || SIMPLE.has(infinitive) || WEAK.has(infinitive)) return simple();

  // „durcheinander“, „überein“, „hinterher“ gehen den kürzeren „durch“, „über“, „hinter“ vor.
  const longer = (p: string) => SEPARABLE.some((s) => s.length > p.length && infinitive.startsWith(s));
  const either = EITHER.find((p) => infinitive.startsWith(p) && infinitive.length > p.length + 2 && !longer(p));
  if (either && !EITHER_SEPARABLE.has(infinitive) && !EITHER_INSEPARABLE.has(infinitive)) {
    // „unterrichten“ usw. stehen in den Listen; alles andere mit diesen Vorsilben bleibt offen.
    return null;
  }

  // Hinter der Vorsilbe muss ein bekanntes Verb stehen („antworten“ ist nicht „an“ + „tworten“).
  const known = (rest: string) =>
    STRONG.has(rest) || WEAK.has(rest) || SIMPLE.has(rest) || /ieren$/.test(rest) || (INSEPARABLE.some((p) => rest.startsWith(p)) && germanVerb(rest) !== null);
  const candidates = either ? (EITHER_SEPARABLE.has(infinitive) ? [either] : []) : SEPARABLE.filter((p) => infinitive.startsWith(p) && infinitive.length > p.length + 2);
  if (candidates.length) {
    const separable = candidates.find((p) => known(infinitive.slice(p.length)));
    const inner = separable ? germanVerb(infinitive.slice(separable.length)) : null;
    if (!separable || !inner || inner.prefix) return null;
    const aux = AUX_PREFIXED[infinitive];
    // „ziehen“ mit Vorsilbe ist meist Bewegung oder Kleidung: nur die Liste oben nimmt „sein“.
    return { ...inner, prefix: separable, participle: inner.participle && separable + inner.participle, aux: aux ? auxList(aux) : inner.aux, impersonal: IMPERSONAL.has(infinitive) };
  }

  const inseparable = either ?? INSEPARABLE.find((p) => infinitive.startsWith(p) && infinitive.length >= p.length + 4);
  if (inseparable) {
    const rest = infinitive.slice(inseparable.length);
    const v = conjugate(infinitive);
    const strong = STRONG.get(rest);
    const aux = auxList(AUX_PREFIXED[infinitive] ?? AUX_OF[infinitive]);
    if (!strong) {
      const stem = infinitive.slice(0, infinitive.endsWith("en") && !/(el|er)n$/.test(infinitive) ? -2 : -1);
      return finish(v, "", `${stem}${needsE(stem) && !/(el|er)n$/.test(infinitive) ? "e" : ""}t`, aux);
    }
    // Starkes Grundverb hinter untrennbarer Vorsilbe: dieselben Formen, Partizip ohne ge.
    const base = conjugate(rest);
    const put = (f: ((i: number) => string[]) | null) => f && ((i: number) => f(i).map((x) => inseparable + x));
    // „vergeben“, „vergangen“; nur wo das „ge“ schon zum Grundverb gehört, bleibt es („genossen“).
    const part = strong.part.startsWith("ge") && !OWN_GE.has(rest) ? strong.part.slice(2) : strong.part;
    return {
      ...finish(base, "", inseparable + part, aux),
      infinitive,
      present: put(base.present)!,
      past: put(base.past),
      subjunctive2: null,
      imperative: base.imperative && [base.imperative[0].map((x) => inseparable + x), base.imperative[1].map((x) => inseparable + x)],
    };
  }

  // Unbekannter Wortanfang vor einem bekannten Verb („eislaufen“, „krankschreiben“): Trennbarkeit und Beugung sind offen.
  if (!/ieren$/.test(infinitive) && BASES.some((base) => infinitive.endsWith(base) && /[aeiouäöü]/.test(infinitive.slice(0, -base.length)))) return null;
  return simple();
}
