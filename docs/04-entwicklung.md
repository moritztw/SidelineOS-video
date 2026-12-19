---
title: "Entwicklung"
description: "Architektur, lokales Setup, Datenbankschema, API-Vertrag, SDK-v3.0-Hooks sowie Test- und Release-Prozess."
section: entwicklung
order: 10
pluginId: "video"
category: "tactics"
audience:
  - developer
---

# Entwicklung

Technische Referenz für Entwicklung, Erweiterung, Tests und Packaging des Videoanalyse-Plugins (`video`).

## 1. Lokales Setup

```bash
npm install
npm run dev          # Lokale Preview-Sandbox (SDK v3.0 Simulation auf Port 3000)
npm run lint         # TypeScript-Prüfung (tsc --noEmit)
npm test             # Automatisierte Domain- & Backend-Integrations-Tests
npm run pack:plugin  # Baut client.js, server.js und erzeugt video.tar.gz
```

Die lokale Vorschau (`src/dev/PreviewApp.tsx`) simuliert den SidelineOS-Core-Host inklusive Space-/User-Scope-Wechsel, Rollen (`ADMIN`, `STAFF`, `MEMBER`, `GUEST`), Space-Status (`ACTIVE`, `ARCHIVED`, `LOCKED`), Multi-Pool-Storage-Endpunkten und dem Kalender-`EntitySlot`.

## 2. Architektur & Verzeichnisstruktur

```text
├── plugin.json                        # SDK v3.0 Manifest (id: "video", sdkVersion: "3.0")
├── migrations/
│   ├── 001_initial.sql                # Unverändert (Checksummen-Stabilität)
│   ├── 002_club_sharing_and_seasons.sql
│   ├── 003_user_groups_and_bundle_metadata.sql
│   ├── 004_user_scope_and_flexible_sharing.sql
│   └── 005_sdk_v3_unified_spaces_and_slots.sql
├── src/
│   ├── server.ts                      # Express-Router, handlePublicRequest, searchEntities
│   ├── client.tsx                     # Hauptkomponente, Widget, SettingsPanel, EntitySlot
│   ├── sdk.d.ts                       # Typdefinitionen für @sidelineos/plugin-sdk v3.0
│   ├── types/video.ts                 # Domänenmodelle (Reels, Plays, Shares, Pools)
│   ├── services/                      # Domänenlogik (Visibility, Permissions, API-Client, CSV/ZIP)
│   └── components/                    # FilmRoom, Telestration, Sharing, Multi-Pool, Calendar-Slot
├── docs/                              # Docs-as-Code (01..04 + assets/sidelineos-logo.svg)
└── tests/                             # Node Test Runner (domain.test.mjs & plugin.test.mjs)
```

## 3. Datenbank-Schema (`plugin_video`)

Migration `005_sdk_v3_unified_spaces_and_slots.sql` erweitert bestehende Tabellen strikt additiv und idempotent (`ADD COLUMN IF NOT EXISTS`):

- `mod_video_reels`: `event_uri TEXT`, `allowed_tags_json TEXT DEFAULT '[]'`, `storage_node_id TEXT` sowie Index auf `event_uri`.
- `mod_video_shares`: `expires_at TIMESTAMPTZ`, `core_grant_id TEXT`.
- **Regel:** Migrationen `001`–`004` dürfen niemals nachträglich verändert werden, da der Core deren SHA-256-Checksummen prüft.

## 4. API-Endpunkte

### Authentifizierte Plugin-Routen (`/api/v3/plugins/video/...`)

| Methode & Pfad | Zweck |
|---|---|
| `GET /reels?season=...&eventUri=...` | Liste aller zugänglichen Reels inkl. Hybrid-Grants & Kalender-Filter |
| `POST /reels`, `PATCH /reels/:id`, `DELETE /reels/:id` | Reel anlegen, Metadaten/Event-URI aktualisieren, löschen |
| `GET /reels/:id`, `POST /reels/:id/plays/bulk`, `PATCH /plays/:id` | Reel-Details, Plays, Breakdown-Daten |
| `PUT /plays/:id/telestration`, `POST /plays/:id/notes` | Telestration (inkl. `strokeWidth`, freie Farbe) & Coach-Notizen |
| `GET /reels/:id/shares`, `POST /reels/:id/shares`, `DELETE /reels/:id/shares/:shareId` | Hybride Freigaben (`mod_video_shares` + `ctx.grants`) |
| `PATCH /reels/:id/sharing` | Space-Basis-Sichtbarkeit (`PRIVATE_ADMIN`, `SPACE_MEMBERS`, `SELECTED_TAGS`) |
| `POST /reels/:id/public-links`, `DELETE /public-links/:id` | Öffentliche Share-Links verwalten |
| `GET /storage/status`, `GET /storage/pools`, `GET /reels/:id/storage/locations` | Speicher-Status, Multi-Pool-Liste & Objekt-Standorte |
| `POST /storage/presign-upload`, `POST /storage/multipart/*` | Presigned Uploads mit `targetNodeId`, `entityUri`, `sizeBytes` |
| `POST /reels/:id/storage/migrate` | Ebene 1: In-Scope Pool-Tiering (`ctx.storage.migrateObjects`) |
| `POST /reels/:id/storage/copy-to-scope` | Ebene 2: Cross-Scope-Kopie (`ctx.storage.copyObjectsToScope`, auch aus `ARCHIVED`/`LOCKED`) |
| `GET /space/reels`, `GET /space/spaces` | Space-Mediathek für Space-Admins |

### Öffentliche Route

- `GET /api/v3/public/plugins/video/share/:token` (`handlePublicRequest`): Liefert Metadaten und signierte Download-URLs via `getSignedDownloadUrlForSpace` / `getSignedDownloadUrlForUser`.

## 5. SDK-v3.0-Hooks & Erweiterungspunkte

- **Entity-Embed-System (`VideoEntityEmbed`):** Exportiert als `EntityEmbed` in `src/client.tsx`, registriert in `plugin.json` unter `entities` (`reel`, `clip`, Preset `latest-edited-video`) inkl. `listPickableEntities`, `resolveEntities` und `exportEntityData` (`sideline.play-dataset.v1`) in `src/server.ts`.
- **Globale Suche (`searchEntities`):** Exportiert in `src/server.ts`, liefert bis zu 10 Treffer im Format `sideline://video/reel/<id>`.
- **Hybrid-Grants (`ctx.grants`):** Synchronisiert direkte Freigaben automatisch mit `ctx.grants.grant` / `ctx.grants.revoke` und liest geteilte Reels über `ctx.grants.listAccessibleForCurrentUser`.
- **Metriken (`ctx.metrics.increment`):** Meldet `reel_uploaded`, `reel_viewed`, `share_created` und `storage_migrated`.

## 6. Build, Tests & Release

- **Packaging (`scripts/pack.mjs`):** Bundelt `client.tsx` und `server.ts` mit `esbuild`, bündelt `plugin.json`, `migrations/` und `assets/` und erzeugt `video.tar.gz`.
- **CI/CD:**
  - `.github/workflows/release.yml`: Baut, testet, packt und veröffentlicht `video.tar.gz` bei jedem Git-Tag `v*`.
  - `.github/workflows/sync-docs.yml`: Synchronisiert `docs/`, `README.md` und eine automatisch generierte `meta.json` in `moritztw/SidelineOS` unter `content/video/`.
