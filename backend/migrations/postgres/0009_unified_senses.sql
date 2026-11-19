-- Eine Bedeutungstabelle: `translations` geht in `senses` auf. Prüfstatus gilt je Sprachpaar.

-- Übersetzungen werden nur übernommen, wenn das Lexem in dieser Sprache noch gar keine Bedeutung hat
-- (sonst duplizieren sie die vorhandenen Bedeutungen). Position je (Lexem, Sprache) ab 0.
INSERT INTO senses (lexeme_id, position, gloss_lang, gloss, source, hidden)
SELECT t.lexeme_id,
       (ROW_NUMBER() OVER (PARTITION BY t.lexeme_id, t.target_lang ORDER BY t.id) - 1)::INTEGER,
       t.target_lang, t.target_lemma, t.source, t.hidden
FROM translations t
WHERE NOT EXISTS (SELECT 1 FROM senses s WHERE s.lexeme_id = t.lexeme_id AND s.gloss_lang = t.target_lang);

DROP TABLE translations;

-- Prüfstatus je (Lexem, Bedeutungssprache); bestehende Zeilen gelten für die Muttersprache des Prüfers.
ALTER TABLE entry_reviews ADD COLUMN gloss_lang TEXT NOT NULL DEFAULT 'de';
UPDATE entry_reviews SET gloss_lang = u.native_lang FROM users u WHERE u.id = entry_reviews.reviewer_id;
ALTER TABLE entry_reviews ALTER COLUMN gloss_lang DROP DEFAULT;
ALTER TABLE entry_reviews DROP CONSTRAINT entry_reviews_pkey;
ALTER TABLE entry_reviews ADD PRIMARY KEY (lexeme_id, gloss_lang);

-- Verdacht wegen eines Bedeutungstexts gehört zu dessen Sprache; NULL = gilt für jede Sprache.
ALTER TABLE suspicions ADD COLUMN gloss_lang TEXT;
