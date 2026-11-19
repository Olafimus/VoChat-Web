-- Sprache der kuratierten Bedeutungen einer öffentlichen Sammlung (NULL = unbekannt; Systemsammlungen gelten als Deutsch).
ALTER TABLE public_collections ADD COLUMN gloss_lang TEXT;
