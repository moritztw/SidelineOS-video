# AI-Handshake: `SidelineOS-calendar` & generische Core `ui:entity-slot`-Architektur

> **Zweck:** Verbindlicher Architektur- & Schnittstellenvertrag zwischen `SidelineOS-core` (v0.3.0) und dem neuen offiziellen Fach-Plugin `SidelineOS-calendar` sowie allen Modulen, die sich an Termine andocken (`attendance`, `timetable`, `video`, `tendency`, `stats`).  
> **Prinzip:** Der Core bleibt **100 % termin- und sportartagnostisch**. Die gesamte Kalender- & Event-Domäne liegt in `SidelineOS-calendar`. Die Verzahnung zwischen Plugins erfolgt generisch über `ui:entity-slot` und `sideline://`-URIs.

---

## 1. Klare Verantwortungstrennung (Core vs. `SidelineOS-calendar`)

### Was `SidelineOS-core` (v0.3.0) bereitstellt (generisch, fachneutral)
1. **Unified Space Context & `ctx.memberSpaces`:**
   - Im `user`-Scope (`/me/calendar`) übergibt Core automatisch `ctx.memberSpaces` (Liste aller aktiven Spaces des eingeloggten Nutzers inkl. `spaceId`, `name`, `kind`, `accentColor`, `effectiveRole`, `tags`).
   - Damit kann `SidelineOS-calendar` **„Mein Kalender“** (alle Termine aus allen eigenen Spaces + persönliche Termine) in **einer einzigen** mandantensicheren SQL-Abfrage auf `plugin_calendar.events` aggregieren — ohne Cross-Schema-JOIN auf `core.*`!
2. **Generische Entity-Slots (`ui:entity-slot`):**
   - Plugins deklarieren im Manifest `entitySlots: [{ id, targetEntityType, label, order, placement }]` und exportieren `EntitySlot`.
   - Core stellt im `PluginLaufzeitKontext` die Funktion `ctx.renderEntitySlots({ entityType, entityUri, entityMeta, placement })` bereit (sowie als React-Helfer `<CoreEntitySlots />`).
   - Core filtert automatisch nur Plugins, die im aktuellen Space (bzw. `user`-Scope) **aktiviert** sind, und rendert sie fehlertolerant (ErrorBoundary pro Slot).
3. **Globale Suche (`searchEntities`, 800 ms Timeout):**
   - Core ruft bei `⌘K` den optionalen Backend-Hook `searchEntities(query, ctx)` von `SidelineOS-calendar` auf und zeigt passende Termine direkt in den Suchergebnissen an.
4. **URI-Auflösung (`sideline://calendar/event/<eventId>`):**
   - `SidelineOS-calendar` deklariert `entityRoutes: [{ entityType: 'event', routeTemplate: 'event/:id' }]`.
   - Klicks aus der Suche, Benachrichtigungen, `timetable` oder `video` auf `sideline://calendar/event/<id>` navigieren direkt in die Event-Detailansicht des Ziel-Spaces.
5. **Start-Hub-Widgets (`ui:home-widget`):**
   - `SidelineOS-calendar` liefert ein Widget „Nächste Termine“ für `/me` und `/spaces/:spaceId`.

### Was `SidelineOS-calendar` vollständig verantwortet
- Eigenes Datenbankschema `plugin_calendar` (Events, Wiederholungsregeln/RRULE, Ausnahmen, Orte, Kategorien/Farben, Sichtbarkeit).
- Mandantensichere CRUD-API im `space`-Scope (`/spaces/:spaceId/calendar`) sowie aggregierte Lese-/Persönlich-API im `user`-Scope (`/me/calendar`).
- Monats-, Wochen-, Listen- und Agenda-Ansicht (Desktop & Mobile).
- **Event-Detail-Hostseite** (`/spaces/:spaceId/calendar/event/:eventId`), die Stammdaten (Titel, Zeitraum, Ort, Beschreibung, Ziel-Spaces) rendert und darunter `<CoreEntitySlots entityType="event" entityUri="sideline://calendar/event/<eventId>" ... />` einbettet.
- Standard-`.ics` (iCalendar) Export & Abo-Feed-Link (via `share:public-links` mit widerrufbarem Token, rein lesend).
- Benachrichtigungen bei Terminerstellung / -änderung / -absage über `ctx.notifications.send(...)`.
- Optional: Freigabe einzelner Termine/Spielpläne an andere Spaces via `ctx.grants` (z. B. Vereinsspielplan lesend für eine Unter-Unit oder Gast-Gruppe).

---

## 2. Manifest-Vertrag für `SidelineOS-calendar`

