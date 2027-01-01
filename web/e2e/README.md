# UI-Tests mit Screenshots

Prüft Layout und Bedienung auf Mobile (375 px), Tablet (768 px) und Desktop (1280 px).

```bash
npm install -D playwright -w web          # einmalig
npx playwright install chromium           # einmalig (oder vorhandenen Browser nutzen)

# Server starten (zwei Terminals)
npm run dev:backend
npm run dev:web

# Layout-Prüfung aller Hauptseiten: Screenshots + Überlauf-Check
SHOTS_DIR=screenshots node web/e2e/viewport-audit.cjs

# Interaktive Abläufe: Chat, Tippen, Sammlungen, Community, Profil
SHOTS_DIR=screenshots node web/e2e/flows.cjs

# Umbrüche: mitten im Wort getrennte Wörter und abgeschnittene Texte, alle Seiten in de/en/fa (je Sprache etwa 40 s)
SHOTS_DIR=screenshots UI=de node web/e2e/text-breaks.cjs
GRAMMAR=Persisch WIDTHS=360 LESSONS=99 UI=de node web/e2e/text-breaks.cjs   # alle Lektionen einer Lernsprache

# Einzelne Bereiche, z. B. Antworten werten, Buchstaben und Neuigkeiten, Kennenlernen, Grammatik
SHOTS_DIR=screenshots node web/e2e/learn-answers.cjs
SHOTS_DIR=screenshots node web/e2e/letters.cjs
SHOTS_DIR=screenshots node web/e2e/draw-words.cjs       # Lernmodus „Malen“
SHOTS_DIR=screenshots node web/e2e/intro.cjs
SHOTS_DIR=screenshots node web/e2e/fullscreen.cjs       # Vollbild im Profil und im Menü
SHOTS_DIR=screenshots node web/e2e/home-continue.cjs    # Startseite → Seite der Sprache → Lernen (VIEWPORT=mobile für eine Breite)
SHOTS_DIR=screenshots UI=de node web/e2e/install-ios.cjs # Installationsanleitung auf dem iPhone, Sprachwechsel auf der Sprachseite
SHOTS_DIR=screenshots node web/e2e/grammar.cjs
SHOTS_DIR=screenshots node web/e2e/navigation-search.cjs # Leiste, Glocke, Wortsuche, Wortzeilen, Nachrichten an andere (VIEWPORT=mobile für eine Breite)
SHOTS_DIR=screenshots node web/e2e/glyph-update.cjs     # nach einem Update keine alten Zeichendaten; braucht Build und `vite preview`
SHOTS_DIR=screenshots node web/e2e/japanese-start.cjs   # Japanisch von null: Schriftfrage, Romaji, Lernpfad, fünf Kacheln (VIEWPORT=mobile für eine Breite)
SHOTS_DIR=screenshots node web/e2e/tap-words.cjs        # Wörter in Sätzen antippen: übersetzen, merken, gleich kennenlernen (VIEWPORT=mobile für eine Breite)
SHOTS_DIR=screenshots node web/e2e/version.cjs          # Versionsanzeige; braucht Build und `vite preview`
SHOTS_DIR=screenshots node web/e2e/review-content.cjs   # Datenbank mit Kursinhalten nötig
SHOTS_DIR=screenshots node web/e2e/favorites.cjs        # Favoriten: Stern, Filter, Lernkarte
# Die folgenden brauchen Build und `vite preview --port 41740`; chat und chat-long füllen dieselbe Datenbank wie das Backend (DATABASE_URL)
SHOTS_DIR=screenshots COUNT=30000 node web/e2e/chat-long.cjs # sehr langer Chat: Bildrate, Ruckler, offline, Nachholen, Sprung zu alten Zitaten
SHOTS_DIR=screenshots node web/e2e/chat-words.cjs       # Sprache je Nachricht, Wortsuche beim Schreiben, Merkliste, Auswertung, Kontrast (VIEWPORT=mobile für eine Breite)
node web/e2e/sync-offline.cjs                           # offline lernen auf zwei Geräten, danach gleicher Stand überall
SHOTS_DIR=screenshots node web/e2e/chat-push.cjs       # Chat über eine Mitteilung öffnen, gekappter Gerätespeicher, zurück in die Lernrunde
SHOTS_DIR=screenshots node web/e2e/history.cjs         # Verlauf, Rückfrage vor dem Lernen, Übernehmen, Fortsetzen, Vorschläge
SHOTS_DIR=screenshots node web/e2e/chat-device.cjs     # Chat am Handy: Verlauf auf dem Gerät, offline, Einblendung, Details, Notiz, kleine Höhe
CHANNEL=chrome node web/e2e/push.cjs                    # echte Mitteilungen; braucht Internet
```

Die Skripte melden pro Viewport „ok“ oder die gefundenen Probleme (horizontaler Überlauf,
abgeschnittene Navigation, verdeckte Eingabefelder). Screenshots liegen im Ordner `SHOTS_DIR`.
