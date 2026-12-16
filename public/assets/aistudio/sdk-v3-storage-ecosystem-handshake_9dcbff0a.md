# Architektur-Handshake: Storage-Ökosystem für SDK v3.0 (Multi-Pool & 2-Ebenen-Migration)

> **Absender:** `SidelineOS-storage` (`v0.3.0`, `@sidelineos/plugin-sdk` v3.0)  
> **Empfänger:** `SidelineOS-storage-s3`, `SidelineOS-core` (`@sidelineos/plugin-sdk` v3.0) und Fach-Plugins (`video`, `playbook`, `pdfme`, …)  
> **Status in `SidelineOS-core`:** **Umgesetzt & verifiziert** (SDK-Vertrag, `StorageBroker`, Plugin-Gateway `/_storage/*`, Unit- & Integrationstests)

---

## Umgesetzte Erweiterungen in `SidelineOS-core` (Teil B)

### 1. `@sidelineos/plugin-sdk` (`src/sdk/plugin.ts`)
- **Multi-Pool-Upload-Parameter (`StoragePresignUploadParams` & `initiateMultipartUpload`):**
  - `sizeBytes?: number` (Alias zu `fileSizeBytes`)
  - `targetNodeId?: string` (gezielte Auswahl eines System-, eigenen BYO- oder geerbten Eltern-BYO-Pools)
  - `entityUri?: string` (optionale Verknüpfung mit der zentralen Objekt-Standort-Registry `storage_object_locations`)
  - Rückgabe von `getSignedUploadUrl`: `{ url, key, objectPath, expiresIn, nodeId }` (100 % abwärtskompatibel über `key` und `objectPath`).
- **Neue Methoden auf `PluginStorageScope` (`ctx.storage`):**
  - `listAvailablePools(): Promise<ScopePoolSummary[]>`
  - `getObjectLocations(params?: { objectKeys?: string[]; entityUri?: string; prefix?: string }): Promise<ObjectLocation[]>`
  - `migrateObjects(params: MigrateScopeObjectsParams): Promise<MigrateScopeObjectsResult>` *(Ebene 1 – In-Scope-Tiering)*
  - `copyObjectsToScope(params: CopyScopeObjectsParams): Promise<CopyScopeObjectsResult>` *(Ebene 2 – Cross-Scope-Kopie)*
- **Optionale Provider-Hooks auf `StorageProviderAdapter`:**
  - Erweiterte Metadaten auf `presignUpload` / `initiateMultipartUpload` (`ownerScope`, `pluginId`, `entityUri`, `sizeBytes`)
  - `resolveObjectLocations(params)`
  - `migrateObjects(params)`
  - `copyObjectsAcrossScopes(params)`

### 2. Sicherheits- & Quota-Durchsetzung im `StorageBroker` (`src/server/gateway/storageBroker.ts`)
- **Node-Scope-Isolation:** `targetNodeId` wird strikt gegen `system`, den eigenen Scope (`space:<id>` / `user:<uuid>`) bzw. den geerbten Eltern-Pool (`space:<poolSpaceId>`) geprüft. Fremde BYO-Nodes werden mit `403 STORAGE_NODE_SCOPE_MISMATCH`, schreibgeschützte/`DRAINING`-Nodes mit `409 STORAGE_NODE_UNAVAILABLE` abgewiesen.
- **Präfix- & Traversal-Schutz:** Alle `objectKeys`, `prefix`-Filter sowie `sourceKey`/`targetKey` bei Cross-Scope-Kopien werden strikt auf das jeweilige Plugin-Präfix normalisiert.
- **Ebene 1 (`migrateObjects`):** Erfordert Schreibberechtigung (`SPACE_ADMIN`/`STAFF` bzw. eigener User-Scope) und aktiven Space (`409 SPACE_ARCHIVED` / `423 SPACE_LOCKED`).
- **Ebene 2 (`copyObjectsToScope`):**
  - Darf aus `ARCHIVED`/`LOCKED` Quell-Spaces herauslesen (z. B. Saison-Archiv → persönlicher Speicher).
  - Prüft im Ziel-Scope strikt Plugin-Permission (`storage:user-rw` / `storage:space-rw`), Benutzeridentität (nur eigener User-Scope), Space-Rolle (`SPACE_ADMIN`/`STAFF`), Modul-Aktivierung, `ARCHIVED`/`LOCKED`-Sperre, Ziel-Node-Scope sowie Ziel-Quota (`413 STORAGE_QUOTA_EXCEEDED`) und bucht `bytesCopied` bei System-Pools automatisch auf die Ziel-Quota (sofern nicht `quotaAlreadyUpdated: true`).

### 3. Plugin-Gateway-Subrouten (`src/server/routes/pluginGateway.ts`)
Unter `/api/v3/plugins/:pluginId/spaces/:spaceId/_storage/*` sowie `/api/v3/plugins/:pluginId/me/_storage/*`:
- `GET /_storage/pools` *(lesend, auch bei `ARCHIVED`/`LOCKED`)*
- `POST /_storage/locations` *(lesend, auch bei `ARCHIVED`/`LOCKED`)*
- `POST /_storage/presign-upload` *(inkl. `sizeBytes`, `targetNodeId`, `entityUri`)*
- `POST /_storage/multipart/init` *(inkl. `sizeBytes`, `targetNodeId`, `entityUri`)*
- `POST /_storage/migrate` *(Ebene 1, schreibgeschützt)*
- `POST /_storage/copy-to-scope` *(Ebene 2, lesend auf Quelle, Ziel-Prüfung im `StorageBroker`)*
