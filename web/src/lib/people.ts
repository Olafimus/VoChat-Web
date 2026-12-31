import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ApiError, chat, social, type PersonRef } from "../api/client";
import { useSession } from "../session";
import { t } from "./i18n";

/** Personen nach Namen suchen (ab zwei Zeichen); `null`: noch keine Suche oder keine Antwort. */
export function usePeopleSearch(q: string): PersonRef[] | null {
  const { token } = useSession();
  const [results, setResults] = useState<PersonRef[] | null>(null);
  const term = q.trim();
  useEffect(() => {
    if (!token || term.length < 2) return setResults(null);
    let live = true;
    const timer = setTimeout(() => {
      social.search(token, term).then((r) => live && setResults(r)).catch(() => live && setResults([]));
    }, 250);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [term, token]);
  return results;
}

/** Chat mit einer Person öffnen; liefert die Meldung, wenn es nicht geht. */
export function useOpenChat(): { open: (userId: string) => Promise<void>; error: string | null } {
  const { token } = useSession();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const open = async (userId: string) => {
    if (!token) return;
    setError(null);
    try {
      const { id } = await chat.openDm(token, userId);
      navigate(`/chat/${id}`);
    } catch (e) {
      const status = e instanceof ApiError ? e.status : 0;
      setError(
        status === 403 ? t("Diese Person nimmt nur Nachrichten von Freunden an.")
        : status === 429 ? t("Du hast heute schon viele neue Chats begonnen. Morgen geht es weiter.")
        : t("Chat konnte nicht geöffnet werden."),
      );
    }
  };
  return { open, error };
}
