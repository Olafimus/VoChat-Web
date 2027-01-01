import { useMemo } from "react";
import { useLiveQuery } from "@tanstack/react-db";
import { learnSessions, type LearnSession } from "@vochat/shared";
import type { ActivityRow, CardRow, ReviewRow } from "../local/collections";
import { useSession } from "../session";
import { t } from "./i18n";

/** Lernrunden aller Sprachen und Geräte, neueste zuerst. */
export function useLearnSessions(): LearnSession[] {
  const { collections } = useSession();
  const cards = (useLiveQuery(() => collections.cards).data ?? []) as CardRow[];
  const reviews = (useLiveQuery(() => collections.reviews).data ?? []) as ReviewRow[];
  const activity = (useLiveQuery(() => collections.activity).data ?? []) as ActivityRow[];
  return useMemo(() => learnSessions(reviews, cards, activity), [reviews, cards, activity]);
}

export function sessionTitle(s: LearnSession): string {
  if (s.list) return s.list.title;
  if (s.kind === "forms") return t("Formen");
  if (s.kind === "glyphs") return t("Zeichen");
  if (s.kind === "grammar") return t("Grammatik");
  return s.right + s.wrong > 0 ? t("Lernplan") : t("Neue Wörter");
}
