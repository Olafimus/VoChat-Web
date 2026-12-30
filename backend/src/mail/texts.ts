// i18n-ok: Mail-Texte je Sprache; der Server hat keinen Web-Katalog.
import { LANGUAGES, type LangCode } from "@vochat/shared";

export type MailLang = "de" | "en" | "fa";

/** Sprache einer Mail aus der Muttersprache des Empfängers; unbekannt: Deutsch, andere Sprachen: Englisch. */
export const mailLang = (nativeLang?: string | null): MailLang => (!nativeLang || nativeLang === "de" ? "de" : nativeLang === "fa" ? "fa" : "en");

const languageName = (lang: MailLang, code: string): string =>
  lang === "de" ? (LANGUAGES[code as LangCode]?.name ?? code) : (new Intl.DisplayNames([lang], { type: "language" }).of(code) ?? code);

const de = {
  linkHint: "Falls der Knopf nicht funktioniert:",
  greeting: (name: string) => `Hallo ${name},`,
  welcomeSubject: (app: string) => `Willkommen bei ${app}`,
  welcomeBody: "schön, dass du dabei bist! Dein Konto ist eingerichtet und deine Daten werden ab jetzt zwischen deinen Geräten synchronisiert.",
  open: (app: string) => `${app} öffnen`,
  resetSubject: "Passwort zurücksetzen",
  resetBody: (minutes: number) =>
    `jemand (hoffentlich du) möchte das Passwort für dein Konto zurücksetzen. Der Link ist ${minutes} Minuten gültig und funktioniert nur einmal.`,
  resetIgnore: "Wenn du das nicht warst, kannst du diese Mail ignorieren – dein Passwort bleibt unverändert.",
  resetAction: "Neues Passwort festlegen",
  role: (role: string, lang: string) => (role === "admin" ? "Admin" : `Experte für ${languageName("de", lang)}`),
  roleSubject: (label: string, granted: boolean) => (granted ? `Neue Rolle: ${label}` : `Rolle entzogen: ${label}`),
  roleBody: (label: string, granted: boolean) =>
    granted
      ? `dir wurde die Rolle „${label}“ zugewiesen. Danke, dass du die Community unterstützt!`
      : `die Rolle „${label}“ wurde von deinem Konto entfernt.`,
  roleAction: "Zur Community",
  statusSubject: (disabled: boolean): string => (disabled ? "Dein Konto wurde gesperrt" : "Dein Konto ist wieder aktiv"),
  statusBody: (disabled: boolean): string =>
    disabled
      ? "dein Konto wurde von einem Admin gesperrt. Bei Fragen antworte einfach auf diese Mail."
      : "dein Konto wurde wieder freigeschaltet. Du kannst dich wie gewohnt anmelden.",
  testSubject: (app: string) => `Testmail von ${app}`,
  testSent: (by: string) => `Diese Testmail wurde von ${by} über die Admin-Seite verschickt.`,
  testRoute: (driver: string | null, from: string) => `Versandweg: ${driver ?? "aus"} · Absender: ${from}`,
  testWorks: "Wenn du sie liest, funktioniert der Mailversand.",
};

const en: typeof de = {
  linkHint: "If the button does not work:",
  greeting: (name) => `Hello ${name},`,
  welcomeSubject: (app) => `Welcome to ${app}`,
  welcomeBody: "great to have you here! Your account is set up and your data now syncs between your devices.",
  open: (app) => `Open ${app}`,
  resetSubject: "Reset your password",
  resetBody: (minutes) => `someone (hopefully you) asked to reset the password for your account. The link is valid for ${minutes} minutes and works only once.`,
  resetIgnore: "If that wasn't you, you can ignore this email – your password stays the same.",
  resetAction: "Set a new password",
  role: (role, lang) => (role === "admin" ? "Admin" : `Expert for ${languageName("en", lang)}`),
  roleSubject: (label, granted) => (granted ? `New role: ${label}` : `Role removed: ${label}`),
  roleBody: (label, granted) =>
    granted ? `you have been given the role “${label}”. Thank you for supporting the community!` : `the role “${label}” has been removed from your account.`,
  roleAction: "Go to Community",
  statusSubject: (disabled) => (disabled ? "Your account has been disabled" : "Your account is active again"),
  statusBody: (disabled) =>
    disabled
      ? "an admin has disabled your account. If you have questions, just reply to this email."
      : "your account has been enabled again. You can sign in as usual.",
  testSubject: (app) => `Test email from ${app}`,
  testSent: (by) => `This test email was sent by ${by} from the admin page.`,
  testRoute: (driver, from) => `Delivery: ${driver ?? "off"} · Sender: ${from}`,
  testWorks: "If you can read this, sending email works.",
};

const fa: typeof de = {
  linkHint: "اگر دکمه کار نمی‌کند:",
  greeting: (name) => `سلام ${name}،`,
  welcomeSubject: (app) => `به ${app} خوش آمدید`,
  welcomeBody: "خوشحالیم که همراه ما هستید! حساب کاربری شما آماده است و داده‌هایتان از این پس بین دستگاه‌های شما همگام می‌شود.",
  open: (app) => `باز کردن ${app}`,
  resetSubject: "بازنشانی گذرواژه",
  resetBody: (minutes) =>
    `کسی (امیدواریم خودتان) درخواست بازنشانی گذرواژهٔ حساب شما را داده است. این پیوند ${new Intl.NumberFormat("fa-IR").format(minutes)} دقیقه اعتبار دارد و فقط یک بار کار می‌کند.`,
  resetIgnore: "اگر شما این درخواست را نداده‌اید، این ایمیل را نادیده بگیرید؛ گذرواژهٔ شما تغییر نمی‌کند.",
  resetAction: "تعیین گذرواژهٔ جدید",
  role: (role, lang) => (role === "admin" ? "مدیر" : `کارشناس زبان ${languageName("fa", lang)}`),
  roleSubject: (label, granted) => (granted ? `نقش جدید: ${label}` : `نقش برداشته شد: ${label}`),
  roleBody: (label, granted) =>
    granted ? `نقش «${label}» به شما داده شد. سپاس که از جامعهٔ کاربران پشتیبانی می‌کنید!` : `نقش «${label}» از حساب شما برداشته شد.`,
  roleAction: "رفتن به جامعهٔ کاربران",
  statusSubject: (disabled) => (disabled ? "حساب شما مسدود شد" : "حساب شما دوباره فعال است"),
  statusBody: (disabled) =>
    disabled
      ? "حساب شما توسط مدیر مسدود شده است. اگر پرسشی دارید، به همین ایمیل پاسخ دهید."
      : "حساب شما دوباره فعال شد. می‌توانید مثل همیشه وارد شوید.",
  testSubject: (app) => `ایمیل آزمایشی از ${app}`,
  testSent: (by) => `این ایمیل آزمایشی را ${by} از صفحهٔ مدیریت فرستاده است.`,
  testRoute: (driver, from) => `روش ارسال: ${driver ?? "خاموش"} · فرستنده: ${from}`,
  testWorks: "اگر این متن را می‌خوانید، ارسال ایمیل درست کار می‌کند.",
};

export const MAIL_TEXTS: Record<MailLang, typeof de> = { de, en, fa };
