#!/bin/sh
# Backups von VoChat: Datenbank (Konten, Karten, Lernstände, Chats, Wörterbuch) und Medien (Bilder, Aufnahmen).
# Läuft als Dienst "backup" in docker-compose.yml und braucht nur das Postgres-Image. Aufrufe auf dem Pi:
#
#   docker compose exec backup sh /backup.sh now               # sofort sichern, z. B. vor einem Update
#   docker compose exec backup sh /backup.sh list              # vorhandene Backups
#   docker compose exec backup sh /backup.sh restore <datei>   # Datenbank zurückspielen (vorher: docker compose stop backend)
#
# /backups/daily    ein Backup je Tag, die letzten BACKUP_KEEP_DAILY
# /backups/weekly   das erste jeder Woche, /backups/monthly das erste jedes Monats
# /backups/manual   von Hand und automatisch vor dem Zurückspielen
# /backups/media    Kopie der Medien; hier wird nur ergänzt, nie gelöscht
set -u
umask 077
ROOT=${BACKUP_ROOT:-/backups}
MEDIA=${MEDIA_ROOT:-/media}
HOUR=${BACKUP_HOUR:-3}
OWNER=${BACKUP_UID:-1000}

log() { echo "$(date '+%F %T') $*"; }
own() { chown -R "$OWNER:$OWNER" "$@" 2>/dev/null || true; } # auf USB-Sticks mit FAT/exFAT nicht möglich

# dump <zieldatei>: erst vollständig schreiben und prüfen, dann umbenennen. Ein Abbruch hinterlässt nie ein halbes Backup.
dump() {
  mkdir -p "$(dirname "$1")" || return 1
  if ! pg_dump -Fc --no-owner -f "$1.part" || ! pg_restore -l "$1.part" | grep -q 'TABLE DATA public users' || ! pg_restore -f /dev/null "$1.part"; then
    rm -f "$1.part"
    return 1
  fi
  sync "$1.part" && mv "$1.part" "$1" || return 1
  own "$1"
}

# keep <ordner> <anzahl>: nur die neuesten behalten (die Namen beginnen mit dem Datum)
keep() {
  ls -1 "$ROOT/$1" 2>/dev/null | grep '\.dump$' | sort -r | tail -n "+$(($2 + 1))" | while read -r f; do rm -f "$ROOT/$1/$f"; done
}

# Eine Kopie je Woche/Monat; auf demselben Dateisystem ohne zusätzlichen Platz
copy_once() {
  [ -e "$2" ] && return 0
  mkdir -p "$(dirname "$2")" || return 1
  ln "$1" "$2" 2>/dev/null || { cp "$1" "$2.part" && mv "$2.part" "$2"; }
}

copy_media() {
  [ -d "$MEDIA" ] || return 0
  mkdir -p "$ROOT/media" || return 1
  # tts-cache wird bei Bedarf neu erzeugt
  (cd "$MEDIA" && find . -path ./tts-cache -prune -o -type f -print) | while read -r f; do
    [ -e "$ROOT/media/$f" ] && continue
    mkdir -p "$ROOT/media/$(dirname "$f")" && cp "$MEDIA/$f" "$ROOT/media/$f.part" && mv "$ROOT/media/$f.part" "$ROOT/media/$f" || exit 1
  done
}

daily() {
  local file="$ROOT/daily/$(date +%F).dump"
  dump "$file" || { log "FEHLER: Datenbank nicht gesichert"; return 1; }
  copy_once "$file" "$ROOT/weekly/$(date +%G-W%V).dump" && copy_once "$file" "$ROOT/monthly/$(date +%Y-%m).dump" || log "FEHLER: Wochen- oder Monatskopie nicht angelegt"
  keep daily "${BACKUP_KEEP_DAILY:-7}"
  keep weekly "${BACKUP_KEEP_WEEKLY:-4}"
  keep monthly "${BACKUP_KEEP_MONTHLY:-6}"
  copy_media || { log "FEHLER: Medien nicht vollständig gesichert"; own "$ROOT"; return 1; }
  own "$ROOT"
  touch "$ROOT/.last-success"
  log "Backup $(basename "$file") fertig ($(du -h "$file" | cut -f1)), alle Backups zusammen $(du -sh "$ROOT" | cut -f1)"
}

