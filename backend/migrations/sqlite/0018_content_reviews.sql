-- Expertenprüfung für Inhalte, die nicht in der Datenbank liegen: Grammatik-Lektionen und Schriftzeichen.
-- `hash` = Fassung, die geprüft wurde; weicht die aktuelle ab, zeigt die App „geändert seit Prüfung“.
CREATE TABLE content_reviews (
  kind TEXT NOT NULL,
  lang TEXT NOT NULL,
  item_id TEXT NOT NULL,
  gloss_lang TEXT NOT NULL,
  status TEXT NOT NULL,
  note TEXT,
  hash TEXT NOT NULL,
  reviewer_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at INTEGER NOT NULL,
  PRIMARY KEY (kind, lang, item_id, gloss_lang)
);
