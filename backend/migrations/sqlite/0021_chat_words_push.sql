-- Sprache je Nachricht (nie je Chat); lang_manual: von Hand gesetzt, bleibt beim Bearbeiten.
ALTER TABLE chat_messages ADD COLUMN lang TEXT;
ALTER TABLE chat_messages ADD COLUMN lang_manual INTEGER NOT NULL DEFAULT 0;
-- 0: Wörter dieser Nachricht sind noch nicht gezählt (auch alle älteren Nachrichten).
ALTER TABLE chat_messages ADD COLUMN words_counted INTEGER NOT NULL DEFAULT 0;
CREATE INDEX chat_messages_uncounted ON chat_messages (author_id, words_counted);
-- Letzte Änderung nach dem Senden (Bearbeiten, Korrektur, Reaktion, Sprache, Löschen); 0 = nie. Geräte holen damit nach, was sich getan hat.
ALTER TABLE chat_messages ADD COLUMN changed_at INTEGER NOT NULL DEFAULT 0;
CREATE INDEX chat_messages_changed ON chat_messages (conversation_id, changed_at);

-- Welche Wörter und Formen jemand in eigenen Nachrichten benutzt. Aus den Nachrichten abgeleitet, jederzeit neu berechenbar.
CREATE TABLE chat_words (
  message_id INTEGER NOT NULL REFERENCES chat_messages(id) ON DELETE CASCADE,
  author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  lang TEXT NOT NULL,
  word_key TEXT NOT NULL,
  lexeme_id INTEGER,
  slot TEXT,
  n INTEGER NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (message_id, lang, word_key)
);
CREATE INDEX chat_words_author ON chat_words (author_id, lang, at);

-- Geräte, die Mitteilungen bekommen wollen (Web Push), mit ihren Einstellungen.
CREATE TABLE push_subscriptions (
  endpoint TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  kinds TEXT NOT NULL,
  preview INTEGER NOT NULL DEFAULT 1,
  review_at INTEGER NOT NULL,
  time_zone TEXT NOT NULL,
  ui_lang TEXT NOT NULL,
  -- Was schon gemeldet wurde: Tag der letzten Lernerinnerung, letzte Meldung aus der Community, Neuigkeit und Version.
  review_day TEXT,
  social_since INTEGER NOT NULL,
  news_seen TEXT,
  release_seen TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX push_subscriptions_user ON push_subscriptions (user_id);
