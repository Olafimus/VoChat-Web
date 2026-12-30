import type { LangCode } from "@vochat/shared";
import type { useCollectionTree } from "../lib/collections";
import { t } from "../lib/i18n";

/** Gewählte übergeordnete Sammlung: eine vorhandene, eine neue (mit Titel) oder keine (beides null). */
export interface ParentChoice {
  id: string | null;
  newTitle: string | null;
}
export const NO_PARENT: ParentChoice = { id: null, newTitle: null };

const NEW = "__new";

/** „Gehört zu“: vorhandene Sammlung der Sprache wählen oder gleich eine neue anlegen. `moving` schließt sich selbst und eigene Teile aus. */
export function ParentPicker({ tree, lang, value, onChange, moving, allowNew = true }: {
  tree: ReturnType<typeof useCollectionTree>;
  lang: LangCode;
  value: ParentChoice;
  onChange: (v: ParentChoice) => void;
  moving?: string;
  allowNew?: boolean;
}) {
  return (
    <>
      <label>
        {t("Gehört zu")}
        <select
          value={value.newTitle !== null ? NEW : (value.id ?? "")}
          onChange={(e) => onChange(e.target.value === NEW ? { id: null, newTitle: "" } : { id: e.target.value || null, newTitle: null })}
        >
          <option value="">{t("– nichts, eigenständig –")}</option>
          {tree.parentOptions(lang, moving).map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
          {allowNew && <option value={NEW}>{t("+ Neue Sammlung …")}</option>}
        </select>
      </label>
      {value.newTitle !== null && (
        <label>
          {t("Name der neuen Sammlung")}
          <input autoFocus value={value.newTitle} maxLength={160} onChange={(e) => onChange({ id: null, newTitle: e.target.value })} placeholder={t("z. B. Titel des Buchs")} />
        </label>
      )}
    </>
  );
}
