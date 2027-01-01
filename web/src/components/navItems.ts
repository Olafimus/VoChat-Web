import type { ComponentType } from "react";
import type { LucideProps } from "lucide-react";
import { t } from "../lib/i18n";
import {
  IconCards, IconChats, IconClock, IconCollections, IconCommunity, IconGrammar, IconHome, IconInfo, IconLanguages, IconNotes, IconPaths, IconProfile, IconScan,
  IconStats, IconTarget, IconTodo, IconTrend, IconVocab,
} from "./icons";

export interface NavItem {
  to: string;
  label: string;
  /** Kurzform für die Leiste unten und mittlere Breiten. */
  short: string;
  Icon: ComponentType<LucideProps>;
}

/** Hauptbereiche: stehen auf breiten Bildschirmen in der Kopfzeile. */
export const TABS: NavItem[] = [
  { to: "/", label: t("Start"), short: t("Start"), Icon: IconHome },
  { to: "/chat", label: t("Chats"), short: t("Chats"), Icon: IconChats },
  { to: "/vocab", label: t("Wortschatz"), short: t("Wörter"), Icon: IconVocab },
  { to: "/learn", label: t("Lernen"), short: t("Lernen"), Icon: IconCards },
  { to: "/grammar", label: t("Grammatik"), short: t("Grammatik"), Icon: IconGrammar },
  { to: "/paths", label: t("Lernpfad"), short: t("Pfad"), Icon: IconPaths },
  { to: "/collections", label: t("Sammlungen"), short: t("Sammlungen"), Icon: IconCollections },
  { to: "/community", label: t("Community"), short: t("Leute"), Icon: IconCommunity },
  { to: "/profile", label: t("Profil"), short: t("Profil"), Icon: IconProfile },
];

/** Weitere Seiten: mobil im Seitenmenü oder auf Wunsch in der Leiste unten. */
export const MORE: NavItem[] = [
  { to: "/scan", label: t("Foto scannen"), short: t("Scannen"), Icon: IconScan },
  { to: "/glyphs", label: t("Zeichen lernen"), short: t("Zeichen"), Icon: IconLanguages },
  { to: "/stats", label: t("Statistik & Einstellungen"), short: t("Statistik"), Icon: IconStats },
  { to: "/history", label: t("Verlauf"), short: t("Verlauf"), Icon: IconClock },
  { to: "/usage", label: t("Wörter im Gebrauch"), short: t("Gebrauch"), Icon: IconTrend },
  { to: "/vocab?tab=todo", label: t("Merkliste"), short: t("Merkliste"), Icon: IconTodo },
  { to: "/goals", label: t("Ziele"), short: t("Ziele"), Icon: IconTarget },
  { to: "/notes", label: t("Notizen"), short: t("Notizen"), Icon: IconNotes },
  { to: "/about", label: t("Quellen & Lizenzen"), short: t("Quellen"), Icon: IconInfo },
];

export const navItem = (to: string): NavItem | undefined => [...TABS, ...MORE].find((i) => i.to === to);
