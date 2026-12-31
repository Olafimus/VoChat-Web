import { z } from "zod";
import { UI_LANGS } from "./i18n.js";

/** Arten von Mitteilungen, einzeln an- und abschaltbar. Nach dem Einschalten sind nur Chatnachrichten an. */
export const PUSH_KINDS = ["chat", "review", "social", "news", "updates"] as const;
export type PushKind = (typeof PUSH_KINDS)[number];

export const pushSettingsSchema = z.object({
  kinds: z.array(z.enum(PUSH_KINDS)).max(PUSH_KINDS.length),
  /** Nachrichtentext zeigen; sonst nur, wer geschrieben hat. */
  preview: z.boolean(),
  /** Uhrzeit der Lernerinnerung in Minuten nach Mitternacht, Ortszeit des Geräts. */
  reviewAt: z.number().int().min(0).max(1439),
});
export type PushSettings = z.infer<typeof pushSettingsSchema>;
export const DEFAULT_PUSH: PushSettings = { kinds: ["chat"], preview: true, reviewAt: 18 * 60 };

export const pushSubscribeSchema = pushSettingsSchema.extend({
  endpoint: z.string().url().max(1000),
  keys: z.object({ p256dh: z.string().min(40).max(200), auth: z.string().min(16).max(100) }),
  timeZone: z.string().max(64),
  uiLang: z.enum(UI_LANGS),
});
export type PushSubscribeInput = z.infer<typeof pushSubscribeSchema>;

/** Inhalt einer Mitteilung, wie ihn der Service Worker (web/public/push-sw.js) erwartet. */
export interface PushPayload {
  title: string;
  body: string;
  /** Seite der App, die beim Antippen aufgeht. */
  url: string;
  /** Gleiche Kennung ersetzt die vorige Mitteilung. */
  tag: string;
  dir: "ltr" | "rtl";
  lang: string;
}
