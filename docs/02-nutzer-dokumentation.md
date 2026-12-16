---
title: "Nutzer Dokumentation"
description: "Anleitung für Trainer, Athleten und Analysten: Upload, Film Room, Zeichnen, Freigaben und Kalender-Verknüpfung."
section: nutzer
order: 10
pluginId: "video"
category: "tactics"
audience:
  - user
---

# Nutzer Dokumentation

Diese Anleitung erklärt die tägliche Arbeit mit dem Videoanalyse-Plugin aus Sicht von Trainerinnen, Trainern, Athleten und Gästen.

## 1. Erste Schritte & Upload

1. Öffne im Navigationsbereich **Taktik** den Eintrag **Videoanalyse** (im persönlichen Bereich oder in einem Space).
2. Klicke auf **Video hochladen** und wähle entweder Einzelclips oder ein durchgehendes Tape (für den anschließenden Zuschnitt in **Sync & Fast-Cut**).
3. Falls dein Space über mehrere Speicher-Pools verfügt (z. B. *Schneller Arbeitsspeicher* und *Langzeitarchiv*), wähle im Upload-Dialog den gewünschten **Speicher-Pool**.
4. Optional kannst du das Video direkt über eine Termin-URI (`sideline://calendar/event/...`) mit einem Kalender-Eintrag verknüpfen.

> **Hinweis zum Demo-Modus:** Ist noch kein Objektspeicher eingerichtet, steht automatisch ein schreibgeschütztes Beispielvideo bereit, mit dem du Player, Zeichnen und Breakdown-Tabelle testen kannst.

## 2. Film Room: Zeichnen, Linienstärke & Notizen

Im Film Room stehen unterhalb des Videobilds alle Zeichenwerkzeuge bereit:

- **Werkzeuge:** Freihand, Linie, Pfeil, Kreis, Rechteck/Zone, Text sowie Rückgängig/Wiederholen.
- **Individuelle Linienstärke:** Klicke in der Werkzeugleiste auf das **Linienstärke-Symbol**, um das kompakte Einstellungs-Popover zu öffnen. Dort findest du:
  - eine Live-Vorschau der Strichdicke,
  - einen stufenlosen Schieberegler (`1` bis `16 px`),
  - vier Schnell-Presets (`Fein`, `Standard`, `Kräftig`, `Marker`),
  - eine Schaltfläche **Zurücksetzen** für den Standardwert.
- **Freie Zeichenfarbe:** Wähle eine beliebige Farbe aus der Palette — unabhängig davon, für wen die Zeichnung sichtbar ist.
- **Sichtbarkeit pro Zeichnung & Notiz:** Lege direkt neben der Farbauswahl bzw. im Notiz-Editor fest, wer den Eintrag sieht:
  - **Privat (nur ich):** Ausschließlich für den jeweiligen Ersteller sichtbar — auch Administratoren können fremde private Notizen nicht einsehen.
  - **Nur Staff & Admins:** Nur für Trainerstab und Space-Administratoren.
  - **Alle Space-Mitglieder:** Für alle aktiven Mitglieder des Space.
  - **Space-Tags (`TAG:*`):** Gezielt für Mitglieder mit bestimmten Space-Tags (z. B. *Angriff*, *Torhüter*, *Sprint*).

## 3. Videos teilen & Freigaben verwalten

Über das **Teilen**-Symbol auf einer Video-Karte oder in der Space-Mediathek öffnest du das zweistufige Freigabe-Fenster:

1. **Basis-Sichtbarkeit im Space:** Bestimme, ob das Reel nur für Admins, für alle Space-Mitglieder oder nur für ausgewählte Space-Tags sichtbar ist.
2. **Direkte Freigaben (Personen, andere Spaces, Rollen):**
   - Wähle eines der drei Presets (**Nur ansehen**, **Mitkommentieren**, **Vollzugriff**) oder klappe die einzelnen Berechtigungen auf (`video:view`, `video:annotate_private`, `video:annotate_shared`, `video:manage`, `video:share`).
   - Lege bei Bedarf ein **Ablaufdatum** fest.
3. **Öffentlicher Share-Link:** Erstelle zeitlich befristete Gast-Links für externe Trainer oder Scouts (optional mit gefilterten Breakdown-Spalten und ZIP-Download).

## 4. Speicher-Pool wechseln & in anderen Space kopieren

Über das **Speicher**-Symbol einer Video-Karte erreichst du zwei Speicher-Aktionen:

- **Ebene 1 – Pool-Wechsel (Tiering im selben Space):** Verschiebe ein fertiges Spielvideo z. B. vom schnellen Hot-Pool ins günstigere Archiv-Tier. Links, Notizen und Breakdowns bleiben unverändert.
- **Ebene 2 – In anderen Space kopieren:** Erstelle eine eigenständige Kopie im persönlichen Bereich oder in einem anderen Ziel-Space (inkl. optionaler Übernahme der Breakdown-Daten). Diese Aktion funktioniert **auch aus archivierten oder gesperrten Spaces**, sodass du deine Aufnahmen jederzeit sichern kannst.

## 5. Videos direkt im Kalender-Termin

Öffnest du einen Termin im SidelineOS-Kalender, erscheint der Reiter **Videos**:

- Alle mit diesem Termin verknüpften Reels werden direkt mit Datum, Winkelanzahl und Spielzügen aufgelistet.
- Bestehende Reels lassen sich mit einem Klick verknüpfen oder lösen; alternativ kannst du direkt ein neues Video für diesen Termin hochladen.

## 6. Tastenkürzel (Hotkeys)

Alle Hotkeys lassen sich unter **Persönliche Einstellungen → Videoanalyse** frei anpassen (inkl. `Strg`/`Alt`/`Shift`-Kombinationen). Standardbelegung:

| Taste | Aktion |
|---|---|
| `Leertaste` | Wiedergabe / Pause |
| `←` / `→` | Einzelbild zurück / vor |
| `Shift + ←` / `Shift + →` | Vorheriges / nächstes Play |
| `1` – `4` | Kamerawinkel direkt umschalten |
| `A` | Auto-Stop an Anmerkungs-Frames umschalten |

## Häufige Fragen (FAQ)

**Warum kann ich in einem Space nichts bearbeiten?**  
Entweder besitzt du die Rolle `GUEST` (reines Leserecht), oder der Space ist aktuell **archiviert** (`ARCHIVED`) bzw. durch die Systemadministration **gesperrt** (`LOCKED`). Du kannst Videos in diesem Zustand weiterhin ansehen und über **Speicher → In anderen Space kopieren** in einen aktiven Space übernehmen.

**Sehen andere Coaches meine privaten Notizen?**  
Nein. Notizen und Zeichnungen mit Sichtbarkeit `PRIVATE` sind serverseitig strikt an deine Benutzer-UUID gebunden.
