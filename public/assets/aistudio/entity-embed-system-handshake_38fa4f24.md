# AI- & Entwickler-Handshake: Einheitliches Entity-, Preset- & Embed-System (SDK v3.0)

> **Zweck dieses Dokuments:** Verbindlicher Architektur- & Integrationsvertrag für das 2-Säulen-Entity-System in **`SidelineOS-core` `v0.3.0`** und **`@sidelineos/plugin-sdk` `v3.0`**.  
> **Einsatz:** Dieses Dokument kann direkt an bestehende und neue Plugin-Repositories (`calendar`, `playbook`, `video`, `attendance`, `timetable`, `tendency`, `stats`, `rooms`, `mobile`, `fedify`, Social-Module) übergeben werden.

---

## 1. Das 2-Säulen-Modell auf einen Blick

SidelineOS trennt sauber zwischen **Inhalten, die überall eingebettet werden können**, und **kontextbezogenen Funktionen an einer fremden Entität**:

| Säule | Zweck | Beispiele | SDK-Vertrag |
| :--- | :--- | :--- | :--- |
| **Säule 1: Entity-Provider, Presets & Universal-Embeds** | Inhalte (`item`) & dynamische Live-Ansichten (`preset`) bereitstellen, suchen, überall anhängen, an Startseiten anheften (`Mein Bereich` & `Space-Hub`), auf Bühnen teilen oder als Daten-Set exportieren | Play, Playbook, Clip, Video-Reel, Termin, Runbook, *„Zuletzt bearbeitetes Video“*, *„Neuestes Play“*, *„Nächste Termine“* | `manifest.entities[]`, `EntityEmbed`, `listPickableEntities`, `resolveEntities`, `exportEntityData`, `core.entity_links`, `/api/v3/entities/*` |
| **Säule 2: Kontext-Funktions-Slots (`ui:entity-slot`)** | Verhalten & Werkzeuge, die sich an eine konkrete Host-Entität hängen (keine eigenständigen Inhalte zum Anhängen) | Zu-/Absage-Widget & Anwesenheits-Badge von `attendance` am Termin, PDF-Export-Button im Header, Live-Meeting-Beitreten-Aktion | `manifest.entitySlots[]` (mit expliziter `region`), `EntitySlot`, `ctx.renderEntitySlots` |

**Rückwärtskompatibilität:** Bestehende `manifest.widgets` (`HomeWidget`) und `manifest.entitySlots` mit `placement: 'tab' | 'card'` funktionieren **unverändert weiter**. Legacy-Widgets werden vom Core automatisch als synthetische Presets (`sideline://<pluginId>/widget/<widgetId>`) eingebunden und lassen sich in Mein Bereich & Space-Hub anheften, sortieren, in der Breite umschalten und entfernen.

---

## 2. Manifest-Deklaration (`manifest.entities[]`)

Neue Permissions im Standard-Set (sofort mit Installation verfügbar, keine Sysadmin-Freigabe nötig):
- `'ui:entity-embed'` – Plugin stellt eine eigene React-Komponente `EntityEmbed` für eingebettete Ansichten bereit.
- `'entities:data-export'` – Plugin exportiert typisierte Datensätze über `exportEntityData` (z. B. für `SidelineOS-stats`).

Maximal **24 Einträge** pro Plugin in `manifest.entities`.

### 2.1 Konkrete Inhalte (`kind: 'item'`)

```json
{
  "type": "play",
  "kind": "item",
  "label": "Play",
  "pluralLabel": "Plays",
  "description": "Einzelner Spielzug mit Routen und Diagramm.",
  "icon": "book-open",
  "modes": ["chip", "card", "embed", "stage"],
  "scopes": ["user", "space"],
  "pickerEnabled": true,
  "pinnableToHome": true,
  "supportsLiveSync": true,
  "quickCreate": {
    "label": "Neues Play erstellen",
    "routeSegment": "plays/new"
  },
  "dataSchemas": ["sideline.play-diagram.v1"]
}
```