```ts
const manifest: PluginManifest = {
  id: 'calendar',
  name: 'Kalender',
  kurzbeschreibung: 'Termine, Trainings, Spiele und übergreifende Terminplanung für Spaces und persönliche Ansichten.',
  version: '1.0.0',
  sdkVersion: '3.0',
  minCoreVersion: '0.3.0',
  catalogCategory: 'organisation',
  icon: 'calendar',
  permissions: [
    'db:plugin-schema',
    'notifications:send',
    'share:public-links',
    'grants:manage',
    'metrics:emit',
    'ui:home-widget',
  ],
  navigation: {
    surface: 'app',
    scopes: ['user', 'space'],
    section: 'organisation',
    order: 10,
    sidebarGroups: [
      {
        id: 'calendar-views',
        label: 'Kalender',
        items: [
          { id: 'agenda', label: 'Übersicht', routeSegment: '' },
          { id: 'month', label: 'Monat', routeSegment: 'month' },
          { id: 'feeds', label: 'iCal-Feeds', routeSegment: 'feeds' },
        ],
      },
    ],
  },
  widgets: [
    {
      id: 'upcoming-events',
      title: 'Nächste Termine',
      description: 'Kommende Trainings, Spiele und Meetings im Überblick.',
      scopes: ['user', 'space'],
      size: 'md',
      order: 10,
      routeSegment: '',
    },
  ],
  entityRoutes: [
    { entityType: 'event', routeTemplate: 'event/:id' },
  ],
};
```

---

## 3. Datenbankschema-Empfehlung (`plugin_calendar`)

```sql
CREATE TABLE IF NOT EXISTS plugin_calendar.events (
  id TEXT PRIMARY KEY,
  owner_scope_type TEXT NOT NULL CHECK (owner_scope_type IN ('user', 'space')),
  owner_scope_id TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  location TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'general',
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ NOT NULL,
  all_day BOOLEAN NOT NULL DEFAULT FALSE,
  timezone TEXT NOT NULL DEFAULT 'Europe/Berlin',
  rrule TEXT, -- RFC 5545 Recurrence Rule (optional)
  recurrence_parent_id TEXT REFERENCES plugin_calendar.events(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'SCHEDULED'
    CHECK (status IN ('SCHEDULED', 'CANCELLED', 'TENTATIVE')),
  accent_color TEXT,
  created_by TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (ends_at >= starts_at)
);

CREATE INDEX IF NOT EXISTS idx_calendar_events_scope_time
  ON plugin_calendar.events (owner_scope_type, owner_scope_id, starts_at);

CREATE TABLE IF NOT EXISTS plugin_calendar.ical_feeds (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  owner_scope_type TEXT NOT NULL CHECK (owner_scope_type IN ('user', 'space')),
  owner_scope_id TEXT NOT NULL,
  created_by TEXT NOT NULL,
  label TEXT NOT NULL DEFAULT 'Kalender-Abo',
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

### Mandantensichere Aggregations-Abfrage für „Mein Kalender“ (`/me/calendar`)
1. `SidelineOS-calendar` liest `const spaceIds = ctx.memberSpaces.map((s) => s.spaceId)`.
2. Abfrage holt:
   - Persönliche Termine: `owner_scope_type = 'user' AND owner_scope_id = $userUuid`
   - Space-Termine: `owner_scope_type = 'space' AND owner_scope_id = ANY($spaceIds)`
   - Optional: freigegebene Termine via `ctx.grants.listAccessibleForCurrentUser('event')`
3. Im UI wird jeder Termin mit dem zugehörigen Space-Namen & der `accentColor` aus `ctx.memberSpaces` (plus Filter-Checkboxen pro Space) gekennzeichnet.

---

## 4. Verbindlicher `ui:entity-slot`-Vertrag für angedockte Plugins

Wenn ein Nutzer in `SidelineOS-calendar` einen Termin öffnet, ruft `SidelineOS-calendar` den Core-Renderer auf:

```tsx
ctx.renderEntitySlots({
  entityType: 'event',
  entityUri: `sideline://calendar/event/${event.id}`,
  entityMeta: {
    eventId: event.id,
    title: event.title,
    startsAt: event.startsAt,
    endsAt: event.endsAt,
    location: event.location,
    status: event.status,
    spaceId: event.ownerScopeType === 'space' ? event.ownerScopeId : null,
  },
});
```

### Wie Dritt-/Fach-Plugins sich sauber andocken (ohne Abhängigkeit auf `calendar`!)

| Angedocktes Plugin | `targetEntityType` | `placement` | Funktion im Event-Detail |
|---|---|---|---|
| `SidelineOS-attendance` | `'event'` | `'card'` (oder `'tab'`, `order: 10`) | Zu-/Absage-Button („Bin dabei / Vielleicht / Abgesagt“), Rückmeldeliste, Anwesenheits-Check-in; speichert Referenz via `entity_uri = 'sideline://calendar/event/<id>'` in `plugin_attendance`. |
| `SidelineOS-timetable` | `'event'` | `'tab'` (`order: 20`) | Verknüpfter Trainings-/Spieltags-Ablaufplan (Runbook) mit parallelen Gruppen-Spuren und PDF-Export (`pdfme`). |
| `SidelineOS-video` | `'event'` | `'tab'` (`order: 30`) | Spiel-/Trainingsvideos, die diesem Event zugeordnet sind, inkl. direktem Player-Sprung. |
| `SidelineOS-tendency` | `'event'` | `'tab'` (`order: 40`) | Live-Scouting-Session für dieses Spiel inkl. QR-Gast-Link (`/guest/tendency/:token`). |
| `SidelineOS-stats` | `'event'` | `'tab'` (`order: 50`) | Auswertung & Boxscore/Tendenzen zu diesem Spiel auf Basis der Event-URI. |

### Lose Kopplung & Fallback-Garantie
- **Wenn `SidelineOS-calendar` NICHT installiert ist:** `attendance`, `timetable`, `video`, `tendency` und `stats` funktionieren eigenständig weiter (z. B. eigene Listen/Sessions im Space); ihr `EntitySlot` wird lediglich nirgends gerendert.
- **Wenn nur `SidelineOS-calendar` installiert ist:** Die Event-Detailansicht zeigt sauber nur die Termindetails ohne leere Tab-Leiste (`renderEntitySlots` gibt `null` zurück, wenn keine aktiven Slots registriert sind).
- **Keine harten Foreign Keys über Plugin-Schemas:** Die Kopplung erfolgt ausschließlich über die normierte `entityUri` (`sideline://calendar/event/<id>`).

