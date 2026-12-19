---
title: "Überblick"
description: "Multi-Angle-Videoanalyse, Telestration, Tagging und hybride Freigaben im SidelineOS-Ökosystem."
section: ueberblick
order: 10
pluginId: "video"
category: "tactics"
audience:
  - user
  - admin
  - developer
---

# Videoanalyse – Überblick

Das Plugin **Videoanalyse** (`video`) erweitert SidelineOS ab **Core v0.3.0 / SDK v3.0** um einen vollständigen Film Room für Sport-Spaces und persönliche Nutzer-Arbeitsbereiche. Es vereint Multi-Angle-Wiedergabe, Telestration (Einzeichnungen), framegenaue Coach-Notizen, konfigurierbares Play-Tagging, Smart Playlists sowie Multi-Pool-Storage-Verwaltung.

## Kernfunktionen

- **Multi-Angle Film Room:** Framegenaues Scrubbing, variable Wiedergabegeschwindigkeit, synchronisierte Kamerawinkel (z. B. Sideline, Endzone, Tight) und optionaler Auto-Stop an markierten Frames.
- **Telestration & Coach-Notizen:** Freihand, Linien, Pfeile, Kreise, Zonen und Text mit individuell anpassbarer Linienstärke (Schieberegler, Presets, Zurücksetzen) und frei wählbarer Zeichenfarbe — vollständig entkoppelt von der Sichtbarkeit.
- **Zweistufiges, sportartagnostisches Freigabesystem:**
  1. *Space-Basis-Sichtbarkeit:* Nur Admins, alle Space-Mitglieder oder ausgewählte Space-Tags (`userTags`).
  2. *Hybride Core-Grants:* Feingranulare Freigaben für einzelne Personen, andere Spaces oder Space-Rollen — inklusive optionalem Ablaufdatum und zeitlich begrenzten Public-Share-Links.
- **Multi-Pool-Storage & 2-Ebenen-Migration:** Freie Wahl des Speicher-Pools beim Upload, In-Scope-Tiering zwischen Pools (z. B. Hot-NVMe zu Archiv-S3) sowie Cross-Scope-Kopie (auch als Datenrettung aus archivierten oder gesperrten Spaces).
- **Entity- & Embed-System (`EntityEmbed`):** Reels (`sideline://video/reel/<id>`), einzelne Clips (`sideline://video/clip/<id>`) und das Preset „Zuletzt bearbeitetes Video“ lassen sich über den Core-Entity-Picker überall in SidelineOS (Termine, Startseite, Live-Stage) einbinden.
- **Zero-Storage-Demo-Modus:** Funktioniert auch ohne konfigurierten Objektspeicher mit einem schreibgeschützten Beispielvideo zur sofortigen Erprobung.

## Unterstützte Scopes

| Scope | Nutzung |
|---|---|
| `space` | Gemeinsame Video-Mediathek für Teams, Trainingsgruppen, Vereine oder Verbände inkl. Rollen (`ADMIN`, `STAFF`, `MEMBER`, `GUEST`) und Space-Tags. |
| `user` | Persönlicher Film Room für eigene Aufnahmen, private Analysen und geteilte Videos aus anderen Spaces. |

## Abgrenzung zu anderen Modulen

- **Kalender (`calendar`):** Verwaltet Termine, Spielpläne und Einladungen. Videos und Clips werden über das allgemeine Entity-Attachment-/Embed-System des Cores an Termine angehängt.
- **Playbook / Taktiktafel:** Pflegt statische Spielzüge und Formationen; das Video-Plugin konzentriert sich auf reales Videomaterial, Breakdown-Daten und zeitbezogene Einzeichnungen.

## Voraussetzungen

- `SidelineOS-core >= 0.3.0` (`@sidelineos/plugin-sdk ^3.0.0`)
- Optional: Mindestens ein konfigurierter Storage-Pool im Core für eigene Video-Uploads (ohne Pool startet automatisch der schreibgeschützte Demo-Modus).