### 2.2 Dynamische Presets (`kind: 'preset'`) & expliziter Bezugskontext

Presets repräsentieren dynamische Live-Ansichten (URI-Format: `sideline://<pluginId>/preset/<presetId>`), die auf **Mein Bereich** (`sideline://core/user-home/<userUuid>`) und im **Space-Hub** (`sideline://core/space-home/<spaceId>`) in unbegrenzter Anzahl angeheftet werden können.

**Verbindliche Datenschutz- & Transparenzregel für Bezugskontexte (`EntityPresetSubjectMode`):**

| Modus | Bedeutung | Typischer Einsatz & Datenschutzregel |
| :--- | :--- | :--- |
| `'viewer'` | Jeweiliger Betrachter persönlich | **Pflicht-Alleinwert (`allowedSubjectModes: ['viewer']`)** für persönliche Lese-/Ansichts-Historien (z. B. *„Zuletzt angesehenes Play“*). Kein Admin darf die Lese-Historie eines anderen Nutzers einsehen! |
| `'space'` | Gesamter Space | Teamweite Live-Inhalte (z. B. *„Neuestes Team-Video“*, *„Nächste Termine“*). |
| `'pin_creator'` | Person, die den Pin angelegt hat (`link.createdBy`) | Z. B. *„Zuletzt von Coach Max bearbeitetes Playbook“* – zeigt nur Objekte, für die der Betrachter selbst Leserechte besitzt. |
| `'member'` | Explizit vom Space-Admin gewählte Person im Space (`subjectUserUuid`) | Z. B. *„Aktuelle Clips von Offense-Coordinator“* – Core prüft aktive Space-Mitgliedschaft; Plugin prüft im Backend zwingend die Leserechte des aktuellen `ctx.user`! |

```json
{
  "type": "preset",
  "presetId": "last-viewed-play",
  "kind": "preset",
  "label": "Zuletzt angesehenes Play",
  "description": "Schnellzugriff auf deinen zuletzt geöffneten Spielzug.",
  "icon": "book-open",
  "modes": ["card", "embed"],
  "scopes": ["user", "space"],
  "pinnableToHome": true,
  "defaultPinned": false,
  "defaultSpan": "half",
  "allowedSubjectModes": ["viewer"],
  "defaultSubjectMode": "viewer"
}
```

```json
{
  "type": "preset",
  "presetId": "latest-edited-video",
  "kind": "preset",
  "label": "Zuletzt bearbeitetes Video",
  "description": "Zeigt das aktuellste Video im gewählten Bezugskontext.",
  "icon": "film",
  "modes": ["card", "embed"],
  "scopes": ["user", "space"],
  "pinnableToHome": true,
  "defaultPinned": true,
  "defaultSpan": "half",
  "allowedSubjectModes": ["space", "viewer", "pin_creator", "member"],
  "defaultSubjectMode": "space"
}
```

Der Core erzwingt serverseitig bei `POST /api/v3/entities/links`, dass `config.subjectMode` in `allowedSubjectModes` des Manifests enthalten ist, und blendet den effektiven Bezugskontext (*„Für dich“*, *„Im Space“*, *„Von …“*, *„Für …“*) direkt an der angehefteten Karte ein.

---

## 3. Backend-Hooks (`definiereBackendPlugin`)

Alle drei Hooks sind optional und laufen über den isolierten Fan-Out des Cores (`1.500 ms` Timeout pro Plugin). Langsame oder fehlerhafte Plugins blockieren niemals andere Module.

### 3.1 `listPickableEntities(params, ctx)`

Speist den globalen Core-Entity-Picker (`GET /api/v3/entities/pick`).

- `params`: `{ query: string; entityType?: string; limit: number }`
- `query` kann leer (`""`) sein – liefere dann die zuletzt geänderten/wichtigsten Objekte im aktuellen Scope (`ctx.activeScope`, `ctx.space`, `ctx.user`).
- Rückgabe: `PickableEntityItem[]` (URIs müssen dem eigenen `ctx.pluginId` gehören; `thumbnailUrl` wird vom Core strikt auf `https://`, `http://` oder `/api/...` geprüft).
- **Fallback:** Implementiert ein Plugin noch kein `listPickableEntities`, fällt der Core bei Suchanfragen (`query.length >= 2`) automatisch auf `searchEntities` zurück.

