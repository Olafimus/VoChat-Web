import { localText, RELEASE_NEWS, type LangCode, type LocalText, type PushKind, type PushPayload, type PushSubscribeInput, type UiLang } from "@vochat/shared";
import type { MessageView } from "./chat.js";
import type { Db } from "./db/index.js";
import { notifications, type Notification, type NotificationKind } from "./notifications.js";
import { createVapidKeys, isPushEndpoint, validKeys, type PushSender, type VapidKeys } from "./webpush.js";

/**
 * Mitteilungen auf Handy und Desktop. Jedes Gerät meldet sich selbst an (Opt-in) und wählt, was es bekommt. Chatnachrichten
 * gehen sofort raus; Lernerinnerung, Soziales, Neuigkeiten und Updates prüft `tick()` einmal in der Minute.
 */
const MAX_DEVICES = 10;
const MAX_BODY = 160;
const HOUR = 60;
/** Neuigkeiten und Updates sind nie eilig: nur tagsüber (Ortszeit des Geräts). */
const DAYTIME = [9 * HOUR, 20 * HOUR] as const;
/** So lange nach der gewählten Zeit wird die Erinnerung noch nachgeholt (z. B. nach einem Neustart). */
const REVIEW_WINDOW = 3 * HOUR;

interface Subscription {
  endpoint: string;
  user_id: string;
  p256dh: string;
  auth: string;
  kinds: string;
  preview: number;
  review_at: number;
  time_zone: string;
  ui_lang: UiLang;
  review_day: string | null;
  social_since: number;
  news_seen: string | null;
  release_seen: string | null;
}

const TEXT = {
  message: { de: "Neue Nachricht", en: "New message", fa: "پیام تازه" },
  image: { de: "📷 Bild", en: "📷 Photo", fa: "📷 عکس" },
  voice: { de: "🎤 Sprachnachricht", en: "🎤 Voice message", fa: "🎤 پیام صوتی" },
  corrected: { de: "hat deine Nachricht korrigiert", en: "corrected your message", fa: "پیامت را تصحیح کرد" },
  review: { de: "Zeit zum Wiederholen", en: "Time to review", fa: "وقت مرور است" },
  reviewOne: { de: "1 Wort wartet auf dich: {langs}", en: "1 word is waiting: {langs}", fa: "۱ واژه منتظر توست: {langs}" },
  reviewMany: { de: "{n} Wörter warten auf dich: {langs}", en: "{n} words are waiting: {langs}", fa: "{n} واژه منتظر توست: {langs}" },
  news: { de: "Neu in VoChat", en: "New in VoChat", fa: "تازه در VoChat" },
  update: { de: "Neue Version von VoChat", en: "New version of VoChat", fa: "نسخهٔ تازهٔ VoChat" },
  updateBody: { de: "Öffne die App und tippe auf „Neu laden“.", en: "Open the app and tap “Reload”.", fa: "برنامه را باز کن و «بارگذاری دوباره» را بزن." },
  test: { de: "Mitteilungen sind eingeschaltet", en: "Notifications are on", fa: "اعلان‌ها روشن شد" },
  testBody: { de: "So sehen sie auf diesem Gerät aus.", en: "This is how they look on this device.", fa: "روی این دستگاه این‌طور دیده می‌شوند." },
} satisfies Record<string, LocalText>;

const SOCIAL: Record<NotificationKind, LocalText> = {
  friend_request: { de: "möchte mit dir befreundet sein", en: "wants to be your friend", fa: "می‌خواهد با تو دوست شود" },
  follow_request: { de: "möchte dir folgen", en: "wants to follow you", fa: "می‌خواهد دنبالت کند" },
  new_follower: { de: "folgt dir jetzt", en: "is now following you", fa: "حالا دنبالت می‌کند" },
  challenge_invite: { de: "lädt dich zu einer Challenge ein", en: "invites you to a challenge", fa: "تو را به یک چالش دعوت کرد" },
  comment_reply: { de: "hat dir geantwortet", en: "replied to you", fa: "به تو پاسخ داد" },
  comment_on_contribution: { de: "kommentiert deinen Vorschlag", en: "commented on your suggestion", fa: "دربارهٔ پیشنهادت نظر داد" },
  contribution_decided: { de: "Über deinen Vorschlag wurde entschieden", en: "Your suggestion has been decided", fa: "دربارهٔ پیشنهادت تصمیم گرفته شد" },
};

