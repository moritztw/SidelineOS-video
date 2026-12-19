import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import zlib from 'node:zlib';
import { build as esbuild } from 'esbuild';

const ROOT_DIR = path.resolve(import.meta.dirname, '..');

async function ladeTsModul(relPfad) {
  const res = await esbuild({
    entryPoints: [path.join(ROOT_DIR, relPfad)],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'node',
    target: ['node22'],
    external: ['@sidelineos/plugin-sdk'],
  });
  const code = res.outputFiles[0].text;
  const dataUrl = `data:text/javascript;base64,${Buffer.from(code, 'utf8').toString('base64')}`;
  return import(dataUrl);
}

const RESERVIERTE_PLUGIN_IDS = new Set([
  'hub',
  'settings',
  'settings-hub',
  'team-settings',
  'sysadmin',
  'invite',
  'share',
  'auth',
  'login',
  'api',
  'plugins',
]);

const GUELTIGE_V3_PERMISSIONS = new Set([
  'db:plugin-schema',
  'storage:user-rw',
  'storage:space-rw',
  'share:public-links',
  'grants:manage',
  'metrics:emit',
  'notifications:send',
  'notifications:channel',
  'theme:presets',
  'ui:home-widget',
  'ui:profile-tab',
  'ui:entity-slot',
  'ui:entity-embed',
  'entities:data-export',
  'ui:account-panel',
  'ui:space-panel',
  'ui:system-panel',
  'public:routes',
]);

const GUELTIGE_ICONS = new Set([
  'film',
  'book-open',
  'clipboard-check',
  'layers',
  'puzzle',
  'calendar',
]);

