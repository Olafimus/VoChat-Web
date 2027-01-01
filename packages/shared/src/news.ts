import type { LocalText } from "./i18n.js";
import type { LangCode } from "./languages.js";

export interface ReleaseNews {
  /** Bleibt für immer gleich: Daran merken sich Geräte und Server, was schon gemeldet ist. */
  id: string;
  text: LocalText;
  to: string;
  /** Nur für diese Lernsprachen (fehlt = für alle). */
  langs?: LangCode[];
  lang?: LangCode;
}

/** Neue Funktionen: für die Glocke in der App und als Push-Mitteilung. Neue Einträge oben anfügen. */
export const RELEASE_NEWS: ReleaseNews[] = [
  {
    id: "2027-01-history",
    to: "/history",
    text: {
      de: "Neu: Der Verlauf zeigt, was du zuletzt gelernt hast, und angefangene Runden gehen dort weiter, wo du aufgehört hast",
      en: "New: your history shows what you learned recently, and unfinished rounds continue where you left off",
      fa: "تازه: تاریخچه نشان می‌دهد اخیراً چه یاد گرفته‌ای و دورهای ناتمام از همان‌جا ادامه می‌یابند",
    },
  },
  {
    id: "2027-01-learn-choice",
    to: "/collections",
    text: {
      de: "Sammlungen lernen: alles, nur neue oder nur unsichere Wörter, und du siehst, was du schon gelernt und übernommen hast",
      en: "Learn collections: everything, only new or only shaky words, and see what you have already learned and added",
      fa: "یادگیری مجموعه‌ها: همه، فقط جدیدها یا فقط نامطمئن‌ها؛ و می‌بینی چه را یاد گرفته و افزوده‌ای",
    },
  },
  {
    id: "2027-01-chat",
    to: "/chat",
    text: {
      de: "Chat überarbeitet: Nachricht gedrückt halten für Details und Notiz, unbekannte Wörter sind leicht hervorgehoben (abschaltbar)",
      en: "Chat reworked: press and hold a message for details and notes, unknown words are lightly highlighted (can be turned off)",
      fa: "گفتگو بازطراحی شد: برای جزئیات و یادداشت پیام را نگه دار؛ واژه‌های ناآشنا کمی برجسته‌اند (قابل خاموش کردن)",
    },
  },
  {
    id: "2027-01-unknown-words",
    to: "/usage/unknown",
    text: {
      de: "Neu: alle unbekannten Wörter aus deinen Chats auf einer Seite, häufige zuerst",
      en: "New: all unknown words from your chats on one page, most frequent first",
      fa: "تازه: همهٔ واژه‌های ناآشنای گفتگوهایت در یک صفحه، پرتکرارها اول",
    },
  },
  {
    id: "2027-01-forms",
    to: "/learn?mode=forms",
    text: {
      de: "Neu: Formen gezielt lernen, mit passender Übersetzung („ich komme“ statt „kommen“)",
      en: "New: practise word forms on their own, with the matching translation (“I come” instead of “to come”)",
      fa: "تازه: تمرین جداگانهٔ شکل‌های واژه با ترجمهٔ دقیق همان شکل («من می‌آیم» به‌جای «آمدن»)",
    },
  },
  {
    id: "2026-12-sync",
    to: "/learn",
    text: {
      de: "Offline gelernt? Handy und Laptop führen Lernstände jetzt vollständig zusammen, sobald sie wieder verbunden sind",
      en: "Learned offline? Your phone and laptop now fully combine your progress once they are connected again",
      fa: "آفلاین یاد گرفتی؟ گوشی و لپ‌تاپ پس از اتصال دوباره، پیشرفتت را کامل یکی می‌کنند",
    },
  },
  {
    id: "2026-12-chat-words",
    to: "/chat",
    text: {
      de: "Neu im Chat: Wort suchen beim Schreiben, Wörter antippen und neue Wörter aus dem Gespräch sammeln",
      en: "New in chat: look up a word while typing, tap words and collect new ones from the conversation",
      fa: "تازه در گفتگو: جست‌وجوی واژه هنگام نوشتن، لمس واژه‌ها و جمع‌کردن واژه‌های تازه از گفتگو",
    },
  },
  {
    id: "2026-12-push",
    to: "/profile#push",
    text: {
      de: "Neu: Mitteilungen aufs Handy, einzeln einstellbar (Chats, Wiederholungen, Freunde, Neuigkeiten, Updates)",
      en: "New: notifications on your phone, each kind adjustable (chats, reviews, friends, news, updates)",
      fa: "تازه: اعلان روی گوشی با تنظیم جداگانه (گفتگوها، مرورها، دوستان، خبرها، به‌روزرسانی‌ها)",
    },
  },
  {
    id: "2026-12-todos",
    to: "/vocab?tab=todo",
    text: {
      de: "Neu: Merkliste für Wörter, die du später kennenlernen willst",
      en: "New: a word list for words you want to get to know later",
      fa: "تازه: فهرست یادداشت برای واژه‌هایی که می‌خواهی بعداً با آن‌ها آشنا شوی",
    },
  },
  {
    id: "2026-12-usage",
    to: "/usage",
    text: {
      de: "Neu: Welche Wörter und Formen du in Chats benutzt und welche noch nie",
      en: "New: see which words and forms you use in chats and which you never do",
      fa: "تازه: ببین در گفتگوها چه واژه‌ها و شکل‌هایی را به کار می‌بری و کدام را هرگز",
    },
  },
];
