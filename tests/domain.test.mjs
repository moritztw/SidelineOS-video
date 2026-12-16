import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { build } from 'esbuild';

const ROOT_DIR = path.resolve(import.meta.dirname, '..');

async function ladeTsModul(relPfad) {
  const res = await build({
    entryPoints: [path.join(ROOT_DIR, relPfad)],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'node',
    target: ['node22'],
    external: ['@sidelineos/plugin-sdk'],
  });
  const code = res.outputFiles[0].text;
  const b64 = Buffer.from(code, 'utf8').toString('base64');
  return import(`data:text/javascript;base64,${b64}`);
}

test('25-fps Frame-Quantisierung und exakter Auto-Stop ohne Vorab-Aufblitzen', async () => {
  const frameMod = await ladeTsModul('src/services/frameAndHotkeys.ts');

  assert.equal(frameMod.FRAME_MS, 40);
  assert.equal(frameMod.msZuFrameIndex(2000), 50);
  assert.equal(frameMod.frameIndexZuMs(50), 2000);
  assert.equal(frameMod.formatiereFrameTimecode(2080), '00:02.02');

  assert.equal(frameMod.hatExaktenFrameTreffer(1920, 50), false);
  assert.equal(frameMod.findeNaechstenAutoStopFrame(1920, [50]), null);
  assert.equal(frameMod.hatExaktenFrameTreffer(2000, 50), true);
  assert.equal(frameMod.findeNaechstenAutoStopFrame(2000, [50]), 50);
  assert.equal(frameMod.findeUeberfahrenenAutoStopFrame(1960, 2010, [50]), 50);
  assert.equal(frameMod.findeUeberfahrenenAutoStopFrame(1880, 1920, [50]), null);
});

test('Hotkey-Konfliktprüfung lehnt doppelte Tastenbelegung ab', async () => {
  const frameMod = await ladeTsModul('src/services/frameAndHotkeys.ts');
  const konflikt = frameMod.aktualisiereBenutzerHotkey(
    frameMod.STANDARD_HOTKEYS,
    'addNote',
    'Space'
  );
  assert.equal(konflikt.ok, false);
  assert.equal(konflikt.konfliktAktion, 'playPause');

  const erfolg = frameMod.aktualisiereBenutzerHotkey(
    frameMod.STANDARD_HOTKEYS,
    'addNote',
    'KeyM'
  );
  assert.equal(erfolg.ok, true);
  assert.equal(erfolg.belegung.addNote, 'KeyM');

  const migriert = frameMod.bereinigeHotkeyBelegung({
    markIn: 'KeyC',
    markOut: 'KeyO',
  });
  assert.equal(migriert.markCut, 'KeyC');
  assert.equal('markOut' in migriert, false);

  const rest = frameMod.berechneRestclipZeit(5000, 12000, 60000);
  assert.equal(rest.startMs, 12000);
  assert.equal(rest.geclamptAbsMs, 12000);
  assert.equal(rest.relativMs, 0);
  assert.equal(rest.dauerMs, 48000);
});

test('Tagging-Engine: Gain/Loss inkl. FLAG-Ausnahme & SDK-v3 SPACE_ADMIN-Wörterbuchschutz', async () => {
  const tagMod = await ladeTsModul('src/services/taggingEngine.ts');

  assert.equal(tagMod.berechneGainLoss(-25, -34, 'COMPLETE'), 9);
  assert.equal(tagMod.berechneGainLoss(-45, 45, 'COMPLETE'), 10);
  assert.equal(tagMod.berechneGainLoss(-25, -40, 'FLAG'), undefined);
  assert.equal(tagMod.berechneNeueFeldposition(-25, 15, 'FLAG'), undefined);

  const schema = tagMod.erstelleStandardTeamSchema('space-1');
  const gelernt = tagMod.ergaenzeTeamWoerterbuch(schema, 'off_form', 'Bunch Quads');
  assert.ok(gelernt.dictionary.off_form.includes('Bunch Quads'));

  const staffVersuch = tagMod.entferneWoerterbuchEintrag(
    gelernt,
    'off_form',
    'Bunch Quads',
    'STAFF'
  );
  assert.equal(staffVersuch.ok, false);

  const adminVersuch = tagMod.entferneWoerterbuchEintrag(
    gelernt,
    'off_form',
    'Bunch Quads',
    'SPACE_ADMIN'
  );
  assert.equal(adminVersuch.ok, true);
  assert.equal(adminVersuch.schema.dictionary.off_form.includes('Bunch Quads'), false);
});

