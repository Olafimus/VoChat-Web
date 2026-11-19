# VoChat auf dem Raspberry Pi

Voraussetzungen: Raspberry Pi 4/5 (mind. 2 GB RAM, für die großen Wörterbuch-Importe besser 4 GB) mit
**Raspberry Pi OS 64-bit**, Docker + Compose-Plugin (`curl -fsSL https://get.docker.com | sh`, danach
`sudo usermod -aG docker $USER` und neu einloggen). Läuft problemlos neben Gamenight (eigene Ports und Volumes).

## Images bauen und hochladen (auf dem PC)

Docker Desktop starten, einmalig `docker login -u olafimus`, dann im Repo-Root:

```powershell
scripts/docker-build.ps1 -Push              # Tag "latest"
scripts/docker-build.ps1 -Tag 0.1.0 -Push   # fester Tag, zusätzlich als latest
```

Baut `olafimus/olivers-master-repo:vochat-backend-<tag>` und `:vochat-web-<tag>` für amd64 und arm64.
(Linux/macOS/Git Bash: `scripts/docker-build.sh --push`.)

## Installation auf dem Pi

```bash
mkdir -p ~/vochat && cd ~/vochat
# docker-compose.yml, Caddyfile und .env.example aus deploy/raspi/ hierher kopieren, z.B. vom PC aus:
#   scp deploy/raspi/docker-compose.yml deploy/raspi/Caddyfile deploy/raspi/.env.example pi@<ip>:~/vochat/
cp .env.example .env
nano .env                      # POSTGRES_PASSWORD, ADMIN_EMAIL/ADMIN_PASSWORD, PI_HOST + PUBLIC_ORIGIN setzen
docker login -u olafimus       # Repo ist privat (Token als Passwort, siehe Gamenight-README)
docker compose --profile https pull
docker compose --profile https up -d
```

- HTTPS: `https://<ip-des-pi>:8443` – fürs Handy diese Adresse nehmen
- HTTP: `http://<ip-des-pi>:8090` – reicht zum Anschauen, aber ohne Mikrofon, App-Installation und Offline-Modus

Migrationen und der erste Admin laufen beim Start automatisch.

## Handy: dem Zertifikat vertrauen

Caddy stellt das Zertifikat mit einer eigenen lokalen CA aus. Ohne Vertrauen zeigt der Browser eine Warnung;
nach „Trotzdem fortfahren“ läuft die App, aber der Service Worker (Installation/Offline) wird blockiert.
Für den vollen Test die CA einmal aufs Handy bringen:

```bash
docker compose cp caddy:/data/caddy/pki/authorities/local/root.crt ./vochat-ca.crt
```

Datei aufs Handy schicken, dann
- **Android:** Einstellungen → Sicherheit → Weitere Einstellungen → Verschlüsselung & Anmeldedaten →
  Zertifikat installieren → **CA-Zertifikat** (Pfad je nach Hersteller leicht anders)
- **iPhone:** Profil installieren, dann Einstellungen → Allgemein → Info → Zertifikatsvertrauenseinstellungen → einschalten

Das Zertifikat bleibt im Volume `caddy-data` erhalten, das muss also nur einmal gemacht werden.

## Wörterbuch befüllen

Eine frische Installation hat ein leeres Wörterbuch. Am einfachsten mit einer **Initial-Datenbank** (Inhalts-Snapshot):
Auf einer fertig befüllten Installation unter **Verwaltung → Daten → „Snapshot herunterladen“** exportieren
(Wörterbuch, Experten-Bewertungen, Lieder und Themen – ohne Konten), dann auf dem Pi:

```bash
docker compose cp vochat-content-2026-11-13.jsonl.gz backend:/app/backend/data/cache/vochat-content.jsonl.gz
# in .env: CONTENT_SNAPSHOT=/app/backend/data/cache/vochat-content.jsonl.gz
docker compose --profile https up -d
```

Bei leerem Wörterbuch spielt der Server den Snapshot beim Start im Hintergrund ein (Fortschritt unter Verwaltung → Daten);
alternativ dort „Initial-Datenbank einspielen“ starten. Liegt die Datei vor dem Image-Build unter
`backend/data/snapshot/vochat-content.jsonl.gz`, ist sie im Image enthalten und braucht keine Einstellung.

Ohne Snapshot gibt es zwei weitere Wege:

**A) Lokale Entwicklungs-DB mitnehmen (am schnellsten).** Auf dem PC (Dev-DB läuft per `npm run db:up`):

```powershell
docker compose -f docker-compose.dev.yml exec db pg_dump -U vochat -Fc -f /tmp/vochat.dump vochat
docker compose -f docker-compose.dev.yml cp db:/tmp/vochat.dump .
scp vochat.dump pi@<ip>:~/vochat/
```

Auf dem Pi:

```bash
docker compose stop backend
docker compose cp vochat.dump db:/tmp/vochat.dump
docker compose exec db pg_restore -U vochat -d vochat --clean --if-exists --no-owner /tmp/vochat.dump
docker compose start backend
```

Damit kommen auch die lokalen Konten mit (Login wie am PC).

**B) Auf dem Pi importieren:** Als Admin unter **Verwaltung → Daten** „Wörterbuch und Inhalte aufbauen“ starten
(lädt ~1 GB, dauert auf dem Pi eine Weile). JMdict (Japanisch) wird dabei automatisch von GitHub geladen.

## Update

```bash
# nach scripts/docker-build.ps1 -Push auf dem PC
docker compose --profile https pull && docker compose --profile https up -d
docker image prune -f
```

## Backup / Restore

```bash
docker compose exec -T db pg_dump -U vochat vochat | gzip > backup-$(date +%F).sql.gz
gunzip -c backup-2026-11-13.sql.gz | docker compose exec -T db psql -U vochat vochat
```

## Hinweise

- Logs: `docker compose logs -f backend`
- Admin-Passwort vergessen: `ADMIN_PASSWORD_RESET=1` in `.env`, `docker compose up -d`, danach wieder entfernen.
- Statt eigener CA geht auch Tailscale (`tailscale serve --bg --https=443 http://localhost:8090`) – liefert ein
  echtes Zertifikat, dann muss auf dem Handy nichts installiert werden (Handy braucht die Tailscale-App).
