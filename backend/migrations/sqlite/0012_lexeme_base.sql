-- Wortformen unter dem Grundwort zusammenfassen: Ein Lexem, das nur eine Form eines anderen ist (کنم → کردن),
-- verweist per base_id auf dieses. Bewusst ohne Fremdschlüssel (der Snapshot-Import lädt in beliebiger Reihenfolge);
-- verwaiste IDs fangen die Abfragen über hidden = 0 ab. base_label: grammatische Beschreibung („1. Person Singular Präsens“).
ALTER TABLE lexemes ADD COLUMN base_id INTEGER;
ALTER TABLE lexemes ADD COLUMN base_label TEXT;
CREATE INDEX lexemes_base ON lexemes (base_id);
