import type { ListProgress } from "../lib/listProgress";
import { t } from "../lib/i18n";

/** „3 von 20 gelernt · 5 in Arbeit“; ohne begonnene Wörter nichts. */
export function progressText(p: ListProgress): string | null {
  if (p.known + p.learning === 0) return null;
  return `${p.known === p.total ? t("gelernt") : t("{known} von {n} gelernt", { known: p.known, n: p.total })}${p.learning > 0 ? ` · ${t("{n} in Arbeit", { n: p.learning })}` : ""}`;
}

export function ListProgressBadge({ progress }: { progress: ListProgress }) {
  const text = progressText(progress);
  return text ? <span className="badge collection-progress">{text}</span> : null;
}