const LOCALE: Record<UiLang, string> = { de: "de-DE", en: "en-GB", fa: "fa-IR" };
const fill = (text: string, values: Record<string, string>) => text.replace(/\{(\w+)\}/g, (all, k: string) => values[k] ?? all);
const cut = (s: string) => {
  const chars = [...s.replace(/\s+/g, " ").trim()];
  return chars.length > MAX_BODY ? `${chars.slice(0, MAX_BODY - 1).join("")}…` : chars.join("");
};

/** Tag und Minute in der Zeitzone des Geräts. */
export function localTime(at: number, timeZone: string): { day: string; minute: number } {
  const part = (zone: string) =>
    Object.fromEntries(
      new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
        .formatToParts(at)
        .map((p) => [p.type, p.value]),
    );
  let p: Record<string, string>;
  try {
    p = part(timeZone);
  } catch {
    p = part("Europe/Berlin");
  }
  return { day: `${p.year}-${p.month}-${p.day}`, minute: Number(p.hour) * 60 + Number(p.minute) };
}

const socialUrl = (n: Notification): string => {
  const [type, id] = (n.target ?? "").split(/:(.*)/s);
  return type === "challenge" ? `/community?challenge=${encodeURIComponent(id!)}` : type === "user" ? `/users/${id}` : "/community?tab=mitmachen";
};

/** Schlüssel dieser Installation: einmal erzeugt und in der Datenbank gespeichert. Ein neuer Schlüssel würde alle Geräte abmelden. */
export async function loadVapidKeys(db: Db): Promise<VapidKeys> {
  const read = () => db.get<{ value: string }>("SELECT value FROM app_settings WHERE key = 'vapid_keys'");
  if (!(await read())) await db.run("INSERT INTO app_settings (key, value) VALUES ('vapid_keys', ?) ON CONFLICT (key) DO NOTHING", [JSON.stringify(createVapidKeys())]);
  return JSON.parse((await read())!.value) as VapidKeys;
}

export class PushService {
  private busy = false;
  constructor(
    private db: Db,
    readonly publicKey: string,
    private send: PushSender,
    /** Laufende Version; leer (Entwicklung): keine Meldung über Updates. */
    private release = "",
    private now: () => number = Date.now,
  ) {}

  /** Gerät anmelden oder seine Einstellungen ändern. */
  async subscribe(userId: string, input: PushSubscribeInput): Promise<boolean> {
    if (!isPushEndpoint(input.endpoint) || !validKeys(input.keys)) return false;
    const now = this.now();
    const local = localTime(now, input.timeZone);
    const before = await this.db.get<Subscription>("SELECT * FROM push_subscriptions WHERE endpoint = ? AND user_id = ?", [input.endpoint, userId]);
    const had = (kind: PushKind) => !!before && before.kinds.split(",").includes(kind);
    // Ist die gewählte Zeit heute schon vorbei, kommt die erste Erinnerung morgen.
    const changed = !had("review") || Number(before?.review_at) !== input.reviewAt;
    const reviewDay = changed ? (local.minute >= input.reviewAt ? local.day : null) : before!.review_day;
    await this.db.run(
      `INSERT INTO push_subscriptions (endpoint, user_id, p256dh, auth, kinds, preview, review_at, time_zone, ui_lang, review_day, social_since, news_seen, release_seen, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, kinds = excluded.kinds,
         preview = excluded.preview, review_at = excluded.review_at, time_zone = excluded.time_zone, ui_lang = excluded.ui_lang,
         review_day = excluded.review_day, social_since = excluded.social_since, news_seen = excluded.news_seen, release_seen = excluded.release_seen`,
      [
        input.endpoint, userId, input.keys.p256dh, input.keys.auth, [...new Set(input.kinds)].join(","), input.preview ? 1 : 0, input.reviewAt, input.timeZone, input.uiLang, reviewDay,
        // Neu eingeschaltet: Altes nicht nachträglich melden.
        had("social") ? Number(before!.social_since) : now,
        had("news") ? before!.news_seen : (RELEASE_NEWS[0]?.id ?? null),
        had("updates") ? before!.release_seen : this.release,
        now,
      ],
    );
    await this.db.run(
      "DELETE FROM push_subscriptions WHERE user_id = ? AND endpoint NOT IN (SELECT endpoint FROM push_subscriptions WHERE user_id = ? ORDER BY created_at DESC LIMIT ?)",
      [userId, userId, MAX_DEVICES],
    );
    return true;
  }

