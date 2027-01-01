-- Jetzt zählen alle Sprachen, auch die Muttersprache des Verfassers (für das Gegenüber ist sie Lernstoff), und auch fremde
-- Nachrichten. chat_words ist abgeleitet: neu anlegen und alles neu zählen. Ein gelöschtes Konto lässt die Zählung stehen.
DROP TABLE chat_words;
CREATE TABLE chat_words (
  message_id INTEGER NOT NULL REFERENCES chat_messages(id) ON DELETE CASCADE,
  author_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  lang TEXT NOT NULL,
  word_key TEXT NOT NULL,
  lexeme_id INTEGER,
  slot TEXT,
  n INTEGER NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (message_id, lang, word_key)
);
CREATE INDEX chat_words_author ON chat_words (author_id, lang, at);
CREATE INDEX chat_messages_pending ON chat_messages (conversation_id, words_counted);
UPDATE chat_messages SET words_counted = 0;
