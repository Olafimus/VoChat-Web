import { useEffect, useRef } from "react";
import type { ConversationView } from "../api/client";
import { chatPreview } from "./chatPreview";
import { onChatEvent } from "./events";
import { dismissToast, toast } from "./toast";

const keyOf = (id: string) => `chat:${id}`;

/**
 * Neue Nachrichten als Einblendung, gespeist aus der Unterhaltungsliste. Gemeldet wird nur, was nach dem Start dazukommt: Die
 * Liste stammt zuerst aus dem Zwischenspeicher, deshalb zählt erst ein Echtzeit-Ereignis (oder die neue Verbindung nach einer Lücke).
 */
export function useChatToasts(list: ConversationView[] | null, userId: string, pathname: string, enabled: boolean): void {
  /** Höchste bekannte Nachricht je Gespräch; null vor der ersten Liste. */
  const seen = useRef<Map<string, number> | null>(null);
  /** Laut Ereignis angekommene Nachrichten je Gespräch. */
  const live = useRef(new Map<string, number>());
  const reconnected = useRef(false);
  const open = /^\/chat\/([^/]+)/.exec(pathname)?.[1] ?? null;

  useEffect(
    () =>
      onChatEvent((e) => {
        if (e.type === "message") live.current.set(e.conversationId, e.messageId);
        if (e.type === "reconnected") reconnected.current = true;
      }),
    [],
  );

  useEffect(() => {
    if (open) dismissToast(keyOf(decodeURIComponent(open)));
  }, [open]);

  useEffect(() => {
    if (!list) {
      seen.current = null;
      return;
    }
    const before = seen.current;
    const known = (seen.current ??= new Map<string, number>());
    let fresh = false;
    for (const c of list) {
      const last = c.lastMessage;
      if (!last) continue;
      const old = known.get(c.id) ?? 0;
      if (last.id <= old) continue;
      known.set(c.id, last.id);
      fresh = true;
      if (!before || !enabled || c.unread === 0 || last.authorId === userId) continue;
      if (!reconnected.current && (live.current.get(c.id) ?? 0) < last.id) continue;
      if (document.visibilityState !== "visible" || (open && decodeURIComponent(open) === c.id)) continue;
      const other = c.members.find((m) => m.id !== userId);
      toast({
        key: keyOf(c.id),
        title: c.title,
        body: chatPreview(last.preview),
        avatar: { name: c.title, url: c.kind === "group" ? null : (other?.avatarUrl ?? null) },
        to: `/chat/${encodeURIComponent(c.id)}`,
      });
    }
    if (fresh) reconnected.current = false;
  }, [list, userId, open, enabled]);
}
