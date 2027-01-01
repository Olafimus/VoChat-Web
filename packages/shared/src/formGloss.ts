import type { LangCode } from "./languages.js";
import type { GrammarSlot } from "./morph/types.js";
import { germanGloss } from "./formGloss/de.js";
import { englishGloss } from "./formGloss/en.js";
import { featureOf } from "./formGloss/feature.js";
import { persianGloss } from "./formGloss/fa.js";

export interface FormGloss {
  /** Zum Anzeigen, z. B. „ich komme“; null, wenn sich die Form nicht verlässlich übersetzen lässt. */
  main: string | null;
  /** Alles, was als Antwort zählt (jede Bedeutung, gleichwertige Zeitformen). */
  all: string[];
}

const LANGUAGE: Partial<Record<LangCode, typeof germanGloss>> = { de: germanGloss, en: englishGloss, fa: persianGloss };

/** Bedeutungen eines Grundworts in die gelernte Form setzen („kommen“ + Präsens, ich → „ich komme“). */
export function formGloss(glosses: readonly string[], native: LangCode, slot: GrammarSlot): FormGloss {
  const make = LANGUAGE[native];
  const feature = featureOf(slot);
  if (!make || !feature) return { main: null, all: [] };
  // Das erste Ergebnis der ersten brauchbaren Bedeutung ist die Anzeigeform.
  const all = [...new Set(glosses.flatMap((g) => make(g, feature)))];
  return { main: all[0] ?? null, all };
}
