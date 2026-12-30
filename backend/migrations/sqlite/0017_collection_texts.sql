-- Gruppe und mehrsprachige Titel/Beschreibungen (JSON) der VoChat-Sammlungen.
ALTER TABLE public_collections ADD COLUMN group_key TEXT;
ALTER TABLE public_collections ADD COLUMN texts TEXT;
