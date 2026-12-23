-- Gebräuchliches Wort laut Quelle (JMdict „common“): ordnet die Suche, wo es keinen Häufigkeitsrang gibt.
ALTER TABLE lexemes ADD COLUMN common INTEGER NOT NULL DEFAULT 0;
