---
title: "Administration"
description: "Installation, Berechtigungen, Multi-Pool-Storage, Lifecycle-Regeln, Datenschutz und Upgrade von v2 auf v3."
section: administration
order: 10
pluginId: "video"
category: "tactics"
audience:
  - admin
---

# Administration

Dieses Dokument richtet sich an System- und Space-Administratoren für Betrieb, Berechtigungen, Speicher-Routing und Upgrades des Videoanalyse-Plugins.

## 1. Installation & Aktivierung

1. Lade das Release-Archiv `video.tar.gz` über die SidelineOS-Core-Plugin-Verwaltung hoch oder installiere es aus dem offiziellen Katalog (Kategorie **Taktik**).
2. Prüfe die Kompatibilität: **Core `>= 0.3.0`** und **SDK `3.0`**.
3. Beim ersten Start führt der Core automatisch die SQL-Migrationen `001` bis `005` im isolierten Plugin-Schema `plugin_video` aus.
4. Aktiviere das Plugin auf System-Ebene und anschließend für die gewünschten Spaces bzw. im persönlichen User-Scope.

## 2. Erforderliche Capabilities & Berechtigungen

| Capability | Pflicht | Beschreibung |
|---|---|---|
| `db:plugin-schema` | Ja | Isoliertes Datenbank-Schema `plugin_video` mit automatischer Migrationsprüfung. |
| `storage:space-rw` | Optional | Multi-Pool-Upload, Pool-Migration und Cross-Scope-Kopie im Space-Storage. |
| `storage:user-rw` | Optional | Persönlicher Speicherbereich im `user`-Scope. |
| `grants:manage` | Optional | Hybride Freigaben über das zentrale Core-Grant-System (`ctx.grants`). |
| `metrics:emit` | Optional | Telemetrie-Zähler (`reel_uploaded`, `reel_viewed`, `share_created`, `storage_migrated`). |
| `ui:navigation` | Ja | Menüeintrag in Sektion `tactics` für `user`- und `space`-Scope. |
| `ui:settings-panel` | Optional | Einstellungs-Panels für Benutzer (`user`), Space (`space`) und System (`system`). |
| `ui:home-widget` | Optional | Dashboard-Kachel mit aktuellen Reels. |
| `ui:entity-slot` | Optional | Reiter „Videos“ in Kalender-Terminen (`targetEntityType: "event"`). |
| `public:routes` | Optional | Öffentliche, zeitlich befristete Share-Links (`/api/v3/public/plugins/video/share/:token`). |

## 3. Multi-Pool-Storage, Quotas & Deduplizierung

- **Zero-Copy-Referenzzähler:** Interne Freigaben innerhalb desselben Storage-Kontexts duplizieren keine Videodateien; erst beim Löschen der letzten Referenz werden Objekte aus dem Storage entfernt.
- **Pool-Routing:** Wenn im Core mehrere Storage-Pools (`HOT`, `STANDARD`, `ARCHIVE`) einem Space zugewiesen sind, können Admins und Staff bereits beim Upload den Ziel-Pool auswählen oder bestehende Reels über **Speicher → Pool wechseln** nachträglich umschichten (`migrateObjects`).
- **Quota-Durchsetzung:** Speicherlimits werden vom Core-Storage-Adapter geprüft; bei Überschreitung antwortet das Backend mit HTTP `413` und verständlicher Fehlermeldung im Upload-Dialog.
- **Zero-Storage-Fallback:** Fehlt ein aktiver Pool im Space, schaltet das Plugin automatisch in den schreibgeschützten Demo-Modus mit statischer Beispiel-MP4.

## 4. Space-Lifecycle & Rollenmatrix

Das Plugin respektiert sämtliche SDK-v3.0-Lifecycle-Zustände serverseitig:

| Zustand / Rolle | Lesen | Schreiben / Upload / Löschen | Cross-Scope-Kopie (Export) |
|---|---|---|---|
| `ACTIVE` (`ADMIN` / `STAFF`) | Ja | Ja | Ja |
| `ACTIVE` (`MEMBER`) | Sichtbare Reels | Eigene private Notizen (oder gem. Grant) | Falls berechtigt |
| `ACTIVE` (`GUEST`) | Ja | **Nein** (`403 GUEST_READ_ONLY`) | Nein |
| `ARCHIVED` | Ja | **Nein** (`409 SPACE_ARCHIVED`) | **Ja** (Datenrettung) |
| `LOCKED` | Ja | **Nein** (`423 SPACE_LOCKED`) | **Ja** (Datenrettung) |

## 5. Datenschutz & DSGVO

- **Strikte Mandantentrennung:** Jede Datenbankabfrage filtert verbindlich auf den aktiven Scope (`space_id` / `user_uuid`).
- **Strikte Privat-Isolation:** Anmerkungen mit `visibility = 'PRIVATE'` werden bereits in SQL auf `author_id = ctx.user.uuid` eingeschränkt.
- **Externe Links:** Public-Share-Links besitzen ein verpflichtendes Ablaufdatum, sind jederzeit widerrufbar und geben nur explizit freigegebene Breakdown-Spalten aus.

## 6. Upgrade-Hinweis: v2 (`video-analysis`) → v3 (`video`)

Mit v3.0.0 wurde die Plugin-ID im Einklang mit dem SidelineOS-SDK-v3.0-Standard von **`video-analysis`** auf **`video`** vereinheitlicht:

1. **Datenbank-Migrationen:** Die bestehenden Migrationen `001` bis `004` blieben bit-identisch (stabile Checksummen). Migration `005_sdk_v3_unified_spaces_and_slots.sql` ergänzt additiv und idempotent die neuen Spalten (`event_uri`, `allowed_tags_json`, `storage_node_id`, `expires_at`, `core_grant_id`).
2. **Legacy-Werte bleiben lesbar:** Bestehende Sichtbarkeiten (`UNIT_OFFENSE`, `GROUP:*`) und Freigabe-Scopes (`TEAM_ONLY`, `CLUB_WIDE`, `SELECTED_TEAMS`) werden automatisch auf das neue Space-Tag-Modell (`TAG:*`, `SPACE_MEMBERS`) normalisiert.
3. **Plugin-Registrierung im Core:** Falls im Core noch ein älterer Eintrag unter `video-analysis` existiert, erstelle vor dem Upgrade ein Datenbank-Backup, überführe das Schema `plugin_video_analysis` gemäß Core-Migrationsleitfaden auf `plugin_video` (bzw. installiere `video.tar.gz` sauber) und entferne anschließend das veraltete v2-Paket.