  async unsubscribe(userId: string, endpoint: string): Promise<void> {
    await this.db.run("DELETE FROM push_subscriptions WHERE endpoint = ? AND user_id = ?", [endpoint, userId]);
  }

  async test(userId: string, endpoint: string): Promise<boolean> {
    const sub = await this.db.get<Subscription>("SELECT * FROM push_subscriptions WHERE endpoint = ? AND user_id = ?", [endpoint, userId]);
    return !!sub && this.deliver(sub, { title: TEXT.test, body: TEXT.testBody, url: "/profile#push", tag: "test" }, true);
  }

  /** Neue Nachricht an alle anderen im Chat. */
  async message(m: MessageView): Promise<void> {
    if (!m.authorId) return;
    const body = m.kind === "text" ? cut(m.body) : m.body ? cut(m.body) : TEXT[m.kind];
    await this.toMembers(m.conversationId, m.authorId, null, (sub) => (Number(sub.preview) ? body : TEXT.message));
  }

  /** Korrektur an die Person, deren Nachricht korrigiert wurde. */
  async corrected(conversationId: string, authorId: string | null, byId: string): Promise<void> {
    if (authorId) await this.toMembers(conversationId, byId, authorId, () => TEXT.corrected);
  }

  private async toMembers(conversationId: string, from: string, only: string | null, body: (sub: Subscription) => string | LocalText): Promise<void> {
    const subs = (
      await this.db.all<Subscription>(
        `SELECT s.* FROM push_subscriptions s JOIN conversation_members m ON m.user_id = s.user_id JOIN users u ON u.id = s.user_id
         WHERE m.conversation_id = ? AND s.user_id <> ? AND u.disabled_at IS NULL`,
        [conversationId, from],
      )
    ).filter((s) => wants(s, "chat") && (!only || s.user_id === only));
    if (!subs.length) return;
    const info = await this.db.get<{ name: string; kind: string; title: string | null }>("SELECT u.name, c.kind, c.title FROM users u, conversations c WHERE u.id = ? AND c.id = ?", [from, conversationId]);
    const title = info ? (info.kind === "group" && info.title ? `${info.name} · ${info.title}` : info.name) : "VoChat";
    await Promise.all(subs.map((s) => this.deliver(s, { title, body: body(s), url: `/chat/${conversationId}`, tag: `chat:${conversationId}` }, true)));
  }

