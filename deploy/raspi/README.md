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

Baut `olafimus/olivers-master-repo:vochat-backend-<tag>`, `:vochat-web-<tag>` und `:vochat-caddy-<tag>` für amd64 und arm64.
(Linux/macOS/Git Bash: `scripts/docker-build.sh --push`.)

## Installation auf dem Pi

Vorher einmalig Domain und Tailscale einrichten (nächster Abschnitt).

```bash
mkdir -p ~/vochat && cd ~/vochat
# docker-compose.yml, Caddyfile, backup.sh und .env.example aus deploy/raspi/ hierher kopieren, z.B. vom PC aus:
#   scp deploy/raspi/docker-compose.yml deploy/raspi/Caddyfile deploy/raspi/backup.sh deploy/raspi/.env.example pi@<ip>:~/vochat/
cp .env.example .env
nano .env                      # POSTGRES_PASSWORD, ADMIN_EMAIL/ADMIN_PASSWORD, DOMAIN, TAILSCALE_IP, CF_API_TOKEN, PUBLIC_ORIGIN
docker login -u olafimus       # Repo ist privat (Token als Passwort, siehe Gamenight-README)
docker compose --profile https pull
docker compose --profile https up -d
```

- HTTPS: `https://vochat.<domain>` – von jedem Gerät im Tailnet, fürs Handy diese Adresse nehmen
- HTTP im LAN: `http://<ip-des-pi>:<WEB_PORT>` – reicht zum Anschauen, aber ohne Mikrofon, App-Installation und Offline-Modus

Migrationen und der erste Admin laufen beim Start automatisch.

## Domain und Tailscale einrichten (einmalig)

Ergebnis: `https://vochat.<domain>`, `https://games.<domain>` usw. mit echtem Zertifikat. Die Namen stehen im
öffentlichen DNS, zeigen aber auf die Tailscale-IP und sind nur für Geräte im Tailnet erreichbar.

1. **Domain** registrieren und das DNS bei Cloudflare verwalten (der kostenlose Tarif reicht).
2. **Tailscale** auf dem Pi und auf jedem Gerät einrichten, das zugreifen soll. IP des Pi: `tailscale ip -4`.
3. **DNS-Eintrag** bei Cloudflare: Typ `A`, Name `*`, Wert = Tailscale-IP des Pi, Proxy **aus** („DNS only“, graue Wolke).
4. **API-Token** bei Cloudflare anlegen: Berechtigung Zone → DNS → Edit, nur für diese Domain.
5. **`.env`**: `DOMAIN`, `TAILSCALE_IP`, `CF_API_TOKEN` und `PUBLIC_ORIGIN=https://vochat.<domain>` setzen.
6. Damit Caddy nach einem Neustart auch startet, wenn Tailscale noch nicht verbunden ist:

   ```bash
   echo 'net.ipv4.ip_nonlocal_bind=1' | sudo tee /etc/sysctl.d/99-vochat.conf
   sudo sysctl --system
   ```

7. **Port 443 muss frei sein.** „port is already allocated“ heißt, dass ihn ein anderer Container belegt:
   `docker ps --format '{{.Names}} {{.Ports}}' | grep ':443->'`. Bei Pi-hole (ab Version 6) in dessen Compose-Datei die Zeile
   mit `443:443` entfernen und Pi-hole neu starten; seine Oberfläche bleibt über Port 80 erreichbar, DNS (Port 53) ist nicht betroffen.
   Port 80 braucht Caddy nicht, Adressen deshalb immer mit `https://` eingeben.
8. Läuft auf dem Pi schon `tailscale serve` auf Port 443, vorher abschalten (`tailscale serve status`,
   alles entfernen: `tailscale serve reset`). Sonst landen die Aufrufe dort statt bei Caddy.

Das erste Zertifikat dauert bis zu ein paar Minuten: `docker compose --profile https logs -f caddy`.

Auf dem Handy muss die Tailscale-App verbunden sein, ein Zertifikat muss nicht installiert werden. Nach dem Wechsel von
der alten Adresse dort neu anmelden und die App neu installieren; das alte CA-Zertifikat kann vom Handy gelöscht werden.

Name wird nicht gefunden? Mit `nslookup vochat.<domain>` prüfen. Kommt nur im Heimnetz keine Antwort, blockiert
vermutlich der DNS-Rebind-Schutz des Routers: die Domain dort als Ausnahme eintragen.

## Alternative ohne eigene Domain: Tailscale Services

Jede App bekommt einen eigenen Namen im Tailnet, z. B. `https://vochat.<tailnet>.ts.net` und `https://games.<tailnet>.ts.net`,
mit automatischem Zertifikat. Domain, Cloudflare und das Profil `https` (Caddy) entfallen. Nötig ist Tailscale ab 1.86 auf dem Pi.

1. In der Tailscale-Verwaltung MagicDNS und HTTPS-Zertifikate einschalten.
2. Unter „Access controls“ einen Tag anlegen, z. B. `"tagOwners": { "tag:pi": ["autogroup:admin"] }`. Ein Pi, der Services
   anbietet, muss einen Tag tragen: `sudo tailscale up --advertise-tags=tag:pi` (nennt der Befehl weitere nötige Optionen, diese
   übernehmen). Der Pi gehört danach dem Tag statt deinem Konto. Gelten eigene Zugriffsregeln, müssen sie den Tag und die
   Services erlauben, auch für SSH.
3. Unter „Services“ je App einen Service anlegen (`vochat`, `games` …), Port `tcp:443`.
4. Auf dem Pi je App einmal ausführen (Port = Port der App, bleibt nach Neustarts bestehen):

   ```bash
   sudo tailscale serve --service=svc:vochat --https=443 127.0.0.1:4090
   sudo tailscale serve --service=svc:games --https=443 127.0.0.1:8080
   ```