### 3.2 `resolveEntities(params, ctx)`

Batch-Auflösung für Web-UI, Mobile-Clients (`SidelineOS-mobile`) und Offline-Caches (`POST /api/v3/entities/resolve`).

- `params.requests`: Array aus `{ uri, entityType, id, config?, subjectMode?, subjectUserUuid? }` (max. 50 pro Anfrage).
- **Sicherheitspflicht:** Prüfe **immer** die Zugriffsrechte von `ctx.user` (Space-Mitgliedschaft, `ctx.grants`, Eigentümer). Fehlt die Freigabe, gib `{ uri, ..., accessible: false, title: 'Geschützter Inhalt', unavailableReason: 'FORBIDDEN' }` zurück – leake niemals vertrauliche Titel oder Metadaten!
- **Mobile-Readiness:** Befülle `title`, `subtitle`, `badge`, `thumbnailUrl`, `accentColor` und bis zu 6 kompakte `summaryFields: [{ label, value }]`, damit native Mobile-Apps jede fremde Entity ohne Web-Bundle nativ darstellen können.

### 3.3 `exportEntityData(params, ctx)` (Optional für Analyse-Plugins wie `SidelineOS-stats`)

- Voraussetzung: Permission `'entities:data-export'` + Deklaration des Schemas in `manifest.entities[].dataSchemas` (z. B. `['sideline.play-dataset.v1']`).
- `params`: `{ uri, entityType, id, schema }`.
- Prüfe Leserechte von `ctx.user` und liefere strukturierte JSON-Daten im deklarierten Schema. Analyse-Plugins wie `SidelineOS-stats` wählen beliebige kompatible Entities generisch per `ctx.openEntityPicker({ requiredDataSchema: 'sideline.play-dataset.v1', ... })` aus und laden sie über `POST /api/v3/entities/data` – ohne hartcodierte Plugin-IDs.

---

## 4. Frontend-Komponente `EntityEmbed` & Darstellungsmodi

Exportiere optional `EntityEmbed` in `definierePlugin({ manifest, HauptAnsicht, EntityEmbed, ... })` (erfordert Permission `'ui:entity-embed'`).

### Die 4 Darstellungsmodi (`EntityDisplayMode`)

1. **`'chip'`:** Kompakte einzeilige Referenz (z. B. im Kalender-Listenitem, in Chat-/Kommentar-Erwähnungen oder Runbook-Zeilen).
2. **`'card'`:** Reichhaltige Karte für Termin-Anhänge, Startseiten-Pins (`Mein Bereich` & `Space-Hub`) und Feed-Posts.
3. **`'embed'`:** Interaktive eingebettete Vollansicht (z. B. direkt abspielbarer Video-Clip, interaktiver Playbook-Viewer mit Zoom/Animation).
4. **`'stage'`:** Maximierte Live-Bühnen-Ansicht (z. B. für das 1+3-Bühnenlayout von `SidelineOS-rooms`) mit optionaler Live-Sync-Brücke:
   ```ts
   liveSession?: {
     sessionId: string;
     role: 'presenter' | 'spectator';
     state: Record<string, unknown>;
     onStateChange?: (patch: Record<string, unknown>) => void;
   }
   ```
   Dadurch benötigt `SidelineOS-rooms` **keine** separaten Input-Bridge-Repositories pro Plugin – jedes Plugin mit `modes: [..., 'stage']` und `supportsLiveSync: true` kann direkt auf der Live-Bühne präsentiert werden.

Implementiert ein Plugin (noch) keine eigene `EntityEmbed`-Komponente, rendert der Core automatisch eine konsistente Standard-Karte bzw. einen Chip anhand von `ResolvedEntitySummary`.