test('sideline-bundle.json v1.0 Validierung & gefilterter CSV-Export', async () => {
  const bundleMod = await ladeTsModul('src/services/bundleSchema.ts');

  const gueltig = bundleMod.validiereSidelineBundle({
    schema_version: '1.0',
    reel: {
      title: 'vs. Berlin Rebels',
      category: 'GAME',
      event_date: '2026-11-14',
      visibility: 'TAG:Angriff',
    },
    angles: ['SIDELINE', 'ENDZONE'],
    plays: [
      {
        play_number: 1,
        sources: {
          SIDELINE: { file: 'sl_001.mp4', source_mode: 'CLIP_FILE', start_ms: 0, end_ms: 8400 },
          ENDZONE: { file: 'ez_001.mp4', start_ms: 0, end_ms: 8100 },
        },
        breakdown: { odk: 'O', down: 3, gn_ls: 7 },
      },
    ],
  });
  assert.equal(gueltig.ok, true);

  const ungueltig = bundleMod.validiereSidelineBundle({ schema_version: '2.0' });
  assert.equal(ungueltig.ok, false);

  const csv = bundleMod.konvertierePlaysZuCsv(
    [
      {
        id: 'p1',
        reelId: 'r1',
        playNumber: 1,
        sortOrder: 1,
        breakdown: { odk: 'O', down: 3, off_play: 'Geheim' },
        sources: {},
      },
    ],
    ['odk', 'down']
  );
  assert.equal(csv.includes('Geheim'), false);
  assert.match(csv, /^play_number,odk,down\n1,O,3$/);
});

test('Smart-Playlist Filterregeln (UND/ODER) & Sync-Lückenanalyse', async () => {
  const plMod = await ladeTsModul('src/services/smartPlaylistEngine.ts');
  const plays = [
    {
      id: 'p1',
      reelId: 'r1',
      playNumber: 1,
      sortOrder: 1,
      breakdown: { down: 3, distance: 8, result: 'COMPLETE' },
      sources: {
        SIDELINE: { id: 's1', angleCode: 'SIDELINE', sourceMode: 'CLIP_FILE', s3Key: 'a', fileName: 'a.mp4', fileSizeBytes: 1, startMs: 0, endMs: 5000, offsetMs: null },
      },
    },
    {
      id: 'p2',
      reelId: 'r1',
      playNumber: 2,
      sortOrder: 2,
      breakdown: { down: 1, distance: 10, result: 'INCOMPLETE' },
      sources: {
        SIDELINE: { id: 's2', angleCode: 'SIDELINE', sourceMode: 'CLIP_FILE', s3Key: 'b', fileName: 'b.mp4', fileSizeBytes: 1, startMs: 0, endMs: 5000, offsetMs: null },
        ENDZONE: { id: 'e2', angleCode: 'ENDZONE', sourceMode: 'CLIP_FILE', s3Key: 'c', fileName: 'c.mp4', fileSizeBytes: 1, startMs: 0, endMs: 5000, offsetMs: 250 },
      },
    },
  ];

  const treffer = plMod.filterePlaysNachRegeln(
    plays,
    [
      { id: '1', fieldKey: 'down', operator: 'equals', value: '3' },
      { id: '2', fieldKey: 'distance', operator: 'gte', value: '5' },
    ],
    'ALL'
  );
  assert.equal(treffer.length, 1);
  assert.equal(treffer[0].id, 'p1');

  const sync = plMod.analysierePlaySyncStatus(plays, ['SIDELINE', 'ENDZONE']);
  assert.deepEqual(sync[0].fehlendeWinkel, ['ENDZONE']);
  assert.equal(sync[1].hatOffset, true);
});