5. Den Pi in der Verwaltung beim jeweiligen Service bestätigen.
6. In `.env`: `PUBLIC_ORIGIN=https://vochat.<tailnet>.ts.net`, dann ohne Profil starten: `docker compose up -d`.
   Läuft Caddy noch: `docker compose --profile https stop caddy`. In den Befehlen unten `--profile https` weglassen.

## Weitere App hinzufügen

Im `Caddyfile` einen Block ergänzen (Port = Port der App auf dem Pi), DNS und Zertifikat gelten schon für alle Namen:

```
rezepte.{$DOMAIN} {
	reverse_proxy host.docker.internal:3000
}
```

```bash
docker compose --profile https up -d --force-recreate caddy
```

Die App muss auf dem Pi auf `0.0.0.0:<port>` lauschen, nicht nur auf `127.0.0.1`. Hat sie eine Einstellung für ihre
öffentliche Adresse (wie hier `PUBLIC_ORIGIN`), dort den neuen Namen eintragen.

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

Bringt das neue Image eine neuere Initial-Datenbank mit, aktualisiert der Server das Wörterbuch beim Start im Hintergrund
(Fortschritt unter Verwaltung → Daten): Neue Wörter und Themen kommen dazu, Korrekturen werden übernommen. Konten, Karten,
Lernstände, eigene Aufnahmen und von Experten bearbeitete Einträge bleiben, und kein Wort wird gelöscht. Das klappt nur, wenn
das Wörterbuch hier aus einer Initial-Datenbank entstanden ist (nicht bei Weg A und B oben). `AUTO_SNAPSHOT=off` schaltet es ab.
Vor jedem Update ein Backup machen: `docker compose exec backup sh /backup.sh now`.

## Neu aufsetzen (Datenbank zurücksetzen)

Löscht alles: Konten, Lernstände, Sammlungen, Chats, Bilder, Aufnahmen und das Wörterbuch. Danach werden das Admin-Konto und das
Wörterbuch aus der mitgelieferten Initial-Datenbank neu angelegt. Zusammen mit einem Update:

```bash
cd ~/vochat
docker compose exec backup sh /backup.sh now                   # Backup von Datenbank und Medien
docker compose --profile https pull
docker compose stop backend
docker compose run --rm backend npm run db:reset              # zeigt nur, was gelöscht würde
docker compose run --rm backend npm run db:reset -- --yes     # löscht und baut neu auf
docker compose --profile https up -d
```

- `ADMIN_EMAIL` und `ADMIN_PASSWORD` (mindestens 8 Zeichen) müssen in `.env` stehen. Sonst bricht der Befehl ab, ohne etwas zu löschen.
- Ist `CONTENT_SNAPSHOT` gesetzt, wird diese Datei eingespielt statt der im Image. Für den neuen Stand die Zeile entfernen.
- Das Zurücksetzen lässt vorhandene Backups stehen.
- `Snapshot`-Zeilen laufen ein paar Minuten durch (hunderttausende Einträge). Wird der Befehl dabei abgebrochen, ist nichts kaputt:
  Der Server füllt das leere Wörterbuch beim nächsten Start selbst.
- Ohne Kommandozeile: **Verwaltung → Daten → „Datenbank zurücksetzen“**, bestätigt mit dem eigenen Passwort. Dein Admin-Konto bleibt dabei.
- Alle müssen sich danach neu anmelden. Beim Anmelden mit dem neuen Konto wird der alte Lernstand auf dem Gerät verworfen.

## Backup / Restore

Der Dienst `backup` sichert jede Nacht ab 3 Uhr Datenbank und Medien nach `~/vochat/backups` und prüft jede Datei. War der Pi aus,
holt er das nach. Behalten werden 7 Tage, 4 Wochen und 6 Monate (einstellbar in `.env`), zusammen rund 0,5 GB.

```bash
docker compose ps backup                              # "healthy": in den letzten 26 Stunden hat ein Backup geklappt
docker compose logs backup
docker compose exec backup sh /backup.sh now          # sofort sichern
docker compose exec backup sh /backup.sh list
```

Datenbank zurückspielen (der aktuelle Stand wird vorher automatisch unter `manual/` gesichert; bei einem Fehler bleibt er erhalten):

```bash
docker compose stop backend
docker compose exec backup sh /backup.sh restore daily/2026-12-30.dump
docker compose start backend
```

Bilder und Aufnahmen zurückspielen, falls sie fehlen:

```bash
docker compose cp backups/media/. backend:/app/backend/data/media/
docker compose exec -u root backend chown -R node:node /app/backend/data/media
```

**Backups auf derselben SD-Karte helfen nicht, wenn die Karte ausfällt.** Deshalb eins von beiden:

- USB-Stick: in `/etc/fstab` dauerhaft einhängen (mit `nofail`), einen Ordner darauf anlegen und `BACKUP_DIR=/mnt/usb/vochat` setzen. Ist der
  Stick beim Start nicht eingehängt, landen die Backups auf der SD-Karte.
- Ab und zu auf den PC kopieren: `scp -r pi@<ip>:~/vochat/backups .`

Die `.env` ist nicht im Backup: eine Kopie im Passwortmanager aufheben. Die Backups enthalten alle Konten und Chats unverschlüsselt.

## Hinweise

- Logs: `docker compose logs -f backend`
- Admin-Passwort vergessen: `ADMIN_PASSWORD_RESET=1` in `.env`, `docker compose up -d`, danach wieder entfernen.
- Ohne eigene Domain geht auch `tailscale serve --bg --https=443 http://localhost:<WEB_PORT>` (Adresse `https://<pi>.<tailnet>.ts.net`),
  dann ohne das Profil `https` starten.
