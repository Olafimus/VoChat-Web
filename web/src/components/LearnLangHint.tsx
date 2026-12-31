import { useState } from "react";
import type { LangCode } from "@vochat/shared";
import { langName, t } from "../lib/i18n";
import { useSession } from "../session";

/** Wörter einer Sprache, die noch nicht zu den Lernsprachen gehört: Ohne sie kämen gesammelte Wörter nie dran. */
export function LearnLangHint({ lang }: { lang: LangCode }) {
  const { user, updateProfile } = useSession();
  const [failed, setFailed] = useState(false);
  if (lang === user.nativeLang || user.learnLangs.some((l) => l.lang === lang)) return null;
  const add = () => {
    setFailed(false);
    updateProfile({ learnLangs: [...user.learnLangs, { lang, targetCefr: "B1", level: null }] }).catch(() => setFailed(true));
  };
  return (
    <div className="warn-box small lang-hint">
      <span>{failed ? t("Speichern fehlgeschlagen.") : t("{lang} gehört noch nicht zu deinen Lernsprachen.", { lang: langName(lang) })}</span>
      <button type="button" className="small-btn" onClick={add}>{t("{lang} mitlernen", { lang: langName(lang) })}</button>
    </div>
  );
}