manual() {
  local file="$ROOT/manual/$(date +%F_%H%M%S)$1.dump"
  dump "$file" || { log "FEHLER: Datenbank nicht gesichert"; return 1; }
  keep manual 10
  copy_media || { log "FEHLER: Medien nicht vollständig gesichert"; return 1; }
  own "$ROOT"
  log "Backup manual/$(basename "$file") fertig ($(du -h "$file" | cut -f1))"
}

has_data() { [ "$(psql -Atc "SELECT to_regclass('public.users') IS NOT NULL" 2>/dev/null)" = t ]; }

restore() {
  local file="$ROOT/${1#backups/}" sql code
  [ -n "$1" ] && [ -f "$file" ] || { echo "Datei nicht gefunden: ${1:-?} (siehe: list)"; return 1; }
  if [ "$(psql -Atc "SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid() AND backend_type = 'client backend'")" != 0 ]; then
    echo "Die App ist noch mit der Datenbank verbunden. Zuerst: docker compose stop backend"
    return 1
  fi
  # Erst die ganze Datei lesen, dann sichern, dann alles in einer Transaktion: Schlägt etwas fehl, bleibt der bisherige Stand.
  sql=$(mktemp) || return 1
  if ! { echo 'DROP SCHEMA public CASCADE; CREATE SCHEMA public AUTHORIZATION pg_database_owner;' && pg_restore --no-owner -f - "$file"; } > "$sql"; then
    rm -f "$sql"
    echo "Datei beschädigt: $1. Es wurde nichts geändert."
    return 1
  fi
  if has_data && ! manual -vor-restore; then rm -f "$sql"; return 1; fi
  PGOPTIONS='-c client_min_messages=warning' psql -q -1 -v ON_ERROR_STOP=1 -f "$sql" >/dev/null
  code=$?
  rm -f "$sql"
  [ $code = 0 ] || { echo "Zurückspielen fehlgeschlagen, der bisherige Stand ist unverändert."; return 1; }
  psql -qc ANALYZE
  log "Zurückgespielt: $1. Jetzt: docker compose start backend"
}

case "${1:-run}" in
  run)
    trap 'exit 0' TERM INT
    log "Backups täglich ab $HOUR Uhr nach $ROOT"
    while :; do
      # Heute noch keins und es ist so weit, oder das letzte ist über einen Tag alt (der Pi war nachts aus)
      if [ ! -e "$ROOT/daily/$(date +%F).dump" ] || [ -z "$(find "$ROOT/.last-success" -mmin -1500 2>/dev/null)" ]; then
        if [ "$(date +%-H)" -ge "$HOUR" ] || [ -z "$(find "$ROOT/.last-success" -mmin -1500 2>/dev/null)" ]; then
          if has_data; then daily; else log "Datenbank noch leer, warte"; fi
        fi
      fi
      sleep 600 & wait $!
    done
    ;;
  now) manual "" ;;
  list) cd "$ROOT" && find daily weekly monthly manual -name '*.dump' 2>/dev/null | sort | xargs -r ls -lh | awk '{print $5 "\t" $NF}' ;;
  restore) restore "${2:-}" ;;
  # Healthcheck: "docker compose ps" zeigt "unhealthy", wenn seit über 26 Stunden kein Backup gelang
  check) [ -n "$(find "$ROOT/.last-success" -mmin -1560 2>/dev/null)" ] ;;
  *) echo "Aufruf: backup.sh [run|now|list|restore <datei>|check]"; exit 2 ;;
esac
