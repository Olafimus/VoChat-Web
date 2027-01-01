import { useMemo } from "react";
import { Link } from "react-router-dom";
import { useLiveQuery } from "@tanstack/react-db";
import type { CatalogCollection } from "@vochat/shared";
import { commonGlossLang, newMediaCollection, takenCopy } from "../lib/collections";
import { localText, t } from "../lib/i18n";
import { toast } from "../lib/toast";
import type { MediaCollectionRow } from "../local/collections";
import { useSession } from "../session";
import { IconCheck, IconPlus } from "./icons";

export const ownLink = (id: string) => `/collections?tab=meine&open=${encodeURIComponent(id)}`;

/** Geteilte Sammlung oder Lernpfad-Schritt als eigene übernehmen, genau einmal; danach führt der Knopf zur eigenen. */
export function TakeCollection({ detail }: { detail: CatalogCollection }) {
  const { collections, user } = useSession();
  const own = (useLiveQuery(() => collections.collections).data ?? []) as MediaCollectionRow[];
  const copy = useMemo(() => takenCopy(own, detail), [own, detail]);

  const take = () => {
    // Aus dem Speicher statt aus der Anzeige: Auch ein doppelter Tipp legt nur eine an.
    if (takenCopy(collections.collections.toArray as MediaCollectionRow[], detail)) return;
    const items = detail.items ?? [];
    const title = localText(detail.titleText ?? detail.title);
    const row = newMediaCollection({
      kind: detail.kind,
      mediaType: detail.kind === "media" ? (detail.mediaType as MediaCollectionRow["mediaType"]) : null,
      title,
      description: localText(detail.descriptionText ?? detail.description),
      lang: detail.lang,
      level: detail.level,
      visibility: "private",
      ownerName: user.name,
      glossLang: commonGlossLang(items, detail.glossLang ?? null),
      sourceId: detail.id,
      items: items.map((i) => ({ lemma: i.lemma, lang: i.lang, lexemeId: i.lexemeId, gloss: i.gloss, glossLang: i.glossLang ?? detail.glossLang ?? null, pronunciation: i.pronunciation ?? null, cefr: i.cefr })),
    });
    void collections.collections.insert(row);
    toast({ key: "taken", tone: "ok", title: t("Übernommen"), body: t("„{title}“ liegt jetzt unter „Meine“.", { title }), to: ownLink(row.id) });
  };

  return copy ? (
    <Link className="button taken" to={ownLink(copy.id)}><IconCheck size={16} aria-hidden /> {t("Übernommen – ansehen")}</Link>
  ) : (
    <button type="button" onClick={take}><IconPlus size={16} aria-hidden /> {t("Als eigene Sammlung übernehmen")}</button>
  );
}
