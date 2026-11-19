-- Eine Bedeutungstabelle: `translations` geht in `senses` auf. Prüfstatus gilt je Sprachpaar.

-- Übersetzungen werden nur übernommen, wenn das Lexem in dieser Sprache noch gar keine Bedeutung hat
-- (sonst duplizieren sie die vorhandenen Bedeutungen). Position je (Lexem, Sprache) ab 0.
INSERT INTO senses (lexeme_id, position, gloss_lang, gloss, source, hidden)
SELECT t.lexeme_id,
       ROW_NUMBER() OVER (PARTITION BY t.lexeme_id, t.target_lang ORDER BY t.id) - 1,
       t.target_lang, t.target_lemma, t.source, t.hidden
FROM translations t
WHERE NOT EXISTS (SELECT 1 FROM senses s WHERE s.lexeme_id = t.lexeme_id AND s.gloss_lang = t.target_lang);

DROP TABLE translations;

-- Prüfstatus je (Lexem, Bedeutungssprache); bestehende Zeilen gelten für die Muttersprache des Prüfers.
CREATE TABLE entry_reviews_new (
  lexeme_id INTEGER NOT NULL REFERENCES lexemes(id) ON DELETE CASCADE,
  gloss_lang TEXT NOT NULL,
  status TEXT NOT NULL,
  reviewer_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at INTEGER NOT NULL,
  note TEXT,
  PRIMARY KEY (lexeme_id, gloss_lang)
);
INSERT INTO entry_reviews_new (lexeme_id, gloss_lang, status, reviewer_id, reviewed_at, note)
SELECT r.lexeme_id, COALESCE(u.native_lang, 'de'), r.status, r.reviewer_id, r.reviewed_at, r.note
FROM entry_reviews r LEFT JOIN users u ON u.id = r.reviewer_id;
DROP TABLE entry_reviews;
ALTER TABLE entry_reviews_new RENAME TO entry_reviews;

-- Verdacht wegen eines Bedeutungstexts gehört zu dessen Sprache; NULL = gilt für jede Sprache.
ALTER TABLE suspicions ADD COLUMN gloss_lang TEXT;
