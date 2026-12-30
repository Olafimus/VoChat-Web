-- Wörterbuch-Pakete (Versionen je Sprache und Stammwort) und Listen-Spalten für schnelles Durchstöbern.
-- lexeme_versions bewusst ohne Fremdschlüssel: entfernte Wörter bleiben als removed = 1 erhalten (Änderungen seit Version x).
CREATE TABLE lexeme_versions (
  lexeme_id INTEGER PRIMARY KEY,
  lang TEXT NOT NULL,
  hash TEXT NOT NULL,
  version INTEGER NOT NULL,
  removed INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX lexeme_versions_lang ON lexeme_versions (lang, version);
-- word_order: IDs der Wörter in Paket-Reihenfolge (JSON), festgehalten je Version, damit die Teile lückenlos zusammenpassen.
CREATE TABLE dict_versions (
  lang TEXT PRIMARY KEY,
  version INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  words INTEGER NOT NULL,
  word_order TEXT NOT NULL
);

-- listed: sichtbares Stammwort (keine reine Wortform). glossed: hat eine sichtbare Bedeutung.
-- Beide werden ausschließlich von den Triggern unten gepflegt.
ALTER TABLE lexemes ADD COLUMN listed INTEGER NOT NULL DEFAULT 1;
ALTER TABLE lexemes ADD COLUMN glossed INTEGER NOT NULL DEFAULT 0;
UPDATE lexemes SET glossed = 1 WHERE id IN (SELECT lexeme_id FROM senses WHERE hidden = 0);
UPDATE lexemes SET listed = 0
 WHERE hidden <> 0 OR (base_id IS NOT NULL AND base_own <> 1 AND EXISTS (SELECT 1 FROM lexemes b WHERE b.id = lexemes.base_id AND b.hidden = 0));

CREATE TRIGGER lexemes_listed_insert AFTER INSERT ON lexemes WHEN NEW.hidden <> 0 OR NEW.base_id IS NOT NULL
BEGIN
  UPDATE lexemes SET listed = CASE WHEN NEW.hidden <> 0 THEN 0 WHEN NEW.base_id IS NULL OR NEW.base_own = 1 THEN 1
    WHEN EXISTS (SELECT 1 FROM lexemes b WHERE b.id = NEW.base_id AND b.hidden = 0) THEN 0 ELSE 1 END
  WHERE id = NEW.id;
END;
CREATE TRIGGER lexemes_listed_update AFTER UPDATE OF hidden, base_id, base_own ON lexemes
BEGIN
  UPDATE lexemes SET listed = CASE WHEN NEW.hidden <> 0 THEN 0 WHEN NEW.base_id IS NULL OR NEW.base_own = 1 THEN 1
    WHEN EXISTS (SELECT 1 FROM lexemes b WHERE b.id = NEW.base_id AND b.hidden = 0) THEN 0 ELSE 1 END
  WHERE id = NEW.id;
END;
-- Wird ein Grundwort sichtbar oder unsichtbar, ändern sich seine Formen mit (auch wenn es erst nach ihnen angelegt wird).
CREATE TRIGGER lexemes_forms_insert AFTER INSERT ON lexemes
BEGIN
  UPDATE lexemes SET listed = CASE WHEN NEW.hidden = 0 THEN 0 ELSE 1 END WHERE base_id = NEW.id AND id <> NEW.id AND hidden = 0 AND base_own <> 1;
END;
CREATE TRIGGER lexemes_forms_update AFTER UPDATE OF hidden ON lexemes WHEN OLD.hidden <> NEW.hidden
BEGIN
  UPDATE lexemes SET listed = CASE WHEN NEW.hidden = 0 THEN 0 ELSE 1 END WHERE base_id = NEW.id AND id <> NEW.id AND hidden = 0 AND base_own <> 1;
END;
CREATE TRIGGER lexemes_forms_delete AFTER DELETE ON lexemes
BEGIN
  UPDATE lexemes SET listed = 1 WHERE base_id = OLD.id AND hidden = 0;
END;
CREATE TRIGGER senses_glossed_insert AFTER INSERT ON senses WHEN NEW.hidden = 0
BEGIN
  UPDATE lexemes SET glossed = 1 WHERE id = NEW.lexeme_id AND glossed = 0;
END;
CREATE TRIGGER senses_glossed_update AFTER UPDATE OF hidden, lexeme_id ON senses
BEGIN
  UPDATE lexemes SET glossed = EXISTS (SELECT 1 FROM senses s WHERE s.lexeme_id = lexemes.id AND s.hidden = 0) WHERE id IN (OLD.lexeme_id, NEW.lexeme_id);
END;
CREATE TRIGGER senses_glossed_delete AFTER DELETE ON senses WHEN OLD.hidden = 0
BEGIN
  UPDATE lexemes SET glossed = EXISTS (SELECT 1 FROM senses s WHERE s.lexeme_id = lexemes.id AND s.hidden = 0) WHERE id = OLD.lexeme_id;
END;

-- Indizes in genau den Sortierungen der Liste (siehe BROWSE_ORDER in dictionary.ts).
CREATE INDEX lexemes_list_rank ON lexemes (lang, frequency_rank IS NULL, frequency_rank, common DESC, lemma_key, id) WHERE listed = 1;
CREATE INDEX lexemes_list_glossed ON lexemes (lang, frequency_rank IS NULL, frequency_rank, common DESC, lemma_key, id) WHERE listed = 1 AND glossed = 1;
CREATE INDEX lexemes_list_alpha ON lexemes (lang, lemma_key, lemma, id) WHERE listed = 1;
CREATE INDEX lexemes_list_alpha_desc ON lexemes (lang, lemma_key DESC, lemma DESC, id) WHERE listed = 1;
CREATE INDEX lexemes_list_level ON lexemes (lang, cefr IS NULL, cefr, frequency_rank IS NULL, frequency_rank, id) WHERE listed = 1;
CREATE INDEX lexemes_stats ON lexemes (lang, cefr, frequency_rank) WHERE hidden = 0;
