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

const GUELTIGE_V2_PERMISSIONS = new Set([
  'db:plugin-schema',
  'storage:user-rw',
  'storage:team-rw',
  'storage:club-rw',
  'share:public-links',
  'notifications:send',
  'notifications:channel',
  'ui:account-panel',
  'ui:club-panel',
  'ui:system-panel',
  'club:read',
  'team:read',
]);

const GUELTIGE_ICONS = new Set([
  'film',
  'book-open',
  'clipboard-check',
  'layers',
  'puzzle',
]);

test('plugin.json erfüllt alle Validierungsregeln von SidelineOS-Core SDK v2.0 (inkl. user-Scope & entityRoutes)', async () => {
  const raw = await fs.readFile(path.join(ROOT_DIR, 'plugin.json'), 'utf8');
  const manifest = JSON.parse(raw);

  assert.equal(manifest.id, 'video-analysis');
  assert.match(manifest.id, /^[a-z0-9][a-z0-9-]{1,46}[a-z0-9]$/);
  assert.equal(RESERVIERTE_PLUGIN_IDS.has(manifest.id), false);
  assert.ok(manifest.name.trim().length > 0);
  assert.match(manifest.version, /^2\.1\.\d+/);
  assert.equal(manifest.sdkVersion, '2.0');
  assert.match(manifest.minCoreVersion, /^\d+\.\d+\.\d+/);
  assert.equal(manifest.storagePrefix, 'video');
  assert.ok(GUELTIGE_ICONS.has(manifest.icon));
  assert.ok(Array.isArray(manifest.permissions));
  assert.ok(manifest.permissions.includes('storage:user-rw'));
  for (const perm of manifest.permissions) {
    assert.ok(GUELTIGE_V2_PERMISSIONS.has(perm), `Unbekannte SDK-v2-Permission: ${perm}`);
  }
  assert.equal(manifest.navigation.surface, 'app');
  assert.deepEqual(manifest.navigation.scopes, ['user', 'team', 'club']);
  assert.ok(Array.isArray(manifest.navigation.sidebarGroups) && manifest.navigation.sidebarGroups.length >= 3);
  assert.ok(Array.isArray(manifest.navigation.settingsPanels) && manifest.navigation.settingsPanels.length === 3);
  assert.ok(
    Array.isArray(manifest.entityRoutes) &&
      manifest.entityRoutes.some(
        (r) => r.entityType === 'reel' && r.routeSegment === 'film-room' && r.paramKey === 'reelId'
      )
  );
  assert.match(manifest.repositoryUrl, /^https:\/\/github\.com\/[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/);
});

test('dist/client.js, dist/client.css, dist/server.mjs und dist/assets/demo-sample.mp4 erfüllen SDK-v2.0-Verträge', async () => {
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
  assert.match(clientCode, /bg-sl-surface/);
  assert.match(clientCode, /text-sl-heading/);
  assert.match(clientCode, /bg-sl-accent/);
  assert.match(clientCode, /text-sl-accent-contrast/);

  // SDK v2.0 Typ-Verträge in src/sdk.d.ts
  assert.match(sdkDts, /export interface PluginManifest/);
  assert.match(sdkDts, /export interface PluginStorageScope/);
  assert.match(sdkDts, /export interface ClubSpeicherStatus/);
  assert.match(sdkDts, /export interface PluginLaufzeitKontext/);
  assert.match(sdkDts, /export interface SidelinePlugin/);
  assert.match(sdkDts, /export interface SidelineBackendPlugin/);
  assert.match(sdkDts, /storage:user-rw/);

  assert.ok(clientCss.length > 100);
  assert.match(clientCss, /\.sideline-video-root\s*\{[\s\S]*?\.grid-cols-1\s*\{/);
  assert.match(clientCss, /var\(--sl-bg-surface\)/);
  assert.match(clientCss, /var\(--sl-text-primary\)/);
  assert.match(clientCss, /var\(--sl-accent\)/);
  assert.doesNotMatch(clientCss, /:root\b/);
  assert.doesNotMatch(clientCss, /@layer\s+utilities/);
  assert.doesNotMatch(clientCss, /^\.(grid-cols-1|hidden|block|sticky|flex|grid)\s*\{/m);

  const backend = serverMod.backendPlugin ?? serverMod.default;
  assert.equal(backend.manifest.id, 'video-analysis');
  assert.equal(backend.manifest.sdkVersion, '2.0');
  assert.equal(typeof backend.handleRequest, 'function');
  assert.equal(typeof backend.handlePublicRequest, 'function');
  assert.equal(backend.migrations.length, 4);
});

test('Issue #12: dist/server.mjs lässt sich isoliert ohne package.json im Zielverzeichnis laden', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'sideline-video-isolated-'));
  try {
    const zielPfad = path.join(tmpDir, 'server.mjs');
    await fs.copyFile(path.join(ROOT_DIR, 'dist/server.mjs'), zielPfad);
    const mod = await import(`${pathToFileURL(zielPfad).href}?t=${Date.now()}`);
    const backend = mod.backendPlugin ?? mod.default;
    assert.ok(backend, 'Backend-Handler muss als benannter oder Default-Export vorliegen');
    assert.equal(backend.manifest.id, 'video-analysis');
    assert.equal(typeof backend.handleRequest, 'function');
    assert.equal(typeof backend.handlePublicRequest, 'function');
    assert.equal(backend.migrations.length, 4);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('Issue #12: Migrations-Checksummen 001–003 bleiben stabil und 004 ist additiv-idempotent', async () => {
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
  assert.match(mig4, /ADD COLUMN IF NOT EXISTS owner_scope/);
  assert.match(mig4, /CREATE TABLE IF NOT EXISTS mod_video_shares/);
  assert.match(mig4, /ON DELETE CASCADE/);
});

test('Release-Packaging erzeugt valides USTAR .tar.gz mit plugin.json, dist/ (inkl. server.mjs & demo-sample.mp4) und 4 migrations/', async () => {
  const { erzeugeTarGzBuffer } = await import(pathToFileURL(path.join(ROOT_DIR, 'scripts/pack.mjs')).href);

  const manifestBuf = await fs.readFile(path.join(ROOT_DIR, 'plugin.json'));
  const demoBuf = await fs.readFile(path.join(ROOT_DIR, 'dist/assets/demo-sample.mp4'));
  const clientBuf = await fs.readFile(path.join(ROOT_DIR, 'dist/client.js'));
  const cssBuf = await fs.readFile(path.join(ROOT_DIR, 'dist/client.css'));
  const serverBuf = await fs.readFile(path.join(ROOT_DIR, 'dist/server.mjs'));
  const mig1Buf = await fs.readFile(path.join(ROOT_DIR, 'migrations/001_video_schema.sql'));
  const mig2Buf = await fs.readFile(
    path.join(ROOT_DIR, 'migrations/002_video_annotations_and_sharing.sql')
  );
  const mig3Buf = await fs.readFile(
    path.join(ROOT_DIR, 'migrations/003_sdk_v2_club_sharing_and_seasons.sql')
  );
  const mig4Buf = await fs.readFile(
    path.join(ROOT_DIR, 'migrations/004_ownership_shares_and_user_scope.sql')
  );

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

test('SDK v2.0 Anmerkungs-Sichtbarkeit inkl. strikter PRIVATE-Isolation (#13)', async () => {
  const mod = await ladeTsModul('src/services/annotationVisibility.ts');

  // Legacy-Normalisierung & PRIVATE
  assert.equal(mod.normalisiereSichtbarkeit('COACHES_ONLY'), 'STAFF_ONLY');
  assert.equal(mod.normalisiereSichtbarkeit('ALL_PLAYERS'), 'ALL_MEMBERS');
  assert.equal(mod.normalisiereSichtbarkeit('UNIT_OFFENSE'), 'GROUP:Offense');
  assert.equal(mod.normalisiereSichtbarkeit('PRIVATE'), 'PRIVATE');

  // Strikte PRIVATE-Isolation: selbst TEAM_ADMIN sieht fremde PRIVATE-Notizen NICHT
  assert.equal(
    mod.istAnmerkungFuerBenutzerSichtbar('PRIVATE', 'MEMBER', [], true, 'user-a', 'user-a'),
    true
  );
  assert.equal(
    mod.istAnmerkungFuerBenutzerSichtbar('PRIVATE', 'TEAM_ADMIN', [], true, 'user-a', 'user-admin'),
    false
  );
  assert.equal(
    mod.istAnmerkungFuerBenutzerSichtbar('PRIVATE', 'STAFF', [], false, 'user-a', 'user-coach'),
    false
  );

  // Rollen & dynamische Gruppen
  assert.equal(mod.istAnmerkungFuerBenutzerSichtbar('STAFF_ONLY', 'STAFF', [], true), true);
  assert.equal(mod.istAnmerkungFuerBenutzerSichtbar('STAFF_ONLY', 'TEAM_ADMIN', [], true), true);
  assert.equal(mod.istAnmerkungFuerBenutzerSichtbar('STAFF_ONLY', 'MEMBER', ['Offense'], true), false);
  assert.equal(mod.istAnmerkungFuerBenutzerSichtbar('GROUP:Offense', 'MEMBER', ['Offense'], true), true);
  assert.equal(mod.istAnmerkungFuerBenutzerSichtbar('GROUP:Angriff', 'MEMBER', ['Angriff'], true), true);
  assert.equal(mod.istAnmerkungFuerBenutzerSichtbar('GROUP:Defense', 'MEMBER', ['Offense'], true), false);
  assert.equal(mod.istAnmerkungFuerBenutzerSichtbar('ALL_MEMBERS', 'MEMBER', [], true), true);
  assert.equal(mod.istAnmerkungFuerBenutzerSichtbar('GROUP:Defense', 'MEMBER', ['Offense'], false), true);
  assert.equal(mod.istAnmerkungFuerBenutzerSichtbar('STAFF_ONLY', 'MEMBER', ['Offense'], false), false);

  const elements = [
    { id: '1', type: 'arrow', color: '#EF4444', strokeWidth: 0.0028, visibility: 'STAFF_ONLY', authorUuid: 'u-hc', authorName: 'HC', start: { x: 0, y: 0 }, end: { x: 1, y: 1 } },
    { id: '2', type: 'block_line', color: '#38BDF8', strokeWidth: 0.0028, visibility: 'GROUP:Offense', authorUuid: 'u-oc', authorName: 'OC', start: { x: 0, y: 0 }, end: { x: 1, y: 1 } },
    { id: '3', type: 'dashed_line', color: '#94A3B8', strokeWidth: 0.0028, visibility: 'PRIVATE', authorUuid: 'u-player-1', authorName: 'P1', start: { x: 0, y: 0 }, end: { x: 1, y: 1 } },
  ];
  const fuerSpieler1 = mod.filtereTelestrationElementeFuerBenutzer(elements, 'MEMBER', ['Offense'], true, 'u-player-1');
  assert.deepEqual(fuerSpieler1.map((e) => e.id), ['2', '3']);
  const fuerAdmin = mod.filtereTelestrationElementeFuerBenutzer(elements, 'TEAM_ADMIN', [], true, 'u-admin');
  assert.deepEqual(fuerAdmin.map((e) => e.id), ['1', '2']);
});

test('Issue #13: Zero-Storage-Erkennung (inkl. BYO-Node-Ausnahme) & granulare Sharing-Rechte', async () => {
  const permMod = await ladeTsModul('src/services/sharePermissions.ts');
  const dummyStorage = {};

  // 0 Quota + kein BYO-Node -> ZERO_STORAGE_DEMO
  const zeroUser = permMod.ermittleScopeSpeicherInfo({
    user: { uuid: 'u1', speicher: { quotaBytes: 0, usedBytes: 0, istByoNode: false } },
    club: null,
    team: null,
    activeScope: { type: 'user', id: 'u1' },
    storage: dummyStorage,
  });
  assert.equal(zeroUser.mode, 'ZERO_STORAGE_DEMO');
  assert.equal(zeroUser.canUpload, false);

  // 0 Quota + BYO-Node -> ACTIVE (BYO unbegrenzt)
  const byoClub = permMod.ermittleScopeSpeicherInfo({
    user: { uuid: 'u1' },
    club: { id: 'c1', speicher: { quotaBytes: 0, usedBytes: 1024, istByoNode: true } },
    team: null,
    activeScope: { type: 'club', id: 'c1' },
    storage: dummyStorage,
  });
  assert.equal(byoClub.mode, 'ACTIVE');
  assert.equal(byoClub.canUpload, true);

  // Effektive Rechte: Eigentümer vs. Team-Mitglied vs. Share-Empfänger
  const ownerRechte = permMod.ermittleEffektiveVideoRechte({
    ownerScope: 'user:u1',
    createdByUserId: 'u1',
    ownerTeamId: null,
    activeScope: { type: 'user', id: 'u1' },
    userUuid: 'u1',
    istSysadmin: false,
    clubId: null,
    teamId: null,
    clubRolle: null,
    effektiveTeamRolle: null,
    isReadOnly: false,
    matchingShares: [],
  });
  assert.equal(ownerRechte.isOwner, true);
  assert.equal(ownerRechte.canManage, true);
  assert.equal(ownerRechte.canShare, true);
  assert.equal(ownerRechte.canDelete, true);

  const memberRechte = permMod.ermittleEffektiveVideoRechte({
    ownerScope: 'club:c1',
    createdByUserId: 'u-coach',
    ownerTeamId: 't1',
    activeScope: { type: 'team', id: 't1' },
    userUuid: 'u-player',
    istSysadmin: false,
    clubId: 'c1',
    teamId: 't1',
    clubRolle: 'CLUB_MEMBER',
    effektiveTeamRolle: 'MEMBER',
    isReadOnly: false,
    matchingShares: [],
  });
  assert.deepEqual(memberRechte.permissions, ['video:view', 'video:annotate_private']);
  assert.equal(memberRechte.canManage, false);
  assert.equal(memberRechte.canDelete, false);

  const shareEmpfaengerRechte = permMod.ermittleEffektiveVideoRechte({
    ownerScope: 'club:c1',
    createdByUserId: 'u-coach',
    ownerTeamId: 't1',
    activeScope: { type: 'user', id: 'u-ext' },
    userUuid: 'u-ext',
    istSysadmin: false,
    clubId: null,
    teamId: null,
    clubRolle: null,
    effektiveTeamRolle: null,
    isReadOnly: false,
    matchingShares: [
      {
        permissions: ['video:view', 'video:annotate_private', 'video:annotate_shared'],
      },
    ],
  });
  assert.equal(shareEmpfaengerRechte.canView, true);
  assert.equal(shareEmpfaengerRechte.canAnnotatePrivate, true);
  assert.equal(shareEmpfaengerRechte.canAnnotateShared, true);
  assert.equal(shareEmpfaengerRechte.canManage, false);
});

test('Issue #13 Backend: user-Scope Zero-Storage-Demo, Share-CRUD & kaskadierendes Owner-Delete', async () => {
  const serverMod = await import(pathToFileURL(path.join(ROOT_DIR, 'dist/server.mjs')).href);
  const backend = serverMod.backendPlugin ?? serverMod.default;

  const geloeschteObjekte = [];
  const sharesStore = [];
  const reelsStore = [
    {
      id: 'reel-user-1',
      owner_club_id: 'user:u-owner',
      owner_team_id: 'user:u-owner',
      owner_team_name: 'Owner',
      owner_scope: 'user:u-owner',
      created_by_user_id: 'u-owner',
      created_by: 'u-owner',
      storage_prefix: 'users/u-owner/video',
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
      club_id: 'user:u-owner',
      season: '2026',
      title: 'Mein Analyse-Clip',
      category: 'GAME',
      event_date: '2026-12-01',
      visibility: 'STAFF_ONLY',
      access_mode: 'OWNER',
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
    async query(sql, params = []) {
      if (sql.includes('FROM mod_video_team_reel_access a') && sql.includes('WHERE a.team_id = $1')) {
        return { rows: [] };
      }
      if (sql.includes('FROM mod_video_team_reel_access') && sql.includes('WHERE reel_id = $1 AND team_id = $2')) {
        return {
          rows: accessStore.filter((a) => a.reel_id === params[0] && a.team_id === params[1]),
        };
      }
      if (sql.includes('FROM mod_video_shares s') && sql.includes('JOIN mod_video_media_reels m')) {
        return { rows: [] };
      }
      if (!sql.trim().startsWith('DELETE') && sql.includes('FROM mod_video_shares') && sql.includes('WHERE reel_id = $1')) {
        return { rows: sharesStore.filter((s) => s.reel_id === params[0]) };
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
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };
        const idx = sharesStore.findIndex(
          (s) => s.reel_id === eintrag.reel_id && s.target_scope === eintrag.target_scope
        );
        if (idx >= 0) sharesStore[idx] = eintrag;
        else sharesStore.push(eintrag);
        return { rows: [eintrag] };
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
        return { rows: reelsStore.filter((r) => r.id === params[0]) };
      }
      if (sql.includes('SELECT DISTINCT s3_key, file_size_bytes FROM mod_video_play_angles')) {
        return { rows: anglesStore };
      }
      return { rows: [] };
    },
  };

  const erstelleUserCtx = (quotaBytes) => ({
    pluginId: 'video-analysis',
    club: null,
    team: null,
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
    clubRolle: null,
    effektiveTeamRolle: null,
    userGroups: [],
    isReadOnly: false,
    db: mockDb,
    storage: {
      prefix: 'users/u-owner/video',
      async deleteObject(objectPath, sizeBytes) {
        geloeschteObjekte.push({ objectPath, sizeBytes });
      },
    },
  });

  // 1) Zero-Storage-Demo im user-Scope
  const zeroCtx = erstelleUserCtx(0);
  const statusRes = await backend.handleRequest(
    { method: 'GET', path: '/storage/status', query: {}, body: undefined, headers: {}, scope: 'user' },
    zeroCtx
  );
  assert.equal(statusRes.status, 200);
  assert.equal(statusRes.body.storageStatus.mode, 'ZERO_STORAGE_DEMO');
  assert.equal(statusRes.body.storageStatus.canUpload, false);
  assert.equal(statusRes.body.isZeroStorageDemo, true);

  const reelsRes = await backend.handleRequest(
    { method: 'GET', path: '/reels', query: {}, body: undefined, headers: {}, scope: 'user' },
    zeroCtx
  );
  assert.equal(reelsRes.status, 200);
  assert.equal(reelsRes.body.isZeroStorageDemo, true);
  assert.equal(reelsRes.body.reels.length, 1);
  assert.equal(reelsRes.body.reels[0].id, 'demo-sideline-sample');
  assert.equal(reelsRes.body.reels[0].isDemo, true);

  const demoDetailRes = await backend.handleRequest(
    { method: 'GET', path: '/reels/demo-sideline-sample', query: {}, body: undefined, headers: {}, scope: 'user' },
    zeroCtx
  );
  assert.equal(demoDetailRes.status, 200);
  assert.equal(demoDetailRes.body.reel.isDemo, true);
  assert.equal(demoDetailRes.body.plays.length, 2);

  const blockedUploadRes = await backend.handleRequest(
    { method: 'POST', path: '/reels', query: {}, body: { title: 'Blocked' }, headers: {}, scope: 'user' },
    zeroCtx
  );
  assert.equal(blockedUploadRes.status, 403);
  assert.equal(blockedUploadRes.body.code, 'ZERO_STORAGE_READ_ONLY');

  // 2) Direktes Nutzer-zu-Nutzer-Sharing im user-Scope mit aktivem Speicher
  const activeCtx = erstelleUserCtx(5_000_000_000);
  const createShareRes = await backend.handleRequest(
    {
      method: 'POST',
      path: '/reels/reel-user-1/shares',
      query: {},
      body: {
        targetScope: 'user:u-friend',
        targetLabel: 'Coach Freund',
        permissions: ['video:view', 'video:annotate_private'],
      },
      headers: {},
      scope: 'user',
    },
    activeCtx
  );
  assert.equal(createShareRes.status, 201);
  assert.equal(createShareRes.body.share.targetScope, 'user:u-friend');

  const listShareRes = await backend.handleRequest(
    { method: 'GET', path: '/reels/reel-user-1/shares', query: {}, body: undefined, headers: {}, scope: 'user' },
    activeCtx
  );
  assert.equal(listShareRes.status, 200);
  assert.equal(listShareRes.body.shares.length, 1);

  // 3) Kaskadierendes Owner-Delete inkl. Storage-Bereinigung
  const delRes = await backend.handleRequest(
    { method: 'DELETE', path: '/reels/reel-user-1', query: {}, body: undefined, headers: {}, scope: 'user' },
    activeCtx
  );
  assert.equal(delRes.status, 200);
  assert.equal(delRes.body.ok, true);
  assert.equal(delRes.body.deletedCascading, true);
  assert.equal(delRes.body.refCount, 0);
  assert.equal(reelsStore.length, 0);
  assert.equal(geloeschteObjekte.length, 1);
  assert.equal(geloeschteObjekte[0].objectPath, 'reels/clip1.mp4');
  assert.equal(geloeschteObjekte[0].sizeBytes, 5000);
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

  const schema = tagMod.erstelleStandardTeamSchema('team-1');
  const zielPlays = [
    { id: 'p1', playNumber: 1, breakdown: { off_form: 'Existing Form', down: 1 } },
    { id: 'p2', playNumber: 2, breakdown: {} },
  ];

  const vorschau = csvMod.erstelleHudlCsvVorschau(csvText, schema, zielPlays);
  const playNrSpalte = vorschau.columns.find((s) => s.csvHeader === 'PLAY #');
  const formSpalte = vorschau.columns.find((s) => s.csvHeader === 'OFF FORM');
  const customSpalte = vorschau.columns.find((s) => s.csvHeader === 'CUSTOM BLITZ');

  assert.equal(playNrSpalte.action, 'map_existing');
  assert.equal(playNrSpalte.targetFieldKey, 'play_number');
  assert.equal(formSpalte.action, 'map_existing');
  assert.equal(formSpalte.targetFieldKey, 'off_form');
  assert.equal(customSpalte.action, 'create_custom');

  const mergeErg = csvMod.wendeHudlCsvMappingAn(vorschau, schema, zielPlays, 'merge_empty');
  assert.equal(mergeErg.matchedCount, 2);
  assert.equal(mergeErg.newCustomFields.length, 1);
  assert.equal(mergeErg.newCustomFields[0].key, 'hudl_custom_blitz');
  assert.equal(mergeErg.playPatches[0].breakdown.off_form, 'Existing Form');
  assert.equal(mergeErg.playPatches[0].breakdown.gn_ls, 8);
  assert.equal(mergeErg.playPatches[0].breakdown.hudl_custom_blitz, 'Cover 3');

  const overwriteErg = csvMod.wendeHudlCsvMappingAn(vorschau, schema, zielPlays, 'overwrite');
  assert.equal(overwriteErg.playPatches[0].breakdown.off_form, 'Trips Right, Gun');
  assert.equal(overwriteErg.playPatches[1].breakdown.gn_ls, -4);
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

  const text = Buffer.from(bytes).toString('latin1');
  assert.ok(text.includes('metadata/reel.json'));
  assert.ok(text.includes('clips/play-001.mp4'));
  assert.ok(text.includes('PK\x01\x02'));
  assert.ok(text.includes('PK\x05\x06'));
});

test('handlePublicRequest (#8) unterstützt includeMetadata & publicCtx S3-Signing', async () => {
  const serverMod = await import(pathToFileURL(path.join(ROOT_DIR, 'dist/server.mjs')).href);
  const backend = serverMod.backendPlugin ?? serverMod.default;

  const mockDb = {
    async query(sql) {
      if (sql.includes('FROM mod_video_share_links')) {
        return {
          rows: [
            {
              id: 'shl-1',
              team_id: 'team-1',
              access_id: 'acc-1',
              reel_id: 'reel-1',
              allowed_fields_json: null,
              include_metadata: false,
              expires_at: new Date(Date.now() + 86400_000).toISOString(),
              revoked_at: null,
            },
          ],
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
              s3_key: 'clubs/c1/teams/team-1/video/clip1.mp4',
              file_name: 'clip1.mp4',
              file_size_bytes: 12345,
              start_ms: 0,
              end_ms: 10000,
              offset_ms: null,
            },
          ],
        };
      }
      return { rows: [] };
    },
  };

  const resOhneCtx = await backend.handlePublicRequest(
    { method: 'GET', path: '/share/test-token', query: {}, body: undefined, headers: {} },
    mockDb
  );
  assert.equal(resOhneCtx.status, 200);
  assert.equal(resOhneCtx.body.includeMetadata, false);
  assert.equal(resOhneCtx.body.s3DownloadVerfuegbar, false);
  assert.deepEqual(resOhneCtx.body.plays[0].breakdown, {});

  const resMitCtx = await backend.handlePublicRequest(
    { method: 'GET', path: '/share/test-token', query: {}, body: undefined, headers: {} },
    mockDb,
    {
      async getSignedDownloadUrlForTeam({ objectPath }) {
        return { url: `https://signed.example/${encodeURIComponent(objectPath)}` };
      },
    }
  );
  assert.equal(resMitCtx.status, 200);
  assert.equal(resMitCtx.body.s3DownloadVerfuegbar, true);
  assert.match(
    resMitCtx.body.plays[0].sources.SIDELINE.streamUrl,
    /^https:\/\/signed\.example\//
  );
});

test('Release-Workflow nutzt SDK-v2.0-Artefakte und --legacy-peer-deps', async () => {
  const workflow = await fs.readFile(
    path.join(ROOT_DIR, '.github/workflows/release.yml'),
    'utf8'
  );
  assert.match(workflow, /npm ci --include=dev --legacy-peer-deps/);
  assert.match(workflow, /npm install --include=dev --legacy-peer-deps/);
  assert.match(workflow, /build-release\/video-analysis\.tar\.gz/);
  assert.match(workflow, /build-release\/plugin\.json/);
});
