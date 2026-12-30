-- Lesehilfen eines Beispielsatzes (Japanisch, maschinell erzeugt mit scripts/build-romaji.mjs): Umschrift in Romaji und der
-- Satz mit Furigana (`食[た]べる`).
ALTER TABLE examples ADD COLUMN romanization TEXT;
ALTER TABLE examples ADD COLUMN furigana TEXT;