---

## 5. Host-Primitive im `PluginLaufzeitKontext`

Jedes Host-Plugin (z. B. `calendar`, `timetable`, `rooms`, zukünftige Social-Module) erhält drei sofort einsatzbereite Core-Primitive:

1. **`ctx.renderEntityAttachments(options)`** – Fertiger Anhangs-Bereich inkl. Core-Persistenz (`core.entity_links`), Picker-Button, Löschen und Fehlerbehandlung:
   ```tsx
   {ctx.renderEntityAttachments?.({
     sourceUri: `sideline://calendar/event/${event.id}`,
     spaceId: event.spaceId,
     title: 'Anhänge',
     addButtonLabel: 'Anhang hinzufügen',
     allowedKinds: ['item'],
     editable: !ctx.isReadOnly,
   })}
   ```
2. **`ctx.openEntityPicker(options)`** – Öffnet das globale Core-Picker-Modal (z. B. für benutzerdefinierte Verknüpfungen, `requiredDataSchema` in `stats`, oder Stage-Auswahl in `rooms`).
3. **`ctx.renderEntity(options)`** – Rendert jede beliebige `sideline://`-URI im gewünschten Modus (`'chip' | 'card' | 'embed' | 'stage'`), optional mit `liveSession`.

---

## 6. Geschärfte Kontext-Slots (`ui:entity-slot`, Säule 2)

`manifest.entitySlots[]` unterstützt neben dem Legacy-Feld `placement: 'tab' | 'card'` ab sofort explizite Ziel-Regionen:

```ts
region?: 'badge' | 'header-action' | 'sidebar' | 'panel' | 'tab';
```

- **`'badge'` / `'header-action'`:** Werden vom Core kompakt in einer horizontalen Flex-Zeile gerendert.
- **`'sidebar'` / `'panel'`:** Vertikale Karten-Stapel (z. B. `attendance` Zu-/Absage in der Termin-Seitenleiste).
- **`'tab'`:** Sobald mehrere Tab-Slots (oder `options.region === 'tab'`) vorhanden sind, rendert der Core automatisch eine echte interaktive **Tab-Leiste** (`EntitySlotsTabBar`) statt die Inhalte blind untereinander zu stapeln.

---

## 7. Core-API & Sync-Vertrag (`core.entity_links`)

Alle Verknüpfungen (`attachment`, `pin`, `embed`, `reference`) liegen zentral in `core.entity_links` mit:
- UUID-ID (`id`), `scope_type`, `scope_id`, `source_uri`, `target_uri`, `relation`, `display_mode`, `sort_order`, `config_json` (max. 4 KiB), `origin_instance` (für `SidelineOS-fedify` Camp-Spiegelungen), `created_by`, `created_at`, `updated_at`, `deleted_at` (Soft-Delete für Offline-Sync in `SidelineOS-mobile`).
- Home-Quell-URIs über SDK-Helfer `baueHomeSourceUri(scopeType, scopeId)`:
  - Mein Bereich: `sideline://core/user-home/<userUuid>`
  - Space-Hub: `sideline://core/space-home/<spaceId>`
- Föderierte URIs unterstützt `parseSidelineUri` / `formatSidelineUri` optional über das Host-Präfix `sideline://@<originInstance>/<pluginSlug>/<entityType>/<id>`.

### REST-Endpunkte (`/api/v3/entities/*`)

