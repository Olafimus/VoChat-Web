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
  updated_at BIGINT NOT NULL,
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

CREATE FUNCTION lexemes_set_listed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.listed := CASE WHEN NEW.hidden <> 0 THEN 0 WHEN NEW.base_id IS NULL OR NEW.base_own = 1 THEN 1
    WHEN EXISTS (SELECT 1 FROM lexemes b WHERE b.id = NEW.base_id AND b.hidden = 0) THEN 0 ELSE 1 END;
  RETURN NEW;
END $$;
CREATE TRIGGER lexemes_listed BEFORE INSERT OR UPDATE OF hidden, base_id, base_own ON lexemes FOR EACH ROW EXECUTE FUNCTION lexemes_set_listed();

-- Wird ein Grundwort sichtbar oder unsichtbar, ändern sich seine Formen mit (auch wenn es erst nach ihnen angelegt wird).
CREATE FUNCTION lexemes_set_forms_listed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    UPDATE lexemes SET listed = 1 WHERE base_id = OLD.id AND hidden = 0 AND listed = 0;
    RETURN NULL;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF OLD.hidden = NEW.hidden THEN
      RETURN NULL;
    END IF;
  END IF;
  UPDATE lexemes SET listed = CASE WHEN NEW.hidden = 0 THEN 0 ELSE 1 END WHERE base_id = NEW.id AND id <> NEW.id AND hidden = 0 AND base_own <> 1;
  RETURN NULL;
END $$;
CREATE TRIGGER lexemes_forms_listed AFTER INSERT OR DELETE OR UPDATE OF hidden ON lexemes FOR EACH ROW EXECUTE FUNCTION lexemes_set_forms_listed();

CREATE FUNCTION senses_set_glossed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.hidden = 0 THEN
      UPDATE lexemes SET glossed = 1 WHERE id = NEW.lexeme_id AND glossed = 0;
    END IF;
    RETURN NULL;
  END IF;
  UPDATE lexemes SET glossed = CASE WHEN EXISTS (SELECT 1 FROM senses s WHERE s.lexeme_id = lexemes.id AND s.hidden = 0) THEN 1 ELSE 0 END WHERE id = OLD.lexeme_id;
  IF TG_OP = 'UPDATE' THEN
    UPDATE lexemes SET glossed = CASE WHEN EXISTS (SELECT 1 FROM senses s WHERE s.lexeme_id = lexemes.id AND s.hidden = 0) THEN 1 ELSE 0 END WHERE id = NEW.lexeme_id;
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER senses_glossed AFTER INSERT OR DELETE OR UPDATE OF hidden, lexeme_id ON senses FOR EACH ROW EXECUTE FUNCTION senses_set_glossed();

-- Indizes in genau den Sortierungen der Liste (siehe BROWSE_ORDER in dictionary.ts).
CREATE INDEX lexemes_list_rank ON lexemes (lang, (frequency_rank IS NULL), frequency_rank, common DESC, lemma_key, id) WHERE listed = 1;
CREATE INDEX lexemes_list_glossed ON lexemes (lang, (frequency_rank IS NULL), frequency_rank, common DESC, lemma_key, id) WHERE listed = 1 AND glossed = 1;
CREATE INDEX lexemes_list_alpha ON lexemes (lang, lemma_key, lemma, id) WHERE listed = 1;
CREATE INDEX lexemes_list_alpha_desc ON lexemes (lang, lemma_key DESC, lemma DESC, id) WHERE listed = 1;
CREATE INDEX lexemes_list_level ON lexemes (lang, (cefr IS NULL), cefr, (frequency_rank IS NULL), frequency_rank, id) WHERE listed = 1;
CREATE INDEX lexemes_stats ON lexemes (lang, cefr, frequency_rank) WHERE hidden = 0;

-- Trigramm-Indizes für die Teilstring-Suche in Bedeutungen und Umschrift. Ohne die Erweiterung pg_trgm
-- (PGlite in Tests, eingeschränkte Rechte) geht es ohne Index weiter, nur langsamer.
DO $$
BEGIN
  CREATE EXTENSION IF NOT EXISTS pg_trgm;
  CREATE INDEX senses_gloss_trgm ON senses USING gin (lower(gloss) gin_trgm_ops) WHERE hidden = 0;
  CREATE INDEX lexemes_romanization_trgm ON lexemes USING gin (lower(romanization) gin_trgm_ops);
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'pg_trgm nicht verfügbar: %', SQLERRM;
END $$;

ANALYZE lexemes;