  /** Einmal je Minute: alles, was nicht sofort kommt. */
  async tick(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      const subs = (await this.db.all<Subscription>("SELECT s.* FROM push_subscriptions s JOIN users u ON u.id = s.user_id WHERE u.disabled_at IS NULL")).filter((s) => s.kinds !== "chat" && s.kinds !== "");
      for (const sub of subs) {
        const local = localTime(this.now(), sub.time_zone);
        if (wants(sub, "review")) await this.review(sub, local);
        if (wants(sub, "social")) await this.social(sub);
        if (local.minute >= DAYTIME[0] && local.minute < DAYTIME[1]) await this.releases(sub);
      }
    } finally {
      this.busy = false;
    }
  }

  private async review(sub: Subscription, { day, minute }: { day: string; minute: number }): Promise<void> {
    const since = minute - Number(sub.review_at);
    if (sub.review_day === day || since < 0 || since > REVIEW_WINDOW) return;
    await this.db.run("UPDATE push_subscriptions SET review_day = ? WHERE endpoint = ?", [day, sub.endpoint]);
    const due = await dueByLang(this.db, sub.user_id, this.now());
    const total = due.reduce((n, d) => n + d.n, 0);
    if (!total) return;
    const names = new Intl.DisplayNames(LOCALE[sub.ui_lang], { type: "language" });
    const langs = due.map((d) => names.of(d.lang)).join(sub.ui_lang === "fa" ? "، " : ", ");
    const body = fill(localText(total === 1 ? TEXT.reviewOne : TEXT.reviewMany, sub.ui_lang), { n: total.toLocaleString(LOCALE[sub.ui_lang]), langs });
    await this.deliver(sub, { title: TEXT.review, body, url: `/lang/${due[0]!.lang}`, tag: "review" });
  }

  private async social(sub: Subscription): Promise<void> {
    const since = Number(sub.social_since);
    const fresh = (await notifications(this.db, sub.user_id, this.now(), 10)).filter((n) => n.at > since);
    if (!fresh.length) return;
    await this.db.run("UPDATE push_subscriptions SET social_since = ? WHERE endpoint = ?", [Math.max(...fresh.map((n) => n.at)), sub.endpoint]);
    for (const n of fresh.slice(0, 3).reverse()) {
      const url = socialUrl(n);
      await this.deliver(sub, { title: n.actor?.name ?? "VoChat", body: SOCIAL[n.kind], url, tag: `${n.kind}:${n.actor?.id ?? n.target}` });
    }
  }

  private async releases(sub: Subscription): Promise<void> {
    const newest = RELEASE_NEWS[0]?.id ?? null;
    const known = RELEASE_NEWS.findIndex((n) => n.id === sub.news_seen);
    const news = wants(sub, "news") && newest !== sub.news_seen ? await this.newsFor(sub.user_id, known < 0 ? RELEASE_NEWS.slice(0, 1) : RELEASE_NEWS.slice(0, known)) : [];
    const update = wants(sub, "updates") && !!this.release && sub.release_seen !== this.release;
    if (newest === sub.news_seen && !update) return;
    await this.db.run("UPDATE push_subscriptions SET news_seen = ?, release_seen = ? WHERE endpoint = ?", [newest, this.release, sub.endpoint]);
    // Eine Meldung reicht: Neue Funktionen kommen ohnehin mit einer neuen Version.
    if (news.length) {
      const lines = news.slice(0, 3).map((n) => localText(n.text, sub.ui_lang));
      await this.deliver(sub, { title: TEXT.news, body: lines.join("\n"), url: news[0]!.to, tag: "news" });
    } else if (update) await this.deliver(sub, { title: TEXT.update, body: TEXT.updateBody, url: "/profile", tag: "update" });
  }

  private async newsFor(userId: string, items: typeof RELEASE_NEWS) {
    if (!items.some((n) => n.langs)) return items;
    const learning = (await this.db.all<{ lang: LangCode }>("SELECT lang FROM user_learn_langs WHERE user_id = ?", [userId])).map((r) => r.lang);
    return items.filter((n) => !n.langs || n.langs.some((l) => learning.includes(l)));
  }

  private async deliver(sub: Subscription, m: { title: string | LocalText; body: string | LocalText; url: string; tag: string }, urgent = false): Promise<boolean> {
    const payload: PushPayload = {
      title: localText(m.title, sub.ui_lang),
      body: localText(m.body, sub.ui_lang),
      url: m.url,
      tag: m.tag,
      lang: sub.ui_lang,
      dir: sub.ui_lang === "fa" ? "rtl" : "ltr",
    };
    const result = await this.send(sub, JSON.stringify(payload), { ttl: urgent ? 24 * 3600 : 6 * 3600, urgent });
    if (result === "gone") await this.db.run("DELETE FROM push_subscriptions WHERE endpoint = ?", [sub.endpoint]);
    return result === "sent";
  }
}

const wants = (sub: Subscription, kind: PushKind) => sub.kinds.split(",").includes(kind);

/** Fällige Wiederholungen je Sprache, die meisten zuerst (neue und ausgeblendete Wörter zählen nicht). */
async function dueByLang(db: Db, userId: string, now: number): Promise<{ lang: string; n: number }[]> {
  const rows = await db.all<{ data: string }>(
    "SELECT data FROM sync_rows WHERE user_id = ? AND entity = 'cards' AND deleted = 0 AND attr <> 'new' AND ref_key IS NOT NULL",
    [userId],
  );
  const counts = new Map<string, number>();
  for (const r of rows) {
    const card = JSON.parse(r.data) as { lang: string; dueAt: number; ignored?: boolean };
    if (!card.ignored && card.dueAt <= now) counts.set(card.lang, (counts.get(card.lang) ?? 0) + 1);
  }
  return [...counts].map(([lang, n]) => ({ lang, n })).sort((a, b) => b.n - a.n);
}