test('SDK v3.0 Backend: Space-Scope, 423 LOCKED, 409 ARCHIVED, 403 GUEST, Multi-Pool Tiering & Cross-Scope Copy', async () => {
  const { backendPlugin } = await import(path.join(ROOT_DIR, 'dist/server.mjs'));

  const deletedStorageObjects = [];
  const updatedBreakdowns = [];
  const emittedMetrics = [];
  const migrateCalls = [];
  const copyCalls = [];
  const presignCalls = [];

  const fakeDb = {
    schemaName: 'plugin_video',
    async query(sql, params = []) {
      if (sql.includes('FROM mod_video_media_reels') && sql.includes('WHERE id = $1')) {
        return {
          rows: [
            {
              id: 'reel-1',
              ref_count: 1,
              owner_club_id: 'space-root',
              owner_team_id: 'space-1',
              owner_space_id: 'space-1',
              owner_team_name: 'Seniors',
              owner_scope: 'space:space-1',
              created_by_user_id: 'u1',
              storage_prefix: 'spaces/space-1/video',
              storage_node_id: 'pool-hot',
              event_uri: 'sideline://calendar/event/evt-1',
              share_scope: 'SPACE_MEMBERS',
              club_wide_access_mode: 'READ_ONLY',
              total_size_bytes: 2048,
              created_by: 'u1',
              created_at: '2026-11-14T00:00:00Z',
            },
          ],
          rowCount: 1,
        };
      }
      if (sql.includes('FROM mod_video_team_reel_access') && sql.includes('WHERE reel_id = $1 AND team_id = $2')) {
        return {
          rows: [
            {
              id: 'acc-1',
              reel_id: 'reel-1',
              team_id: 'space-1',
              club_id: 'space-root',
              season: '2026',
              title: 'Secret Staff Tape',
              category: 'GAME',
              event_date: '2026-11-14',
              visibility: 'STAFF_ONLY',
              access_mode: 'OWNER',
              allowed_tags_json: [],
              shared_from_team_id: null,
              shared_from_team_name: null,
              allowed_fields_json: null,
              created_by: 'u1',
              created_at: '2026-11-14T00:00:00Z',
              updated_at: '2026-11-14T00:00:00Z',
            },
          ],
          rowCount: 1,
        };
      }
      if (sql.includes('FROM mod_video_team_reel_access a') && sql.includes('JOIN mod_video_media_reels m')) {
        return {
          rows: [
            {
              id: 'acc-1',
              reel_id: 'reel-1',
              team_id: 'space-1',
              club_id: 'space-root',
              season: '2026',
              title: 'Secret Staff Tape',
              category: 'GAME',
              event_date: '2026-11-14',
              visibility: 'STAFF_ONLY',
              access_mode: 'OWNER',
              allowed_tags_json: [],
              shared_from_team_id: null,
              shared_from_team_name: null,
              allowed_fields_json: null,
              created_by: 'u1',
              created_at: '2026-11-14T00:00:00Z',
              updated_at: '2026-11-14T00:00:00Z',
              owner_club_id: 'space-root',
              owner_team_id: 'space-1',
              owner_space_id: 'space-1',
              owner_team_name: 'Seniors',
              owner_scope: 'space:space-1',
              storage_node_id: 'pool-hot',
              event_uri: 'sideline://calendar/event/evt-1',
              share_scope: 'SPACE_MEMBERS',
              club_wide_access_mode: 'READ_ONLY',
              ref_count: 1,
              total_size_bytes: 2048,
            },
          ],
          rowCount: 1,
        };
      }
      if (sql.includes('FROM mod_video_plays') && sql.includes('ORDER BY sort_order')) {
        return {
          rows: [
            {
              id: 'play-1',
              reel_id: 'reel-1',
              play_number: 1,
              sort_order: 1,
              breakdown_json: { odk: 'O', down: 1 },
            },
          ],
          rowCount: 1,
        };
      }
      if (sql.includes('FROM mod_video_plays')) {
        return { rows: [{ play_count: 1, angle_code: 'SIDELINE' }], rowCount: 1 };
      }
      if (sql.includes('UPDATE mod_video_plays')) {
        updatedBreakdowns.push({ sql, params });
        return { rows: [], rowCount: 1 };
      }
      if (sql.includes('FROM mod_video_share_links')) {
        if (params[0] && String(params[0]).length > 0) {
          return {
            rows: [
              {
                id: 'shl-expired',
                team_id: 'space-1',
                access_id: 'acc-1',
                reel_id: 'reel-1',
                allowed_fields_json: ['odk'],
                include_metadata: true,
                expires_at: '2020-01-01T00:00:00.000Z',
                revoked_at: null,
              },
            ],
            rowCount: 1,
          };
        }
        return { rows: [], rowCount: 0 };
      }
      if (sql.includes('UPDATE mod_video_media_reels') && sql.includes('RETURNING ref_count')) {
        return { rows: [{ ref_count: 0 }], rowCount: 1 };
      }
      if (sql.includes('FROM mod_video_play_angles')) {
        return {
          rows: [
            {
              id: 'ang-1',
              play_id: 'play-1',
              angle_code: 'SIDELINE',
              source_mode: 'CLIP_FILE',
              s3_key: 'spaces/space-1/video/clip.mp4',
              file_name: 'clip.mp4',
              file_size_bytes: 2048,
              start_ms: 0,
              end_ms: 8000,
              offset_ms: null,
            },
          ],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 0 };
    },
  };

  const baseSpace = {
    id: 'space-1',
    parentSpaceId: 'space-root',
    rootSpaceId: 'space-root',
    depth: 1,
    slug: 'seniors',
    name: 'Seniors',
    kind: 'team',
    description: '',
    accentColor: '#D97706',
    visibility: 'org',
    joinPolicy: 'invite_only',
    memberListVisibility: 'members',
    status: 'ACTIVE',
    inheritParentAdmins: true,
    storageMode: 'own',
    storageNodeId: 'pool-hot',
    storageQuotaBytes: 10_000,
    storageUsedBytes: 1000,
    storageSoftLimitPercent: 80,
    speicher: {
      nodeId: 'pool-hot',
      usedBytes: 1000,
      quotaBytes: 10_000,
      softLimitPercent: 80,
      auslastungProzent: 10,
      softLimitErreicht: false,
      hardLimitErreicht: false,
    },
    metadata: {},
    createdAt: '2026-01-01T00:00:00Z',
  };

  const multipartCalls = { part: [], complete: [], abort: [] };

  const baseStorage = {
    prefix: 'spaces/space-1/video',
    async getSignedUploadUrl(params) {
      presignCalls.push(params);
      return {
        url: 'https://example.invalid/put',
        key: `spaces/space-1/video/${params.objectPath}`,
        expiresIn: 900,
        nodeId: params.targetNodeId ?? 'pool-hot',
      };
    },
    async getSignedDownloadUrl() {
      return { url: 'https://example.invalid/dl', key: 'k', expiresIn: 900 };
    },
    async deleteObject(objectPath, sizeBytes) {
      deletedStorageObjects.push({ objectPath, sizeBytes });
    },
    async getSignedMultipartPartUrl(params) {
      multipartCalls.part.push(params);
      return { url: 'https://example.invalid/part', partNumber: params.partNumber, expiresIn: 900 };
    },
    async completeMultipartUpload(params) {
      multipartCalls.complete.push(params);
      return { key: `spaces/space-1/video/${params.objectPath}`, etag: 'etag-1' };
    },
    async abortMultipartUpload(params) {
      multipartCalls.abort.push(params);
    },
    async listAvailablePools() {
      return [
        {
          nodeId: 'pool-hot',
          qualifiedNodeId: 'sys:pool-hot',
          driverId: 'local-nvme',
          label: 'Hot NVMe',
          poolType: 'system',
          ownerScope: 'system',
          status: 'ACTIVE',
          isDefault: true,
          isByo: false,
        },
        {
          nodeId: 'pool-cold',
          qualifiedNodeId: 'byo:space:space-1:pool-cold',
          driverId: 's3',
          label: 'Cold S3',
          poolType: 'byo',
          ownerScope: 'space:space-1',
          status: 'ACTIVE',
          isDefault: false,
          isByo: true,
        },
        {
          nodeId: 'pool-ro',
          qualifiedNodeId: 'byo:space:space-1:pool-ro',
          driverId: 's3',
          label: 'Legacy Archiv',
          poolType: 'byo',
          ownerScope: 'space:space-1',
          status: 'READONLY',
          isDefault: false,
          isByo: true,
        },
      ];
    },
    async migrateObjects(params) {
      migrateCalls.push(params);
      return {
        targetNodeId: params.targetNodeId,
        migratedCount: params.objectKeys.length,
        skippedCount: 0,
        failedCount: 0,
        bytesMoved: 2048,
        errors: [],
      };
    },
    async copyObjectsToScope(params) {
      copyCalls.push(params);
      return {
        targetOwnerScope: params.targetOwnerScope,
        targetNodeId: params.targetNodeId ?? 'pool-hot',
        copiedCount: params.items.length,
        failedCount: 0,
        bytesCopied: 2048,
        items: params.items.map((it) => ({
          sourceKey: it.sourceKey,
          targetKey: it.targetKey ?? it.sourceKey,
          sizeBytes: 2048,
          nodeId: params.targetNodeId ?? 'pool-hot',
        })),
        errors: [],
      };
    },
  };

  const memberCtx = {
    pluginId: 'video',
    manifest: backendPlugin.manifest,
    db: fakeDb,
    user: { uuid: 'm1', vollerName: 'Spieler', benutzername: 'm1', email: 'm1@x.de', istSysadmin: false },
    locale: 'de',
    activeScope: { type: 'space', id: 'space-1', spaceId: 'space-1' },
    space: baseSpace,
    effectiveRole: 'MEMBER',
    userTags: ['Angriff'],
    memberSpaces: [
      {
        spaceId: 'space-2',
        parentSpaceId: 'space-root',
        rootSpaceId: 'space-root',
        depth: 1,
        slug: 'u19',
        name: 'U19',
        kind: 'team',
        accentColor: '#2563EB',
        status: 'ACTIVE',
        effectiveRole: 'SPACE_ADMIN',
        tags: [],
      },
    ],
    isReadOnly: false,
    hasPermission: () => true,
    hasApprovedCapability: () => true,
    metrics: {
      async increment(key) {
        emittedMetrics.push(key);
      },
    },
    storage: baseStorage,
  };

  // 1. MEMBER sieht STAFF_ONLY-Reels nicht
  const listRes = await backendPlugin.handleRequest(
    { method: 'GET', path: '/reels', scope: 'space', params: {}, query: {}, body: null },
    memberCtx
  );
  assert.equal(listRes.status, 200);
  assert.equal(listRes.body.reels.length, 0);

  // 2. MEMBER darf keine Reels erstellen -> 403
  const postRes = await backendPlugin.handleRequest(
    { method: 'POST', path: '/reels', scope: 'space', params: {}, query: {}, body: { title: 'Test' } },
    memberCtx
  );
  assert.equal(postRes.status, 403);

  // 3. GUEST darf nicht schreiben -> 403 GUEST_READ_ONLY
  const guestCtx = { ...memberCtx, effectiveRole: 'GUEST', isReadOnly: true };
  const guestRes = await backendPlugin.handleRequest(
    { method: 'POST', path: '/reels', scope: 'space', params: {}, query: {}, body: { title: 'Guest' } },
    guestCtx
  );
  assert.equal(guestRes.status, 403);
  assert.equal(guestRes.body.code, 'GUEST_READ_ONLY');

  // 4. ARCHIVED Space blockiert Schreibzugriffe mit HTTP 409 SPACE_ARCHIVED
  const archivedStaffCtx = {
    ...memberCtx,
    effectiveRole: 'STAFF',
    isReadOnly: true,
    space: { ...baseSpace, status: 'ARCHIVED' },
  };
  const archivedRes = await backendPlugin.handleRequest(
    { method: 'POST', path: '/reels', scope: 'space', params: {}, query: {}, body: { title: 'Archiv' } },
    archivedStaffCtx
  );
  assert.equal(archivedRes.status, 409);
  assert.equal(archivedRes.body.code, 'SPACE_ARCHIVED');

  // 5. LOCKED Space blockiert Schreibzugriffe mit HTTP 423 SPACE_LOCKED
  const lockedStaffCtx = {
    ...memberCtx,
    effectiveRole: 'STAFF',
    isReadOnly: true,
    space: { ...baseSpace, status: 'LOCKED' },
    lockInfo: { ownerNode: 'sync-1', expiresAt: '2026-12-31T00:00:00Z' },
  };
  const lockedRes = await backendPlugin.handleRequest(
    { method: 'POST', path: '/reels', scope: 'space', params: {}, query: {}, body: { title: 'Lock' } },
    lockedStaffCtx
  );
  assert.equal(lockedRes.status, 423);
  assert.equal(lockedRes.body.code, 'SPACE_LOCKED');

  // 6. Ebene-2 Cross-Scope-Kopie (Datenrettung) mit Core-v0.3.0 targetOwnerScope
  const copyFromArchivedRes = await backendPlugin.handleRequest(
    {
      method: 'POST',
      path: '/reels/reel-1/storage/copy-to-scope',
      scope: 'space',
      params: {},
      query: {},
      body: {
        targetOwnerScope: 'space:space-2',
        targetTitle: 'Gerettetes Tape',
        includeBreakdown: true,
      },
    },
    archivedStaffCtx
  );
  assert.equal(copyFromArchivedRes.status, 201);
  assert.equal(copyFromArchivedRes.body.ok, true);
  assert.ok(copyFromArchivedRes.body.newReelId);
  assert.equal(copyCalls.length, 1);
  assert.equal(copyCalls[0].targetOwnerScope, 'space:space-2');
  assert.equal(copyFromArchivedRes.body.copyResult.copiedCount, 1);

  // 7. Multi-Pool Presign reicht targetNodeId, entityUri und sizeBytes weiter
  const staffCtx = { ...memberCtx, effectiveRole: 'STAFF' };
  const presignRes = await backendPlugin.handleRequest(
    {
      method: 'POST',
      path: '/storage/presign-upload',
      scope: 'space',
      params: {},
      query: {},
      body: {
        objectPath: 'reels/test.mp4',
        contentType: 'video/mp4',
        fileSizeBytes: 1234,
        targetNodeId: 'pool-cold',
        entityUri: 'sideline://video/reel/reel-1',
      },
    },
    staffCtx
  );
  assert.equal(presignRes.status, 200);
  assert.equal(presignCalls[0].targetNodeId, 'pool-cold');
  assert.equal(presignCalls[0].entityUri, 'sideline://video/reel/reel-1');
  assert.equal(presignCalls[0].sizeBytes, 1234);

  // 7b. Multipart-Folgeschritte (part, complete, abort) reichen targetNodeId weiter
  const mpPartRes = await backendPlugin.handleRequest(
    {
      method: 'POST',
      path: '/storage/multipart/part',
      scope: 'space',
      params: {},
      query: {},
      body: { objectPath: 'reels/big.mp4', uploadId: 'up-1', partNumber: 1, targetNodeId: 'pool-cold' },
    },
    staffCtx
  );
  assert.equal(mpPartRes.status, 200);
  assert.equal(multipartCalls.part[0].targetNodeId, 'pool-cold');

  const mpCompleteRes = await backendPlugin.handleRequest(
    {
      method: 'POST',
      path: '/storage/multipart/complete',
      scope: 'space',
      params: {},
      query: {},
      body: {
        objectPath: 'reels/big.mp4',
        uploadId: 'up-1',
        parts: [{ partNumber: 1, etag: 'e1' }],
        targetNodeId: 'pool-cold',
      },
    },
    staffCtx
  );
  assert.equal(mpCompleteRes.status, 200);
  assert.equal(multipartCalls.complete[0].targetNodeId, 'pool-cold');

  const mpAbortRes = await backendPlugin.handleRequest(
    {
      method: 'POST',
      path: '/storage/multipart/abort',
      scope: 'space',
      params: {},
      query: {},
      body: { objectPath: 'reels/big.mp4', uploadId: 'up-1', targetNodeId: 'pool-cold' },
    },
    staffCtx
  );
  assert.equal(mpAbortRes.status, 200);
  assert.equal(multipartCalls.abort[0].targetNodeId, 'pool-cold');

  // 8. Ebene-1 In-Scope Pool-Tiering (migrateObjects mit cleanupDelayMinutes + entityUri)
  const migrateRes = await backendPlugin.handleRequest(
    {
      method: 'POST',
      path: '/reels/reel-1/storage/migrate',
      scope: 'space',
      params: {},
      query: {},
      body: { targetNodeId: 'pool-cold', cleanupDelayMinutes: 15 },
    },
    staffCtx
  );
  assert.equal(migrateRes.status, 200);
  assert.equal(migrateRes.body.ok, true);
  assert.equal(migrateRes.body.storageNodeId, 'pool-cold');
  assert.equal(migrateRes.body.result.migratedCount, 1);
  assert.equal(migrateCalls.length, 1);
  assert.deepEqual(migrateCalls[0].objectKeys, ['clip.mp4']);
  assert.equal(migrateCalls[0].cleanupDelayMinutes, 15);
  assert.equal(migrateCalls[0].entityUri, 'sideline://video/reel/reel-1');
  assert.ok(emittedMetrics.includes('storage_migrated'));

  // 9. Storage-Quota-Überschreitung liefert HTTP 413
  const quotaCtx = {
    ...staffCtx,
    storage: {
      ...baseStorage,
      async getSignedUploadUrl() {
        const err = new Error('Storage quota exceeded');
        err.status = 413;
        throw err;
      },
    },
  };
  const quotaRes = await backendPlugin.handleRequest(
    {
      method: 'POST',
      path: '/storage/presign-upload',
      scope: 'space',
      params: {},
      query: {},
      body: { objectPath: 'huge.mp4', contentType: 'video/mp4', fileSizeBytes: 999999999 },
    },
    quotaCtx
  );
  assert.equal(quotaRes.status, 413);

  // 10. Bulk Hudl CSV Breakdown Import (#9) aktualisiert Plays
  const importRes = await backendPlugin.handleRequest(
    {
      method: 'POST',
      path: '/reels/reel-1/breakdown-import',
      scope: 'space',
      params: {},
      query: {},
      body: {
        playPatches: [{ playId: 'p1', playNumber: 1, breakdown: { odk: 'O', off_form: 'Trips' } }],
        newCustomFields: [],
      },
    },
    staffCtx
  );
  assert.equal(importRes.status, 200);
  assert.equal(importRes.body.updatedPlays, 1);
  assert.equal(updatedBreakdowns.length, 1);

  // 11. Abgelaufener öffentlicher Share-Link liefert 410
  const pubRes = await backendPlugin.handlePublicRequest(
    { method: 'GET', path: '/share/expired-token', query: {}, body: null },
    fakeDb,
    { pluginId: 'video', manifest: backendPlugin.manifest }
  );
  assert.equal(pubRes.status, 410);

  // 12. Staff löscht Reel -> ref_count 0 -> ctx.storage.deleteObject wird aufgerufen
  const delRes = await backendPlugin.handleRequest(
    { method: 'DELETE', path: '/reels/reel-1', scope: 'space', params: {}, query: {}, body: null },
    staffCtx
  );
  assert.equal(delRes.status, 200);
  assert.equal(deletedStorageObjects.length, 1);
  assert.equal(deletedStorageObjects[0].objectPath, 'clip.mp4');
  assert.equal(deletedStorageObjects[0].sizeBytes, 2048);
});