| Methode & Pfad | Zweck & Berechtigung |
| :--- | :--- |
| `GET /api/v3/entities/types` | Aktive Entity-Typen, Presets, synthetische Legacy-Widgets & (für Space-Admins/Staff) aktive `spaceMembers` |
| `GET /api/v3/entities/pick` | Paralleler Fan-Out über `listPickableEntities` (Fallback `searchEntities`) |
| `POST /api/v3/entities/resolve` | Batch-Auflösung (max. 50 URIs) inkl. serverseitiger Bezugskontext-Auflösung |
| `GET /api/v3/entities/links` | Listet aktive Links (`?scopeType&scopeId&sourceUri&relation&includeResolved=1`) inkl. `customized`-Flag |
| `POST /api/v3/entities/links` | Erstellt Link (Space-Pins: `SPACE_ADMIN`/`STAFF`; sonstige: kein `GUEST`; respektiert `409 ARCHIVED` / `423 LOCKED` & `allowedSubjectModes`) |
| `PATCH /api/v3/entities/links/:id` | Aktualisiert `displayMode`, `sortOrder` oder `config` (z. B. `span: 'half' \| 'full'`) |
| `PUT /api/v3/entities/links/reorder` | Transaktionale Neusortierung (`orderedIds`) |
| `DELETE /api/v3/entities/links/:id` | Soft-Delete (`deleted_at = NOW()`) |
| `POST /api/v3/entities/data` | Delegiert an `exportEntityData` (prüft `entities:data-export` + `dataSchemas`) |

---

## 8. Konkrete Migrations-Checkliste für bestehende & geplante Plugins

1. **`SidelineOS-calendar`:**
   - In der Termin-Detailansicht `ctx.renderEntityAttachments({ sourceUri: \`sideline://calendar/event/\${event.id}\`, spaceId: event.spaceId, title: 'Anhänge', addButtonLabel: 'Anhang hinzufügen', editable: !ctx.isReadOnly })` einbinden.
   - `manifest.entities` um `event` (`kind: 'item'`) sowie Preset `upcoming-events` (`kind: 'preset'`, `defaultPinned: true`) ergänzen.
2. **`SidelineOS-playbook`:**
   - `manifest.entities` um `play` & `playbook` (`kind: 'item'`, `modes: ['chip', 'card', 'embed', 'stage']`, `supportsLiveSync: true`) sowie Presets `latest-play` (`allowedSubjectModes: ['space', 'viewer', 'pin_creator', 'member']`) und `last-viewed-play` (`allowedSubjectModes: ['viewer']`) ergänzen.
   - `listPickableEntities`, `resolveEntities` und `EntityEmbed` implementieren.
3. **`SidelineOS-video`:**
   - `manifest.entities` um `reel` & `clip` (`kind: 'item'`, `modes: ['chip', 'card', 'embed', 'stage']`, `supportsLiveSync: true`, `quickCreate: { label: 'Video hochladen', routeSegment: 'upload' }`) sowie Preset `last-edited-video` ergänzen.
   - Alten Event-Video-Anhangs-Slot mittelfristig durch `core.entity_links` ersetzen (der alte Slot bleibt bis zur Umstellung funktionsfähig).
4. **`SidelineOS-attendance`:**
   - Bleibt bewusst in **Säule 2 (`ui:entity-slot`)** mit expliziter `region: 'sidebar'` (Zu-/Absage) und `region: 'badge'` (Anwesenheits-Badge) – ergänzt optional Preset `open-rsvps` (`allowedSubjectModes: ['viewer']`) für Mein Bereich.
5. **Geplante Plugins (`timetable`, `tendency`, `stats`, `rooms`, `mobile`, `fedify`):**
   - `timetable`: nutzt `ctx.renderEntityAttachments` pro Trainings-/Spieltags-Block (Runbook) und stellt `runbook` als `item` bereit.
   - `tendency`: exportiert Play-Datensätze über `dataSchemas: ['sideline.play-dataset.v1']` + `exportEntityData`.
   - `stats`: nutzt `ctx.openEntityPicker({ requiredDataSchema: 'sideline.play-dataset.v1' })` + `POST /api/v3/entities/data`.
   - `rooms`: rendert geteilte Inhalte auf der 1+3-Bühne direkt über `ctx.renderEntity({ uri, mode: 'stage', liveSession })`.
   - `mobile`: liest `GET /api/v3/entities/links?includeResolved=1` und rendert `ResolvedEntitySummary` offline-fähig nativ.
   - `fedify`: nutzt `origin_instance` + `sideline://@<host>/...` für Camp-Spiegelungen.
