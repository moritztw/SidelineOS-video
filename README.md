<p align="center">
  <img src="docs/assets/sidelineos-logo.svg" alt="SidelineOS Logo" width="140" />
</p>

# SidelineOS – Videoanalyse

> Teil des **[SidelineOS-Ökosystems](https://github.com/moritztw/SidelineOS)** · Kategorie: **`tactics`** · SDK: **`v3.0`**

Multi-Angle-Film-Room, Telestration mit individueller Linienstärke, sportartagnostische Freigaben und Multi-Pool-Storage-Verwaltung für SidelineOS. Das Modul unterstützt Trainer, Athleten und Analysten sowohl in gemeinsamen Spaces als auch im persönlichen Nutzerbereich – inklusive direkter Kalender-Verknüpfung.

---

## Zielgruppen

- **Trainer & Spieler:** Framegenaue Multi-Angle-Analyse, freie Zeichenfarben mit anpassbarer Linienstärke, private oder tag-gefilterte Notizen und Smart Playlists.
- **Space- & Vereins-Admins:** Zweistufiges Freigabesystem mit Core-Grants und Ablaufdaten, Zero-Copy-Mediathek, Speicher-Pool-Tiering und Datenrettung per Cross-Scope-Kopie.
- **System-Admins / Entwickler:** Strikte SDK-v3.0-Compliance (`plugin_video`), isolierte SQL-Migrationen, `EntityEmbed`-Integration (`reel`, `clip`, Preset `latest-edited-video`), `entities:data-export` und automatisierte Docs-as-Code-Synchronisation.

## Abhängigkeiten & Schnittstellen

### Abhängigkeiten

| Abhängigkeit | Version / Typ | Pflicht | Beschreibung |
|---|---|---|---|
| `SidelineOS-core` | `>= 0.3.0` | Ja | Basis-Laufzeit, Unified Space Model, Entity-System, Grants & Multi-Pool-Storage |
| `@sidelineos/plugin-sdk` | `^3.0.0` | Ja | SDK-v3.0-Vertrag (Client & Server) |

### Bereitgestellte Endpunkte & Erweiterungspunkte (Ausgehend)

| Typ | Pfad / Slot / URI | Beschreibung |
|---|---|---|
| API (`space` / `user`) | `/api/v3/plugins/video/*` | Reels, Clips, Plays, Telestration, Notizen, Shares, Multi-Pool-Storage |
| Public API | `/api/v3/public/plugins/video/share/:token` | Zeitlich befristete öffentliche Share-Ansicht inkl. signierter Downloads |
| Entity-URIs | `sideline://video/reel/<id>`, `sideline://video/clip/<id>` | Einbettbare Reels & Clips (`chip`, `card`, `embed`, `stage` inkl. Live-Sync) |
| Preset & Export | `sideline://video/preset/latest-edited-video` / `entities:data-export` | Startseiten-Preset sowie Daten-Export (`sideline.play-dataset.v1`) |

### Genutzte Core- & Plugin-Schnittstellen (Eingehend)

| Capability / Hook | Pflicht | Zweck |
|---|---|---|
| `db:plugin-schema` | Ja | Isoliertes Schema `plugin_video` mit Migrationen `001`–`005` |
| `storage:space-rw` / `storage:user-rw` | Optional | Multi-Pool-Upload, Pool-Migration (`migrateObjects`) & Cross-Scope-Kopie (`copyObjectsToScope`) |
| `grants:manage` | Optional | Hybride Freigaben über Principals (`ctx.grants`) |
| `metrics:emit` | Optional | Nutzungs- und Speicher-Metriken (`ctx.metrics.increment`) |
| `public:routes` | Optional | Öffentliche Gast-Freigaben über `handlePublicRequest` |

## Schnellstart

```bash
npm install
npm run lint
npm test
npm run build
```

Für ein produktionsfertiges SidelineOS-Plugin-Archiv (`video.tar.gz`):

```bash
npm run pack:plugin
```

## Dokumentation

Die vollständige Dokumentation liegt direkt in diesem Repository unter [`docs/`](docs/):

1. [01 – Überblick](docs/01-ueberblick.md)
2. [02 – Nutzer Dokumentation](docs/02-nutzer-dokumentation.md)
3. [03 – Administration](docs/03-administration.md)
4. [04 – Entwicklung](docs/04-entwicklung.md)

## Transparenzhinweis zur Entwicklung

Dieses Repository wurde maßgeblich mit Unterstützung von KI-Werkzeugen entworfen und entwickelt. Der Quellcode wurde bisher nicht vollständig manuell Zeile für Zeile durch Menschen auditiert. Bitte prüfe sicherheitskritische Konfigurationen vor dem produktiven Einsatz und melde Fehler oder Sicherheitslücken gerne als GitHub Issue.

## Lizenz

Veröffentlicht unter der **GNU Affero General Public License v3.0 (AGPL-3.0)** – siehe [`LICENSE`](LICENSE).
