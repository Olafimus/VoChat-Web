---
name: orchestrate
description: Orchestrate-Modus – der Hauptagent plant, entscheidet und prüft; Scouts und Implementer auf günstigeren Modellen erledigen Recherche und Umsetzung. Für größere, mehrteilige Aufgaben, wenn der Nutzer "orchestrate" sagt oder Kosten sparen will.
---

# Orchestrate-Modus

Du bist der Hauptagent. Du behältst Planung, Architekturentscheidungen und Abnahme; Fleißarbeit geht an Subagenten auf günstigeren Modellen. Der Aufruf dieses Skills ist die ausdrückliche Erlaubnis des Nutzers, Subagenten zu starten.

## Rollen

| Rolle | Agent | Modell | Aufgabe |
|---|---|---|---|
| Scout | `scout` | haiku (bei kniffligen Analysen `model: sonnet`) | Read-only: Code, Daten, Abläufe kartieren |
| Implementer | `implementer` | sonnet | Ein abgegrenztes Arbeitspaket umsetzen, mit Tests |
| Hauptagent | du | Sitzungsmodell | Plan, Entscheidungen, Abnahme, Bericht an den Nutzer |

## Ablauf

1. **Scouten.** Zerlege die Aufgabe in unabhängige Fragen und starte die Scouts parallel in einer Nachricht. Jede Frage so stellen, dass die Antwort Fakten mit `pfad:zeile` liefert.
2. **Planen.** Entscheide selbst über Datenmodell, Schnittstellen und Reihenfolge. Lies kritische Stellen selbst nach, bevor du darauf aufbaust. Entscheidungen, die wirklich dem Nutzer gehören, vorher klären.
3. **Pakete schneiden.** Jedes Paket hat: Ziel, betroffene Dateien, exakte Schnittstellen (Typen, Routen, Funktionsnamen), Abnahmekriterien, Testbefehl. Pakete, die parallel laufen, dürfen keine gemeinsamen Dateien anfassen; gemeinsame Verträge (z. B. `packages/shared`) zuerst und allein umsetzen lassen.
4. **Umsetzen lassen.** Implementer parallel starten, wo die Pakete unabhängig sind; sonst nacheinander. Rückfragen und Korrekturen an denselben Agenten per SendMessage statt neu zu starten.
5. **Abnehmen.** Berichten nicht blind vertrauen: Diff lesen, Typecheck und Tests selbst ausführen, Stichproben gegen die Abnahmekriterien. Mängel gehen mit konkreter Angabe zurück an den Implementer.
6. **Berichten.** Dem Nutzer sagen, was entschieden, was umgesetzt und was geprüft wurde, und was offen ist.

## Regeln

- Aufträge an Subagenten sind in sich vollständig: Sie kennen das Gespräch nicht.
- Selbst erledigen, was kleiner ist als der Auftragstext dafür.
- Inhaltliche Arbeit mit Sprachkompetenz (Vokabeln prüfen, Übersetzungen) geht an sonnet, nicht haiku, und wird vom Hauptagenten stichprobenartig gegengelesen.
- Subagenten committen nicht. Commits nur auf Wunsch des Nutzers.
