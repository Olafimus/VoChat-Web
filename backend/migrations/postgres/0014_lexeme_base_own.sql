-- Form mit eigener Bedeutung (Homograph, z. B. کن „Kurde“-artig): verweist auf das Grundwort, bleibt aber in Liste und Suche sichtbar.
ALTER TABLE lexemes ADD COLUMN base_own INTEGER NOT NULL DEFAULT 0;