test('plugin.json erfüllt alle Validierungsregeln von SidelineOS-Core SDK v3.0 (id: video, tactics, entities)', async () => {
  const raw = await fs.readFile(path.join(ROOT_DIR, 'plugin.json'), 'utf8');
  const manifest = JSON.parse(raw);

  assert.equal(manifest.id, 'video');
  assert.match(manifest.id, /^[a-z0-9][a-z0-9-]{1,46}[a-z0-9]$/);
  assert.equal(RESERVIERTE_PLUGIN_IDS.has(manifest.id), false);
  assert.ok(manifest.name.trim().length > 0);
  assert.match(manifest.version, /^3\.0\.\d+/);
  assert.equal(manifest.sdkVersion, '3.0');
  assert.equal(manifest.minCoreVersion, '0.3.0');
  assert.equal(manifest.catalogCategory, 'tactics');
  assert.equal(manifest.storagePrefix, 'video');
  assert.ok(GUELTIGE_ICONS.has(manifest.icon));
  assert.ok(Array.isArray(manifest.permissions));
  assert.ok(manifest.permissions.includes('storage:user-rw'));
  assert.ok(manifest.permissions.includes('storage:space-rw'));
  assert.ok(manifest.permissions.includes('grants:manage'));
  assert.ok(manifest.permissions.includes('metrics:emit'));
  assert.equal(manifest.permissions.includes('ui:entity-slot'), false);
  assert.ok(manifest.permissions.includes('ui:entity-embed'));
  assert.ok(manifest.permissions.includes('entities:data-export'));
  for (const perm of manifest.permissions) {
    assert.ok(GUELTIGE_V3_PERMISSIONS.has(perm), `Unbekannte SDK-v3-Permission: ${perm}`);
  }
  assert.ok(Array.isArray(manifest.entities) && manifest.entities.length === 3);
  const reelEntity = manifest.entities.find((e) => e.type === 'reel' && e.kind === 'item');
  const clipEntity = manifest.entities.find((e) => e.type === 'clip' && e.kind === 'item');
  const presetEntity = manifest.entities.find(
    (e) => e.type === 'preset' && e.presetId === 'latest-edited-video' && e.kind === 'preset'
  );
  assert.ok(reelEntity && reelEntity.supportsLiveSync === true);
  assert.deepEqual(reelEntity.modes, ['chip', 'card', 'embed', 'stage']);
  assert.deepEqual(reelEntity.dataSchemas, ['sideline.play-dataset.v1']);
  assert.equal(reelEntity.quickCreate?.routeSegment, 'upload');
  assert.ok(clipEntity && clipEntity.supportsLiveSync === true);
  assert.ok(presetEntity && presetEntity.defaultPinned === true);
  assert.deepEqual(presetEntity.allowedSubjectModes, ['space', 'viewer', 'pin_creator', 'member']);
  assert.equal(presetEntity.defaultSubjectMode, 'space');

  assert.equal(manifest.navigation.surface, 'app');
  assert.equal(manifest.navigation.section, 'tactics');
  assert.deepEqual(manifest.navigation.scopes, ['user', 'space']);
  assert.ok(Array.isArray(manifest.navigation.sidebarGroups) && manifest.navigation.sidebarGroups.length >= 3);
  assert.ok(Array.isArray(manifest.navigation.settingsPanels) && manifest.navigation.settingsPanels.length === 3);
  assert.equal(manifest.entitySlots, undefined);
  assert.ok(
    Array.isArray(manifest.entityRoutes) &&
      manifest.entityRoutes.some(
        (r) => r.entityType === 'reel' && r.routeSegment === 'film-room' && r.paramKey === 'reelId'
      ) &&
      manifest.entityRoutes.some(
        (r) => r.entityType === 'clip' && r.routeSegment === 'film-room' && r.paramKey === 'clipId'
      )
  );
  assert.match(manifest.repositoryUrl, /^https:\/\/github\.com\/[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/);
});

test('dist/client.js, dist/client.css, dist/server.mjs und dist/assets/demo-sample.mp4 erfüllen SDK-v3.0-Verträge', async () => {
  const clientCode = await fs.readFile(path.join(ROOT_DIR, 'dist/client.js'), 'utf8');
  const clientCss = await fs.readFile(path.join(ROOT_DIR, 'dist/client.css'), 'utf8');
  const sdkDts = await fs.readFile(path.join(ROOT_DIR, 'src/sdk.d.ts'), 'utf8');
  const demoMp4 = await fs.readFile(path.join(ROOT_DIR, 'dist/assets/demo-sample.mp4'));
  const serverMod = await import(pathToFileURL(path.join(ROOT_DIR, 'dist/server.mjs')).href);

  // Sicherstellen, dass KEIN konkurrierendes dist/server.js erzeugt wurde (#12)
  await assert.rejects(fs.access(path.join(ROOT_DIR, 'dist/server.js')));

  // MP4-Header prüfen (ftyp-Box in den ersten 12 Bytes)
  assert.ok(demoMp4.length > 10_000, 'Demo-MP4 muss eine echte kompakte Videodatei sein');
  assert.equal(demoMp4.subarray(4, 8).toString('ascii'), 'ftyp');

  assert.match(clientCode, /from\s+["']@sidelineos\/plugin-sdk["']/);
  assert.match(clientCode, /from\s+["']react\/jsx-runtime["']/);
  assert.doesNotMatch(clientCode, /dangerouslySetInnerHTML/);
  assert.match(clientCode, /export\s*\{[\s\S]*default[\s\S]*\}/);
  assert.doesNotMatch(clientCode, /\bEntitySlot\b/);
  assert.match(clientCode, /EntityEmbed/);
  assert.equal(typeof (serverMod.backendPlugin ?? serverMod.default).listPickableEntities, 'function');
  assert.equal(typeof (serverMod.backendPlugin ?? serverMod.default).resolveEntities, 'function');
  assert.equal(typeof (serverMod.backendPlugin ?? serverMod.default).exportEntityData, 'function');
  assert.match(clientCode, /bg-sl-surface/);
  assert.match(clientCode, /text-sl-heading/);
  assert.match(clientCode, /bg-sl-accent/);
  assert.match(clientCode, /text-sl-accent-contrast/);

  // SDK v3.0 Typ-Verträge in src/sdk.d.ts
  assert.match(sdkDts, /export interface PluginManifest/);
  assert.match(sdkDts, /export interface SpaceKontext/);
  assert.match(sdkDts, /export interface PluginStorageScope/);
  assert.match(sdkDts, /export interface PluginGrantsScope/);
  assert.match(sdkDts, /export interface PluginMetricsScope/);
  assert.match(sdkDts, /export interface PluginEntitySlotProps/);
  assert.match(sdkDts, /storage:space-rw/);
  assert.match(sdkDts, /grants:manage/);

  assert.ok(clientCss.length > 100);
  assert.match(clientCss, /\.sideline-video-root\s*\{[\s\S]*?\.grid-cols-1\s*\{/);
  assert.match(clientCss, /var\(--sl-bg-surface\)/);
  assert.match(clientCss, /var\(--sl-text-primary\)/);
  assert.match(clientCss, /var\(--sl-accent\)/);
  assert.doesNotMatch(clientCss, /:root\b/);
  assert.doesNotMatch(clientCss, /@layer\s+utilities/);
  assert.doesNotMatch(clientCss, /^\.(grid-cols-1|hidden|block|sticky|flex|grid)\s*\{/m);

  const backend = serverMod.backendPlugin ?? serverMod.default;
  assert.equal(backend.manifest.id, 'video');
  assert.equal(backend.manifest.sdkVersion, '3.0');
  assert.equal(typeof backend.handleRequest, 'function');
  assert.equal(typeof backend.handlePublicRequest, 'function');
  assert.equal(typeof backend.searchEntities, 'function');
  assert.equal(backend.migrations.length, 5);
});

test('Issue #12: dist/server.mjs lässt sich isoliert ohne package.json im Zielverzeichnis laden', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'sideline-video-isolated-'));
  try {
    const zielPfad = path.join(tmpDir, 'server.mjs');
    await fs.copyFile(path.join(ROOT_DIR, 'dist/server.mjs'), zielPfad);
    const mod = await import(`${pathToFileURL(zielPfad).href}?t=${Date.now()}`);
    const backend = mod.backendPlugin ?? mod.default;
    assert.ok(backend, 'Backend-Handler muss als benannter oder Default-Export vorliegen');
    assert.equal(backend.manifest.id, 'video');
    assert.equal(typeof backend.handleRequest, 'function');
    assert.equal(typeof backend.handlePublicRequest, 'function');
    assert.equal(typeof backend.searchEntities, 'function');
    assert.equal(backend.migrations.length, 5);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('Migrations-Checksummen 001–004 bleiben stabil und 005 ist additiv-idempotent', async () => {
  const shaPrefix = async (relPfad) => {
    const buf = await fs.readFile(path.join(ROOT_DIR, relPfad));
    return crypto.createHash('sha256').update(buf).digest('hex').slice(0, 12);
  };

  assert.equal(await shaPrefix('migrations/001_video_schema.sql'), '931d82225db8');
  assert.equal(await shaPrefix('migrations/002_video_annotations_and_sharing.sql'), '8e90726dd7bd');
  assert.equal(await shaPrefix('migrations/003_sdk_v2_club_sharing_and_seasons.sql'), '1e6a5345bc23');

  const mig4 = await fs.readFile(
    path.join(ROOT_DIR, 'migrations/004_ownership_shares_and_user_scope.sql'),
    'utf8'
  );
  assert.match(mig4, /ADD COLUMN IF NOT EXISTS created_by_user_id/);
  assert.match(mig4, /CREATE TABLE IF NOT EXISTS mod_video_shares/);

  const mig5 = await fs.readFile(
    path.join(ROOT_DIR, 'migrations/005_sdk_v3_unified_spaces_and_slots.sql'),
    'utf8'
  );
  assert.match(mig5, /ADD COLUMN IF NOT EXISTS event_uri/);
  assert.match(mig5, /ADD COLUMN IF NOT EXISTS storage_node_id/);
  assert.match(mig5, /ADD COLUMN IF NOT EXISTS allowed_tags_json/);
  assert.match(mig5, /ADD COLUMN IF NOT EXISTS expires_at/);
  assert.match(mig5, /ADD COLUMN IF NOT EXISTS core_grant_id/);

  // Sicherstellen, dass jede per ALTER TABLE / UPDATE / CREATE INDEX referenzierte Tabelle zuvor per CREATE TABLE erstellt wurde
  const migDateien = [
    'migrations/001_video_schema.sql',
    'migrations/002_video_annotations_and_sharing.sql',
    'migrations/003_sdk_v2_club_sharing_and_seasons.sql',
    'migrations/004_ownership_shares_and_user_scope.sql',
    'migrations/005_sdk_v3_unified_spaces_and_slots.sql',
  ];
  const erstellteTabellen = new Set();
  for (const datei of migDateien) {
    const sql = await fs.readFile(path.join(ROOT_DIR, datei), 'utf8');
    for (const m of sql.matchAll(/CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([a-z_][a-z0-9_]*)/gi)) {
      erstellteTabellen.add(m[1].toLowerCase());
    }
    for (const m of sql.matchAll(/(?:ALTER\s+TABLE|UPDATE|CREATE\s+(?:UNIQUE\s+)?INDEX\s+(?:IF\s+NOT\s+EXISTS\s+)?[a-z_][a-z0-9_]*\s+ON)\s+([a-z_][a-z0-9_]*)/gi)) {
      const tabelle = m[1].toLowerCase();
      assert.ok(
        erstellteTabellen.has(tabelle),
        `${datei} referenziert unbekannte Tabelle "${tabelle}" (bekannt: ${Array.from(erstellteTabellen).join(', ')})`
      );
    }
  }
});

test('Release-Packaging erzeugt valides USTAR video.tar.gz mit plugin.json, dist/ und 5 migrations/', async () => {
  const { erzeugeTarGzBuffer } = await import(pathToFileURL(path.join(ROOT_DIR, 'scripts/pack.mjs')).href);

  const manifestBuf = await fs.readFile(path.join(ROOT_DIR, 'plugin.json'));
  const demoBuf = await fs.readFile(path.join(ROOT_DIR, 'dist/assets/demo-sample.mp4'));
  const clientBuf = await fs.readFile(path.join(ROOT_DIR, 'dist/client.js'));
  const cssBuf = await fs.readFile(path.join(ROOT_DIR, 'dist/client.css'));
  const serverBuf = await fs.readFile(path.join(ROOT_DIR, 'dist/server.mjs'));
  const mig1Buf = await fs.readFile(path.join(ROOT_DIR, 'migrations/001_video_schema.sql'));
  const mig2Buf = await fs.readFile(path.join(ROOT_DIR, 'migrations/002_video_annotations_and_sharing.sql'));
  const mig3Buf = await fs.readFile(path.join(ROOT_DIR, 'migrations/003_sdk_v2_club_sharing_and_seasons.sql'));
  const mig4Buf = await fs.readFile(path.join(ROOT_DIR, 'migrations/004_ownership_shares_and_user_scope.sql'));
  const mig5Buf = await fs.readFile(path.join(ROOT_DIR, 'migrations/005_sdk_v3_unified_spaces_and_slots.sql'));

  const gz = erzeugeTarGzBuffer({
    'plugin.json': manifestBuf,
    'dist/assets/demo-sample.mp4': demoBuf,
    'dist/client.css': cssBuf,
    'dist/client.js': clientBuf,
    'dist/server.mjs': serverBuf,
    'migrations/001_video_schema.sql': mig1Buf,
    'migrations/002_video_annotations_and_sharing.sql': mig2Buf,
    'migrations/003_sdk_v2_club_sharing_and_seasons.sql': mig3Buf,
    'migrations/004_ownership_shares_and_user_scope.sql': mig4Buf,
    'migrations/005_sdk_v3_unified_spaces_and_slots.sql': mig5Buf,
  });

  const sha = crypto.createHash('sha256').update(gz).digest('hex');
  assert.match(sha, /^[a-f0-9]{64}$/);

  const tar = zlib.gunzipSync(gz);
  const eintraege = [];
  let offset = 0;
  while (offset + 512 <= tar.length) {
    const header = tar.subarray(offset, offset + 512);
    offset += 512;
    if (header.every((b) => b === 0)) break;

    const name = header.subarray(0, 100).toString('utf8').replace(/\0.*$/, '');
    const size = Number.parseInt(
      header.subarray(124, 136).toString('utf8').replace(/\0.*$/, '').trim(),
      8
    );
    const typeflag = String.fromCharCode(header[156]);
    assert.equal(typeflag, '0');
    assert.equal(name.includes('..'), false);
    assert.equal(name.startsWith('/'), false);
    eintraege.push(name);
    offset += Math.ceil(size / 512) * 512;
  }

  assert.deepEqual(eintraege, [
    'plugin.json',
    'dist/assets/demo-sample.mp4',
    'dist/client.css',
    'dist/client.js',
    'dist/server.mjs',
    'migrations/001_video_schema.sql',
    'migrations/002_video_annotations_and_sharing.sql',
    'migrations/003_sdk_v2_club_sharing_and_seasons.sql',
    'migrations/004_ownership_shares_and_user_scope.sql',
    'migrations/005_sdk_v3_unified_spaces_and_slots.sql',
  ]);
});

test('Hotkeys (#3): Scoped Konfliktprüfung, Modifier-Kombinationen & Clip-Start-Logik', async () => {
  const mod = await ladeTsModul('src/services/frameAndHotkeys.ts');

  assert.equal(mod.normalisiereTaste('ctrl+shift+arrowleft'), 'Ctrl+Shift+ArrowLeft');
  assert.equal(mod.formatiereHotkeyAnzeige('Ctrl+Shift+KeyB'), 'Strg + Shift + B');
  assert.equal(
    mod.matchesHotkeyEvent({ code: 'KeyB', ctrlKey: true, shiftKey: true }, 'Ctrl+Shift+KeyB'),
    true
  );
  assert.equal(
    mod.matchesHotkeyEvent({ code: 'KeyB', ctrlKey: false, shiftKey: false }, 'Ctrl+Shift+KeyB'),
    false
  );
  assert.equal(mod.kombinationAusKeyboardEvent({ code: 'ShiftLeft', shiftKey: true }), null);

  assert.equal(mod.habenHotkeyKonfliktScope('toggleDraw', 'markCut'), false);
  assert.equal(mod.habenHotkeyKonfliktScope('playPause', 'markCut'), true);
  assert.equal(mod.habenHotkeyKonfliktScope('toggleDraw', 'toggleBreakdownOverlay'), true);

  const okShared = mod.aktualisiereBenutzerHotkey(mod.STANDARD_HOTKEYS, 'markCut', 'KeyD');
  assert.equal(okShared.ok, true);
  assert.equal(okShared.belegung.markCut, 'KeyD');

  const konfliktGlobal = mod.aktualisiereBenutzerHotkey(mod.STANDARD_HOTKEYS, 'markCut', 'Space');
  assert.equal(konfliktGlobal.ok, false);
  assert.equal(konfliktGlobal.konfliktAktion, 'playPause');

  assert.deepEqual(mod.berechnePrevPlayOderClipStart(400, 2), { aktion: 'clipStart', zielMs: 0 });
  assert.deepEqual(mod.berechnePrevPlayOderClipStart(0, 2), { aktion: 'prevPlay', zielIndex: 1 });
  assert.deepEqual(mod.berechnePrevPlayOderClipStart(0, 0), { aktion: 'clipStart', zielMs: 0 });
});

test('SDK v3.0 Anmerkungs-Sichtbarkeit: TAG:*, Legacy-Normalisierung, strikte PRIVATE-Isolation & entkoppelte Farben', async () => {
  const mod = await ladeTsModul('src/services/annotationVisibility.ts');

  // Legacy-Normalisierung auf TAG:* & Standard-Werte
  assert.equal(mod.normalisiereSichtbarkeit('COACHES_ONLY'), 'STAFF_ONLY');
  assert.equal(mod.normalisiereSichtbarkeit('ALL_PLAYERS'), 'ALL_MEMBERS');
  assert.equal(mod.normalisiereSichtbarkeit('UNIT_OFFENSE'), 'TAG:Offense');
  assert.equal(mod.normalisiereSichtbarkeit('GROUP:Angriff'), 'TAG:Angriff');
  assert.equal(mod.normalisiereSichtbarkeit('TAG:Torwart'), 'TAG:Torwart');
  assert.equal(mod.normalisiereSichtbarkeit('PRIVATE'), 'PRIVATE');

  // Sportartagnostisch: freie Zeichenfarben sind nicht an Sichtbarkeit gekoppelt
  assert.ok(Array.isArray(mod.FREIE_ZEICHENFARBEN) && mod.FREIE_ZEICHENFARBEN.length >= 6);
  assert.deepEqual(mod.STANDARD_GRUPPEN_FARBEN, []);

  // Strikte PRIVATE-Isolation: selbst SPACE_ADMIN sieht fremde PRIVATE-Notizen NICHT
  assert.equal(
    mod.istAnmerkungFuerBenutzerSichtbar('PRIVATE', 'MEMBER', [], true, 'user-a', 'user-a'),
    true
  );
  assert.equal(
    mod.istAnmerkungFuerBenutzerSichtbar('PRIVATE', 'SPACE_ADMIN', [], true, 'user-a', 'user-admin'),
    false
  );
  assert.equal(
    mod.istAnmerkungFuerBenutzerSichtbar('PRIVATE', 'STAFF', [], false, 'user-a', 'user-coach'),
    false
  );

  // Space-Rollen & sportartagnostische userTags
  assert.equal(mod.istAnmerkungFuerBenutzerSichtbar('STAFF_ONLY', 'STAFF', [], true), true);
  assert.equal(mod.istAnmerkungFuerBenutzerSichtbar('STAFF_ONLY', 'SPACE_ADMIN', [], true), true);
  assert.equal(mod.istAnmerkungFuerBenutzerSichtbar('STAFF_ONLY', 'MEMBER', ['Angriff'], true), false);
  assert.equal(mod.istAnmerkungFuerBenutzerSichtbar('STAFF_ONLY', 'GUEST', ['Angriff'], true), false);
  assert.equal(mod.istAnmerkungFuerBenutzerSichtbar('TAG:Angriff', 'MEMBER', ['Angriff'], true), true);
  assert.equal(mod.istAnmerkungFuerBenutzerSichtbar('TAG:Abwehr', 'MEMBER', ['Angriff'], true), false);
  assert.equal(mod.istAnmerkungFuerBenutzerSichtbar('ALL_MEMBERS', 'MEMBER', [], true), true);
  assert.equal(mod.istAnmerkungFuerBenutzerSichtbar('ALL_MEMBERS', 'GUEST', [], true), true);

  const elements = [
    { id: '1', type: 'arrow', color: '#EF4444', strokeWidth: 0.0028, visibility: 'STAFF_ONLY', authorUuid: 'u-hc', authorName: 'HC', start: { x: 0, y: 0 }, end: { x: 1, y: 1 } },
    { id: '2', type: 'block_line', color: '#FACC15', strokeWidth: 0.004, visibility: 'TAG:Angriff', authorUuid: 'u-oc', authorName: 'OC', start: { x: 0, y: 0 }, end: { x: 1, y: 1 } },
    { id: '3', type: 'dashed_line', color: '#94A3B8', strokeWidth: 0.002, visibility: 'PRIVATE', authorUuid: 'u-player-1', authorName: 'P1', start: { x: 0, y: 0 }, end: { x: 1, y: 1 } },
  ];
  const fuerSpieler1 = mod.filtereTelestrationElementeFuerBenutzer(elements, 'MEMBER', ['Angriff'], true, 'u-player-1');
  assert.deepEqual(fuerSpieler1.map((e) => e.id), ['2', '3']);
  const fuerAdmin = mod.filtereTelestrationElementeFuerBenutzer(elements, 'SPACE_ADMIN', [], true, 'u-admin');
  assert.deepEqual(fuerAdmin.map((e) => e.id), ['1', '2']);
});

test('SDK v3.0 Zero-Storage-Erkennung, Hybrid Core-Grants & 3 Presets', async () => {
  const permMod = await ladeTsModul('src/services/sharePermissions.ts');
  const dummyStorage = {};

  // 0 Quota + kein BYO-Node -> ZERO_STORAGE_DEMO
  const zeroUser = permMod.ermittleScopeSpeicherInfo({
    user: { uuid: 'u1', speicher: { quotaBytes: 0, usedBytes: 0, istByoNode: false } },
    space: null,
    activeScope: { type: 'user', id: 'u1' },
    storage: dummyStorage,
  });
  assert.equal(zeroUser.mode, 'ZERO_STORAGE_DEMO');
  assert.equal(zeroUser.canUpload, false);

  // 0 Quota + BYO-Node im Space -> ACTIVE
  const byoSpace = permMod.ermittleScopeSpeicherInfo({
    user: { uuid: 'u1' },
    space: { id: 'sp1', speicher: { quotaBytes: 0, usedBytes: 1024, istByoNode: true } },
    activeScope: { type: 'space', spaceId: 'sp1' },
    storage: dummyStorage,
  });
  assert.equal(byoSpace.mode, 'ACTIVE');
  assert.equal(byoSpace.canUpload, true);

  // 3 Sharing-Presets & Mapping auf Core-GrantPermission
  assert.equal(permMod.VIDEO_SHARE_PRESETS.length, 3);
  assert.equal(permMod.videoPermissionsZuCoreGrant(['video:view']), 'read');
  assert.equal(permMod.videoPermissionsZuCoreGrant(['video:view', 'video:annotate_shared']), 'comment');
  assert.equal(permMod.videoPermissionsZuCoreGrant(['video:view', 'video:manage']), 'write');

  // Effektive Rechte: Owner vs. Space-Member vs. Guest vs. Share-Empfänger
  const ownerRechte = permMod.ermittleEffektiveVideoRechte({
    ownerScope: 'user:u1',
    createdByUserId: 'u1',
    ownerSpaceId: null,
    activeScope: { type: 'user', id: 'u1' },
    userUuid: 'u1',
    istSysadmin: false,
    spaceId: null,
    effectiveRole: null,
    isReadOnly: false,
    matchingShares: [],
  });
  assert.equal(ownerRechte.isOwner, true);
  assert.equal(ownerRechte.canManage, true);
  assert.equal(ownerRechte.canShare, true);
  assert.equal(ownerRechte.canDelete, true);

  const memberRechte = permMod.ermittleEffektiveVideoRechte({
    ownerScope: 'space:sp1',
    createdByUserId: 'u-coach',
    ownerSpaceId: 'sp1',
    activeScope: { type: 'space', spaceId: 'sp1' },
    userUuid: 'u-player',
    istSysadmin: false,
    spaceId: 'sp1',
    effectiveRole: 'MEMBER',
    isReadOnly: false,
    matchingShares: [],
  });
  assert.deepEqual(memberRechte.permissions, ['video:view', 'video:annotate_private']);
  assert.equal(memberRechte.canManage, false);

  const guestRechte = permMod.ermittleEffektiveVideoRechte({
    ownerScope: 'space:sp1',
    createdByUserId: 'u-coach',
    ownerSpaceId: 'sp1',
    activeScope: { type: 'space', spaceId: 'sp1' },
    userUuid: 'u-guest',
    istSysadmin: false,
    spaceId: 'sp1',
    effectiveRole: 'GUEST',
    isReadOnly: true,
    matchingShares: [],
  });
  assert.deepEqual(guestRechte.permissions, ['video:view']);
  assert.equal(guestRechte.canAnnotatePrivate, false);
});

test('SDK v3.0 Backend: user-Scope Zero-Storage, Hybrid ctx.grants Sync, Calendar eventUri & searchEntities', async () => {
  const serverMod = await import(pathToFileURL(path.join(ROOT_DIR, 'dist/server.mjs')).href);
  const backend = serverMod.backendPlugin ?? serverMod.default;

  const geloeschteObjekte = [];
  const grantedCoreGrants = [];
  const revokedCoreGrants = [];
  const sharesStore = [];
  const reelsStore = [
    {
      id: 'reel-user-1',
      owner_club_id: '',
      owner_team_id: 'user:u-owner',
      owner_space_id: '',
      owner_team_name: 'Owner',
      owner_scope: 'user:u-owner',
      created_by_user_id: 'u-owner',
      created_by: 'u-owner',
      storage_prefix: 'users/u-owner/video',
      storage_node_id: 'default',
      event_uri: 'sideline://calendar/event/evt-99',
      share_scope: 'PRIVATE_ADMIN',
      club_wide_access_mode: 'READ_ONLY',
      ref_count: 1,
      total_size_bytes: 5000,
      created_at: '2026-12-01T00:00:00Z',
    },
  ];
  const accessStore = [
    {
      id: 'acc-user-1',
      reel_id: 'reel-user-1',
      team_id: 'user:u-owner',
      club_id: '',
      season: '2026',
      title: 'Mein Analyse-Clip',
      category: 'GAME',
      event_date: '2026-12-01',
      visibility: 'STAFF_ONLY',
      access_mode: 'OWNER',
      allowed_tags_json: [],
      shared_from_team_id: null,
      shared_from_team_name: null,
      allowed_fields_json: null,
      created_by: 'u-owner',
      created_at: '2026-12-01T00:00:00Z',
      updated_at: '2026-12-01T00:00:00Z',
    },
  ];
  const anglesStore = [
    {
      s3_key: 'users/u-owner/video/reels/clip1.mp4',
      file_size_bytes: 5000,
    },
  ];

  const mockDb = {
    schemaName: 'plugin_video',
    async query(sql, params = []) {
      if (sql.includes('SELECT DISTINCT ON (a.reel_id)')) {
        return {
          rows: accessStore.map((a) => ({
            reel_id: a.reel_id,
            team_id: a.team_id,
            title: a.title,
            category: a.category,
            event_date: a.event_date,
            season: a.season,
            updated_at: a.updated_at,
          })),
          rowCount: accessStore.length,
        };
      }
      if (sql.includes('FROM mod_video_team_reel_access a') && sql.includes('WHERE a.team_id = $1')) {
        const eventUriParam = sql.includes('m.event_uri =') ? params.find((p) => String(p).startsWith('sideline://calendar/')) : null;
        const rows = accessStore
          .map((a) => {
            const m = reelsStore.find((r) => r.id === a.reel_id);
            return m ? { ...a, ...m, id: a.id, reel_id: m.id } : null;
          })
          .filter((r) => r && (!eventUriParam || r.event_uri === eventUriParam));
        return { rows, rowCount: rows.length };
      }
      if (sql.includes('FROM mod_video_team_reel_access') && sql.includes('WHERE reel_id = $1 AND team_id = $2')) {
        return {
          rows: accessStore.filter((a) => a.reel_id === params[0] && a.team_id === params[1]),
          rowCount: 1,
        };
      }
      if (sql.includes('FROM mod_video_shares s') && sql.includes('JOIN mod_video_media_reels m')) {
        return { rows: [], rowCount: 0 };
      }
      if (!sql.trim().startsWith('DELETE') && sql.includes('FROM mod_video_shares') && sql.includes('WHERE id = $1')) {
        return { rows: sharesStore.filter((s) => s.id === params[0]), rowCount: 1 };
      }
      if (!sql.trim().startsWith('DELETE') && sql.includes('FROM mod_video_shares') && sql.includes('WHERE reel_id = $1')) {
        return { rows: sharesStore.filter((s) => s.reel_id === params[0]), rowCount: sharesStore.length };
      }
      if (sql.includes('INSERT INTO mod_video_shares')) {
        const eintrag = {
          id: params[0],
          reel_id: params[1],
          target_scope: params[2],
          target_label: params[3],
          permissions_json: params[4],
          allowed_fields_json: params[5],
          granted_by_user_id: params[6],
          expires_at: params[7] ?? null,
          core_grant_id: params[8] ?? null,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };
        const idx = sharesStore.findIndex(
          (s) => s.reel_id === eintrag.reel_id && s.target_scope === eintrag.target_scope
        );
        if (idx >= 0) sharesStore[idx] = eintrag;
        else sharesStore.push(eintrag);
        return { rows: [eintrag], rowCount: 1 };
      }
      if (sql.includes('DELETE FROM mod_video_shares WHERE id = $1')) {
        const before = sharesStore.length;
        const idx = sharesStore.findIndex((s) => s.id === params[0] && s.reel_id === params[1]);
        if (idx >= 0) sharesStore.splice(idx, 1);
        return { rows: [], rowCount: before - sharesStore.length };
      }
      if (sql.includes('DELETE FROM mod_video_shares WHERE reel_id = $1')) {
        for (let i = sharesStore.length - 1; i >= 0; i -= 1) {
          if (sharesStore[i].reel_id === params[0]) sharesStore.splice(i, 1);
        }
        return { rows: [], rowCount: 1 };
      }
      if (sql.includes('DELETE FROM mod_video_media_reels WHERE id = $1')) {
        const idx = reelsStore.findIndex((r) => r.id === params[0]);
        if (idx >= 0) reelsStore.splice(idx, 1);
        return { rows: [], rowCount: idx >= 0 ? 1 : 0 };
      }
      if (sql.includes('FROM mod_video_media_reels') && sql.includes('WHERE id = $1')) {
        return { rows: reelsStore.filter((r) => r.id === params[0]), rowCount: 1 };
      }
      if (sql.includes('SELECT DISTINCT s3_key, file_size_bytes FROM mod_video_play_angles')) {
        return { rows: anglesStore, rowCount: anglesStore.length };
      }
      return { rows: [], rowCount: 0 };
    },
  };

  const erstelleUserCtx = (quotaBytes) => ({
    pluginId: 'video',
    manifest: backend.manifest,
    space: null,
    user: {
      uuid: 'u-owner',
      benutzername: 'owner',
      vollerName: 'Owner',
      email: 'owner@example.com',
      istSysadmin: false,
      preferredLocale: 'de',
      speicher: { quotaBytes, usedBytes: 0, istByoNode: false },
      metadata: {},
      erstelltAm: '2026-01-01T00:00:00Z',
    },
    activeScope: { type: 'user', id: 'u-owner' },
    effectiveRole: null,
    userTags: [],
    memberSpaces: [],
    isReadOnly: false,
    hasPermission: () => true,
    hasApprovedCapability: () => true,
    db: mockDb,
    grants: {
      async grant(input) {
        grantedCoreGrants.push(input);
        return {
          id: `core-grant-${grantedCoreGrants.length}`,
          pluginId: 'video',
          resourceType: input.resourceType,
          resourceId: input.resourceId,
          ownerPrincipal: 'user:u-owner',
          granteePrincipal: input.grantee,
          permission: input.permission ?? 'read',
          grantedBy: 'u-owner',
          expiresAt: input.expiresAt ?? null,
          createdAt: new Date().toISOString(),
        };
      },
      async revoke(input) {
        revokedCoreGrants.push(input);
        return true;
      },
      async listForResource() {
        return [];
      },
      async listAccessibleForCurrentUser() {
        return [];
      },
      async canCurrentUserAccess() {
        return false;
      },
    },
    storage: {
      prefix: 'users/u-owner/video',
      async deleteObject(objectPath, sizeBytes) {
        geloeschteObjekte.push({ objectPath, sizeBytes });
      },
    },
  });

  // 1) Zero-Storage-Demo im user-Scope (ohne bestehende eigene Reels)
  const zeroCtx = erstelleUserCtx(0);
  const statusRes = await backend.handleRequest(
    { method: 'GET', path: '/storage/status', params: {}, query: {}, body: undefined, scope: 'user' },
    zeroCtx
  );
  assert.equal(statusRes.status, 200);
  assert.equal(statusRes.body.storageStatus.mode, 'ZERO_STORAGE_DEMO');
  assert.equal(statusRes.body.storageStatus.canUpload, false);

  const demoDetailRes = await backend.handleRequest(
    { method: 'GET', path: '/reels/demo-sideline-sample', params: {}, query: {}, body: undefined, scope: 'user' },
    zeroCtx
  );
  assert.equal(demoDetailRes.status, 200);
  assert.equal(demoDetailRes.body.reel.isDemo, true);

  const blockedUploadRes = await backend.handleRequest(
    { method: 'POST', path: '/reels', params: {}, query: {}, body: { title: 'Blocked' }, scope: 'user' },
    zeroCtx
  );
  assert.equal(blockedUploadRes.status, 403);
  assert.equal(blockedUploadRes.body.code, 'ZERO_STORAGE_READ_ONLY');

  // 2) Kalender-Slot Filter (GET /reels?eventUri=...)
  const activeCtx = erstelleUserCtx(5_000_000_000);
  const eventFilterRes = await backend.handleRequest(
    {
      method: 'GET',
      path: '/reels',
      params: {},
      query: { eventUri: 'sideline://calendar/event/evt-99' },
      body: undefined,
      scope: 'user',
    },
    activeCtx
  );
  assert.equal(eventFilterRes.status, 200);
  assert.equal(eventFilterRes.body.reels.length, 1);
  assert.equal(eventFilterRes.body.reels[0].eventUri, 'sideline://calendar/event/evt-99');

  // 3) searchEntities liefert sideline://video/reel/<id>
  const searchHits = await backend.searchEntities('Analyse', activeCtx);
  assert.equal(searchHits.length, 1);
  assert.equal(searchHits[0].uri, 'sideline://video/reel/reel-user-1');
  assert.equal(searchHits[0].entityType, 'reel');

  // 4) Hybrid Share-CRUD synchronisiert ctx.grants.grant & ctx.grants.revoke
  const createShareRes = await backend.handleRequest(
    {
      method: 'POST',
      path: '/reels/reel-user-1/shares',
      params: {},
      query: {},
      body: {
        targetScope: 'user:u-friend',
        targetLabel: 'Coach Freund',
        permissions: ['video:view', 'video:annotate_shared'],
        expiresAt: '2026-12-31T23:59:59Z',
      },
      scope: 'user',
    },
    activeCtx
  );
  assert.equal(createShareRes.status, 201);
  assert.equal(grantedCoreGrants.length, 1);
  assert.equal(grantedCoreGrants[0].grantee, 'user:u-friend');
  assert.equal(grantedCoreGrants[0].permission, 'comment');

  const delShareRes = await backend.handleRequest(
    {
      method: 'DELETE',
      path: `/reels/reel-user-1/shares/${createShareRes.body.share.id}`,
      params: {},
      query: {},
      body: undefined,
      scope: 'user',
    },
    activeCtx
  );
  assert.equal(delShareRes.status, 200);
  assert.equal(revokedCoreGrants.length, 1);
  assert.equal(revokedCoreGrants[0].grantee, 'user:u-friend');

  // 5) Kaskadierendes Owner-Delete inkl. Storage-Bereinigung
  const delRes = await backend.handleRequest(
    { method: 'DELETE', path: '/reels/reel-user-1', params: {}, query: {}, body: undefined, scope: 'user' },
    activeCtx
  );
  assert.equal(delRes.status, 200);
  assert.equal(delRes.body.ok, true);
  assert.equal(delRes.body.deletedCascading, true);
  assert.equal(geloeschteObjekte.length, 1);
  assert.equal(geloeschteObjekte[0].objectPath, 'reels/clip1.mp4');
});

test('Hudl CSV-Importer (#9): RFC-4180 Parsing, Spalten-Mapping, Custom Fields & Merge/Overwrite', async () => {
  const csvMod = await ladeTsModul('src/services/hudlCsvImporter.ts');
  const tagMod = await ladeTsModul('src/services/taggingEngine.ts');

  const csvText = '\uFEFFPLAY #;ODK;DN;DIST;YARD LN;GN/LS;OFF FORM;RESULT;CUSTOM BLITZ\r\n'
    + '1;O;1;10;-25;8;"Trips Right, Gun";Complete;Cover 3\r\n'
    + '2;D;2;2;-33;-4;I-Form;Incomplete;Zero Blitz\r\n';

  const tabelle = csvMod.parseCsvTabelle(csvText);
  assert.equal(tabelle.delimiter, ';');
  assert.equal(tabelle.headers[0], 'PLAY #');
  assert.equal(tabelle.rows.length, 2);
  assert.equal(tabelle.rows[0][6], 'Trips Right, Gun');

  const schema = tagMod.erstelleStandardTeamSchema('space-1');
  const zielPlays = [
    { id: 'p1', playNumber: 1, breakdown: { off_form: 'Existing Form', down: 1 } },
    { id: 'p2', playNumber: 2, breakdown: {} },
  ];

  const vorschau = csvMod.erstelleHudlCsvVorschau(csvText, schema, zielPlays);
  const mergeErg = csvMod.wendeHudlCsvMappingAn(vorschau, schema, zielPlays, 'merge_empty');
  assert.equal(mergeErg.matchedCount, 2);
  assert.equal(mergeErg.newCustomFields.length, 1);
  assert.equal(mergeErg.playPatches[0].breakdown.off_form, 'Existing Form');

  const overwriteErg = csvMod.wendeHudlCsvMappingAn(vorschau, schema, zielPlays, 'overwrite');
  assert.equal(overwriteErg.playPatches[0].breakdown.off_form, 'Trips Right, Gun');
});

test('ZIP-Archiv-Generator (#8) erzeugt valides PKZIP-Archiv ohne externe Abhängigkeiten', async () => {
  const { erzeugeZipBytes } = await ladeTsModul('src/services/zipBuilder.ts');
  const bytes = erzeugeZipBytes([
    { name: 'metadata/reel.json', data: '{"ok":true}' },
    { name: 'clips/play-001.mp4', data: new Uint8Array([0, 1, 2, 3, 4, 5]) },
  ]);

  assert.equal(bytes[0], 0x50);
  assert.equal(bytes[1], 0x4b);
  assert.equal(bytes[2], 0x03);
  assert.equal(bytes[3], 0x04);
});

test('handlePublicRequest (#8 / SDK v3.0) unterstützt includeMetadata & getSignedDownloadUrlForSpace', async () => {
  const serverMod = await import(pathToFileURL(path.join(ROOT_DIR, 'dist/server.mjs')).href);
  const backend = serverMod.backendPlugin ?? serverMod.default;

  const mockDb = {
    schemaName: 'plugin_video',
    async query(sql) {
      if (sql.includes('FROM mod_video_share_links')) {
        return {
          rows: [
            {
              id: 'shl-1',
              team_id: 'space-1',
              access_id: 'acc-1',
              reel_id: 'reel-1',
              allowed_fields_json: null,
              include_metadata: false,
              expires_at: new Date(Date.now() + 86400_000).toISOString(),
              revoked_at: null,
            },
          ],
          rowCount: 1,
        };
      }
      if (sql.includes('FROM mod_video_team_reel_access')) {
        return {
          rows: [
            {
              reel_id: 'reel-1',
              title: 'Game vs Berlin',
              category: 'GAME',
              event_date: '2026-11-14',
              season: '2026',
            },
          ],
          rowCount: 1,
        };
      }
      if (sql.includes('FROM mod_video_plays')) {
        return {
          rows: [
            {
              id: 'play-1',
              play_number: 1,
              sort_order: 1,
              breakdown_json: JSON.stringify({ odk: 'O', down: 1, off_form: 'Trips' }),
            },
          ],
          rowCount: 1,
        };
      }
      if (sql.includes('FROM mod_video_play_angles')) {
        return {
          rows: [
            {
              id: 'ang-1',
              play_id: 'play-1',
              angle_code: 'SIDELINE',
              source_mode: 'CLIP_FILE',
              s3_key: 'spaces/space-1/video/clip1.mp4',
              file_name: 'clip1.mp4',
              file_size_bytes: 12345,
              start_ms: 0,
              end_ms: 10000,
              offset_ms: null,
            },
          ],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 0 };
    },
  };

  const resOhneCtx = await backend.handlePublicRequest(
    { method: 'GET', path: '/share/test-token', query: {}, body: undefined },
    mockDb,
    { pluginId: 'video', manifest: backend.manifest }
  );
  assert.equal(resOhneCtx.status, 200);
  assert.equal(resOhneCtx.body.includeMetadata, false);
  assert.equal(resOhneCtx.body.s3DownloadVerfuegbar, false);
  assert.deepEqual(resOhneCtx.body.plays[0].breakdown, {});

  const resMitCtx = await backend.handlePublicRequest(
    { method: 'GET', path: '/share/test-token', query: {}, body: undefined },
    mockDb,
    {
      pluginId: 'video',
      manifest: backend.manifest,
      async getSignedDownloadUrlForSpace({ spaceId, objectPath }) {
        return {
          url: `https://signed.example/${encodeURIComponent(spaceId)}/${encodeURIComponent(objectPath)}`,
          key: objectPath,
          expiresIn: 900,
        };
      },
    }
  );
  assert.equal(resMitCtx.status, 200);
  assert.equal(resMitCtx.body.s3DownloadVerfuegbar, true);
  assert.match(
    resMitCtx.body.plays[0].sources.SIDELINE.streamUrl,
    /^https:\/\/signed\.example\/space-1\//
  );
});

test('Docs-as-Code Standard & Release-Workflow (video.tar.gz + sync-docs.yml)', async () => {
  const logoSvg = await fs.readFile(path.join(ROOT_DIR, 'docs/assets/sidelineos-logo.svg'), 'utf8');
  assert.match(logoSvg, /<svg/);

  for (const [datei, section] of [
    ['docs/01-ueberblick.md', 'ueberblick'],
    ['docs/02-nutzer-dokumentation.md', 'nutzer'],
    ['docs/03-administration.md', 'administration'],
    ['docs/04-entwicklung.md', 'entwicklung'],
  ]) {
    const md = await fs.readFile(path.join(ROOT_DIR, datei), 'utf8');
    assert.match(md, /^---\n[\s\S]*?\n---/, `${datei} benötigt YAML-Frontmatter`);
    assert.match(md, new RegExp(`section:\\s*${section}`));
    assert.match(md, /pluginId:\s*"video"/);
    assert.match(md, /category:\s*"tactics"/);
  }

  const adminMd = await fs.readFile(path.join(ROOT_DIR, 'docs/03-administration.md'), 'utf8');
  assert.match(adminMd, /video-analysis/);

  const readme = await fs.readFile(path.join(ROOT_DIR, 'README.md'), 'utf8');
  assert.match(readme, /docs\/assets\/sidelineos-logo\.svg/);
  assert.match(readme, /AGPL-3\.0/);
  assert.match(readme, /docs\/01-ueberblick\.md/);

  const syncWorkflow = await fs.readFile(path.join(ROOT_DIR, '.github/workflows/sync-docs.yml'), 'utf8');
  assert.match(syncWorkflow, /DOC_SLUG:\s*video/);
  assert.match(syncWorkflow, /DOCS_SYNC_TOKEN/);
  assert.match(syncWorkflow, /rsync -a --delete/);

  const releaseWorkflow = await fs.readFile(path.join(ROOT_DIR, '.github/workflows/release.yml'), 'utf8');
  assert.match(releaseWorkflow, /build-release\/video\.tar\.gz/);
  assert.match(releaseWorkflow, /build-release\/plugin\.json/);
});

test('SDK v3.0 Entity-System: listPickableEntities, resolveEntities (Preset/Clip/FORBIDDEN), exportEntityData & GET /clips/:id', async () => {
  const serverMod = await import(pathToFileURL(path.join(ROOT_DIR, 'dist/server.mjs')).href);
  const backend = serverMod.backendPlugin ?? serverMod.default;

  const mediaReels = [
    {
      id: 'reel-public',
      ref_count: 1,
      owner_club_id: 'club-1',
      owner_team_id: 'space-1',
      owner_space_id: 'space-1',
      owner_team_name: 'Seniors',
      owner_scope: 'space:space-1',
      created_by_user_id: 'u-coach',
      storage_prefix: 'spaces/space-1/video/',
      storage_node_id: 'pool-hot',
      event_uri: null,
      share_scope: 'SPACE_MEMBERS',
      club_wide_access_mode: 'READ_ONLY',
      total_size_bytes: 1024,
      created_by: 'u-coach',
      created_at: '2026-11-10T10:00:00Z',
    },
    {
      id: 'reel-secret',
      ref_count: 1,
      owner_club_id: 'club-1',
      owner_team_id: 'space-1',
      owner_space_id: 'space-1',
      owner_team_name: 'Seniors',
      owner_scope: 'space:space-1',
      created_by_user_id: 'u-coach',
      storage_prefix: 'spaces/space-1/video/',
      storage_node_id: 'pool-hot',
      event_uri: null,
      share_scope: 'PRIVATE_ADMIN',
      club_wide_access_mode: 'READ_ONLY',
      total_size_bytes: 2048,
      created_by: 'u-coach',
      created_at: '2026-11-12T10:00:00Z',
    },
  ];

  const accessRows = [
    {
      id: 'acc-pub',
      reel_id: 'reel-public',
      team_id: 'space-1',
      club_id: 'club-1',
      season: '2026',
      title: 'Heimspiel vs. Berlin',
      category: 'GAME',
      event_date: '2026-11-14',
      visibility: 'ALL_MEMBERS',
      access_mode: 'OWNER',
      shared_from_team_id: null,
      shared_from_team_name: null,
      allowed_fields_json: null,
      allowed_tags_json: '[]',
      created_by: 'u-coach',
      created_at: '2026-11-10T10:00:00Z',
      updated_at: '2026-11-14T18:00:00Z',
    },
    {
      id: 'acc-sec',
      reel_id: 'reel-secret',
      team_id: 'space-1',
      club_id: 'club-1',
      season: '2026',
      title: 'Geheime Trainer-Analyse',
      category: 'SCOUTING',
      event_date: '2026-11-15',
      visibility: 'STAFF_ONLY',
      access_mode: 'OWNER',
      shared_from_team_id: null,
      shared_from_team_name: null,
      allowed_fields_json: null,
      allowed_tags_json: '[]',
      created_by: 'u-coach',
      created_at: '2026-11-12T10:00:00Z',
      updated_at: '2026-11-15T18:00:00Z',
    },
  ];

  const playsRows = [
    {
      id: 'play-pub-1',
      reel_id: 'reel-public',
      team_id: 'space-1',
      play_number: 7,
      sort_order: 1,
      breakdown_json: JSON.stringify({ odk: 'O', dn: 1, dist: 10, off_form: 'Trips Right', off_play: 'Mesh' }),
      updated_at: '2026-11-14T18:05:00Z',
    },
    {
      id: 'play-sec-1',
      reel_id: 'reel-secret',
      team_id: 'space-1',
      play_number: 1,
      sort_order: 1,
      breakdown_json: JSON.stringify({ odk: 'D', off_form: 'Secret Blitz' }),
      updated_at: '2026-11-15T18:05:00Z',
    },
  ];

  const mockDb = {
    schemaName: 'plugin_video',
    async query(sql, params = []) {
      if (sql.includes('FROM mod_video_media_reels')) {
        const hit = mediaReels.find((r) => r.id === params[0]);
        return { rows: hit ? [hit] : [], rowCount: hit ? 1 : 0 };
      }
      if (sql.includes('FROM mod_video_shares')) {
        return { rows: [], rowCount: 0 };
      }
      if (sql.includes('FROM mod_video_plays p') && sql.includes('JOIN mod_video_team_reel_access a')) {
        const scopeIds = Array.isArray(params[0]) ? params[0] : [];
        const rows = playsRows
          .filter((p) => scopeIds.includes(p.team_id))
          .map((p) => {
            const acc = accessRows.find((a) => a.reel_id === p.reel_id && a.team_id === p.team_id);
            return {
              play_id: p.id,
              reel_id: p.reel_id,
              team_id: p.team_id,
              play_number: p.play_number,
              breakdown_json: p.breakdown_json,
              updated_at: p.updated_at,
              reel_title: acc?.title ?? '',
              event_date: acc?.event_date ?? '',
            };
          });
        return { rows, rowCount: rows.length };
      }
      if (sql.includes('SELECT COUNT(*) AS cnt FROM mod_video_plays')) {
        const cnt = playsRows.filter((p) => p.reel_id === params[0] && p.team_id === params[1]).length;
        return { rows: [{ cnt }], rowCount: 1 };
      }
      if (sql.includes('FROM mod_video_plays') && sql.includes('WHERE id = $1')) {
        const hit = playsRows.find((p) => p.id === params[0]);
        return { rows: hit ? [hit] : [], rowCount: hit ? 1 : 0 };
      }
      if (sql.includes('FROM mod_video_plays')) {
        const rows = playsRows.filter((p) => p.reel_id === params[0]);
        return { rows, rowCount: rows.length };
      }
      if (sql.includes('SELECT DISTINCT angle_code FROM mod_video_play_angles')) {
        return { rows: [{ angle_code: 'SIDELINE' }, { angle_code: 'ENDZONE' }], rowCount: 2 };
      }
      if (sql.includes('FROM mod_video_play_angles')) {
        return {
          rows: [
            {
              id: 'ang-1',
              play_id: 'play-pub-1',
              angle_code: 'SIDELINE',
              source_mode: 'CLIP_FILE',
              s3_key: 'spaces/space-1/video/p7.mp4',
              file_name: 'p7.mp4',
              file_size_bytes: 512,
              start_ms: 0,
              end_ms: 8000,
              offset_ms: null,
            },
          ],
          rowCount: 1,
        };
      }
      if (sql.includes('FROM mod_video_team_reel_access')) {
        if (sql.includes('WHERE reel_id = $1 AND team_id = $2')) {
          const hit = accessRows.find((a) => a.reel_id === params[0] && a.team_id === params[1]);
          return { rows: hit ? [hit] : [], rowCount: hit ? 1 : 0 };
        }
        if (sql.includes('WHERE reel_id = $1')) {
          const rows = accessRows.filter((a) => a.reel_id === params[0]);
          return { rows, rowCount: rows.length };
        }
        const scopeIds = Array.isArray(params[0]) ? params[0] : [];
        let rows = accessRows.filter((a) => scopeIds.includes(a.team_id));
        if (sql.includes('a.created_by = $2')) {
          rows = rows.filter((a) => a.created_by === params[1] || a.team_id === params[2]);
        }
        rows = [...rows].sort((a, b) => b.updated_at.localeCompare(a.updated_at));
        return { rows, rowCount: rows.length };
      }
      return { rows: [], rowCount: 0 };
    },
  };

  const spaceObj = {
    id: 'space-1',
    parentSpaceId: null,
    rootSpaceId: 'space-1',
    depth: 0,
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
    speicher: {
      nodeId: 'pool-hot',
      quotaBytes: 100000,
      usedBytes: 1000,
      softLimitPercent: 90,
      auslastungProzent: 1,
      softLimitErreicht: false,
      hardLimitErreicht: false,
    },
    metadata: {},
    createdAt: '2026-01-01T00:00:00Z',
  };

  const memberEntityCtx = {
    pluginId: 'video',
    manifest: backend.manifest,
    db: mockDb,
    user: { uuid: 'u-player', vollerName: 'Spieler', benutzername: 'player', email: 'p@x.de', istSysadmin: false },
    activeScope: { type: 'space', id: 'space-1', spaceId: 'space-1' },
    space: spaceObj,
    effectiveRole: 'MEMBER',
    userTags: [],
    memberSpaces: [],
  };

  // 1. listPickableEntities: MEMBER darf NUR reel-public + play-pub-1 sehen, NIEMALS reel-secret!
  const pickItems = await backend.listPickableEntities({ query: '', limit: 20 }, memberEntityCtx);
  assert.ok(pickItems.some((i) => i.uri === 'sideline://video/reel/reel-public'));
  assert.ok(pickItems.some((i) => i.uri === 'sideline://video/clip/play-pub-1'));
  assert.equal(pickItems.some((i) => i.id === 'reel-secret' || i.id === 'play-sec-1'), false);

  // 2. resolveEntities: Batch aus public reel, secret reel (FORBIDDEN ohne Titel-Leak), clip, NOT_FOUND & Preset
  const resolved = await backend.resolveEntities(
    {
      requests: [
        { uri: 'sideline://video/reel/reel-public', entityType: 'reel', id: 'reel-public' },
        { uri: 'sideline://video/reel/reel-secret', entityType: 'reel', id: 'reel-secret' },
        { uri: 'sideline://video/clip/play-pub-1', entityType: 'clip', id: 'play-pub-1' },
        { uri: 'sideline://video/reel/unknown-999', entityType: 'reel', id: 'unknown-999' },
        {
          uri: 'sideline://video/preset/latest-edited-video',
          entityType: 'preset',
          id: 'latest-edited-video',
          subjectMode: 'space',
        },
      ],
    },
    memberEntityCtx
  );
  assert.equal(resolved.length, 5);
  assert.equal(resolved[0].accessible, true);
  assert.equal(resolved[0].title, 'Heimspiel vs. Berlin');
  assert.equal(resolved[0].routeSegment, 'film-room?reelId=reel-public');

  // FORBIDDEN darf den vertraulichen Titel NICHT leaken!
  assert.equal(resolved[1].accessible, false);
  assert.equal(resolved[1].unavailableReason, 'FORBIDDEN');
  assert.equal(resolved[1].title, 'Geschützter Inhalt');

  // Clip-Auflösung
  assert.equal(resolved[2].accessible, true);
  assert.match(resolved[2].title, /Play #7/);
  assert.equal(resolved[2].routeSegment, 'film-room?clipId=play-pub-1');

  // NOT_FOUND
  assert.equal(resolved[3].accessible, false);
  assert.equal(resolved[3].unavailableReason, 'NOT_FOUND');

  // Preset latest-edited-video überspringt das neuere, aber geheime Reel und liefert reel-public!
  assert.equal(resolved[4].accessible, true);
  assert.equal(resolved[4].kind, 'preset');
  assert.equal(resolved[4].title, 'Heimspiel vs. Berlin');
  assert.equal(resolved[4].routeSegment, 'film-room?reelId=reel-public');

  // 3. exportEntityData (sideline.play-dataset.v1)
  const dataset = await backend.exportEntityData(
    {
      uri: 'sideline://video/reel/reel-public',
      entityType: 'reel',
      id: 'reel-public',
      schema: 'sideline.play-dataset.v1',
    },
    memberEntityCtx
  );
  assert.equal(dataset.schema, 'sideline.play-dataset.v1');
  assert.equal(dataset.playCount, 1);
  assert.equal(dataset.plays[0].breakdown.off_form, 'Trips Right');

  // Unberechtigter Daten-Export -> 403 Fehler
  await assert.rejects(
    () =>
      backend.exportEntityData(
        {
          uri: 'sideline://video/reel/reel-secret',
          entityType: 'reel',
          id: 'reel-secret',
          schema: 'sideline.play-dataset.v1',
        },
        memberEntityCtx
      ),
    (err) => err && err.status === 403
  );

  // 4. GET /clips/:id liefert Play + signierte Stream-URL
  const clipRes = await backend.handleRequest(
    { method: 'GET', path: '/clips/play-pub-1', scope: 'space', params: {}, query: {}, body: null },
    {
      ...memberEntityCtx,
      locale: 'de',
      isReadOnly: false,
      hasPermission: () => true,
      hasApprovedCapability: () => false,
      storage: {
        prefix: 'spaces/space-1/video',
        async getSignedDownloadUrl({ objectPath }) {
          return { url: `https://signed.example/${objectPath}`, key: objectPath, expiresIn: 900 };
        },
      },
    }
  );
  assert.equal(clipRes.status, 200);
  assert.equal(clipRes.body.reelId, 'reel-public');
  assert.equal(clipRes.body.play.id, 'play-pub-1');
  assert.match(clipRes.body.play.sources.SIDELINE.streamUrl, /^https:\/\/signed\.example\//);
});

test('i18n-Vollständigkeit: Alle verwendeten t()-Schlüssel existieren in DE & EN', async () => {
  const dictSrc = await fs.readFile(path.join(ROOT_DIR, 'src', 'i18n', 'woerterbuch.ts'), 'utf8');
  const deMatch = dictSrc.match(/const DE_TEXTE = \{([\s\S]*?)\} as const;/);
  const enMatch = dictSrc.match(/const EN_TEXTE: SprachPaket = \{([\s\S]*?)\};/);
  assert.ok(deMatch && enMatch, 'DE_TEXTE und EN_TEXTE müssen im Wörterbuch definiert sein');

  const extrahiereKeys = (block) =>
    new Set([...block.matchAll(/^\s+([a-zA-Z0-9_]+):/gm)].map((m) => m[1]));
  const deKeys = extrahiereKeys(deMatch[1]);
  const enKeys = extrahiereKeys(enMatch[1]);

  assert.deepEqual([...deKeys].sort(), [...enKeys].sort(), 'DE und EN müssen exakt dieselben Schlüssel besitzen');

  const sammleTsDateien = async (dir) => {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    const ergebnisse = [];
    for (const entry of entries) {
      const voll = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        ergebnisse.push(...(await sammleTsDateien(voll)));
      } else if (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')) {
        ergebnisse.push(voll);
      }
    }
    return ergebnisse;
  };

  const fehlende = [];
  for (const datei of await sammleTsDateien(path.join(ROOT_DIR, 'src'))) {
    const inhalt = await fs.readFile(datei, 'utf8');
    for (const match of inhalt.matchAll(/\bt\(\s*['"]([a-zA-Z0-9_]+)['"]/g)) {
      const key = match[1];
      if (!deKeys.has(key) || !enKeys.has(key)) {
        fehlende.push(`${path.relative(ROOT_DIR, datei)}:${key}`);
      }
    }
  }
  assert.deepEqual(fehlende, [], `Fehlende i18n-Schlüssel gefunden: ${fehlende.join(', ')}`);
});