---

## 5. Rollenschutz & Berechtigungen in `SidelineOS-calendar`

| Aktion | `SPACE_ADMIN` | `STAFF` | `MEMBER` | `GUEST` | `user`-Scope |
|---|---|---|---|---|---|
| Termine lesen & `.ics` laden | Ja | Ja | Ja | Ja | Eigene + `memberSpaces` |
| Termin erstellen / bearbeiten / absagen | Ja | Ja | Nein *(konfigurierbar)* | Nein | Eigene Termine |
| Space-iCal-Feed verwalten / widerrufen | Ja | Ja | Nein | Nein | Eigener Feed |
| Schreibzugriff bei `ARCHIVED` / `LOCKED` | Nein (`409`/`423`) | Nein | Nein | Nein | — |

---

## 6. Copy-Paste-Prompt zum Erstellen von `SidelineOS-calendar`

```text
Erstelle das offizielle SidelineOS-Plugin `SidelineOS-calendar` für `@sidelineos/plugin-sdk` v3.0 (SidelineOS Core 0.3.0) gemäß `/docs/handshakes/calendar-entity-slots-handshake.md`.

Anforderungen:
1. Manifest mit id: 'calendar', sdkVersion: '3.0', catalogCategory: 'organisation', navigation.section: 'organisation', scopes: ['user', 'space'], entityRoutes für 'event' und HomeWidget 'upcoming-events'.
2. Eigenes DB-Schema `plugin_calendar` (events mit optionaler RRULE, ical_feeds).
3. Im `user`-Scope (/me/calendar): Aggregierter Kalender über persönliche Termine + alle Spaces aus `ctx.memberSpaces` mit Space-Farbcodierung und Space-Filter.
4. Im `space`-Scope (/spaces/:spaceId/calendar): Monats-, Wochen- und Agenda-Ansicht, Termin-CRUD für SPACE_ADMIN/STAFF, iCal-Export (.ics) & widerrufbarer Abo-Feed.
5. Event-Detailseite (/spaces/:spaceId/calendar/event/:id), die `ctx.renderEntitySlots({ entityType: 'event', entityUri: ... })` einbettet, damit Attendance, Timetable, Video, Tendency und Stats nahtlos angedockt werden.
6. Implementiere `searchEntities` (max. 10 Treffer, performant über Index) für die globale Core-Suche (⌘K) und `ctx.metrics.increment(...)`.
7. Erstelle die Dokumentation exakt nach dem 4-Sektionen-Docs-as-Code-Standard inkl. `.github/workflows/sync-docs.yml`.
```
