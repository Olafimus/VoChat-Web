-- Nachrichten von Leuten, die nicht befreundet sind (im Profil abschaltbar). Wer sein Profil privat hat, startet mit „aus“.
ALTER TABLE users ADD COLUMN allow_messages INTEGER NOT NULL DEFAULT 1;
UPDATE users SET allow_messages = 0 WHERE profile_public = 0;
