import { useEffect, useState, type FormEvent } from "react";
import { LANGUAGES, LANG_CODES, type AuthResponse, type LangCode } from "@vochat/shared";
import { api, ApiError, media } from "../api/client";
import { useSession } from "../session";
import { UiLangSwitch } from "../components/ui";
import { t, tx } from "../lib/i18n";
import { errorText } from "../lib/errors";

/** Anmelde- und Registrierungsformular. Optional: nur für die Synchronisation nötig. */
export function AuthForm({ onAuthenticated, langSwitch = true }: { onAuthenticated: (token: string, user: AuthResponse["user"]) => void; langSwitch?: boolean }) {
  const [mode, setMode] = useState<"login" | "register" | "forgot">("login");
  const [mailOn, setMailOn] = useState(false);
  const [sent, setSent] = useState(false);
  useEffect(() => {
    media.features().then((f) => setMailOn(f.mail)).catch(() => setMailOn(false));
  }, []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Muttersprache aus dem bisherigen (lokalen) Profil übernehmen, statt fest Deutsch vorzuschlagen.
  const { user } = useSession();
  const [form, setForm] = useState({ email: "", password: "", name: "", nativeLang: user.nativeLang as LangCode });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (mode === "forgot") {
        await api.forgotPassword(form.email);
        setSent(true);
        return;
      }
      const res = mode === "login" ? await api.login({ email: form.email, password: form.password }) : await api.register(form);
      onAuthenticated(res.token, res.user);
    } catch (err) {
      // Unbekanntes und fehlerhafte Eingaben: der Hinweis, die Felder zu prüfen.
      const known = err instanceof ApiError && [0, 401, 403, 409, 429].includes(err.status);
      setError(known ? errorText(err) : t("Das hat nicht geklappt. Bitte prüfe deine Eingaben."));
    } finally {
      setBusy(false);
    }
  };

  if (mode === "forgot") {
    return (
      <form className="stack" onSubmit={submit}>
        <div className="muted small">{t("Gib die E-Mail-Adresse deines Kontos ein. Wir schicken dir einen Link, mit dem du ein neues Passwort festlegst.")}</div>
        {sent ? (
          <div role="status">{tx("Falls ein Konto mit {email} existiert, ist die Mail unterwegs. Der Link ist eine Stunde gültig.", { email: <b dir="ltr">{form.email}</b> })}</div>
        ) : (
          <label>
            {t("E-Mail")}
            <input type="email" dir="ltr" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} autoComplete="email" />
          </label>
        )}
        {error && <div className="error" role="alert">{error}</div>}
        <div className="row">
          {!sent && <button className="primary" disabled={busy}>{busy ? "…" : t("Link senden")}</button>}
          <button type="button" className="link-btn" onClick={() => { setMode("login"); setSent(false); setError(null); }}>{t("Zurück zur Anmeldung")}</button>
        </div>
      </form>
    );
  }

  return (
    <form className="stack" onSubmit={submit}>
      <div className="segmented" role="tablist">
        <button type="button" className={mode === "login" ? "on" : ""} onClick={() => setMode("login")}>{t("Anmelden")}</button>
        <button type="button" className={mode === "register" ? "on" : ""} onClick={() => setMode("register")}>{t("Konto erstellen")}</button>
      </div>
      {mode === "register" && (
        <label>
          {t("Name")}
          <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoComplete="name" />
        </label>
      )}
      <label>
        {t("E-Mail")}
        <input type="email" dir="ltr" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} autoComplete="email" />
      </label>
      <label>
        {t("Passwort")} {mode === "register" && <span className="muted small">{t("(mind. 8 Zeichen)")}</span>}
        <input
          type="password"
          dir="ltr"
          required
          minLength={mode === "register" ? 8 : 1}
          value={form.password}
          onChange={(e) => setForm({ ...form, password: e.target.value })}
          autoComplete={mode === "login" ? "current-password" : "new-password"}
        />
      </label>
      {mode === "register" && (
        <label>
          {t("Muttersprache")}
          <select value={form.nativeLang} onChange={(e) => setForm({ ...form, nativeLang: e.target.value as LangCode })}>
            {LANG_CODES.map((l) => (
              <option key={l} value={l}>{LANGUAGES[l].nativeName}</option>
            ))}
          </select>
        </label>
      )}
      {error && <div className="error" role="alert">{error}</div>}
      <button className="primary" disabled={busy}>{busy ? "…" : mode === "login" ? t("Anmelden") : t("Konto erstellen")}</button>
      {mode === "login" && mailOn && (
        <button type="button" className="link-btn" onClick={() => { setMode("forgot"); setError(null); }}>{t("Passwort vergessen?")}</button>
      )}
      {langSwitch && <UiLangSwitch compact />}
    </form>
  );
}
