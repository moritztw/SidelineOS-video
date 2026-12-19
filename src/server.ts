import crypto from 'node:crypto';
import type {
  ActiveScope,
  EntityHookKontext,
  GrantPermission,
  MemberSpaceSummary,
  ObjectLocation,
  PickableEntityItem,
  PluginBackendKontext,
  PluginDbScope,
  PluginSearchResultItem,
  PluginStorageScope,
  PrincipalRef,
  ResolvedEntitySummary,
  SidelineBackendPlugin,
  SpaceRolle,
  StorageNodeOwnerScope,
} from '@sidelineos/plugin-sdk';
import sql001 from '../migrations/001_video_schema.sql';
import sql002 from '../migrations/002_video_annotations_and_sharing.sql';
import sql003 from '../migrations/003_sdk_v2_club_sharing_and_seasons.sql';
import sql004 from '../migrations/004_ownership_shares_and_user_scope.sql';
import sql005 from '../migrations/005_sdk_v3_unified_spaces_and_slots.sql';
import manifest from '../plugin.json';
import {
  bereinigeAnmerkungsKonfig,
  filtereTelestrationElementeFuerBenutzer,
  istAnmerkungFuerBenutzerSichtbar,
  istStaffOderAdminRolle,
  normalisiereSichtbarkeit,
} from './services/annotationVisibility';
import { validiereSidelineBundle } from './services/bundleSchema';
import {
  erstelleDemoReelDetail,
  erstelleDemoReelUebersicht,
  istDemoReelId,
} from './services/demoFallback';
import { STANDARD_HOTKEYS, bereinigeHotkeyBelegung } from './services/frameAndHotkeys';
import {
  ermittleAktivePrincipalsFuerKontext,
  ermittleAktivenScope,
  ermittleEffektiveVideoRechte,
  ermittleOwnerScope,
  ermittleScopeSpeicherInfo,
  hatPassendenSpaceTag,
  hatVideoRecht,
  kannDirektImScopeSignieren,
  normalisiereOwnerScope,
  normalisiereSharePermissions,
  validiereTargetScope,
  videoPermissionsZuCoreGrant,
} from './services/sharePermissions';
import {
  ergaenzeTeamWoerterbuch,
  erstelleStandardTeamSchema,
  filtereBreakdownAufFelder,
} from './services/taggingEngine';
import type {
  AnmerkungsFreigabeKonfig,
  BenutzerVideoPraeferenzen,
  ClubReelUebersicht,
  ClubTeamInfo,
  CoachNotiz,
  PlayBreakdownDaten,
  PlayEintrag,
  PlayWinkelQuelle,
  PluginSaisonEintrag,
  PublicShareAnsichtDaten,
  QuellenModus,
  ReelAccessMode,
  ReelShareScope,
  SichtbarkeitsStufe,
  SmartPlaylist,
  TaggingFeldKonfig,
  TeamReelFreigabeEintrag,
  TeamTaggingSchema,
  TelestrationElement,
  VideoKategorie,
  VideoReelEintrag,
  VideoShareEintrag,
  VideoSharePermission,
} from './types/video';

type RouteAntwort = { status: number; body: unknown };

function erstelleSchreibschutzAntwort(ctx: PluginBackendKontext): RouteAntwort {
  if (ctx.space?.status === 'LOCKED' || ctx.lockInfo) {
    return {
      status: 423,
      body: {
        fehler:
          'Dieser Space ist vorübergehend extern gesperrt (Nur-Lese-Modus). Änderungen sind gesperrt.',
        code: 'SPACE_LOCKED',
        lockOwnerNode: ctx.lockInfo?.ownerNode ?? ctx.space?.lockOwnerNode ?? null,
        lockExpiresAt: ctx.lockInfo?.expiresAt ?? ctx.space?.lockExpiresAt ?? null,
      },
    };
  }
  if (ctx.effectiveRole === 'GUEST') {
    return {
      status: 403,
      body: {
        fehler: 'Gast-Zugriff (Nur-Lese-Modus). Änderungen sind nicht erlaubt.',
        code: 'GUEST_READ_ONLY',
      },
    };
  }
  return {
    status: 409,
    body: {
      fehler: 'Dieser Space ist archiviert (Nur-Lese-Modus). Änderungen sind gesperrt.',
      code: 'SPACE_ARCHIVED',
    },
  };
}

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token.trim()).digest('hex');
}

function bereinigeStorageObjektPfad(rohPfad: unknown, prefix: string): string | null {
  if (typeof rohPfad !== 'string') return null;
  const bereinigt = rohPfad.trim().replace(/^\/+/, '');
  if (!bereinigt || bereinigt.includes('..') || bereinigt.includes('\\')) return null;
  const normPrefix = prefix.replace(/^\/+/, '').replace(/\/+$/, '');
  if (normPrefix && (bereinigt === normPrefix || bereinigt.startsWith(`${normPrefix}/`))) {
    return bereinigt.slice(normPrefix.length).replace(/^\/+/, '') || null;
  }
  return bereinigt;
}

function parseJson<T>(wert: unknown, fallback: T): T {
  if (wert === null || wert === undefined) return fallback;
  if (typeof wert === 'string') {
    try {
      return JSON.parse(wert) as T;
    } catch {
      return fallback;
    }
  }
  return wert as T;
}

function normalisierePfad(rawPath: string): string {
  const bereinigt = rawPath.replace(/\/+$/, '');
  return bereinigt || '/';
}

function mappeStorageFehler(err: unknown): RouteAntwort {
  const obj = err as {
    status?: number;
    statusCode?: number;
    code?: string;
    message?: string;
    lockOwnerNode?: string;
    lockExpiresAt?: string | null;
  };
  const code = obj?.code ?? '';
  const status = obj?.status ?? obj?.statusCode ?? 0;
  if (status === 413 || code === 'STORAGE_QUOTA_EXCEEDED' || /quota/i.test(obj?.message ?? '')) {
    return {
      status: 413,
      body: {
        fehler:
          'Speicherlimit erreicht (HTTP 413). Bitte Speicher freigeben, einen anderen Pool wählen oder das Kontingent erhöhen.',
        code: 'STORAGE_QUOTA_EXCEEDED',
      },
    };
  }
  if (status === 423 || code === 'SPACE_LOCKED') {
    return {
      status: 423,
      body: {
        fehler: obj?.message ?? 'Der Ziel-Space ist vorübergehend gesperrt (HTTP 423).',
        code: 'SPACE_LOCKED',
        lockOwnerNode: obj?.lockOwnerNode ?? null,
        lockExpiresAt: obj?.lockExpiresAt ?? null,
      },
    };
  }
  if (status === 409 && code === 'STORAGE_NODE_UNAVAILABLE') {
    return {
      status: 409,
      body: {
        fehler:
          obj?.message ?? 'Der gewählte Speicher-Pool ist aktuell nicht beschreibbar (DRAINING/READ_ONLY).',
        code: 'STORAGE_NODE_UNAVAILABLE',
      },
    };
  }
  if (status === 403 && code === 'STORAGE_NODE_SCOPE_MISMATCH') {
    return {
      status: 403,
      body: {
        fehler: obj?.message ?? 'Der gewählte Speicher-Pool gehört nicht zum aktiven Scope.',
        code: 'STORAGE_NODE_SCOPE_MISMATCH',
      },
    };
  }
  if (status === 409 || code === 'SPACE_ARCHIVED' || code === 'TEAM_ARCHIVED_READ_ONLY') {
    return {
      status: 409,
      body: {
        fehler: obj?.message ?? 'Dieser Space ist archiviert (Nur-Lese-Modus). Änderungen sind gesperrt.',
        code: 'SPACE_ARCHIVED',
      },
    };
  }
  return {
    status: status >= 400 && status < 600 ? status : 500,
    body: { fehler: obj?.message ?? 'Storage-Operation fehlgeschlagen.', code: code || undefined },
  };
}

function istSchreibMethode(method: string): boolean {
  return method === 'POST' || method === 'PUT' || method === 'PATCH' || method === 'DELETE';
}

function istSpaceAdminKontext(ctx: PluginBackendKontext): boolean {
  return ctx.effectiveRole === 'SPACE_ADMIN' || ctx.user.istSysadmin;
}

async function registriereAktuellenSpace(ctx: PluginBackendKontext): Promise<void> {
  if (!ctx.space) return;
  try {
    await ctx.db.query(
      `INSERT INTO mod_video_club_teams (club_id, team_id, team_name, team_slug, team_status, last_seen_at)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (club_id, team_id) DO UPDATE SET
         team_name = EXCLUDED.team_name,
         team_slug = EXCLUDED.team_slug,
         team_status = EXCLUDED.team_status,
         last_seen_at = EXCLUDED.last_seen_at`,
      [
        ctx.space.rootSpaceId,
        ctx.space.id,
        ctx.space.name,
        ctx.space.slug ?? '',
        ctx.space.status ?? 'ACTIVE',
        new Date().toISOString(),
      ]
    );
  } catch {
    // Fallback bei minimalen Test-DB-Mocks
  }
}

async function ladeOderErstelleSaisons(
  db: PluginDbScope,
  teamId: string,
  clubId: string
): Promise<{ seasons: PluginSaisonEintrag[]; activeSeason: string }> {
  const res = await db.query<{
    id: string;
    club_id: string;
    team_id: string;
    name: string;
    is_active: boolean;
    sort_order: number;
    created_at: string;
  }>(
    `SELECT id, club_id, team_id, name, is_active, sort_order, created_at
     FROM mod_video_seasons
     WHERE team_id = $1
     ORDER BY sort_order DESC, name DESC`,
    [teamId]
  );

  if (res.rows.length > 0) {
    const seasons: PluginSaisonEintrag[] = res.rows.map((r) => ({
      id: r.id,
      clubId: r.club_id || clubId,
      teamId: r.team_id,
      name: r.name,
      isActive: Boolean(r.is_active),
      sortOrder: Number(r.sort_order ?? 0),
      createdAt: r.created_at,
    }));
    const aktiv = seasons.find((s) => s.isActive)?.name ?? seasons[0].name;
    return { seasons, activeSeason: aktiv };
  }

  const standardJahr = String(new Date().getFullYear());
  const id = `ssn-${crypto.randomUUID()}`;
  const now = new Date().toISOString();
  try {
    await db.query(
      `INSERT INTO mod_video_seasons (id, club_id, team_id, name, is_active, sort_order, created_at)
       VALUES ($1, $2, $3, $4, TRUE, 100, $5)
       ON CONFLICT (team_id, name) DO NOTHING`,
      [id, clubId, teamId, standardJahr, now]
    );
  } catch {
    // Fallback bei Mocks
  }
  return {
    seasons: [
      {
        id,
        clubId,
        teamId,
        name: standardJahr,
        isActive: true,
        sortOrder: 100,
        createdAt: now,
      },
    ],
    activeSeason: standardJahr,
  };
}

async function ladeTeamSchema(db: PluginDbScope, teamId: string): Promise<TeamTaggingSchema> {
  const res = await db.query<{
    team_id: string;
    active_fields_json: unknown;
    custom_fields_json: unknown;
    dictionary_json: unknown;
    annotation_sharing_json: unknown;
    updated_at: string;
  }>(
    `SELECT team_id, active_fields_json, custom_fields_json, dictionary_json, annotation_sharing_json, updated_at
     FROM mod_video_team_schemas WHERE team_id = $1 LIMIT 1`,
    [teamId]
  );

  const basis = erstelleStandardTeamSchema(teamId);
  if (res.rows.length === 0) {
    return {
      ...basis,
      annotationSharing: bereinigeAnmerkungsKonfig(null),
    };
  }
  const row = res.rows[0];
  const savedFields = parseJson(row.active_fields_json, basis.fields);
  const customFields = parseJson<TeamTaggingSchema['fields']>(row.custom_fields_json, []);
  const dict = parseJson<Record<string, string[]>>(row.dictionary_json, basis.dictionary);
  const annotationSharing = bereinigeAnmerkungsKonfig(
    parseJson<Partial<AnmerkungsFreigabeKonfig> | null>(row.annotation_sharing_json, null)
  );

  const mergedFields = Array.isArray(savedFields) && savedFields.length > 0 ? [...savedFields] : [...basis.fields];
  const existingKeys = new Set(mergedFields.map((f) => f.key));
  for (const cf of customFields) {
    if (!existingKeys.has(cf.key)) {
      mergedFields.push({ ...cf, custom: true });
      existingKeys.add(cf.key);
    }
  }

  return {
    teamId,
    fields: mergedFields,
    dictionary: dict,
    annotationSharing,
    updatedAt: row.updated_at ?? basis.updatedAt,
  };
}

async function speichereTeamSchemaFelderUndDict(
  db: PluginDbScope,
  teamId: string,
  schema: TeamTaggingSchema,
  now: string
): Promise<void> {
  await db.query(
    `INSERT INTO mod_video_team_schemas (
       team_id, active_fields_json, custom_fields_json, dictionary_json, annotation_sharing_json, updated_at
     ) VALUES ($1, $2::jsonb, $3::jsonb, $4::jsonb, $5::jsonb, $6)
     ON CONFLICT (team_id) DO UPDATE SET
       active_fields_json = EXCLUDED.active_fields_json,
       custom_fields_json = EXCLUDED.custom_fields_json,
       dictionary_json = EXCLUDED.dictionary_json,
       annotation_sharing_json = EXCLUDED.annotation_sharing_json,
       updated_at = EXCLUDED.updated_at`,
    [
      teamId,
      JSON.stringify(schema.fields),
      JSON.stringify(schema.fields.filter((f) => f.custom)),
      JSON.stringify(schema.dictionary),
      JSON.stringify(bereinigeAnmerkungsKonfig(schema.annotationSharing)),
      now,
    ]
  );
}

async function ladePlaysFuerReel(
  db: PluginDbScope,
  reelId: string,
  teamId: string,
  allowedFields: string[] | null,
  storage?: Pick<PluginStorageScope, 'prefix' | 'getSignedDownloadUrl'>
): Promise<PlayEintrag[]> {
  const playsRes = await db.query<{
    id: string;
    reel_id: string;
    play_number: number;
    sort_order: number;
    breakdown_json: unknown;
  }>(
    `SELECT id, reel_id, play_number, sort_order, breakdown_json
     FROM mod_video_plays
     WHERE reel_id = $1 AND team_id = $2
     ORDER BY sort_order ASC, play_number ASC`,
    [reelId, teamId]
  );

  if (playsRes.rows.length === 0) return [];

  const anglesRes = await db.query<{
    id: string;
    play_id: string;
    angle_code: string;
    source_mode: QuellenModus;
    s3_key: string;
    file_name: string;
    file_size_bytes: number;
    start_ms: number;
    end_ms: number;
    offset_ms: number | null;
  }>(
    `SELECT id, play_id, angle_code, source_mode, s3_key, file_name, file_size_bytes, start_ms, end_ms, offset_ms
     FROM mod_video_play_angles
     WHERE reel_id = $1
     ORDER BY angle_code ASC`,
    [reelId]
  );

  const urlCache = new Map<string, string>();
  const anglesByPlay = new Map<string, Record<string, PlayWinkelQuelle>>();

  for (const row of anglesRes.rows) {
    let streamUrl: string | undefined;
    if (storage && row.s3_key) {
      const objPath = bereinigeStorageObjektPfad(row.s3_key, storage.prefix) ?? row.s3_key;
      if (urlCache.has(objPath)) {
        streamUrl = urlCache.get(objPath);
      } else {
        try {
          const signed = await storage.getSignedDownloadUrl({
            objectPath: objPath,
            expiresInSeconds: 1800,
          });
          streamUrl = signed.url;
          urlCache.set(objPath, signed.url);
        } catch {
          streamUrl = undefined;
        }
      }
    }

    const bucket = anglesByPlay.get(row.play_id) ?? {};
    bucket[row.angle_code] = {
      id: row.id,
      angleCode: row.angle_code,
      sourceMode: row.source_mode,
      s3Key: row.s3_key,
      fileName: row.file_name,
      fileSizeBytes: Number(row.file_size_bytes ?? 0),
      startMs: Number(row.start_ms ?? 0),
      endMs: Number(row.end_ms ?? 0),
      offsetMs: row.offset_ms === null ? null : Number(row.offset_ms),
      ...(streamUrl ? { streamUrl } : {}),
    };
    anglesByPlay.set(row.play_id, bucket);
  }

  return playsRes.rows.map((p) => {
    const rohBreakdown = parseJson<PlayBreakdownDaten>(p.breakdown_json, {});
    const breakdown = allowedFields
      ? filtereBreakdownAufFelder(rohBreakdown, allowedFields)
      : rohBreakdown;
    return {
      id: p.id,
      reelId: p.reel_id,
      playNumber: Number(p.play_number),
      sortOrder: Number(p.sort_order),
      breakdown,
      sources: anglesByPlay.get(p.id) ?? {},
    };
  });
}

/**
 * Klont Spielzug-Referenzen (Zero-Copy: identische s3_key-Verweise, kein Speicher-Duplikat)
 * vom Quell-Team in ein Ziel-Team, wenn dieses `OWN_BREAKDOWN`-Rechte erhält.
 */
async function klonePlaysZeroCopyFuerTeam(
  db: PluginDbScope,
  reelId: string,
  sourceTeamId: string,
  targetTeamId: string,
  allowedFields: string[] | null,
  now: string
): Promise<void> {
  const existing = await db.query<{ id: string }>(
    `SELECT id FROM mod_video_plays WHERE reel_id = $1 AND team_id = $2 LIMIT 1`,
    [reelId, targetTeamId]
  );
  if (existing.rows.length > 0) return;

  const quellPlays = await ladePlaysFuerReel(db, reelId, sourceTeamId, allowedFields);
  for (const qp of quellPlays) {
    const neuePlayId = `play-${crypto.randomUUID()}`;
    await db.query(
      `INSERT INTO mod_video_plays (id, reel_id, team_id, play_number, sort_order, breakdown_json, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $7)`,
      [neuePlayId, reelId, targetTeamId, qp.playNumber, qp.sortOrder, JSON.stringify(qp.breakdown ?? {}), now]
    );
    for (const [angleCode, src] of Object.entries(qp.sources)) {
      await db.query(
        `INSERT INTO mod_video_play_angles (
           id, play_id, reel_id, angle_code, source_mode, s3_key, file_name, file_size_bytes, start_ms, end_ms, offset_ms
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [
          `ang-${crypto.randomUUID()}`,
          neuePlayId,
          reelId,
          angleCode,
          src.sourceMode,
          src.s3Key,
          src.fileName,
          src.fileSizeBytes,
          src.startMs,
          src.endMs,
          src.offsetMs ?? null,
        ]
      );
    }
  }
}

interface GeloesterReelZugriff {
  accessId: string;
  reelId: string;
  teamId: string;
  clubId: string;
  ownerScope: string;
  createdByUserId: string;
  storagePrefix: string;
  ownerTeamId: string;
  ownerTeamName: string;
  season: string;
  title: string;
  category: VideoKategorie;
  eventDate: string;
  visibility: SichtbarkeitsStufe;
  shareScope: ReelShareScope;
  clubWideAccessMode: Exclude<ReelAccessMode, 'OWNER'>;
  accessMode: ReelAccessMode;
  sharedFromTeamId: string | null;
  sharedFromTeamName: string | null;
  allowedFields: string[] | null;
  refCount: number;
  totalSizeBytes: number;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  istVirtuellerClubZugriff: boolean;
  effectivePermissions: VideoSharePermission[];
  isOwner: boolean;
  canDelete: boolean;
  playbackBridgeRequired: boolean;
  eventUri?: string | null;
  storageNodeId?: string;
  allowedTags?: string[];
}

function ermittleScopeWorkspaceId(ctx: PluginBackendKontext): string {
  const aktiv = ermittleAktivenScope(ctx);
  if (aktiv.type === 'space') return aktiv.id;
  return `user:${ctx.user.uuid}`;
}

function ermittleAktiveZielScopesFuerKontext(ctx: PluginBackendKontext): PrincipalRef[] {
  return ermittleAktivePrincipalsFuerKontext(ctx);
}

async function ladeVideoSharesFuerReel(
  db: PluginDbScope,
  reelId: string
): Promise<VideoShareEintrag[]> {
  try {
    const res = await db.query<{
      id: string;
      reel_id: string;
      target_scope: string;
      target_label: string;
      permissions_json: unknown;
      allowed_fields_json: unknown;
      core_grant_id?: string | null;
      expires_at?: string | null;
      granted_by_user_id: string;
      created_at: string;
      updated_at: string;
    }>(
      `SELECT id, reel_id, target_scope, target_label, permissions_json, allowed_fields_json,
              core_grant_id, expires_at, granted_by_user_id, created_at, updated_at
       FROM mod_video_shares
       WHERE reel_id = $1
       ORDER BY created_at ASC`,
      [reelId]
    );
    const jetzt = Date.now();
    return res.rows
      .filter((r) => !r.expires_at || new Date(r.expires_at).getTime() > jetzt)
      .map((r) => {
        const perms = normalisiereSharePermissions(parseJson(r.permissions_json, ['video:view']));
        const valid = validiereTargetScope(r.target_scope);
        return {
          id: r.id,
          reelId: r.reel_id,
          targetScope: (valid.ok ? valid.scope : r.target_scope) as VideoShareEintrag['targetScope'],
          targetLabel: r.target_label || r.target_scope,
          permissions: perms,
          coreGrantPermission: videoPermissionsZuCoreGrant(perms),
          coreGrantId: r.core_grant_id ?? null,
          allowedFields: parseJson<string[] | null>(r.allowed_fields_json, null),
          expiresAt: r.expires_at ?? null,
          grantedByUserId: r.granted_by_user_id,
          createdAt: r.created_at,
          updatedAt: r.updated_at,
        };
      });
  } catch {
    return [];
  }
}

async function loescheReelKaskadierendMitStorage(
  ctx: PluginBackendKontext,
  reelId: string
): Promise<void> {
  if (ctx.grants) {
    const bestehendeShares = await ladeVideoSharesFuerReel(ctx.db, reelId);
    for (const share of bestehendeShares) {
      await ctx.grants
        .revoke({
          resourceType: 'reel',
          resourceId: reelId,
          grantee: share.targetScope,
        })
        .catch(() => undefined);
    }
  }

  const objRes = await ctx.db.query<{ s3_key: string; file_size_bytes: number }>(
    `SELECT DISTINCT s3_key, file_size_bytes FROM mod_video_play_angles WHERE reel_id = $1`,
    [reelId]
  );
  if (ctx.storage) {
    for (const obj of objRes.rows) {
      const p = bereinigeStorageObjektPfad(obj.s3_key, ctx.storage.prefix);
      if (p) {
        await ctx.storage.deleteObject(p, Number(obj.file_size_bytes ?? 0)).catch(() => undefined);
      }
    }
  }
  await ctx.db.query(`DELETE FROM mod_video_shares WHERE reel_id = $1`, [reelId]).catch(() => undefined);
  await ctx.db.query(`DELETE FROM mod_video_notes WHERE reel_id = $1`, [reelId]).catch(() => undefined);
  await ctx.db.query(`DELETE FROM mod_video_telestrations WHERE reel_id = $1`, [reelId]).catch(() => undefined);
  await ctx.db.query(`DELETE FROM mod_video_plays WHERE reel_id = $1`, [reelId]).catch(() => undefined);
  await ctx.db.query(`DELETE FROM mod_video_team_reel_access WHERE reel_id = $1`, [reelId]).catch(() => undefined);
  await ctx.db.query(`DELETE FROM mod_video_media_reels WHERE id = $1`, [reelId]);
}

async function ladeCoreGrantRechteFuerReel(
  ctx: PluginBackendKontext,
  reelId: string
): Promise<GrantPermission[]> {
  if (!ctx.grants) return [];
  try {
    const grants = await ctx.grants.listAccessibleForCurrentUser('reel');
    return grants.filter((g) => g.resourceId === reelId).map((g) => g.permission);
  } catch {
    return [];
  }
}

async function loeseReelZugriffFuerTeamAuf(
  ctx: PluginBackendKontext,
  reelId: string
): Promise<GeloesterReelZugriff | null> {
  const workspaceId = ermittleScopeWorkspaceId(ctx);
  const activeScope = ermittleAktivenScope(ctx);
  const zielScopes = ermittleAktiveZielScopesFuerKontext(ctx);

  const mediaRes = await ctx.db.query<{
    id: string;
    ref_count: number;
    owner_club_id: string;
    owner_team_id: string;
    owner_space_id?: string;
    owner_team_name: string;
    owner_scope?: string;
    created_by_user_id?: string;
    storage_prefix?: string;
    storage_node_id?: string;
    event_uri?: string | null;
    share_scope: ReelShareScope;
    club_wide_access_mode: Exclude<ReelAccessMode, 'OWNER'>;
    total_size_bytes: number;
    created_by: string;
    created_at: string;
  }>(
    `SELECT id, ref_count, owner_club_id, owner_team_id, owner_space_id, owner_team_name,
            owner_scope, created_by_user_id, storage_prefix, storage_node_id, event_uri,
            share_scope, club_wide_access_mode, total_size_bytes, created_by, created_at
     FROM mod_video_media_reels
     WHERE id = $1 LIMIT 1`,
    [reelId]
  );

  const media = mediaRes.rows[0];
  const [allShares, coreGrantPermissions] = await Promise.all([
    ladeVideoSharesFuerReel(ctx.db, reelId),
    ladeCoreGrantRechteFuerReel(ctx, reelId),
  ]);
  const matchingShares = allShares.filter((s) => zielScopes.includes(s.targetScope));

  const directRes = await ctx.db.query<{
    id: string;
    reel_id: string;
    team_id: string;
    club_id: string;
    season: string;
    title: string;
    category: VideoKategorie;
    event_date: string;
    visibility: SichtbarkeitsStufe;
    access_mode: ReelAccessMode;
    shared_from_team_id: string | null;
    shared_from_team_name: string | null;
    allowed_fields_json: unknown;
    allowed_tags_json?: unknown;
    created_by: string;
    created_at: string;
    updated_at: string;
  }>(
    `SELECT id, reel_id, team_id, club_id, season, title, category, event_date, visibility,
            access_mode, shared_from_team_id, shared_from_team_name, allowed_fields_json,
            allowed_tags_json, created_by, created_at, updated_at
     FROM mod_video_team_reel_access
     WHERE reel_id = $1 AND team_id = $2 LIMIT 1`,
    [reelId, workspaceId]
  );

  const berechneRechte = (
    ownerScope: string,
    createdByUserId: string,
    ownerSpaceId: string | null,
    shareScope: ReelShareScope | null,
    allowedTags: string[] | null,
    legacyAccessMode: ReelAccessMode | null
  ) =>
    ermittleEffektiveVideoRechte({
      ownerScope,
      createdByUserId,
      ownerSpaceId,
      activeScope,
      userUuid: ctx.user.uuid,
      istSysadmin: ctx.user.istSysadmin,
      spaceId: ctx.space?.id ?? null,
      effectiveRole: ctx.effectiveRole,
      userTags: ctx.userTags,
      isReadOnly: ctx.isReadOnly,
      shareScope,
      allowedTags,
      matchingShares,
      coreGrantPermissions,
      legacyAccessMode,
    });

  if (directRes.rows.length > 0) {
    const acc = directRes.rows[0];
    const accessMode: ReelAccessMode =
      acc.access_mode || (acc.shared_from_team_id ? 'READ_ONLY' : 'OWNER');
    const rootSpaceId = acc.club_id || media?.owner_club_id || ctx.space?.rootSpaceId || '';
    const ownerSpaceId =
      media?.owner_space_id || media?.owner_team_id || acc.shared_from_team_id || acc.team_id;
    const ownerScope = normalisiereOwnerScope(
      media?.owner_scope ||
        (ownerSpaceId && !ownerSpaceId.startsWith('user:')
          ? `space:${ownerSpaceId}`
          : `user:${media?.created_by_user_id || acc.created_by}`)
    );
    const createdByUserId = media?.created_by_user_id || media?.created_by || acc.created_by;
    const storagePrefix = media?.storage_prefix || '';
    const allowedTags = parseJson<string[]>(acc.allowed_tags_json, []);
    const shareScope = (media?.share_scope as ReelShareScope) || 'SPACE_MEMBERS';
    const rechte = berechneRechte(
      ownerScope,
      createdByUserId,
      ownerSpaceId,
      shareScope,
      allowedTags,
      accessMode
    );
    const playbackBridgeRequired = !kannDirektImScopeSignieren({
      ownerScope,
      storagePrefix,
      currentStoragePrefix: ctx.storage?.prefix,
    });

    return {
      accessId: acc.id,
      reelId: acc.reel_id,
      teamId: acc.team_id,
      clubId: rootSpaceId,
      ownerScope,
      createdByUserId,
      storagePrefix,
      ownerTeamId: ownerSpaceId,
      ownerTeamName:
        media?.owner_team_name || acc.shared_from_team_name || ctx.space?.name || ctx.user.vollerName,
      season: acc.season,
      title: acc.title,
      category: acc.category,
      eventDate: acc.event_date,
      eventUri: media?.event_uri ?? null,
      storageNodeId: media?.storage_node_id || 'default',
      allowedTags,
      visibility: normalisiereSichtbarkeit(acc.visibility),
      shareScope,
      clubWideAccessMode:
        (media?.club_wide_access_mode as Exclude<ReelAccessMode, 'OWNER'>) || 'READ_ONLY',
      accessMode,
      sharedFromTeamId: acc.shared_from_team_id,
      sharedFromTeamName: acc.shared_from_team_name,
      allowedFields: parseJson<string[] | null>(acc.allowed_fields_json, null),
      refCount: Number(media?.ref_count ?? 1),
      totalSizeBytes: Number(media?.total_size_bytes ?? 0),
      createdBy: acc.created_by,
      createdAt: acc.created_at,
      updatedAt: acc.updated_at,
      istVirtuellerClubZugriff: false,
      effectivePermissions: rechte.permissions,
      isOwner: rechte.isOwner,
      canDelete: rechte.canDelete,
      playbackBridgeRequired,
    };
  }

  // Hybrid-Zugriff: Core ctx.grants, mod_video_shares oder Legacy CLUB_WIDE im selben Root-Space
  const istRootSpaceMatch = Boolean(
    media &&
      ctx.space &&
      media.owner_club_id &&
      media.owner_club_id === ctx.space.rootSpaceId
  );
  const istClubWideMatch = Boolean(istRootSpaceMatch && media?.share_scope === 'CLUB_WIDE');
  const istRootSpaceAdmin = Boolean(istRootSpaceMatch && istSpaceAdminKontext(ctx));

  if (
    media &&
    (matchingShares.length > 0 ||
      coreGrantPermissions.length > 0 ||
      istClubWideMatch ||
      istRootSpaceAdmin)
  ) {
    const ownerAccRes = await ctx.db.query<{
      id: string;
      team_id: string;
      club_id: string;
      season: string;
      title: string;
      category: VideoKategorie;
      event_date: string;
      visibility: SichtbarkeitsStufe;
      allowed_tags_json?: unknown;
      created_by: string;
      created_at: string;
      updated_at: string;
    }>(
      `SELECT id, team_id, club_id, season, title, category, event_date, visibility,
              allowed_tags_json, created_by, created_at, updated_at
       FROM mod_video_team_reel_access
       WHERE reel_id = $1 AND (access_mode = 'OWNER' OR shared_from_team_id IS NULL)
       LIMIT 1`,
      [reelId]
    );
    if (ownerAccRes.rows.length > 0) {
      const ownerAcc = ownerAccRes.rows[0];
      const ownerSpaceId = media.owner_space_id || media.owner_team_id || ownerAcc.team_id;
      const ownerScope = normalisiereOwnerScope(
        media.owner_scope ||
          (ownerSpaceId && !ownerSpaceId.startsWith('user:')
            ? `space:${ownerSpaceId}`
            : `user:${media.created_by_user_id || media.created_by}`)
      );
      const createdByUserId = media.created_by_user_id || media.created_by || ownerAcc.created_by;
      const storagePrefix = media.storage_prefix || '';
      const allowedTags = parseJson<string[]>(ownerAcc.allowed_tags_json, []);
      const mode: ReelAccessMode = istRootSpaceAdmin
        ? 'OWNER'
        : istClubWideMatch && media.club_wide_access_mode === 'OWN_BREAKDOWN'
          ? 'OWN_BREAKDOWN'
          : 'READ_ONLY';
      const rechte = berechneRechte(
        ownerScope,
        createdByUserId,
        ownerSpaceId,
        media.share_scope || 'SPACE_MEMBERS',
        allowedTags,
        istClubWideMatch || istRootSpaceAdmin ? mode : null
      );
      if (!rechte.canView) return null;

      const shareAllowedFields =
        matchingShares.find((s) => Array.isArray(s.allowedFields))?.allowedFields ?? null;
      const playbackBridgeRequired = !kannDirektImScopeSignieren({
        ownerScope,
        storagePrefix,
        currentStoragePrefix: ctx.storage?.prefix,
      });

      return {
        accessId: matchingShares[0]?.id ?? `space-virtual-${reelId}-${workspaceId}`,
        reelId,
        teamId: workspaceId,
        clubId: ctx.space?.rootSpaceId ?? media.owner_club_id ?? '',
        ownerScope,
        createdByUserId,
        storagePrefix,
        ownerTeamId: ownerSpaceId,
        ownerTeamName: media.owner_team_name || 'Geteilt',
        season: ownerAcc.season,
        title: ownerAcc.title,
        category: ownerAcc.category,
        eventDate: ownerAcc.event_date,
        eventUri: media.event_uri ?? null,
        storageNodeId: media.storage_node_id || 'default',
        allowedTags,
        visibility: normalisiereSichtbarkeit(ownerAcc.visibility),
        shareScope: media.share_scope || 'SPACE_MEMBERS',
        clubWideAccessMode:
          media.club_wide_access_mode === 'OWN_BREAKDOWN' ? 'OWN_BREAKDOWN' : 'READ_ONLY',
        accessMode: rechte.canManage && !rechte.isOwner ? 'OWN_BREAKDOWN' : mode,
        sharedFromTeamId: ownerSpaceId,
        sharedFromTeamName: media.owner_team_name || ownerScope,
        allowedFields: shareAllowedFields,
        refCount: Number(media.ref_count ?? 1),
        totalSizeBytes: Number(media.total_size_bytes ?? 0),
        createdBy: ownerAcc.created_by,
        createdAt: ownerAcc.created_at,
        updatedAt: ownerAcc.updated_at,
        istVirtuellerClubZugriff:
          istClubWideMatch && matchingShares.length === 0 && coreGrantPermissions.length === 0,
        effectivePermissions: rechte.permissions,
        isOwner: rechte.isOwner,
        canDelete: rechte.canDelete,
        playbackBridgeRequired,
      };
    }
  }

  return null;
}

function darfBenutzerReelSehen(ctx: PluginBackendKontext, zugriff: GeloesterReelZugriff): boolean {
  if (!hatVideoRecht(zugriff.effectivePermissions, 'video:view')) {
    return false;
  }
  if (zugriff.isOwner) return true;
  if (zugriff.shareScope === 'PRIVATE_ADMIN') {
    return (
      ctx.user.uuid === zugriff.createdByUserId ||
      ctx.user.uuid === zugriff.createdBy ||
      istStaffOderAdminRolle(ctx.effectiveRole) ||
      istSpaceAdminKontext(ctx)
    );
  }
  if (istStaffOderAdminRolle(ctx.effectiveRole) || istSpaceAdminKontext(ctx)) {
    return true;
  }
  if (
    zugriff.shareScope === 'SELECTED_TAGS' &&
    zugriff.allowedTags &&
    zugriff.allowedTags.length > 0
  ) {
    return hatPassendenSpaceTag(zugriff.allowedTags, ctx.userTags);
  }
  return istAnmerkungFuerBenutzerSichtbar(
    zugriff.visibility,
    ctx.effectiveRole,
    ctx.userTags,
    true,
    zugriff.createdByUserId,
    ctx.user.uuid
  );
}

function darfBenutzerReelBearbeiten(ctx: PluginBackendKontext, zugriff: GeloesterReelZugriff): boolean {
  if (ctx.isReadOnly) return false;
  return hatVideoRecht(zugriff.effectivePermissions, 'video:manage');
}

async function aktualisiereReelFreigabeLogik(
  ctx: PluginBackendKontext,
  reelId: string,
  payload: {
    shareScope?: ReelShareScope;
    allowedTags?: string[];
    clubWideAccessMode?: Exclude<ReelAccessMode, 'OWNER'>;
    sharedTeams?: Array<{
      teamId: string;
      teamName?: string;
      accessMode: Exclude<ReelAccessMode, 'OWNER'>;
      allowedFields?: string[] | null;
    }>;
  }
): Promise<RouteAntwort> {
  const mediaRes = await ctx.db.query<{
    id: string;
    owner_club_id: string;
    owner_team_id: string;
    owner_space_id?: string;
    owner_team_name: string;
  }>(
    `SELECT id, owner_club_id, owner_team_id, owner_space_id, owner_team_name
     FROM mod_video_media_reels WHERE id = $1 LIMIT 1`,
    [reelId]
  );
  if (mediaRes.rows.length === 0) {
    return { status: 404, body: { fehler: 'Video-Reel nicht gefunden.' } };
  }
  const media = mediaRes.rows[0];
  const rootSpaceId = media.owner_club_id || ctx.space?.rootSpaceId || '';

  const ownerAccRes = await ctx.db.query<{
    id: string;
    team_id: string;
    season: string;
    title: string;
    category: VideoKategorie;
    event_date: string;
    visibility: SichtbarkeitsStufe;
    created_by: string;
  }>(
    `SELECT id, team_id, season, title, category, event_date, visibility, created_by
     FROM mod_video_team_reel_access
     WHERE reel_id = $1 AND (access_mode = 'OWNER' OR shared_from_team_id IS NULL)
     LIMIT 1`,
    [reelId]
  );
  if (ownerAccRes.rows.length === 0) {
    return { status: 404, body: { fehler: 'Eigentümer-Eintrag des Reels nicht gefunden.' } };
  }
  const ownerAcc = ownerAccRes.rows[0];
  const ownerSpaceId = media.owner_space_id || media.owner_team_id || ownerAcc.team_id;
  const ownerSpaceName = media.owner_team_name || ctx.space?.name || ownerSpaceId;

  const erlaubteScopes: ReelShareScope[] = [
    'PRIVATE_ADMIN',
    'SPACE_MEMBERS',
    'SELECTED_TAGS',
    'TEAM_ONLY',
    'CLUB_WIDE',
    'SELECTED_TEAMS',
  ];
  const shareScope: ReelShareScope =
    payload.shareScope && erlaubteScopes.includes(payload.shareScope)
      ? payload.shareScope
      : 'SPACE_MEMBERS';
  const clubWideAccessMode: Exclude<ReelAccessMode, 'OWNER'> =
    payload.clubWideAccessMode === 'OWN_BREAKDOWN' ? 'OWN_BREAKDOWN' : 'READ_ONLY';
  const allowedTags = Array.isArray(payload.allowedTags)
    ? payload.allowedTags.map((t) => String(t).trim()).filter(Boolean)
    : null;

  const now = new Date().toISOString();

  await ctx.db.query(
    `UPDATE mod_video_media_reels
     SET share_scope = $1,
         club_wide_access_mode = $2,
         owner_club_id = COALESCE(NULLIF(owner_club_id, ''), $3),
         owner_team_id = COALESCE(NULLIF(owner_team_id, ''), $4),
         owner_space_id = COALESCE(NULLIF(owner_space_id, ''), $4),
         owner_team_name = COALESCE(NULLIF(owner_team_name, ''), $5)
     WHERE id = $6`,
    [shareScope, clubWideAccessMode, rootSpaceId, ownerSpaceId, ownerSpaceName, reelId]
  );

  // Space-Grundsichtbarkeit (allowed_tags_json) auf Eigentümer-Zugriffszeile pflegen
  if (allowedTags !== null || shareScope !== 'SELECTED_TAGS') {
    await ctx.db
      .query(
        `UPDATE mod_video_team_reel_access
         SET allowed_tags_json = $1::jsonb,
             visibility = $2,
             updated_at = $3
         WHERE id = $4`,
        [
          shareScope === 'SELECTED_TAGS' ? JSON.stringify(allowedTags ?? []) : null,
          shareScope === 'PRIVATE_ADMIN' ? 'STAFF_ONLY' : 'ALL_MEMBERS',
          now,
          ownerAcc.id,
        ]
      )
      .catch(() => undefined);
  }

  // Legacy-Team-Access-Zeilen bei SELECTED_TEAMS synchronisieren bzw. bereinigen
  const bestehendeShares = await ctx.db.query<{
    id: string;
    team_id: string;
    access_mode: ReelAccessMode;
  }>(
    `SELECT id, team_id, access_mode
     FROM mod_video_team_reel_access
     WHERE reel_id = $1 AND team_id <> $2`,
    [reelId, ownerSpaceId]
  );

  if (shareScope === 'SELECTED_TEAMS') {
    const gewuenscht = new Map<
      string,
      { teamName?: string; accessMode: Exclude<ReelAccessMode, 'OWNER'>; allowedFields?: string[] | null }
    >();
    for (const st of payload.sharedTeams ?? []) {
      const tid = (st.teamId ?? '').trim();
      if (!tid || tid === ownerSpaceId) continue;
      gewuenscht.set(tid, {
        teamName: st.teamName,
        accessMode: st.accessMode === 'OWN_BREAKDOWN' ? 'OWN_BREAKDOWN' : 'READ_ONLY',
        allowedFields: st.allowedFields ?? null,
      });
    }

    for (const alt of bestehendeShares.rows) {
      if (!gewuenscht.has(alt.team_id)) {
        await ctx.db.query(`DELETE FROM mod_video_team_reel_access WHERE id = $1`, [alt.id]);
      }
    }

    const altByTeam = new Map(bestehendeShares.rows.map((r) => [r.team_id, r]));
    for (const [targetSpaceId, cfg] of gewuenscht.entries()) {
      const vorhanden = altByTeam.get(targetSpaceId);
      if (vorhanden) {
        await ctx.db.query(
          `UPDATE mod_video_team_reel_access
           SET access_mode = $1, allowed_fields_json = $2::jsonb, updated_at = $3
           WHERE id = $4`,
          [
            cfg.accessMode,
            cfg.allowedFields ? JSON.stringify(cfg.allowedFields) : null,
            now,
            vorhanden.id,
          ]
        );
      } else {
        await ctx.db.query(
          `INSERT INTO mod_video_team_reel_access (
             id, team_id, space_id, club_id, reel_id, season, title, category, event_date, visibility,
             access_mode, shared_from_team_id, shared_from_team_name, allowed_fields_json,
             created_by, created_at, updated_at
           ) VALUES ($1, $2, $2, $3, $4, $5, $6, $7, $8, 'ALL_MEMBERS', $9, $10, $11, $12::jsonb, $13, $14, $14)`,
          [
            `acc-${crypto.randomUUID()}`,
            targetSpaceId,
            rootSpaceId,
            reelId,
            ownerAcc.season,
            ownerAcc.title,
            ownerAcc.category,
            ownerAcc.event_date,
            cfg.accessMode,
            ownerSpaceId,
            ownerSpaceName,
            cfg.allowedFields ? JSON.stringify(cfg.allowedFields) : null,
            ctx.user.uuid,
            now,
          ]
        );
      }

      if (cfg.accessMode === 'OWN_BREAKDOWN') {
        await klonePlaysZeroCopyFuerTeam(
          ctx.db,
          reelId,
          ownerSpaceId,
          targetSpaceId,
          cfg.allowedFields ?? null,
          now
        );
      }
    }
  } else if (
    shareScope === 'PRIVATE_ADMIN' ||
    shareScope === 'TEAM_ONLY' ||
    shareScope === 'SPACE_MEMBERS' ||
    shareScope === 'SELECTED_TAGS'
  ) {
    for (const alt of bestehendeShares.rows) {
      await ctx.db.query(`DELETE FROM mod_video_team_reel_access WHERE id = $1`, [alt.id]);
    }
  }

  const countRes = await ctx.db.query<{ cnt: number }>(
    `SELECT COUNT(*)::int AS cnt FROM mod_video_team_reel_access WHERE reel_id = $1`,
    [reelId]
  );
  const refCount = Math.max(1, Number(countRes.rows[0]?.cnt ?? 1));
  await ctx.db.query(`UPDATE mod_video_media_reels SET ref_count = $1 WHERE id = $2`, [
    refCount,
    reelId,
  ]);

  return { status: 200, body: { ok: true, refCount } };
}

export const backendPlugin: SidelineBackendPlugin = {
  manifest: manifest as SidelineBackendPlugin['manifest'],
  migrations: [
    { name: '001_video_schema.sql', sql: sql001 },
    { name: '002_video_annotations_and_sharing.sql', sql: sql002 },
    { name: '003_sdk_v2_club_sharing_and_seasons.sql', sql: sql003 },
    { name: '004_ownership_shares_and_user_scope.sql', sql: sql004 },
    { name: '005_sdk_v3_unified_spaces_and_slots.sql', sql: sql005 },
  ],

  async handleRequest(req, ctx): Promise<RouteAntwort> {
    const pfad = normalisierePfad(req.path);
    const method = req.method.toUpperCase();
    const activeScope = ermittleAktivenScope(ctx);
    const istUserScope = activeScope.type === 'user';
    const istSpaceAdmin = istSpaceAdminKontext(ctx);
    const istClubAdmin = istSpaceAdmin;
    const istTeamAdmin = istSpaceAdmin || istUserScope;
    const istStaffOderAdmin =
      istUserScope || istSpaceAdmin || istStaffOderAdminRolle(ctx.effectiveRole);
    const storageStatus = ermittleScopeSpeicherInfo(ctx);
    const ownerScopeAktuell = ermittleOwnerScope(ctx);

    if (ctx.space) {
      await registriereAktuellenSpace(ctx);
    }

    // --- 0a. Speicher- & Zero-Storage-Status für aktuellen activeScope (#13) ---
    if (method === 'GET' && pfad === '/storage/status') {
      return {
        status: 200,
        body: {
          activeScope,
          storageStatus,
          isZeroStorageDemo: storageStatus.mode === 'ZERO_STORAGE_DEMO',
        },
      };
    }

    // --- 0. Benutzer-Präferenzen (Account-/Team-übergreifend, auch bei archiviertem Team erlaubt) ---
    if (method === 'GET' && pfad === '/prefs') {
      const res = await ctx.db.query<{
        user_uuid: string;
        hotkeys_json: unknown;
        default_corner: BenutzerVideoPraeferenzen['defaultCorner'];
        default_playback_rate: number;
        auto_stop_enabled: boolean;
        updated_at: string;
      }>(
        `SELECT user_uuid, hotkeys_json, default_corner, default_playback_rate, auto_stop_enabled, updated_at
         FROM mod_video_user_prefs WHERE user_uuid = $1 LIMIT 1`,
        [ctx.user.uuid]
      );
      if (res.rows.length === 0) {
        return {
          status: 200,
          body: {
            prefs: {
              userUuid: ctx.user.uuid,
              hotkeys: STANDARD_HOTKEYS,
              defaultCorner: 'top-right',
              defaultPlaybackRate: 1,
              autoStopEnabled: true,
              updatedAt: new Date().toISOString(),
            } satisfies BenutzerVideoPraeferenzen,
          },
        };
      }
      const row = res.rows[0];
      return {
        status: 200,
        body: {
          prefs: {
            userUuid: row.user_uuid,
            hotkeys: bereinigeHotkeyBelegung(parseJson(row.hotkeys_json, {})),
            defaultCorner: row.default_corner ?? 'top-right',
            defaultPlaybackRate: Number(row.default_playback_rate ?? 1),
            autoStopEnabled: Boolean(row.auto_stop_enabled),
            updatedAt: row.updated_at,
          } satisfies BenutzerVideoPraeferenzen,
        },
      };
    }

    if (method === 'PUT' && pfad === '/prefs') {
      const body = (req.body ?? {}) as Partial<BenutzerVideoPraeferenzen>;
      const hotkeys = bereinigeHotkeyBelegung(body.hotkeys);
      const defaultCorner = body.defaultCorner ?? 'top-right';
      const defaultPlaybackRate = Number(body.defaultPlaybackRate ?? 1);
      const autoStopEnabled = body.autoStopEnabled !== false;
      const now = new Date().toISOString();

      await ctx.db.query(
        `INSERT INTO mod_video_user_prefs (
           user_uuid, hotkeys_json, default_corner, default_playback_rate, auto_stop_enabled, updated_at
         ) VALUES ($1, $2::jsonb, $3, $4, $5, $6)
         ON CONFLICT (user_uuid) DO UPDATE SET
           hotkeys_json = EXCLUDED.hotkeys_json,
           default_corner = EXCLUDED.default_corner,
           default_playback_rate = EXCLUDED.default_playback_rate,
           auto_stop_enabled = EXCLUDED.auto_stop_enabled,
           updated_at = EXCLUDED.updated_at`,
        [
          ctx.user.uuid,
          JSON.stringify(hotkeys),
          defaultCorner,
          defaultPlaybackRate,
          autoStopEnabled,
          now,
        ]
      );
      return {
        status: 200,
        body: {
          prefs: {
            userUuid: ctx.user.uuid,
            hotkeys,
            defaultCorner,
            defaultPlaybackRate,
            autoStopEnabled,
            updatedAt: now,
          },
        },
      };
    }

    // --- 1. Space-Verwaltung (Space-Mediathek & bekannte Spaces, inkl. Legacy-Aliase /club/*) ---
    if (method === 'GET' && (pfad === '/space/spaces' || pfad === '/club/teams')) {
      const rootId = ctx.space?.rootSpaceId ?? '';
      const bekannteSpaces = new Map<string, ClubTeamInfo>();

      for (const ms of ctx.memberSpaces ?? []) {
        bekannteSpaces.set(ms.spaceId, {
          clubId: ms.rootSpaceId,
          teamId: ms.spaceId,
          spaceId: ms.spaceId,
          teamName: ms.name,
          teamSlug: ms.slug,
          teamStatus: ms.status,
          lastSeenAt: new Date().toISOString(),
        });
      }

      if (rootId) {
        try {
          const res = await ctx.db.query<{
            club_id: string;
            team_id: string;
            team_name: string;
            team_slug: string;
            team_status: 'ACTIVE' | 'ARCHIVED' | 'LOCKED';
            last_seen_at: string;
          }>(
            `SELECT club_id, team_id, team_name, team_slug, team_status, last_seen_at
             FROM mod_video_club_teams
             WHERE club_id = $1
             ORDER BY team_name ASC`,
            [rootId]
          );
          for (const r of res.rows) {
            if (!bekannteSpaces.has(r.team_id)) {
              bekannteSpaces.set(r.team_id, {
                clubId: r.club_id,
                teamId: r.team_id,
                spaceId: r.team_id,
                teamName: r.team_name,
                teamSlug: r.team_slug,
                teamStatus: r.team_status ?? 'ACTIVE',
                lastSeenAt: r.last_seen_at,
              });
            }
          }
        } catch {
          // Fallback auf memberSpaces
        }
      }

      return { status: 200, body: { teams: Array.from(bekannteSpaces.values()) } };
    }

    if (method === 'GET' && (pfad === '/space/reels' || pfad === '/club/reels')) {
      if (!ctx.space) {
        return { status: 400, body: { fehler: 'Kein Space-Kontext vorhanden.' } };
      }
      if (!istSpaceAdmin) {
        return {
          status: 403,
          body: { fehler: 'Nur Space-Admins dürfen die Space-Mediathek verwalten.' },
        };
      }

      const rootId = ctx.space.rootSpaceId;
      const [teamsRes, mediaRes] = await Promise.all([
        ctx.db.query<{
          club_id: string;
          team_id: string;
          team_name: string;
          team_slug: string;
          team_status: 'ACTIVE' | 'ARCHIVED' | 'LOCKED';
          last_seen_at: string;
        }>(
          `SELECT club_id, team_id, team_name, team_slug, team_status, last_seen_at
           FROM mod_video_club_teams
           WHERE club_id = $1
           ORDER BY team_name ASC`,
          [rootId]
        ),
        ctx.db.query<{
          reel_id: string;
          owner_club_id: string;
          owner_team_id: string;
          owner_space_id?: string;
          owner_team_name: string;
          event_uri?: string | null;
          storage_node_id?: string;
          share_scope: ReelShareScope;
          club_wide_access_mode: Exclude<ReelAccessMode, 'OWNER'>;
          ref_count: number;
          total_size_bytes: number;
          season: string;
          title: string;
          category: VideoKategorie;
          event_date: string;
          visibility: SichtbarkeitsStufe;
          created_by: string;
          created_at: string;
          updated_at: string;
        }>(
          `SELECT m.id AS reel_id, m.owner_club_id, m.owner_team_id, m.owner_space_id, m.owner_team_name,
                  m.event_uri, m.storage_node_id, m.share_scope, m.club_wide_access_mode,
                  m.ref_count, m.total_size_bytes,
                  a.season, a.title, a.category, a.event_date, a.visibility,
                  a.created_by, a.created_at, a.updated_at
           FROM mod_video_media_reels m
           JOIN mod_video_team_reel_access a
             ON a.reel_id = m.id AND (a.access_mode = 'OWNER' OR a.shared_from_team_id IS NULL)
           WHERE m.owner_club_id = $1 OR m.owner_space_id = $2 OR a.club_id = $1 OR a.team_id = $2
           ORDER BY a.event_date DESC, a.created_at DESC`,
          [rootId, ctx.space.id]
        ),
      ]);

      const teamMap = new Map(teamsRes.rows.map((t) => [t.team_id, t.team_name]));
      const reels: ClubReelUebersicht[] = [];

      for (const row of mediaRes.rows) {
        const ownerSpaceId = row.owner_space_id || row.owner_team_id;
        const [sharesRes, metaRes] = await Promise.all([
          ctx.db.query<{
            team_id: string;
            access_mode: ReelAccessMode;
            allowed_fields_json: unknown;
          }>(
            `SELECT team_id, access_mode, allowed_fields_json
             FROM mod_video_team_reel_access
             WHERE reel_id = $1 AND team_id <> $2`,
            [row.reel_id, ownerSpaceId]
          ),
          ctx.db.query<{ play_count: number; angle_code: string | null }>(
            `SELECT COUNT(DISTINCT p.id)::int AS play_count,
                    STRING_AGG(DISTINCT ang.angle_code, ',') AS angle_code
             FROM mod_video_plays p
             LEFT JOIN mod_video_play_angles ang ON ang.play_id = p.id
             WHERE p.reel_id = $1 AND p.team_id = $2`,
            [row.reel_id, ownerSpaceId]
          ),
        ]);

        const sharedTeams: TeamReelFreigabeEintrag[] = sharesRes.rows.map((s) => ({
          teamId: s.team_id,
          teamName: teamMap.get(s.team_id) ?? s.team_id,
          accessMode: s.access_mode === 'OWN_BREAKDOWN' ? 'OWN_BREAKDOWN' : 'READ_ONLY',
          allowedFields: parseJson<string[] | null>(s.allowed_fields_json, null),
        }));

        const rawAngles = metaRes.rows[0]?.angle_code ?? '';
        const angles = rawAngles ? rawAngles.split(',').filter(Boolean) : ['SIDELINE'];

        reels.push({
          reelId: row.reel_id,
          ownerClubId: row.owner_club_id || rootId,
          ownerSpaceId,
          ownerTeamId: ownerSpaceId,
          ownerTeamName: row.owner_team_name || teamMap.get(ownerSpaceId) || ownerSpaceId,
          season: row.season,
          title: row.title,
          category: row.category,
          eventDate: row.event_date,
          eventUri: row.event_uri ?? null,
          storageNodeId: row.storage_node_id || 'default',
          visibility: normalisiereSichtbarkeit(row.visibility),
          shareScope: (row.share_scope as ReelShareScope) || 'SPACE_MEMBERS',
          clubWideAccessMode:
            row.club_wide_access_mode === 'OWN_BREAKDOWN' ? 'OWN_BREAKDOWN' : 'READ_ONLY',
          sharedTeams,
          refCount: Number(row.ref_count ?? 1),
          totalSizeBytes: Number(row.total_size_bytes ?? 0),
          playCount: Number(metaRes.rows[0]?.play_count ?? 0),
          angles,
          createdBy: row.created_by,
          createdAt: row.created_at,
          updatedAt: row.updated_at,
        });
      }

      const teams: ClubTeamInfo[] = teamsRes.rows.map((r) => ({
        clubId: r.club_id,
        teamId: r.team_id,
        spaceId: r.team_id,
        teamName: r.team_name,
        teamSlug: r.team_slug,
        teamStatus: r.team_status ?? 'ACTIVE',
        lastSeenAt: r.last_seen_at,
      }));

      return {
        status: 200,
        body: {
          reels,
          teams,
          speicher: ctx.space.speicher ?? {
            nodeId: ctx.space.storageNodeId ?? 'default',
            quotaBytes: ctx.space.storageQuotaBytes ?? null,
            usedBytes: ctx.space.storageUsedBytes ?? 0,
            softLimitPercent: ctx.space.storageSoftLimitPercent ?? 90,
            auslastungProzent:
              ctx.space.storageQuotaBytes && ctx.space.storageQuotaBytes > 0
                ? Math.round(((ctx.space.storageUsedBytes ?? 0) / ctx.space.storageQuotaBytes) * 100)
                : null,
            softLimitErreicht: false,
            hardLimitErreicht: false,
          },
        },
      };
    }

    const clubSharingMatch = pfad.match(/^\/(?:space|club)\/reels\/([^/]+)\/sharing$/);
    if (method === 'PATCH' && clubSharingMatch) {
      if (ctx.isReadOnly) {
        return erstelleSchreibschutzAntwort(ctx);
      }
      if (!istSpaceAdmin) {
        return {
          status: 403,
          body: { fehler: 'Nur Space-Admins dürfen Space-Freigaben ändern.' },
        };
      }
      const reelId = decodeURIComponent(clubSharingMatch[1]);
      return aktualisiereReelFreigabeLogik(ctx, reelId, (req.body ?? {}) as never);
    }

    const clubDeleteMatch = pfad.match(/^\/(?:space|club)\/reels\/([^/]+)$/);
    if (method === 'DELETE' && clubDeleteMatch) {
      if (ctx.isReadOnly) {
        return erstelleSchreibschutzAntwort(ctx);
      }
      if (!istSpaceAdmin) {
        return {
          status: 403,
          body: { fehler: 'Nur Space-Admins dürfen Reels zentral löschen.' },
        };
      }
      const reelId = decodeURIComponent(clubDeleteMatch[1]);
      await loescheReelKaskadierendMitStorage(ctx, reelId);
      return { status: 200, body: { ok: true } };
    }

    // --- Multi-Scope-Workspace: user:<uuid> | space:<id> (SDK v3.0) ---
    // Globaler Schreibschutz (HTTP 409 ARCHIVED / 423 LOCKED / 403 GUEST) für mutierende Routen.
    // Ausnahme: Ebene-2-Cross-Scope-Kopie (`POST /reels/:id/storage/copy-to-scope`) darf aus
    // archivierten/gesperrten Quell-Spaces herauslesen (Ziel-Prüfung erfolgt im StorageBroker).
    const istCrossScopeKopiePfad =
      method === 'POST' && /^\/reels\/[^/]+\/storage\/copy-to-scope$/.test(pfad);
    if (ctx.isReadOnly && istSchreibMethode(method) && !istCrossScopeKopiePfad) {
      return erstelleSchreibschutzAntwort(ctx);
    }

    const teamId = ermittleScopeWorkspaceId(ctx);
    const clubId = ctx.space?.rootSpaceId ?? '';
    const scopeDisplayName =
      ctx.space?.name ?? ctx.user.vollerName ?? ctx.user.benutzername;

    // --- 2. Plugin-Saisons (SDK v2.0) ---
    if (method === 'GET' && pfad === '/seasons') {
      const daten = await ladeOderErstelleSaisons(ctx.db, teamId, clubId);
      return { status: 200, body: daten };
    }

    if (method === 'POST' && pfad === '/seasons') {
      if (!istStaffOderAdmin) {
        return { status: 403, body: { fehler: 'Nur Staff oder Team-Admins dürfen Saisons anlegen.' } };
      }
      const body = (req.body ?? {}) as { name?: string; setActive?: boolean };
      const name = (body.name ?? '').trim();
      if (!name || name.length > 40) {
        return { status: 400, body: { fehler: 'Gültiger Saison-Name erforderlich (1–40 Zeichen).' } };
      }
      const id = `ssn-${crypto.randomUUID()}`;
      const now = new Date().toISOString();
      const setActive = body.setActive !== false;

      if (setActive) {
        await ctx.db.query(`UPDATE mod_video_seasons SET is_active = FALSE WHERE team_id = $1`, [
          teamId,
        ]);
      }

      await ctx.db.query(
        `INSERT INTO mod_video_seasons (id, club_id, team_id, name, is_active, sort_order, created_at)
         VALUES ($1, $2, $3, $4, $5, 100, $6)
         ON CONFLICT (team_id, name) DO UPDATE SET is_active = EXCLUDED.is_active`,
        [id, clubId, teamId, name, setActive, now]
      );

      return {
        status: 201,
        body: {
          season: {
            id,
            clubId,
            teamId,
            name,
            isActive: setActive,
            sortOrder: 100,
            createdAt: now,
          } satisfies PluginSaisonEintrag,
        },
      };
    }

    const seasonMatch = pfad.match(/^\/seasons\/([^/]+)$/);
    if (method === 'PATCH' && seasonMatch) {
      if (!istStaffOderAdmin) {
        return { status: 403, body: { fehler: 'Nur Staff oder Team-Admins dürfen die aktive Saison ändern.' } };
      }
      const seasonId = decodeURIComponent(seasonMatch[1]);
      await ctx.db.query(`UPDATE mod_video_seasons SET is_active = FALSE WHERE team_id = $1`, [
        teamId,
      ]);
      await ctx.db.query(
        `UPDATE mod_video_seasons SET is_active = TRUE WHERE id = $1 AND team_id = $2`,
        [seasonId, teamId]
      );
      return { status: 200, body: { ok: true } };
    }

    // --- 3. Team-Tagging-Schema, Lernendes Wörterbuch & Gruppen-Farbcodes ---
    if (method === 'GET' && pfad === '/schema') {
      const schema = await ladeTeamSchema(ctx.db, teamId);
      return { status: 200, body: { schema } };
    }

    if (method === 'PUT' && pfad === '/schema') {
      if (!istStaffOderAdmin) {
        return { status: 403, body: { fehler: 'Nur Staff oder Team-Admins dürfen das Schema anpassen.' } };
      }
      const body = (req.body ?? {}) as Partial<TeamTaggingSchema>;
      const aktuell = await ladeTeamSchema(ctx.db, teamId);
      const neueFelder = Array.isArray(body.fields) ? body.fields : aktuell.fields;
      const neuesDict =
        body.dictionary && typeof body.dictionary === 'object'
          ? body.dictionary
          : aktuell.dictionary;

      let wurdeGeloescht = false;
      for (const [key, altListe] of Object.entries(aktuell.dictionary)) {
        const neuListe = new Set((neuesDict[key] ?? []).map((x) => x.toLowerCase()));
        if (altListe.some((e) => !neuListe.has(e.toLowerCase()))) {
          wurdeGeloescht = true;
          break;
        }
      }
      if (wurdeGeloescht && !istTeamAdmin) {
        return {
          status: 403,
          body: { fehler: 'Nur Team- oder Vereins-Admins dürfen Einträge aus dem Wörterbuch löschen.' },
        };
      }

      const aktuelleFreigabe = bereinigeAnmerkungsKonfig(aktuell.annotationSharing);
      const neueFreigabe =
        body.annotationSharing !== undefined
          ? bereinigeAnmerkungsKonfig(body.annotationSharing)
          : aktuelleFreigabe;

      const freigabeGeaendert =
        JSON.stringify(neueFreigabe) !== JSON.stringify(aktuelleFreigabe);
      if (freigabeGeaendert && !istTeamAdmin) {
        return {
          status: 403,
          body: { fehler: 'Nur Team- oder Vereins-Admins dürfen Gruppen-Farbcodes ändern.' },
        };
      }

      const now = new Date().toISOString();
      const neuesSchema: TeamTaggingSchema = {
        teamId,
        fields: neueFelder,
        dictionary: neuesDict,
        annotationSharing: neueFreigabe,
        updatedAt: now,
      };
      await speichereTeamSchemaFelderUndDict(ctx.db, teamId, neuesSchema, now);
      return { status: 200, body: { schema: neuesSchema } };
    }

    // --- 4. Storage Multi-Pool & Presigned/Multipart-Upload-Proxy (SDK v3.0 ctx.storage) ---
    if (method === 'GET' && pfad === '/storage/pools') {
      if (!ctx.storage?.listAvailablePools) {
        return { status: 200, body: { pools: [] } };
      }
      try {
        const pools = await ctx.storage.listAvailablePools();
        return { status: 200, body: { pools } };
      } catch (err) {
        return mappeStorageFehler(err);
      }
    }

    if (method === 'POST' && (pfad === '/storage/presign-upload' || pfad === '/s3/presign-upload')) {
      if (!istStaffOderAdmin) {
        return { status: 403, body: { fehler: 'Nur Staff, Admins oder Kontoinhaber dürfen Videos hochladen.' } };
      }
      if (storageStatus.mode === 'ZERO_STORAGE_DEMO') {
        return {
          status: 403,
          body: {
            fehler:
              storageStatus.reason ??
              'Kein Speicherplatz für diesen Scope konfiguriert (Demo-Modus).',
            code: 'ZERO_STORAGE_READ_ONLY',
          },
        };
      }
      if (!ctx.storage) {
        return { status: 503, body: { fehler: 'Storage-Broker ist im Core nicht konfiguriert.' } };
      }
      const body = (req.body ?? {}) as {
        objectPath?: string;
        contentType?: string;
        fileSizeBytes?: number;
        sizeBytes?: number;
        targetNodeId?: string;
        entityUri?: string;
      };
      const objPath = bereinigeStorageObjektPfad(body.objectPath, ctx.storage.prefix);
      if (!objPath) return { status: 400, body: { fehler: 'Ungültiger objectPath.' } };
      const sizeBytes = body.sizeBytes ?? body.fileSizeBytes;
      try {
        const signed = await ctx.storage.getSignedUploadUrl({
          objectPath: objPath,
          contentType: body.contentType,
          fileSizeBytes: sizeBytes,
          sizeBytes,
          ...(body.targetNodeId ? { targetNodeId: body.targetNodeId } : {}),
          ...(body.entityUri ? { entityUri: body.entityUri } : {}),
        });
        return { status: 200, body: signed };
      } catch (err) {
        return mappeStorageFehler(err);
      }
    }

    if (method === 'POST' && (pfad === '/storage/multipart/init' || pfad === '/s3/multipart/init')) {
      if (storageStatus.mode === 'ZERO_STORAGE_DEMO') {
        return {
          status: 403,
          body: {
            fehler:
              storageStatus.reason ??
              'Kein Speicherplatz für diesen Scope konfiguriert (Demo-Modus).',
            code: 'ZERO_STORAGE_READ_ONLY',
          },
        };
      }
      if (!istStaffOderAdmin || !ctx.storage) {
        return {
          status: istStaffOderAdmin ? 503 : 403,
          body: { fehler: 'Storage-Upload nicht verfügbar.' },
        };
      }
      const body = (req.body ?? {}) as {
        objectPath?: string;
        contentType?: string;
        fileSizeBytes?: number;
        sizeBytes?: number;
        targetNodeId?: string;
        entityUri?: string;
      };
      const objPath = bereinigeStorageObjektPfad(body.objectPath, ctx.storage.prefix);
      if (!objPath) return { status: 400, body: { fehler: 'Ungültiger objectPath.' } };
      const sizeBytes = body.sizeBytes ?? body.fileSizeBytes;
      try {
        const init = await ctx.storage.initiateMultipartUpload({
          objectPath: objPath,
          contentType: body.contentType,
          fileSizeBytes: sizeBytes,
          sizeBytes,
          ...(body.targetNodeId ? { targetNodeId: body.targetNodeId } : {}),
          ...(body.entityUri ? { entityUri: body.entityUri } : {}),
        });
        return { status: 200, body: init };
      } catch (err) {
        return mappeStorageFehler(err);
      }
    }

    if (method === 'POST' && (pfad === '/storage/multipart/part' || pfad === '/s3/multipart/part')) {
      if (!istStaffOderAdmin || !ctx.storage) {
        return {
          status: istStaffOderAdmin ? 503 : 403,
          body: { fehler: 'Storage-Upload nicht verfügbar.' },
        };
      }
      const body = (req.body ?? {}) as {
        objectPath?: string;
        uploadId?: string;
        partNumber?: number;
        targetNodeId?: string;
      };
      const objPath = bereinigeStorageObjektPfad(body.objectPath, ctx.storage.prefix);
      if (!objPath || !body.uploadId || !body.partNumber) {
        return { status: 400, body: { fehler: 'objectPath, uploadId und partNumber erforderlich.' } };
      }
      const targetNodeId = typeof body.targetNodeId === 'string' && body.targetNodeId.trim()
        ? body.targetNodeId.trim()
        : undefined;
      try {
        const part = await ctx.storage.getSignedMultipartPartUrl({
          objectPath: objPath,
          uploadId: body.uploadId,
          partNumber: Number(body.partNumber),
          ...(targetNodeId ? { targetNodeId } : {}),
        });
        return { status: 200, body: part };
      } catch (err) {
        return mappeStorageFehler(err);
      }
    }

    if (
      method === 'POST' &&
      (pfad === '/storage/multipart/complete' || pfad === '/s3/multipart/complete')
    ) {
      if (!istStaffOderAdmin || !ctx.storage) {
        return {
          status: istStaffOderAdmin ? 503 : 403,
          body: { fehler: 'Storage-Upload nicht verfügbar.' },
        };
      }
      const body = (req.body ?? {}) as {
        objectPath?: string;
        uploadId?: string;
        parts?: Array<{ partNumber: number; etag: string }>;
        targetNodeId?: string;
      };
      const objPath = bereinigeStorageObjektPfad(body.objectPath, ctx.storage.prefix);
      if (!objPath || !body.uploadId || !Array.isArray(body.parts)) {
        return { status: 400, body: { fehler: 'Ungültige Multipart-Abschlussdaten.' } };
      }
      const targetNodeId = typeof body.targetNodeId === 'string' && body.targetNodeId.trim()
        ? body.targetNodeId.trim()
        : undefined;
      try {
        const ergebnis = await ctx.storage.completeMultipartUpload({
          objectPath: objPath,
          uploadId: body.uploadId,
          parts: body.parts,
          ...(targetNodeId ? { targetNodeId } : {}),
        });
        return { status: 200, body: ergebnis };
      } catch (err) {
        return mappeStorageFehler(err);
      }
    }

    if (method === 'POST' && (pfad === '/storage/multipart/abort' || pfad === '/s3/multipart/abort')) {
      if (!istStaffOderAdmin || !ctx.storage) {
        return {
          status: istStaffOderAdmin ? 503 : 403,
          body: { fehler: 'Storage-Upload nicht verfügbar.' },
        };
      }
      const body = (req.body ?? {}) as {
        objectPath?: string;
        uploadId?: string;
        targetNodeId?: string;
      };
      const objPath = bereinigeStorageObjektPfad(body.objectPath, ctx.storage.prefix);
      if (!objPath || !body.uploadId) {
        return { status: 400, body: { fehler: 'objectPath und uploadId erforderlich.' } };
      }
      const targetNodeId = typeof body.targetNodeId === 'string' && body.targetNodeId.trim()
        ? body.targetNodeId.trim()
        : undefined;
      await ctx.storage.abortMultipartUpload({
        objectPath: objPath,
        uploadId: body.uploadId,
        ...(targetNodeId ? { targetNodeId } : {}),
      });
      return { status: 200, body: { ok: true } };
    }

    // --- 4b. Granulare Zero-Copy-Shares (mod_video_shares, vorbereitet für Nutzer-zu-Nutzer #13) ---
    if (method === 'GET' && pfad === '/shares/incoming') {
      const zielScopes = ermittleAktiveZielScopesFuerKontext(ctx);
      let shareRows: Array<{
        id: string;
        reel_id: string;
        target_scope: string;
        target_label: string;
        permissions_json: unknown;
        allowed_fields_json: unknown;
        granted_by_user_id: string;
        created_at: string;
        updated_at: string;
      }> = [];
      try {
        const res = await ctx.db.query<{
          id: string;
          reel_id: string;
          target_scope: string;
          target_label: string;
          permissions_json: unknown;
          allowed_fields_json: unknown;
          granted_by_user_id: string;
          created_at: string;
          updated_at: string;
        }>(
          `SELECT id, reel_id, target_scope, target_label, permissions_json, allowed_fields_json,
                  granted_by_user_id, created_at, updated_at
           FROM mod_video_shares
           WHERE target_scope = ANY($1::text[])
           ORDER BY updated_at DESC`,
          [zielScopes]
        );
        shareRows = res.rows;
      } catch {
        shareRows = [];
      }

      const incoming: Array<{ share: VideoShareEintrag; reel: VideoReelEintrag }> = [];
      for (const s of shareRows) {
        const zugriff = await loeseReelZugriffFuerTeamAuf(ctx, s.reel_id);
        if (!zugriff || !darfBenutzerReelSehen(ctx, zugriff)) continue;
        incoming.push({
          share: {
            id: s.id,
            reelId: s.reel_id,
            targetScope: s.target_scope as VideoShareEintrag['targetScope'],
            targetLabel: s.target_label || s.target_scope,
            permissions: normalisiereSharePermissions(parseJson(s.permissions_json, ['video:view'])),
            allowedFields: parseJson<string[] | null>(s.allowed_fields_json, null),
            grantedByUserId: s.granted_by_user_id,
            createdAt: s.created_at,
            updatedAt: s.updated_at,
          },
          reel: {
            id: zugriff.reelId,
            accessId: zugriff.accessId,
            teamId: zugriff.teamId,
            clubId: zugriff.clubId,
            saison: zugriff.season,
            title: zugriff.title,
            category: zugriff.category,
            eventDate: zugriff.eventDate,
            visibility: zugriff.visibility,
            angles: ['SIDELINE'],
            playCount: 0,
            sharedFromTeamId: zugriff.sharedFromTeamId,
            sharedFromTeamName: zugriff.sharedFromTeamName,
            allowedFields: zugriff.allowedFields,
            shareScope: zugriff.shareScope,
            clubWideAccessMode: zugriff.clubWideAccessMode,
            accessMode: zugriff.accessMode,
            canEdit: darfBenutzerReelBearbeiten(ctx, zugriff),
            canManageSharing: hatVideoRecht(zugriff.effectivePermissions, 'video:share'),
            canDelete: zugriff.canDelete,
            ownerScope: zugriff.ownerScope,
            ownerTeamId: zugriff.ownerTeamId,
            createdByUserId: zugriff.createdByUserId,
            effectivePermissions: zugriff.effectivePermissions,
            playbackBridgeRequired: zugriff.playbackBridgeRequired,
            refCount: zugriff.refCount,
            totalSizeBytes: zugriff.totalSizeBytes,
            createdBy: zugriff.createdBy,
            createdAt: zugriff.createdAt,
            updatedAt: zugriff.updatedAt,
          },
        });
      }
      return { status: 200, body: { incoming } };
    }

    const reelSharesMatch = pfad.match(/^\/reels\/([^/]+)\/shares$/);
    if (reelSharesMatch) {
      const reelId = decodeURIComponent(reelSharesMatch[1]);
      if (istDemoReelId(reelId)) {
        return { status: 403, body: { fehler: 'Das Demo-Video ist schreibgeschützt und kann nicht geteilt werden.' } };
      }
      const zugriff = await loeseReelZugriffFuerTeamAuf(ctx, reelId);
      if (!zugriff) {
        return { status: 404, body: { fehler: 'Video-Reel nicht gefunden.' } };
      }
      if (!hatVideoRecht(zugriff.effectivePermissions, 'video:share') && !zugriff.isOwner && !istClubAdmin) {
        return { status: 403, body: { fehler: 'Fehlende Berechtigung (video:share) zum Verwalten von Freigaben.' } };
      }

      if (method === 'GET') {
        const shares = await ladeVideoSharesFuerReel(ctx.db, reelId);
        return { status: 200, body: { shares } };
      }

      if (method === 'POST') {
        const body = (req.body ?? {}) as {
          targetScope?: string;
          targetLabel?: string;
          permissions?: VideoSharePermission[];
          allowedFields?: string[] | null;
          expiresAt?: string | null;
        };
        const valid = validiereTargetScope(body.targetScope ?? '');
        if (!valid.ok) {
          return { status: 400, body: { fehler: valid.fehler } };
        }
        if (valid.scope === zugriff.ownerScope) {
          return {
            status: 400,
            body: { fehler: 'Ein Video muss nicht mit seinem eigenen Eigentümer-Scope geteilt werden.' },
          };
        }
        const permissions = normalisiereSharePermissions(body.permissions);
        const coreGrantPermission = videoPermissionsZuCoreGrant(permissions);
        const label = (body.targetLabel ?? '').trim() || valid.scope;
        const allowedFields = Array.isArray(body.allowedFields) ? body.allowedFields : null;
        const expiresAt = body.expiresAt ? String(body.expiresAt) : null;
        const id = `vsh-${crypto.randomUUID()}`;
        const now = new Date().toISOString();

        // Hybrid-Sharing: Core Principal-Grant synchron anlegen
        let coreGrantId: string | null = null;
        if (ctx.grants) {
          try {
            const grantRecord = await ctx.grants.grant({
              resourceType: 'reel',
              resourceId: reelId,
              grantee: valid.scope,
              permission: coreGrantPermission,
              expiresAt,
            });
            coreGrantId = grantRecord.id;
          } catch (err) {
            return {
              status: 502,
              body: {
                fehler:
                  err instanceof Error
                    ? `Core-Freigabe (ctx.grants) fehlgeschlagen: ${err.message}`
                    : 'Core-Freigabe (ctx.grants) fehlgeschlagen.',
              },
            };
          }
        }

        const res = await ctx.db.query<{ id: string }>(
          `INSERT INTO mod_video_shares (
             id, reel_id, target_scope, target_label, permissions_json, allowed_fields_json,
             core_grant_id, expires_at, granted_by_user_id, created_at, updated_at
           ) VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7, $8, $9, $10, $10)
           ON CONFLICT (reel_id, target_scope) DO UPDATE SET
             target_label = EXCLUDED.target_label,
             permissions_json = EXCLUDED.permissions_json,
             allowed_fields_json = EXCLUDED.allowed_fields_json,
             core_grant_id = EXCLUDED.core_grant_id,
             expires_at = EXCLUDED.expires_at,
             granted_by_user_id = EXCLUDED.granted_by_user_id,
             updated_at = EXCLUDED.updated_at
           RETURNING id`,
          [
            id,
            reelId,
            valid.scope,
            label,
            JSON.stringify(permissions),
            allowedFields ? JSON.stringify(allowedFields) : null,
            coreGrantId,
            expiresAt,
            ctx.user.uuid,
            now,
          ]
        );
        const shareId = res.rows[0]?.id ?? id;
        await ctx.metrics?.increment('share_created').catch(() => undefined);

        return {
          status: 201,
          body: {
            share: {
              id: shareId,
              reelId,
              targetScope: valid.scope,
              targetLabel: label,
              permissions,
              coreGrantPermission,
              coreGrantId,
              allowedFields,
              expiresAt,
              grantedByUserId: ctx.user.uuid,
              createdAt: now,
              updatedAt: now,
            } satisfies VideoShareEintrag,
          },
        };
      }
    }

    const reelShareItemMatch = pfad.match(/^\/reels\/([^/]+)\/shares\/([^/]+)$/);
    if (reelShareItemMatch) {
      const reelId = decodeURIComponent(reelShareItemMatch[1]);
      const shareId = decodeURIComponent(reelShareItemMatch[2]);
      const zugriff = await loeseReelZugriffFuerTeamAuf(ctx, reelId);
      if (!zugriff) {
        return { status: 404, body: { fehler: 'Video-Reel nicht gefunden.' } };
      }

      const zielScopes = ermittleAktiveZielScopesFuerKontext(ctx);
      const darfVerwalten =
        hatVideoRecht(zugriff.effectivePermissions, 'video:share') || zugriff.isOwner || istClubAdmin;

      const bestehende = (await ladeVideoSharesFuerReel(ctx.db, reelId)).find((s) => s.id === shareId);

      if (method === 'PATCH') {
        if (!darfVerwalten) {
          return { status: 403, body: { fehler: 'Fehlende Berechtigung (video:share).' } };
        }
        const body = (req.body ?? {}) as {
          targetLabel?: string;
          permissions?: VideoSharePermission[];
          allowedFields?: string[] | null;
          expiresAt?: string | null;
        };
        const neuePerms =
          body.permissions !== undefined ? normalisiereSharePermissions(body.permissions) : null;
        if (ctx.grants && bestehende && (neuePerms || body.expiresAt !== undefined)) {
          await ctx.grants
            .grant({
              resourceType: 'reel',
              resourceId: reelId,
              grantee: bestehende.targetScope,
              permission: videoPermissionsZuCoreGrant(neuePerms ?? bestehende.permissions),
              expiresAt: body.expiresAt !== undefined ? body.expiresAt : bestehende.expiresAt ?? null,
            })
            .catch(() => undefined);
        }
        const now = new Date().toISOString();
        await ctx.db.query(
          `UPDATE mod_video_shares
           SET target_label = COALESCE($1, target_label),
               permissions_json = COALESCE($2::jsonb, permissions_json),
               allowed_fields_json = CASE WHEN $3::boolean THEN $4::jsonb ELSE allowed_fields_json END,
               expires_at = CASE WHEN $5::boolean THEN $6 ELSE expires_at END,
               updated_at = $7
           WHERE id = $8 AND reel_id = $9`,
          [
            body.targetLabel !== undefined ? body.targetLabel.trim() : null,
            neuePerms ? JSON.stringify(neuePerms) : null,
            body.allowedFields !== undefined,
            body.allowedFields ? JSON.stringify(body.allowedFields) : null,
            body.expiresAt !== undefined,
            body.expiresAt ?? null,
            now,
            shareId,
            reelId,
          ]
        );
        return { status: 200, body: { ok: true, updatedAt: now } };
      }

      if (method === 'DELETE') {
        if (darfVerwalten) {
          if (ctx.grants && bestehende) {
            await ctx.grants
              .revoke({
                resourceType: 'reel',
                resourceId: reelId,
                grantee: bestehende.targetScope,
              })
              .catch(() => undefined);
          }
          await ctx.db.query(`DELETE FROM mod_video_shares WHERE id = $1 AND reel_id = $2`, [
            shareId,
            reelId,
          ]);
          return { status: 200, body: { ok: true } };
        }
        const delRes = await ctx.db.query(
          `DELETE FROM mod_video_shares WHERE id = $1 AND reel_id = $2 AND target_scope = ANY($3::text[])`,
          [shareId, reelId, zielScopes]
        );
        if (delRes.rowCount === 0) {
          return { status: 403, body: { fehler: 'Keine Berechtigung zum Entfernen dieser Freigabe.' } };
        }
        if (ctx.grants && bestehende) {
          await ctx.grants
            .revoke({
              resourceType: 'reel',
              resourceId: reelId,
              grantee: bestehende.targetScope,
            })
            .catch(() => undefined);
        }
        return { status: 200, body: { ok: true } };
      }
    }

    // --- 5. Reels Liste (inkl. Space-/Tag-Sichtbarkeit, Hybrid Core-Grants, eventUri-Filter & Zero-Storage-Demo #13) ---
    if (method === 'GET' && pfad === '/reels') {
      const seasonQuery = typeof req.query.season === 'string' ? req.query.season : 'ALL';
      const eventUriQuery =
        typeof req.query.eventUri === 'string' ? req.query.eventUri.trim() : '';
      const zielScopes = ermittleAktiveZielScopesFuerKontext(ctx);

      const directRows = await ctx.db.query<{
        id: string;
        reel_id: string;
        team_id: string;
        club_id: string;
        season: string;
        title: string;
        category: VideoKategorie;
        event_date: string;
        visibility: SichtbarkeitsStufe;
        access_mode: ReelAccessMode;
        shared_from_team_id: string | null;
        shared_from_team_name: string | null;
        allowed_fields_json: unknown;
        allowed_tags_json?: unknown;
        created_by: string;
        created_at: string;
        updated_at: string;
        owner_team_id: string | null;
        owner_space_id?: string | null;
        owner_team_name: string | null;
        owner_scope?: string | null;
        created_by_user_id?: string | null;
        storage_prefix?: string | null;
        storage_node_id?: string | null;
        event_uri?: string | null;
        share_scope: ReelShareScope | null;
        club_wide_access_mode: Exclude<ReelAccessMode, 'OWNER'> | null;
        ref_count: number | null;
        total_size_bytes: number | null;
      }>(
        `SELECT a.id, a.reel_id, a.team_id, a.club_id, a.season, a.title, a.category, a.event_date,
                a.visibility, a.access_mode, a.shared_from_team_id, a.shared_from_team_name,
                a.allowed_fields_json, a.allowed_tags_json, a.created_by, a.created_at, a.updated_at,
                m.owner_team_id, m.owner_space_id, m.owner_team_name, m.owner_scope,
                m.created_by_user_id, m.storage_prefix, m.storage_node_id, m.event_uri,
                m.share_scope, m.club_wide_access_mode,
                m.ref_count, m.total_size_bytes
         FROM mod_video_team_reel_access a
         LEFT JOIN mod_video_media_reels m ON m.id = a.reel_id
         WHERE a.team_id = $1
           AND ($2 = 'ALL' OR a.season = $2)
           AND ($3 = '' OR m.event_uri = $3)
         ORDER BY a.event_date DESC, a.created_at DESC`,
        [teamId, seasonQuery, eventUriQuery]
      );

      const geseheneReelIds = new Set<string>();
      const kandidaten: GeloesterReelZugriff[] = [];

      for (const row of directRows.rows) {
        geseheneReelIds.add(row.reel_id);
        const accessMode: ReelAccessMode =
          row.access_mode || (row.shared_from_team_id ? 'READ_ONLY' : 'OWNER');
        const resolvedSpaceId = row.owner_space_id || row.team_id || teamId;
        const ownerScope =
          row.owner_scope ||
          (!istUserScope && resolvedSpaceId
            ? `space:${resolvedSpaceId}`
            : `user:${row.created_by_user_id || row.created_by}`);
        const createdByUserId = row.created_by_user_id || row.created_by;
        const ownerTeamId = row.owner_space_id || row.owner_team_id || row.shared_from_team_id || row.team_id;
        const storagePrefix = row.storage_prefix || '';
        const shareScope = (row.share_scope as ReelShareScope) || 'SPACE_MEMBERS';
        const allowedTags = parseJson<string[]>(row.allowed_tags_json, []);
        const rechte = ermittleEffektiveVideoRechte({
          ownerScope,
          createdByUserId,
          ownerSpaceId: ownerTeamId,
          activeScope,
          userUuid: ctx.user.uuid,
          istSysadmin: ctx.user.istSysadmin,
          spaceId: ctx.space?.id ?? null,
          effectiveRole: ctx.effectiveRole,
          userTags: ctx.userTags,
          isReadOnly: ctx.isReadOnly,
          shareScope,
          allowedTags,
          legacyAccessMode: accessMode,
        });

        kandidaten.push({
          accessId: row.id,
          reelId: row.reel_id,
          teamId: row.team_id,
          clubId: row.club_id || clubId,
          ownerScope,
          createdByUserId,
          storagePrefix,
          ownerTeamId,
          ownerTeamName: row.owner_team_name || row.shared_from_team_name || scopeDisplayName,
          season: row.season,
          title: row.title,
          category: row.category,
          eventDate: row.event_date,
          visibility: normalisiereSichtbarkeit(row.visibility),
          shareScope,
          clubWideAccessMode:
            row.club_wide_access_mode === 'OWN_BREAKDOWN' ? 'OWN_BREAKDOWN' : 'READ_ONLY',
          accessMode,
          sharedFromTeamId: row.shared_from_team_id,
          sharedFromTeamName: row.shared_from_team_name,
          allowedFields: parseJson<string[] | null>(row.allowed_fields_json, null),
          allowedTags,
          eventUri: row.event_uri ?? null,
          storageNodeId: row.storage_node_id || 'default',
          refCount: Number(row.ref_count ?? 1),
          totalSizeBytes: Number(row.total_size_bytes ?? 0),
          createdBy: row.created_by,
          createdAt: row.created_at,
          updatedAt: row.updated_at,
          istVirtuellerClubZugriff: false,
          effectivePermissions: rechte.permissions,
          isOwner: rechte.isOwner,
          canDelete: rechte.canDelete,
          playbackBridgeRequired: !kannDirektImScopeSignieren({
            ownerScope,
            storagePrefix,
            currentStoragePrefix: ctx.storage?.prefix,
          }),
        });
      }

      // Zusätzlich explizite Zero-Copy-Shares aus mod_video_shares für diesen Nutzer/Space laden
      try {
        const sharedRows = await ctx.db.query<{
          share_id: string;
          reel_id: string;
          permissions_json: unknown;
          allowed_fields_json: unknown;
          expires_at?: string | null;
          owner_club_id: string;
          owner_team_id: string;
          owner_space_id?: string | null;
          owner_team_name: string;
          owner_scope?: string;
          created_by_user_id?: string;
          storage_prefix?: string;
          storage_node_id?: string | null;
          event_uri?: string | null;
          share_scope: ReelShareScope;
          club_wide_access_mode: Exclude<ReelAccessMode, 'OWNER'>;
          ref_count: number;
          total_size_bytes: number;
          season: string;
          title: string;
          category: VideoKategorie;
          event_date: string;
          visibility: SichtbarkeitsStufe;
          created_by: string;
          created_at: string;
          updated_at: string;
        }>(
          `SELECT s.id AS share_id, s.reel_id, s.permissions_json, s.allowed_fields_json, s.expires_at,
                  m.owner_club_id, m.owner_team_id, m.owner_space_id, m.owner_team_name,
                  m.owner_scope, m.created_by_user_id, m.storage_prefix, m.storage_node_id, m.event_uri,
                  m.share_scope, m.club_wide_access_mode, m.ref_count, m.total_size_bytes,
                  a.season, a.title, a.category, a.event_date, a.visibility,
                  a.created_by, a.created_at, a.updated_at
           FROM mod_video_shares s
           JOIN mod_video_media_reels m ON m.id = s.reel_id
           JOIN mod_video_team_reel_access a
             ON a.reel_id = m.id AND (a.access_mode = 'OWNER' OR a.shared_from_team_id IS NULL)
           WHERE s.target_scope = ANY($1::text[])
             AND ($2 = 'ALL' OR a.season = $2)
             AND ($3 = '' OR m.event_uri = $3)
           ORDER BY a.event_date DESC, a.created_at DESC`,
          [zielScopes, seasonQuery, eventUriQuery]
        );

        const jetztMs = Date.now();
        for (const row of sharedRows.rows) {
          if (geseheneReelIds.has(row.reel_id)) continue;
          if (row.expires_at && new Date(row.expires_at).getTime() <= jetztMs) continue;
          geseheneReelIds.add(row.reel_id);
          const sharePerms = normalisiereSharePermissions(
            parseJson(row.permissions_json, ['video:view'])
          );
          const ownerSpaceId = row.owner_space_id || row.owner_team_id || null;
          const ownerScope =
            row.owner_scope ||
            (ownerSpaceId
              ? `space:${ownerSpaceId}`
              : `user:${row.created_by_user_id || row.created_by}`);
          const createdByUserId = row.created_by_user_id || row.created_by;
          const storagePrefix = row.storage_prefix || '';
          const rechte = ermittleEffektiveVideoRechte({
            ownerScope,
            createdByUserId,
            ownerSpaceId,
            activeScope,
            userUuid: ctx.user.uuid,
            istSysadmin: ctx.user.istSysadmin,
            spaceId: ctx.space?.id ?? null,
            effectiveRole: ctx.effectiveRole,
            userTags: ctx.userTags,
            isReadOnly: ctx.isReadOnly,
            matchingShares: [{ permissions: sharePerms }],
          });
          kandidaten.push({
            accessId: row.share_id,
            reelId: row.reel_id,
            teamId,
            clubId: row.owner_club_id || clubId,
            ownerScope,
            createdByUserId,
            storagePrefix,
            ownerTeamId: ownerSpaceId || row.owner_scope || '',
            ownerTeamName: row.owner_team_name || ownerScope,
            season: row.season,
            title: row.title,
            category: row.category,
            eventDate: row.event_date,
            visibility: normalisiereSichtbarkeit(row.visibility),
            shareScope: row.share_scope || 'SELECTED_TEAMS',
            clubWideAccessMode:
              row.club_wide_access_mode === 'OWN_BREAKDOWN' ? 'OWN_BREAKDOWN' : 'READ_ONLY',
            accessMode: rechte.canManage ? 'OWN_BREAKDOWN' : 'READ_ONLY',
            sharedFromTeamId: ownerSpaceId || ownerScope,
            sharedFromTeamName: row.owner_team_name || ownerScope,
            allowedFields: parseJson<string[] | null>(row.allowed_fields_json, null),
            eventUri: row.event_uri ?? null,
            storageNodeId: row.storage_node_id || 'default',
            refCount: Number(row.ref_count ?? 1),
            totalSizeBytes: Number(row.total_size_bytes ?? 0),
            createdBy: row.created_by,
            createdAt: row.created_at,
            updatedAt: row.updated_at,
            istVirtuellerClubZugriff: false,
            effectivePermissions: rechte.permissions,
            isOwner: rechte.isOwner,
            canDelete: rechte.canDelete,
            playbackBridgeRequired: !kannDirektImScopeSignieren({
              ownerScope,
              storagePrefix,
              currentStoragePrefix: ctx.storage?.prefix,
            }),
          });
        }
      } catch {
        // Fallback bei minimalen Test-DB-Mocks ohne mod_video_shares
      }

      // Zusätzlich reine Core Principal-Grants (ctx.grants) nachladen, falls kein mod_video_shares-Eintrag vorliegt
      if (ctx.grants) {
        try {
          const accessibleGrants = await ctx.grants.listAccessibleForCurrentUser('reel');
          for (const g of accessibleGrants) {
            if (geseheneReelIds.has(g.resourceId)) continue;
            const zugriff = await loeseReelZugriffFuerTeamAuf(ctx, g.resourceId);
            if (!zugriff) continue;
            if (seasonQuery !== 'ALL' && zugriff.season !== seasonQuery) continue;
            if (eventUriQuery && zugriff.eventUri !== eventUriQuery) continue;
            geseheneReelIds.add(g.resourceId);
            kandidaten.push(zugriff);
          }
        } catch {
          // Optionaler Grant-Fallback
        }
      }

      const reels: VideoReelEintrag[] = [];
      for (const k of kandidaten) {
        if (!darfBenutzerReelSehen(ctx, k)) continue;
        if (eventUriQuery && k.eventUri !== eventUriQuery) continue;
        const playTeamId =
          k.accessMode === 'READ_ONLY' || k.istVirtuellerClubZugriff || !k.isOwner
            ? k.ownerTeamId || teamId
            : teamId;

        const metaRes = await ctx.db.query<{ play_count: number; angle_code: string | null }>(
          `SELECT COUNT(DISTINCT p.id)::int AS play_count,
                  STRING_AGG(DISTINCT ang.angle_code, ',') AS angle_code
           FROM mod_video_plays p
           LEFT JOIN mod_video_play_angles ang ON ang.play_id = p.id
           WHERE p.reel_id = $1 AND p.team_id = $2`,
          [k.reelId, playTeamId]
        );
        const rawAngles = metaRes.rows[0]?.angle_code ?? '';
        const angles = rawAngles ? rawAngles.split(',').filter(Boolean) : ['SIDELINE'];

        reels.push({
          id: k.reelId,
          accessId: k.accessId,
          spaceId: k.teamId,
          teamId: k.teamId,
          clubId: k.clubId,
          saison: k.season,
          title: k.title,
          category: k.category,
          eventDate: k.eventDate,
          visibility: k.visibility,
          angles,
          playCount: Number(metaRes.rows[0]?.play_count ?? 0),
          sharedFromTeamId: k.sharedFromTeamId,
          sharedFromTeamName: k.sharedFromTeamName,
          allowedFields: k.allowedFields,
          allowedTags: k.allowedTags ?? [],
          shareScope: k.shareScope,
          clubWideAccessMode: k.clubWideAccessMode,
          accessMode: k.accessMode,
          canEdit: darfBenutzerReelBearbeiten(ctx, k),
          canManageSharing:
            !ctx.isReadOnly && (hatVideoRecht(k.effectivePermissions, 'video:share') || istClubAdmin),
          canDelete: k.canDelete,
          ownerScope: k.ownerScope,
          ownerSpaceId: k.ownerTeamId || null,
          ownerTeamId: k.ownerTeamId || null,
          createdByUserId: k.createdByUserId,
          effectivePermissions: k.effectivePermissions,
          playbackBridgeRequired: k.playbackBridgeRequired,
          eventUri: k.eventUri ?? null,
          storageNodeId: k.storageNodeId || 'default',
          refCount: k.refCount,
          totalSizeBytes: k.totalSizeBytes,
          createdBy: k.createdBy,
          createdAt: k.createdAt,
          updatedAt: k.updatedAt,
        });
      }

      const hatEigeneReels = reels.some((r) => !r.sharedFromTeamId);
      const isZeroStorageDemo = storageStatus.mode === 'ZERO_STORAGE_DEMO';
      if (isZeroStorageDemo && !hatEigeneReels && !eventUriQuery) {
        reels.unshift(erstelleDemoReelUebersicht(teamId, ownerScopeAktuell));
      }

      return { status: 200, body: { reels, storageStatus, isZeroStorageDemo } };
    }

    if (method === 'POST' && pfad === '/reels') {
      if (!istStaffOderAdmin) {
        return { status: 403, body: { fehler: 'Nur Staff, Admins oder Kontoinhaber dürfen Reels anlegen.' } };
      }
      if (storageStatus.mode === 'ZERO_STORAGE_DEMO') {
        return {
          status: 403,
          body: {
            fehler:
              storageStatus.reason ??
              'Kein Speicherplatz für diesen Scope konfiguriert (Demo-Modus).',
            code: 'ZERO_STORAGE_READ_ONLY',
          },
        };
      }

      const body = (req.body ?? {}) as {
        bundle?: unknown;
        title?: string;
        category?: VideoKategorie;
        eventDate?: string;
        season?: string;
        visibility?: SichtbarkeitsStufe;
        shareScope?: ReelShareScope;
        allowedTags?: string[];
        eventUri?: string | null;
        storageNodeId?: string | null;
        clubWideAccessMode?: Exclude<ReelAccessMode, 'OWNER'>;
        newCustomFields?: TaggingFeldKonfig[];
        plays?: Array<{
          playNumber: number;
          breakdown?: PlayBreakdownDaten;
          sources: Record<
            string,
            {
              fileName: string;
              s3Key: string;
              sourceMode: QuellenModus;
              startMs: number;
              endMs: number;
              offsetMs?: number | null;
              fileSizeBytes?: number;
            }
          >;
        }>;
      };

      const saisonDaten = await ladeOderErstelleSaisons(ctx.db, teamId, clubId);
      let title = (body.title ?? '').trim();
      let category: VideoKategorie = body.category ?? 'GAME';
      let eventDate = body.eventDate ?? new Date().toISOString().slice(0, 10);
      let visibility: SichtbarkeitsStufe = normalisiereSichtbarkeit(
        body.visibility ?? (istUserScope ? 'PRIVATE' : 'STAFF_ONLY')
      );
      const season = (body.season ?? saisonDaten.activeSeason) || eventDate.slice(0, 4);
      const shareScope: ReelShareScope =
        body.shareScope ?? (istUserScope ? 'PRIVATE_ADMIN' : 'SPACE_MEMBERS');
      const allowedTags = Array.isArray(body.allowedTags)
        ? body.allowedTags.map((t) => t.trim()).filter(Boolean)
        : [];
      const eventUri = typeof body.eventUri === 'string' && body.eventUri.trim()
        ? body.eventUri.trim()
        : null;
      const storageNodeId = (body.storageNodeId ?? '').trim() || 'default';
      const clubWideAccessMode: Exclude<ReelAccessMode, 'OWNER'> =
        body.clubWideAccessMode === 'OWN_BREAKDOWN' ? 'OWN_BREAKDOWN' : 'READ_ONLY';
      let playsInput = body.plays ?? [];

      const defaultStoragePrefix =
        ctx.storage?.prefix ??
        (istUserScope ? `users/${ctx.user.uuid}/video/` : `spaces/${teamId}/video/`);

      if (body.bundle !== undefined) {
        const validiert = validiereSidelineBundle(body.bundle);
        if (!validiert.ok) {
          return { status: 400, body: { fehler: validiert.fehler.join(' ') } };
        }
        const b = validiert.bundle;
        title = b.reel.title.trim();
        category = b.reel.category;
        eventDate = b.reel.event_date;
        visibility = normalisiereSichtbarkeit(b.reel.visibility ?? 'STAFF_ONLY');
        playsInput = b.plays.map((p) => ({
          playNumber: p.play_number,
          breakdown: p.breakdown ?? {},
          sources: Object.fromEntries(
            Object.entries(p.sources).map(([angle, src]) => [
              angle,
              {
                fileName: src.file,
                s3Key: `${defaultStoragePrefix}${src.file}`,
                sourceMode: src.source_mode ?? 'CLIP_FILE',
                startMs: src.start_ms,
                endMs: src.end_ms,
                offsetMs: src.offset_ms ?? null,
              },
            ])
          ),
        }));
      }

      if (!title) {
        return { status: 400, body: { fehler: 'Titel des Video-Reels ist erforderlich.' } };
      }

      const uniqueKeysSize = new Map<string, number>();
      for (const p of playsInput) {
        for (const src of Object.values(p.sources ?? {})) {
          if (src.s3Key && !uniqueKeysSize.has(src.s3Key)) {
            uniqueKeysSize.set(src.s3Key, Number(src.fileSizeBytes ?? 0));
          }
        }
      }
      const totalSizeBytes = Array.from(uniqueKeysSize.values()).reduce((sum, n) => sum + n, 0);

      const reelId = `reel-${crypto.randomUUID()}`;
      const accessId = `acc-${crypto.randomUUID()}`;
      const now = new Date().toISOString();

      await ctx.db.query(
        `INSERT INTO mod_video_media_reels (
           id, ref_count, owner_club_id, owner_team_id, owner_space_id, owner_team_name,
           created_by_user_id, owner_scope, storage_prefix, storage_node_id, event_uri,
           share_scope, club_wide_access_mode, total_size_bytes, created_by, created_at
         ) VALUES ($1, 1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
        [
          reelId,
          istUserScope ? '' : clubId,
          teamId,
          istUserScope ? '' : teamId,
          scopeDisplayName,
          ctx.user.uuid,
          ownerScopeAktuell,
          defaultStoragePrefix,
          storageNodeId,
          eventUri,
          shareScope,
          clubWideAccessMode,
          totalSizeBytes,
          ctx.user.uuid,
          now,
        ]
      );

      await ctx.db.query(
        `INSERT INTO mod_video_team_reel_access (
           id, team_id, club_id, reel_id, season, title, category, event_date, visibility,
           access_mode, allowed_tags_json, created_by, created_at, updated_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'OWNER', $10::jsonb, $11, $12, $12)`,
        [
          accessId,
          teamId,
          istUserScope ? '' : clubId,
          reelId,
          season,
          title,
          category,
          eventDate,
          visibility,
          JSON.stringify(allowedTags),
          ctx.user.uuid,
          now,
        ]
      );

      let aktuellesSchema = await ladeTeamSchema(ctx.db, teamId);
      let schemaGeaendert = false;

      if (Array.isArray(body.newCustomFields) && body.newCustomFields.length > 0) {
        const existingKeys = new Set(aktuellesSchema.fields.map((f) => f.key));
        const ergaenzte = [...aktuellesSchema.fields];
        for (const nf of body.newCustomFields) {
          if (nf.key && !existingKeys.has(nf.key)) {
            ergaenzte.push({ ...nf, custom: true, aktiv: true });
            existingKeys.add(nf.key);
            schemaGeaendert = true;
          }
        }
        aktuellesSchema = { ...aktuellesSchema, fields: ergaenzte };
      }

      for (let idx = 0; idx < playsInput.length; idx += 1) {
        const p = playsInput[idx];
        const playId = `play-${crypto.randomUUID()}`;
        const breakdown = p.breakdown ?? {};
        await ctx.db.query(
          `INSERT INTO mod_video_plays (id, reel_id, team_id, play_number, sort_order, breakdown_json, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $7)`,
          [playId, reelId, teamId, p.playNumber || idx + 1, idx + 1, JSON.stringify(breakdown), now]
        );

        for (const [feldKey, feldWert] of Object.entries(breakdown)) {
          if (typeof feldWert === 'string' && feldWert.trim()) {
            const aktualisiert = ergaenzeTeamWoerterbuch(aktuellesSchema, feldKey, feldWert);
            if (aktualisiert !== aktuellesSchema) {
              aktuellesSchema = aktualisiert;
              schemaGeaendert = true;
            }
          }
        }

        for (const [angleCode, src] of Object.entries(p.sources ?? {})) {
          await ctx.db.query(
            `INSERT INTO mod_video_play_angles (
               id, play_id, reel_id, angle_code, source_mode, s3_key, file_name, file_size_bytes, start_ms, end_ms, offset_ms
             ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
            [
              `ang-${crypto.randomUUID()}`,
              playId,
              reelId,
              angleCode,
              src.sourceMode ?? 'CLIP_FILE',
              src.s3Key,
              src.fileName,
              Number(src.fileSizeBytes ?? 0),
              Number(src.startMs ?? 0),
              Number(src.endMs ?? 0),
              src.offsetMs === undefined ? null : src.offsetMs,
            ]
          );
        }
      }

      if (schemaGeaendert) {
        await speichereTeamSchemaFelderUndDict(ctx.db, teamId, aktuellesSchema, now);
      }

      await ctx.metrics?.increment('reel_uploaded').catch(() => undefined);

      if (visibility !== 'STAFF_ONLY' && shareScope !== 'PRIVATE_ADMIN') {
        await ctx.notifications?.send({
          eventType: 'video.reel_published',
          title: `Neues Video freigegeben: ${title}`,
          message: `${ctx.user.vollerName} hat ein neues Video-Reel (${playsInput.length} Spielzüge) veröffentlicht.`,
          linkPath: '/library',
          priority: 'info',
        });
      }

      return { status: 201, body: { reelId, accessId } };
    }

    // --- 5a. Multi-Pool Storage-Ökosystem (SDK v3.0): Locations, Ebene-1 Tiering & Ebene-2 Cross-Scope-Kopie ---
    const reelLocationsMatch = pfad.match(/^\/reels\/([^/]+)\/storage\/locations$/);
    if (method === 'GET' && reelLocationsMatch) {
      const reelId = decodeURIComponent(reelLocationsMatch[1]);
      if (istDemoReelId(reelId)) {
        return {
          status: 200,
          body: { storageNodeId: 'demo', objectKeys: [], locations: [] },
        };
      }
      const zugriff = await loeseReelZugriffFuerTeamAuf(ctx, reelId);
      if (!zugriff || !darfBenutzerReelSehen(ctx, zugriff)) {
        return { status: 404, body: { fehler: 'Video-Reel nicht gefunden.' } };
      }
      const objRes = await ctx.db.query<{ s3_key: string }>(
        `SELECT DISTINCT s3_key FROM mod_video_play_angles WHERE reel_id = $1`,
        [reelId]
      );
      const objectKeys = objRes.rows
        .map((r) => bereinigeStorageObjektPfad(r.s3_key, ctx.storage?.prefix ?? zugriff.storagePrefix))
        .filter((p): p is string => Boolean(p));

      let locations: ObjectLocation[] = [];
      if (ctx.storage?.getObjectLocations && objectKeys.length > 0) {
        try {
          locations = await ctx.storage.getObjectLocations({ objectKeys });
        } catch {
          locations = [];
        }
      }
      return {
        status: 200,
        body: {
          storageNodeId: zugriff.storageNodeId || locations[0]?.nodeId || 'default',
          objectKeys,
          locations,
        },
      };
    }

    const reelMigrateMatch = pfad.match(/^\/reels\/([^/]+)\/storage\/migrate$/);
    if (method === 'POST' && reelMigrateMatch) {
      const reelId = decodeURIComponent(reelMigrateMatch[1]);
      if (istDemoReelId(reelId)) {
        return { status: 403, body: { fehler: 'Demo-Videos können nicht migriert werden.' } };
      }
      const zugriff = await loeseReelZugriffFuerTeamAuf(ctx, reelId);
      if (!zugriff) {
        return { status: 404, body: { fehler: 'Video-Reel nicht gefunden.' } };
      }
      if (!zugriff.isOwner && !istClubAdmin && !(zugriff.accessMode === 'OWNER' && istStaffOderAdmin)) {
        return {
          status: 403,
          body: { fehler: 'Nur Eigentümer, Staff im Space oder Space-Admins dürfen den Speicher-Pool wechseln.' },
        };
      }
      if (!ctx.storage?.migrateObjects) {
        return {
          status: 503,
          body: { fehler: 'Pool-Migration wird von dieser Core-Version nicht unterstützt.' },
        };
      }
      const body = (req.body ?? {}) as {
        targetNodeId?: string;
        cleanupDelayMinutes?: number;
      };
      const targetNodeId = (body.targetNodeId ?? '').trim();
      if (!targetNodeId) {
        return { status: 400, body: { fehler: 'Ziel-Pool (targetNodeId) erforderlich.' } };
      }
      const cleanupDelayMinutes =
        typeof body.cleanupDelayMinutes === 'number' && Number.isFinite(body.cleanupDelayMinutes)
          ? Math.max(0, Math.round(body.cleanupDelayMinutes))
          : undefined;

      const objRes = await ctx.db.query<{ s3_key: string }>(
        `SELECT DISTINCT s3_key FROM mod_video_play_angles WHERE reel_id = $1`,
        [reelId]
      );
      const objectKeys = objRes.rows
        .map((r) => bereinigeStorageObjektPfad(r.s3_key, ctx.storage?.prefix ?? zugriff.storagePrefix))
        .filter((p): p is string => Boolean(p));

      if (objectKeys.length === 0) {
        await ctx.db.query(
          `UPDATE mod_video_media_reels SET storage_node_id = $1 WHERE id = $2`,
          [targetNodeId, reelId]
        );
        return {
          status: 200,
          body: {
            ok: true,
            result: {
              targetNodeId,
              migratedCount: 0,
              skippedCount: 0,
              failedCount: 0,
              bytesMoved: 0,
              errors: [],
            },
            storageNodeId: targetNodeId,
          },
        };
      }

      try {
        const result = await ctx.storage.migrateObjects({
          objectKeys,
          entityUri: `sideline://video/reel/${reelId}`,
          targetNodeId,
          ...(cleanupDelayMinutes !== undefined ? { cleanupDelayMinutes } : {}),
        });
        const erfolg = result.failedCount === 0;
        if (erfolg) {
          await ctx.db.query(
            `UPDATE mod_video_media_reels SET storage_node_id = $1 WHERE id = $2`,
            [targetNodeId, reelId]
          );
          await ctx.metrics?.increment('storage_migrated').catch(() => undefined);
        }
        return {
          status: 200,
          body: {
            ok: erfolg,
            result,
            storageNodeId: erfolg ? targetNodeId : zugriff.storageNodeId || 'default',
          },
        };
      } catch (err) {
        return mappeStorageFehler(err);
      }
    }

    const reelCopyScopeMatch = pfad.match(/^\/reels\/([^/]+)\/storage\/copy-to-scope$/);
    if (method === 'POST' && reelCopyScopeMatch) {
      const reelId = decodeURIComponent(reelCopyScopeMatch[1]);
      if (istDemoReelId(reelId)) {
        return { status: 403, body: { fehler: 'Demo-Videos können nicht in einen anderen Scope kopiert werden.' } };
      }
      const zugriff = await loeseReelZugriffFuerTeamAuf(ctx, reelId);
      if (!zugriff || !darfBenutzerReelSehen(ctx, zugriff)) {
        return { status: 404, body: { fehler: 'Video-Reel nicht gefunden.' } };
      }
      if (!ctx.storage?.copyObjectsToScope) {
        return {
          status: 503,
          body: { fehler: 'Cross-Scope-Kopie wird von dieser Core-Version nicht unterstützt.' },
        };
      }

      const body = (req.body ?? {}) as {
        targetOwnerScope?: string;
        targetScope?: {
          type?: 'user' | 'space';
          kind?: 'user' | 'space';
          spaceId?: string;
          id?: string;
        };
        targetNodeId?: string;
        includeBreakdown?: boolean;
        targetTitle?: string;
        title?: string;
      };

      let zielIstUser = false;
      let targetSpaceId = '';
      const rawOwnerScope = typeof body.targetOwnerScope === 'string' ? body.targetOwnerScope.trim() : '';

      if (rawOwnerScope.startsWith('user:')) {
        const zielUserId = rawOwnerScope.slice('user:'.length).trim();
        if (!zielUserId || zielUserId !== ctx.user.uuid) {
          return {
            status: 403,
            body: { fehler: 'Cross-Scope-Kopie in einen fremden Benutzer-Scope ist nicht zulässig.' },
          };
        }
        zielIstUser = true;
      } else if (rawOwnerScope.startsWith('space:')) {
        targetSpaceId = rawOwnerScope.slice('space:'.length).trim();
        if (!targetSpaceId) {
          return { status: 400, body: { fehler: 'Gültiger Ziel-Space in targetOwnerScope erforderlich.' } };
        }
      } else {
        const rawScopeType = body.targetScope?.type ?? body.targetScope?.kind;
        const rawTargetSpaceId = (body.targetScope?.spaceId ?? body.targetScope?.id ?? '').trim();
        if (
          !body.targetScope ||
          (rawScopeType !== 'user' && (rawScopeType !== 'space' || !rawTargetSpaceId))
        ) {
          return {
            status: 400,
            body: { fehler: 'Gültiger Ziel-Scope (targetOwnerScope: user:<uuid> oder space:<id>) erforderlich.' },
          };
        }
        zielIstUser = rawScopeType === 'user';
        targetSpaceId = zielIstUser ? '' : rawTargetSpaceId;
      }

      const targetWorkspaceId = zielIstUser ? `user:${ctx.user.uuid}` : targetSpaceId;
      const targetOwnerScope: StorageNodeOwnerScope = zielIstUser
        ? `user:${ctx.user.uuid}`
        : `space:${targetSpaceId}`;
      const targetScopeNorm: ActiveScope = zielIstUser
        ? { type: 'user', id: ctx.user.uuid }
        : { type: 'space', id: targetSpaceId, spaceId: targetSpaceId };
      const targetSpaceSummary = zielIstUser
        ? null
        : ctx.memberSpaces?.find((ms) => ms.spaceId === targetSpaceId) ?? null;

      if (!zielIstUser && targetSpaceSummary) {
        if (targetSpaceSummary.status !== 'ACTIVE') {
          return {
            status: 409,
            body: { fehler: 'Der Ziel-Space ist archiviert oder gesperrt und nicht beschreibbar.' },
          };
        }
        if (
          !ctx.user.istSysadmin &&
          targetSpaceSummary.effectiveRole !== 'SPACE_ADMIN' &&
          targetSpaceSummary.effectiveRole !== 'STAFF'
        ) {
          return {
            status: 403,
            body: { fehler: 'Keine Schreibberechtigung im gewählten Ziel-Space.' },
          };
        }
      }

      const quellPlayTeam =
        zugriff.accessMode === 'READ_ONLY' || zugriff.istVirtuellerClubZugriff || !zugriff.isOwner
          ? zugriff.ownerTeamId || teamId
          : teamId;

      const sourcePlays = await ladePlaysFuerReel(ctx.db, reelId, quellPlayTeam, zugriff.allowedFields);
      const uniqueRelPaths: string[] = [];
      const rawToRel = new Map<string, string>();
      for (const p of sourcePlays) {
        for (const src of Object.values(p.sources)) {
          if (!src.s3Key) continue;
          const rel = bereinigeStorageObjektPfad(src.s3Key, ctx.storage.prefix || zugriff.storagePrefix);
          if (rel) {
            rawToRel.set(src.s3Key, rel);
            if (!uniqueRelPaths.includes(rel)) uniqueRelPaths.push(rel);
          }
        }
      }

      const neuerReelId = `reel-${crypto.randomUUID()}`;
      const neuerAccessId = `acc-${crypto.randomUUID()}`;
      const targetEntityUri = `sideline://video/reel/${neuerReelId}`;

      try {
        const copyRes =
          uniqueRelPaths.length > 0
            ? await ctx.storage.copyObjectsToScope({
                targetOwnerScope,
                ...(body.targetNodeId ? { targetNodeId: body.targetNodeId } : {}),
                items: uniqueRelPaths.map((relPath) => ({
                  sourceKey: relPath,
                  targetKey: `reels/${neuerReelId}/${relPath.split('/').pop() || 'clip.mp4'}`,
                  entityUri: targetEntityUri,
                })),
              })
            : {
                targetOwnerScope,
                targetNodeId: body.targetNodeId || 'default',
                copiedCount: 0,
                failedCount: 0,
                bytesCopied: 0,
                items: [],
                errors: [],
              };

        if (copyRes.failedCount > 0 && copyRes.copiedCount === 0) {
          return {
            status: 502,
            body: {
              fehler: `Kopieren der Videodateien fehlgeschlagen: ${copyRes.errors?.[0]?.message ?? 'Unbekannter Fehler'}`,
              errors: copyRes.errors ?? [],
            },
          };
        }

        const relToTargetKey = new Map<string, string>(
          copyRes.items.map((c) => [c.sourceKey, c.targetKey])
        );
        const targetPrefix = zielIstUser
          ? `users/${ctx.user.uuid}/video/`
          : `spaces/${targetSpaceId}/video/`;
        const now = new Date().toISOString();
        const neuerTitel =
          (body.targetTitle ?? body.title ?? '').trim() || `${zugriff.title} (Kopie)`;
        const zielNodeId =
          copyRes.targetNodeId || copyRes.items[0]?.nodeId || body.targetNodeId || 'default';
        const includeBreakdown = body.includeBreakdown !== false;

        await ctx.db.query(
          `INSERT INTO mod_video_media_reels (
             id, ref_count, owner_club_id, owner_team_id, owner_space_id, owner_team_name,
             created_by_user_id, owner_scope, storage_prefix, storage_node_id, event_uri,
             share_scope, club_wide_access_mode, total_size_bytes, created_by, created_at
           ) VALUES ($1, 1, $2, $3, $4, $5, $6, $7, $8, $9, NULL, $10, 'READ_ONLY', $11, $12, $13)`,
          [
            neuerReelId,
            '',
            targetWorkspaceId,
            zielIstUser ? '' : targetSpaceId,
            zielIstUser
              ? ctx.user.vollerName || 'Mein Bereich'
              : targetSpaceSummary?.name || targetSpaceId,
            ctx.user.uuid,
            targetOwnerScope,
            targetPrefix,
            zielNodeId,
            zielIstUser ? 'PRIVATE_ADMIN' : 'SPACE_MEMBERS',
            copyRes.bytesCopied || zugriff.totalSizeBytes,
            ctx.user.uuid,
            now,
          ]
        );

        await ctx.db.query(
          `INSERT INTO mod_video_team_reel_access (
             id, team_id, club_id, reel_id, season, title, category, event_date, visibility,
             access_mode, allowed_tags_json, created_by, created_at, updated_at
           ) VALUES ($1, $2, '', $3, $4, $5, $6, $7, $8, 'OWNER', '[]'::jsonb, $9, $10, $10)`,
          [
            neuerAccessId,
            targetWorkspaceId,
            neuerReelId,
            zugriff.season,
            neuerTitel,
            zugriff.category,
            zugriff.eventDate,
            zielIstUser ? 'PRIVATE' : 'STAFF_ONLY',
            ctx.user.uuid,
            now,
          ]
        );

        for (let idx = 0; idx < sourcePlays.length; idx += 1) {
          const p = sourcePlays[idx];
          const neuerPlayId = `play-${crypto.randomUUID()}`;
          await ctx.db.query(
            `INSERT INTO mod_video_plays (id, reel_id, team_id, play_number, sort_order, breakdown_json, created_at, updated_at)
             VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $7)`,
            [
              neuerPlayId,
              neuerReelId,
              targetWorkspaceId,
              p.playNumber,
              idx + 1,
              JSON.stringify(includeBreakdown ? p.breakdown : {}),
              now,
            ]
          );
          for (const [angleCode, src] of Object.entries(p.sources)) {
            const rel = rawToRel.get(src.s3Key);
            const targetKey = (rel && relToTargetKey.get(rel)) || src.s3Key;
            await ctx.db.query(
              `INSERT INTO mod_video_play_angles (
                 id, play_id, reel_id, angle_code, source_mode, s3_key, file_name, file_size_bytes, start_ms, end_ms, offset_ms
               ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
              [
                `ang-${crypto.randomUUID()}`,
                neuerPlayId,
                neuerReelId,
                angleCode,
                src.sourceMode,
                targetKey,
                src.fileName,
                Number(src.fileSizeBytes ?? 0),
                Number(src.startMs ?? 0),
                Number(src.endMs ?? 0),
                src.offsetMs === undefined ? null : src.offsetMs,
              ]
            );
          }
        }

        await ctx.metrics?.increment('storage_migrated').catch(() => undefined);

        return {
          status: 201,
          body: {
            ok: true,
            newReelId: neuerReelId,
            reelId: neuerReelId,
            accessId: neuerAccessId,
            targetOwnerScope,
            targetScope: targetScopeNorm,
            storageNodeId: zielNodeId,
            copyResult: copyRes,
          },
        };
      } catch (err) {
        return mappeStorageFehler(err);
      }
    }

    // --- 5b. Reel-Sharing-Verwaltung (Owner-Team Staff/Admin oder Club-Admin, #10) ---
    const reelSharingMatch = pfad.match(/^\/reels\/([^/]+)\/sharing$/);
    if (method === 'PATCH' && reelSharingMatch) {
      const reelId = decodeURIComponent(reelSharingMatch[1]);
      const zugriff = await loeseReelZugriffFuerTeamAuf(ctx, reelId);
      if (!zugriff) {
        return { status: 404, body: { fehler: 'Video-Reel nicht gefunden.' } };
      }
      if (!istClubAdmin && !(zugriff.accessMode === 'OWNER' && istStaffOderAdmin)) {
        return {
          status: 403,
          body: { fehler: 'Nur das Eigentümer-Team (Staff/Admin) oder Vereins-Admins dürfen Freigaben ändern.' },
        };
      }
      return aktualisiereReelFreigabeLogik(ctx, reelId, (req.body ?? {}) as never);
    }

    // --- 5c. Nachträglicher Hudl CSV Breakdown Bulk-Import (#9) ---
    const csvImportMatch = pfad.match(/^\/reels\/([^/]+)\/breakdown-import$/);
    if (method === 'POST' && csvImportMatch) {
      const reelId = decodeURIComponent(csvImportMatch[1]);
      const zugriff = await loeseReelZugriffFuerTeamAuf(ctx, reelId);
      if (!zugriff) {
        return { status: 404, body: { fehler: 'Video-Reel nicht gefunden.' } };
      }
      if (!darfBenutzerReelBearbeiten(ctx, zugriff)) {
        return {
          status: 403,
          body: { fehler: 'Keine Bearbeitungsrechte für dieses Reel (Nur-Lese-Freigabe).' },
        };
      }

      const body = (req.body ?? {}) as {
        playPatches?: Array<{
          playId?: string;
          playNumber: number;
          breakdown: PlayBreakdownDaten;
        }>;
        newCustomFields?: TaggingFeldKonfig[];
      };

      const patches = Array.isArray(body.playPatches) ? body.playPatches : [];
      const newFields = Array.isArray(body.newCustomFields) ? body.newCustomFields : [];
      const now = new Date().toISOString();

      let aktuellesSchema = await ladeTeamSchema(ctx.db, teamId);
      let schemaGeaendert = false;
      let addedFields = 0;

      if (newFields.length > 0) {
        const existingKeys = new Set(aktuellesSchema.fields.map((f) => f.key));
        const ergaenzte = [...aktuellesSchema.fields];
        for (const nf of newFields) {
          if (nf.key && !existingKeys.has(nf.key)) {
            ergaenzte.push({ ...nf, custom: true, aktiv: true });
            existingKeys.add(nf.key);
            schemaGeaendert = true;
            addedFields += 1;
          }
        }
        aktuellesSchema = { ...aktuellesSchema, fields: ergaenzte };
      }

      let updatedPlays = 0;
      for (const patch of patches) {
        const breakdown = patch.breakdown ?? {};
        if (patch.playId) {
          await ctx.db.query(
            `UPDATE mod_video_plays
             SET breakdown_json = $1::jsonb, updated_at = $2
             WHERE id = $3 AND reel_id = $4 AND team_id = $5`,
            [JSON.stringify(breakdown), now, patch.playId, reelId, teamId]
          );
          updatedPlays += 1;
        } else if (typeof patch.playNumber === 'number') {
          await ctx.db.query(
            `UPDATE mod_video_plays
             SET breakdown_json = $1::jsonb, updated_at = $2
             WHERE reel_id = $3 AND team_id = $4 AND play_number = $5`,
            [JSON.stringify(breakdown), now, reelId, teamId, patch.playNumber]
          );
          updatedPlays += 1;
        }

        for (const [feldKey, feldWert] of Object.entries(breakdown)) {
          if (typeof feldWert === 'string' && feldWert.trim()) {
            const aktualisiert = ergaenzeTeamWoerterbuch(aktuellesSchema, feldKey, feldWert);
            if (aktualisiert !== aktuellesSchema) {
              aktuellesSchema = aktualisiert;
              schemaGeaendert = true;
            }
          }
        }
      }

      if (schemaGeaendert) {
        await speichereTeamSchemaFelderUndDict(ctx.db, teamId, aktuellesSchema, now);
      }

      return { status: 200, body: { ok: true, updatedPlays, addedFields } };
    }

    // --- 6. Reel Details / Update / Delete + Zero-Copy Storage Cleanup ---
    const clipDetailMatch = pfad.match(/^\/clips\/([^/]+)$/);
    if (method === 'GET' && clipDetailMatch) {
      const clipId = decodeURIComponent(clipDetailMatch[1]);
      const playLookup = await ctx.db.query<{
        id: string;
        reel_id: string;
        team_id: string;
        play_number: number;
      }>(
        `SELECT id, reel_id, team_id, play_number
         FROM mod_video_plays
         WHERE id = $1
         LIMIT 1`,
        [clipId]
      );
      const playRow = playLookup.rows[0];
      if (!playRow) {
        return { status: 404, body: { fehler: 'Video-Clip nicht gefunden.' } };
      }
      const zugriff = await loeseReelZugriffFuerTeamAuf(ctx, playRow.reel_id);
      if (!zugriff) {
        return { status: 404, body: { fehler: 'Zugehöriges Video-Reel nicht gefunden.' } };
      }
      if (!darfBenutzerReelSehen(ctx, zugriff)) {
        return { status: 403, body: { fehler: 'Keine Sichtbarkeitsberechtigung für diesen Clip.' } };
      }
      const quellTeamFuerDaten =
        zugriff.accessMode === 'READ_ONLY' || zugriff.istVirtuellerClubZugriff || !zugriff.isOwner
          ? zugriff.ownerTeamId || teamId
          : teamId;
      const plays = await ladePlaysFuerReel(
        ctx.db,
        playRow.reel_id,
        quellTeamFuerDaten,
        zugriff.allowedFields,
        zugriff.playbackBridgeRequired ? undefined : ctx.storage
      );
      const play = plays.find((p) => p.id === clipId) ?? plays.find((p) => p.playNumber === playRow.play_number) ?? null;
      if (!play) {
        return { status: 404, body: { fehler: 'Video-Clip nicht gefunden.' } };
      }
      const angles = Array.from(new Set(plays.flatMap((p) => Object.keys(p.sources))));
      return {
        status: 200,
        body: {
          clipId: play.id,
          reelId: playRow.reel_id,
          reel: {
            id: zugriff.reelId,
            title: zugriff.title,
            category: zugriff.category,
            eventDate: zugriff.eventDate,
            saison: zugriff.season,
            playCount: plays.length,
            angles: angles.length > 0 ? angles : ['SIDELINE'],
            storageNodeId: zugriff.storageNodeId || 'default',
          },
          play,
        },
      };
    }

    const reelMatch = pfad.match(/^\/reels\/([^/]+)$/);
    if (reelMatch) {
      const reelId = decodeURIComponent(reelMatch[1]);
      if (istDemoReelId(reelId)) {
        if (method === 'GET') {
          return {
            status: 200,
            body: erstelleDemoReelDetail(teamId, ownerScopeAktuell),
          };
        }
        return {
          status: 403,
          body: {
            fehler: 'Das Demo-Video ist schreibgeschützt. Richte zuerst Speicherplatz ein.',
            code: 'ZERO_STORAGE_READ_ONLY',
          },
        };
      }

      let zugriff = await loeseReelZugriffFuerTeamAuf(ctx, reelId);
      if (!zugriff) {
        return { status: 404, body: { fehler: 'Video-Reel nicht gefunden.' } };
      }
      if (!darfBenutzerReelSehen(ctx, zugriff)) {
        return { status: 403, body: { fehler: 'Keine Sichtbarkeitsberechtigung für dieses Reel.' } };
      }

      if (method === 'GET') {
        // Falls vereins-/spaceweit mit OWN_BREAKDOWN und der Space noch keinen eigenen Zugriffseintrag hat -> lazy Zero-Copy materialisieren
        if (
          zugriff.istVirtuellerClubZugriff &&
          zugriff.accessMode === 'OWN_BREAKDOWN' &&
          !ctx.isReadOnly &&
          ctx.space
        ) {
          const now = new Date().toISOString();
          const newAccId = `acc-${crypto.randomUUID()}`;
          await ctx.db.query(
            `INSERT INTO mod_video_team_reel_access (
               id, team_id, club_id, reel_id, season, title, category, event_date, visibility,
               access_mode, shared_from_team_id, shared_from_team_name, created_by, created_at, updated_at
             ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'ALL_MEMBERS', 'OWN_BREAKDOWN', $9, $10, $11, $12, $12)`,
            [
              newAccId,
              teamId,
              clubId,
              reelId,
              zugriff.season,
              zugriff.title,
              zugriff.category,
              zugriff.eventDate,
              zugriff.ownerTeamId,
              zugriff.ownerTeamName,
              ctx.user.uuid,
              now,
            ]
          );
          await klonePlaysZeroCopyFuerTeam(ctx.db, reelId, zugriff.ownerTeamId, teamId, null, now);
          await ctx.db.query(
            `UPDATE mod_video_media_reels SET ref_count = ref_count + 1 WHERE id = $1`,
            [reelId]
          );
          zugriff = {
            ...zugriff,
            accessId: newAccId,
            refCount: zugriff.refCount + 1,
            istVirtuellerClubZugriff: false,
          };
        }

        const quellTeamFuerDaten =
          zugriff.accessMode === 'READ_ONLY' || zugriff.istVirtuellerClubZugriff || !zugriff.isOwner
            ? zugriff.ownerTeamId || teamId
            : teamId;

        const [plays, teamSchema, sharesRes, clubTeamsRes, videoShares] = await Promise.all([
          ladePlaysFuerReel(
            ctx.db,
            reelId,
            quellTeamFuerDaten,
            zugriff.allowedFields,
            zugriff.playbackBridgeRequired ? undefined : ctx.storage
          ),
          ladeTeamSchema(ctx.db, teamId),
          ctx.db.query<{
            team_id: string;
            access_mode: ReelAccessMode;
            allowed_fields_json: unknown;
          }>(
            `SELECT team_id, access_mode, allowed_fields_json
             FROM mod_video_team_reel_access
             WHERE reel_id = $1 AND team_id <> $2`,
            [reelId, zugriff.ownerTeamId]
          ),
          clubId
            ? ctx.db.query<{ team_id: string; team_name: string }>(
                `SELECT team_id, team_name FROM mod_video_club_teams WHERE club_id = $1`,
                [clubId]
              )
            : Promise.resolve({ rows: [] as Array<{ team_id: string; team_name: string }>, rowCount: 0 }),
          hatVideoRecht(zugriff.effectivePermissions, 'video:share') || zugriff.isOwner || istClubAdmin
            ? ladeVideoSharesFuerReel(ctx.db, reelId)
            : Promise.resolve([] as VideoShareEintrag[]),
        ]);

        const teamNameMap = new Map(clubTeamsRes.rows.map((t) => [t.team_id, t.team_name]));
        const sharingEnabled = teamSchema.annotationSharing?.enabled !== false;
        const istLesendeFreigabe = !hatVideoRecht(zugriff.effectivePermissions, 'video:annotate_shared');

        const [telRes, notesRes] = await Promise.all([
          ctx.db.query<{
            id: string;
            play_id: string;
            angle_code: string;
            frame_index: number;
            elements_json: unknown;
            created_by: string;
            author_name: string;
            updated_at: string;
          }>(
            `SELECT id, play_id, angle_code, frame_index, elements_json, created_by, author_name, updated_at
             FROM mod_video_telestrations
             WHERE reel_id = $1 AND (team_id = $2 OR team_id = $3 OR created_by = $4)`,
            [reelId, quellTeamFuerDaten, teamId, ctx.user.uuid]
          ),
          ctx.db.query<{
            id: string;
            play_id: string;
            angle_code: string;
            frame_index: number;
            text: string;
            status: CoachNotiz['status'];
            visibility: SichtbarkeitsStufe;
            color: string | null;
            corner_position: CoachNotiz['cornerPosition'];
            author_uuid: string;
            author_name: string;
            created_at: string;
            updated_at: string;
          }>(
            `SELECT id, play_id, angle_code, frame_index, text, status, visibility, color, corner_position, author_uuid, author_name, created_at, updated_at
             FROM mod_video_notes
             WHERE reel_id = $1 AND (team_id = $2 OR (visibility = 'PRIVATE' AND author_uuid = $3))
             ORDER BY frame_index ASC, created_at ASC`,
            [reelId, quellTeamFuerDaten, ctx.user.uuid]
          ),
        ]);

        const effektiveRolleFuerFilter: SpaceRolle | null = istLesendeFreigabe
          ? 'MEMBER'
          : ctx.effectiveRole;

        const notes: CoachNotiz[] = notesRes.rows
          .filter((n) => {
            const normVis = normalisiereSichtbarkeit(n.visibility);
            if (normVis === 'PRIVATE') {
              return n.author_uuid === ctx.user.uuid;
            }
            if (!istLesendeFreigabe && istStaffOderAdmin) {
              return true;
            }
            return (
              n.status === 'PUBLISHED' &&
              istAnmerkungFuerBenutzerSichtbar(
                normVis,
                effektiveRolleFuerFilter,
                ctx.userTags,
                sharingEnabled,
                n.author_uuid,
                ctx.user.uuid
              )
            );
          })
          .map((n) => ({
            id: n.id,
            reelId,
            playId: n.play_id,
            angleCode: n.angle_code,
            frameIndex: Number(n.frame_index),
            text: n.text,
            status: n.status,
            visibility: normalisiereSichtbarkeit(n.visibility),
            color: n.color ?? undefined,
            cornerPosition: n.corner_position,
            authorUuid: n.author_uuid,
            authorName: n.author_name,
            createdAt: n.created_at,
            updatedAt: n.updated_at,
          }));

        // Telestrations pro (playId, angleCode, frameIndex) zusammenführen (Shared + eigene Private)
        const telByKey = new Map<
          string,
          {
            id: string;
            playId: string;
            angleCode: string;
            frameIndex: number;
            elements: TelestrationElement[];
            authorUuid?: string;
            authorName?: string;
            updatedAt: string;
          }
        >();
        for (const t of telRes.rows) {
          const alleElemente = parseJson<TelestrationElement[]>(t.elements_json, []);
          const sichtbareElemente = filtereTelestrationElementeFuerBenutzer(
            alleElemente,
            effektiveRolleFuerFilter,
            ctx.userTags,
            sharingEnabled,
            ctx.user.uuid
          );
          if (sichtbareElemente.length === 0 && (istLesendeFreigabe || !istStaffOderAdmin)) {
            continue;
          }
          const key = `${t.play_id}::${t.angle_code}::${Number(t.frame_index)}`;
          const vorhanden = telByKey.get(key);
          if (!vorhanden) {
            telByKey.set(key, {
              id: t.id,
              playId: t.play_id,
              angleCode: t.angle_code,
              frameIndex: Number(t.frame_index),
              elements: sichtbareElemente,
              authorUuid: t.created_by,
              authorName: t.author_name || undefined,
              updatedAt: t.updated_at,
            });
          } else {
            const seenElIds = new Set(vorhanden.elements.map((e) => e.id));
            for (const el of sichtbareElemente) {
              if (!seenElIds.has(el.id)) {
                vorhanden.elements.push(el);
                seenElIds.add(el.id);
              }
            }
          }
        }
        const telestrations = Array.from(telByKey.values()).map((t) => ({
          ...t,
          reelId,
        }));

        const anglesSet = new Set<string>();
        plays.forEach((p) => Object.keys(p.sources).forEach((a) => anglesSet.add(a)));

        const sharedTeams: TeamReelFreigabeEintrag[] = sharesRes.rows.map((s) => ({
          teamId: s.team_id,
          teamName: teamNameMap.get(s.team_id) ?? s.team_id,
          accessMode: s.access_mode === 'OWN_BREAKDOWN' ? 'OWN_BREAKDOWN' : 'READ_ONLY',
          allowedFields: parseJson<string[] | null>(s.allowed_fields_json, null),
        }));

        await ctx.metrics?.increment('reel_viewed').catch(() => undefined);

        return {
          status: 200,
          body: {
            reel: {
              id: zugriff.reelId,
              accessId: zugriff.accessId,
              spaceId: zugriff.teamId,
              teamId: zugriff.teamId,
              clubId: zugriff.clubId,
              saison: zugriff.season,
              title: zugriff.title,
              category: zugriff.category,
              eventDate: zugriff.eventDate,
              visibility: zugriff.visibility,
              angles: anglesSet.size > 0 ? Array.from(anglesSet) : ['SIDELINE'],
              playCount: plays.length,
              sharedFromTeamId: zugriff.sharedFromTeamId,
              sharedFromTeamName: zugriff.sharedFromTeamName,
              allowedFields: zugriff.allowedFields,
              allowedTags: zugriff.allowedTags ?? [],
              shareScope: zugriff.shareScope,
              clubWideAccessMode: zugriff.clubWideAccessMode,
              accessMode: zugriff.accessMode,
              canEdit: darfBenutzerReelBearbeiten(ctx, zugriff),
              canManageSharing:
                !ctx.isReadOnly &&
                (hatVideoRecht(zugriff.effectivePermissions, 'video:share') || istClubAdmin),
              canDelete: zugriff.canDelete,
              ownerScope: zugriff.ownerScope,
              ownerSpaceId: zugriff.ownerTeamId || null,
              ownerTeamId: zugriff.ownerTeamId || null,
              createdByUserId: zugriff.createdByUserId,
              effectivePermissions: zugriff.effectivePermissions,
              shares: videoShares,
              playbackBridgeRequired: zugriff.playbackBridgeRequired,
              eventUri: zugriff.eventUri ?? null,
              storageNodeId: zugriff.storageNodeId || 'default',
              refCount: zugriff.refCount,
              totalSizeBytes: zugriff.totalSizeBytes,
              sharedTeams,
              createdBy: zugriff.createdBy,
              createdAt: zugriff.createdAt,
              updatedAt: zugriff.updatedAt,
            } satisfies VideoReelEintrag,
            plays,
            telestrations,
            notes,
          },
        };
      }

      if (method === 'PATCH') {
        if (!darfBenutzerReelBearbeiten(ctx, zugriff)) {
          return {
            status: 403,
            body: { fehler: 'Keine Bearbeitungsrechte für dieses Video-Reel.' },
          };
        }
        const body = (req.body ?? {}) as {
          title?: string;
          category?: VideoKategorie;
          eventDate?: string;
          season?: string;
          visibility?: SichtbarkeitsStufe;
          eventUri?: string | null;
          allowedTags?: string[];
        };
        const bereinigterTitel = body.title !== undefined ? body.title.trim() : null;
        if (bereinigterTitel !== null && !bereinigterTitel) {
          return { status: 400, body: { fehler: 'Titel des Video-Reels darf nicht leer sein.' } };
        }
        const now = new Date().toISOString();
        await ctx.db.query(
          `UPDATE mod_video_team_reel_access
           SET title = COALESCE($1, title),
               category = COALESCE($2, category),
               event_date = COALESCE($3, event_date),
               season = COALESCE($4, season),
               visibility = COALESCE($5, visibility),
               allowed_tags_json = CASE WHEN $6::boolean THEN $7::jsonb ELSE allowed_tags_json END,
               updated_at = $8
           WHERE id = $9 AND team_id = $10`,
          [
            bereinigterTitel,
            body.category ?? null,
            body.eventDate ?? null,
            body.season ?? null,
            body.visibility ? normalisiereSichtbarkeit(body.visibility) : null,
            body.allowedTags !== undefined,
            JSON.stringify(
              Array.isArray(body.allowedTags)
                ? body.allowedTags.map((t) => t.trim()).filter(Boolean)
                : []
            ),
            now,
            zugriff.accessId,
            teamId,
          ]
        );
        if (body.eventUri !== undefined) {
          const cleanUri =
            typeof body.eventUri === 'string' && body.eventUri.trim() ? body.eventUri.trim() : null;
          await ctx.db.query(`UPDATE mod_video_media_reels SET event_uri = $1 WHERE id = $2`, [
            cleanUri,
            reelId,
          ]);
        }
        return { status: 200, body: { ok: true, updatedAt: now } };
      }

      if (method === 'DELETE') {
        // Owner / Admin löscht kaskadierend inkl. aller Shares, Notizen & Storage-Cleanup (#13)
        if (zugriff.canDelete) {
          await loescheReelKaskadierendMitStorage(ctx, reelId);
          return { status: 200, body: { ok: true, refCount: 0, deletedCascading: true } };
        }

        // Empfänger einer Freigabe dürfen nur ihre eigene eingehende Referenz entfernen
        if (zugriff.istVirtuellerClubZugriff) {
          return {
            status: 403,
            body: {
              fehler:
                'Vereinsweit geteilte Reels können nur vom Eigentümer oder einem Vereins-Admin gelöscht werden.',
            },
          };
        }

        const zielScopes = ermittleAktiveZielScopesFuerKontext(ctx);
        const delShareRes = await ctx.db
          .query(
            `DELETE FROM mod_video_shares WHERE reel_id = $1 AND target_scope = ANY($2::text[])`,
            [reelId, zielScopes]
          )
          .catch(() => ({ rowCount: 0 }));

        let delAccCount = 0;
        if (istStaffOderAdmin || istClubAdmin) {
          const accDel = await ctx.db.query(
            `DELETE FROM mod_video_team_reel_access WHERE id = $1 AND team_id = $2 AND access_mode <> 'OWNER'`,
            [zugriff.accessId, teamId]
          );
          delAccCount = accDel.rowCount;
        }

        if (delShareRes.rowCount === 0 && delAccCount === 0) {
          return {
            status: 403,
            body: { fehler: 'Nur der Eigentümer darf dieses Video endgültig löschen.' },
          };
        }

        const refRes = await ctx.db.query<{ ref_count: number }>(
          `UPDATE mod_video_media_reels
           SET ref_count = GREATEST(1, ref_count - $2)
           WHERE id = $1
           RETURNING ref_count`,
          [reelId, delAccCount > 0 ? 1 : 0]
        );
        const neuerRefCount = Number(refRes.rows[0]?.ref_count ?? 1);

        // Nur eigene Team-Breakdowns/Privatnotizen entfernen; Original-Dateien bleiben erhalten
        if (delAccCount > 0) {
          await ctx.db.query(`DELETE FROM mod_video_plays WHERE reel_id = $1 AND team_id = $2`, [
            reelId,
            teamId,
          ]);
          await ctx.db.query(
            `DELETE FROM mod_video_telestrations WHERE reel_id = $1 AND team_id = $2`,
            [reelId, teamId]
          );
          await ctx.db.query(`DELETE FROM mod_video_notes WHERE reel_id = $1 AND team_id = $2`, [
            reelId,
            teamId,
          ]);
        }

        return { status: 200, body: { ok: true, refCount: neuerRefCount } };
      }
    }

    // --- 6b. Nachträglichen Kamera-Angle hinzufügen (#7) ---
    const anglesAddMatch = pfad.match(/^\/reels\/([^/]+)\/angles$/);
    if (method === 'POST' && anglesAddMatch) {
      const reelId = decodeURIComponent(anglesAddMatch[1]);
      const zugriff = await loeseReelZugriffFuerTeamAuf(ctx, reelId);
      if (!zugriff) {
        return { status: 404, body: { fehler: 'Video-Reel nicht gefunden.' } };
      }
      if (!darfBenutzerReelBearbeiten(ctx, zugriff)) {
        return { status: 403, body: { fehler: 'Keine Bearbeitungsrechte für dieses Reel.' } };
      }

      const body = (req.body ?? {}) as {
        angleCode?: string;
        mode?: 'CLIPS' | 'FULL_TAPE';
        assignments?: Array<{
          playId?: string;
          playNumber?: number;
          createNewPlay?: boolean;
          fileName: string;
          s3Key: string;
          startMs?: number;
          endMs?: number;
          offsetMs?: number | null;
          fileSizeBytes?: number;
        }>;
        tape?: {
          fileName: string;
          s3Key: string;
          startMs?: number;
          endMs: number;
          offsetMs?: number | null;
          fileSizeBytes?: number;
        };
      };

      const angleCode = (body.angleCode ?? '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '_');
      if (!angleCode) {
        return { status: 400, body: { fehler: 'Gültiger Winkel-Code (z. B. ENDZONE) erforderlich.' } };
      }
      const now = new Date().toISOString();
      let zusaetzlicheBytes = 0;

      const upsertPlayAngle = async (
        playId: string,
        src: {
          sourceMode: QuellenModus;
          s3Key: string;
          fileName: string;
          fileSizeBytes?: number;
          startMs?: number;
          endMs?: number;
          offsetMs?: number | null;
        }
      ) => {
        await ctx.db.query(
          `DELETE FROM mod_video_play_angles WHERE play_id = $1 AND angle_code = $2`,
          [playId, angleCode]
        );
        await ctx.db.query(
          `INSERT INTO mod_video_play_angles (
             id, play_id, reel_id, angle_code, source_mode, s3_key, file_name, file_size_bytes, start_ms, end_ms, offset_ms
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
          [
            `ang-${crypto.randomUUID()}`,
            playId,
            reelId,
            angleCode,
            src.sourceMode,
            src.s3Key,
            src.fileName,
            Number(src.fileSizeBytes ?? 0),
            Number(src.startMs ?? 0),
            Number(src.endMs ?? 0),
            src.offsetMs === undefined ? null : src.offsetMs,
          ]
        );
      };

      let zugeordnet = 0;

      if (body.mode === 'FULL_TAPE') {
        if (!body.tape?.s3Key || !body.tape?.fileName) {
          return { status: 400, body: { fehler: 'Videodatei für das durchgehende Tape fehlt.' } };
        }
        const ersterPlayRes = await ctx.db.query<{ id: string }>(
          `SELECT id FROM mod_video_plays WHERE reel_id = $1 AND team_id = $2 ORDER BY sort_order ASC, play_number ASC LIMIT 1`,
          [reelId, teamId]
        );
        let targetPlayId = ersterPlayRes.rows[0]?.id;
        if (!targetPlayId) {
          targetPlayId = `play-${crypto.randomUUID()}`;
          await ctx.db.query(
            `INSERT INTO mod_video_plays (id, reel_id, team_id, play_number, sort_order, breakdown_json, created_at, updated_at)
             VALUES ($1, $2, $3, 1, 1, $4::jsonb, $5, $5)`,
            [targetPlayId, reelId, teamId, JSON.stringify({ odk: 'O', play_number: 1 }), now]
          );
        }
        await upsertPlayAngle(targetPlayId, {
          sourceMode: 'TIME_SLICE',
          s3Key: body.tape.s3Key,
          fileName: body.tape.fileName,
          fileSizeBytes: body.tape.fileSizeBytes,
          startMs: body.tape.startMs ?? 0,
          endMs: body.tape.endMs,
          offsetMs: body.tape.offsetMs ?? null,
        });
        zusaetzlicheBytes += Number(body.tape.fileSizeBytes ?? 0);
        zugeordnet = 1;
      } else {
        const assignments = Array.isArray(body.assignments) ? body.assignments : [];
        if (assignments.length === 0) {
          return { status: 400, body: { fehler: 'Mindestens ein Clip muss zugeordnet werden.' } };
        }
        const maxRes = await ctx.db.query<{ max_nr: number }>(
          `SELECT COALESCE(MAX(play_number), 0)::int AS max_nr FROM mod_video_plays WHERE reel_id = $1 AND team_id = $2`,
          [reelId, teamId]
        );
        let nextPlayNr = Number(maxRes.rows[0]?.max_nr ?? 0) + 1;

        for (const item of assignments) {
          let targetPlayId = item.playId;
          if (!targetPlayId || item.createNewPlay) {
            targetPlayId = `play-${crypto.randomUUID()}`;
            const nr = item.playNumber ?? nextPlayNr;
            nextPlayNr = Math.max(nextPlayNr, nr + 1);
            await ctx.db.query(
              `INSERT INTO mod_video_plays (id, reel_id, team_id, play_number, sort_order, breakdown_json, created_at, updated_at)
               VALUES ($1, $2, $3, $4, $4, $5::jsonb, $6, $6)`,
              [targetPlayId, reelId, teamId, nr, JSON.stringify({ odk: 'O', play_number: nr }), now]
            );
          }
          await upsertPlayAngle(targetPlayId, {
            sourceMode: 'CLIP_FILE',
            s3Key: item.s3Key,
            fileName: item.fileName,
            fileSizeBytes: item.fileSizeBytes,
            startMs: item.startMs ?? 0,
            endMs: item.endMs ?? 12000,
            offsetMs: item.offsetMs ?? null,
          });
          zusaetzlicheBytes += Number(item.fileSizeBytes ?? 0);
          zugeordnet += 1;
        }
      }

      if (zusaetzlicheBytes > 0) {
        await ctx.db.query(
          `UPDATE mod_video_media_reels SET total_size_bytes = total_size_bytes + $1 WHERE id = $2`,
          [zusaetzlicheBytes, reelId]
        );
      }
      await ctx.db.query(
        `UPDATE mod_video_team_reel_access SET updated_at = $1 WHERE reel_id = $2 AND team_id = $3`,
        [now, reelId, teamId]
      );

      return { status: 201, body: { ok: true, angleCode, assignedCount: zugeordnet } };
    }

    // --- 7. Plays anlegen / Breakdown & Sync aktualisieren ---
    const playsCreateMatch = pfad.match(/^\/reels\/([^/]+)\/plays$/);
    if (method === 'POST' && playsCreateMatch) {
      const reelId = decodeURIComponent(playsCreateMatch[1]);
      const zugriff = await loeseReelZugriffFuerTeamAuf(ctx, reelId);
      if (!zugriff || !darfBenutzerReelBearbeiten(ctx, zugriff)) {
        return { status: 403, body: { fehler: 'Keine Bearbeitungsrechte für Spielzüge dieses Reels.' } };
      }
      const body = (req.body ?? {}) as {
        playNumber?: number;
        breakdown?: PlayBreakdownDaten;
        sources?: Record<
          string,
          {
            fileName: string;
            s3Key: string;
            sourceMode: QuellenModus;
            startMs: number;
            endMs: number;
            offsetMs?: number | null;
          }
        >;
      };
      const playId = `play-${crypto.randomUUID()}`;
      const playNumber = Number(body.playNumber ?? 1);
      const now = new Date().toISOString();

      await ctx.db.query(
        `INSERT INTO mod_video_plays (id, reel_id, team_id, play_number, sort_order, breakdown_json, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $4, $5::jsonb, $6, $6)`,
        [playId, reelId, teamId, playNumber, JSON.stringify(body.breakdown ?? {}), now]
      );

      for (const [angleCode, src] of Object.entries(body.sources ?? {})) {
        await ctx.db.query(
          `INSERT INTO mod_video_play_angles (
             id, play_id, reel_id, angle_code, source_mode, s3_key, file_name, start_ms, end_ms, offset_ms
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
          [
            `ang-${crypto.randomUUID()}`,
            playId,
            reelId,
            angleCode,
            src.sourceMode ?? 'CLIP_FILE',
            src.s3Key,
            src.fileName,
            Number(src.startMs ?? 0),
            Number(src.endMs ?? 0),
            src.offsetMs === undefined ? null : src.offsetMs,
          ]
        );
      }
      return { status: 201, body: { id: playId } };
    }

    const playMatch = pfad.match(/^\/plays\/([^/]+)$/);
    if (playMatch) {
      if (!istStaffOderAdmin) {
        return { status: 403, body: { fehler: 'Nur Staff oder Team-Admins dürfen Spielzüge bearbeiten.' } };
      }
      const playId = decodeURIComponent(playMatch[1]);
      if (method === 'PATCH') {
        const body = (req.body ?? {}) as {
          playNumber?: number;
          breakdown?: PlayBreakdownDaten;
          angleOffsets?: Record<string, { startMs?: number; endMs?: number; offsetMs?: number | null }>;
          upsertSources?: Record<
            string,
            {
              fileName: string;
              s3Key: string;
              sourceMode: QuellenModus;
              startMs: number;
              endMs: number;
              offsetMs?: number | null;
              fileSizeBytes?: number;
            }
          >;
        };
        const now = new Date().toISOString();
        if (body.breakdown !== undefined || body.playNumber !== undefined) {
          await ctx.db.query(
            `UPDATE mod_video_plays
             SET play_number = COALESCE($1, play_number),
                 breakdown_json = COALESCE($2::jsonb, breakdown_json),
                 updated_at = $3
             WHERE id = $4 AND team_id = $5`,
            [
              body.playNumber ?? null,
              body.breakdown ? JSON.stringify(body.breakdown) : null,
              now,
              playId,
              teamId,
            ]
          );
        }
        if (body.angleOffsets) {
          for (const [angleCode, patch] of Object.entries(body.angleOffsets)) {
            await ctx.db.query(
              `UPDATE mod_video_play_angles
               SET start_ms = COALESCE($1, start_ms),
                   end_ms = COALESCE($2, end_ms),
                   offset_ms = $3
               WHERE play_id = $4 AND angle_code = $5`,
              [
                patch.startMs ?? null,
                patch.endMs ?? null,
                patch.offsetMs === undefined ? null : patch.offsetMs,
                playId,
                angleCode,
              ]
            );
          }
        }
        if (body.upsertSources) {
          const playRow = await ctx.db.query<{ reel_id: string }>(
            `SELECT reel_id FROM mod_video_plays WHERE id = $1 AND team_id = $2 LIMIT 1`,
            [playId, teamId]
          );
          const targetReelId = playRow.rows[0]?.reel_id;
          if (targetReelId) {
            for (const [angleCode, src] of Object.entries(body.upsertSources)) {
              await ctx.db.query(
                `DELETE FROM mod_video_play_angles WHERE play_id = $1 AND angle_code = $2`,
                [playId, angleCode]
              );
              await ctx.db.query(
                `INSERT INTO mod_video_play_angles (
                   id, play_id, reel_id, angle_code, source_mode, s3_key, file_name, file_size_bytes, start_ms, end_ms, offset_ms
                 ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
                [
                  `ang-${crypto.randomUUID()}`,
                  playId,
                  targetReelId,
                  angleCode,
                  src.sourceMode ?? 'TIME_SLICE',
                  src.s3Key,
                  src.fileName,
                  Number(src.fileSizeBytes ?? 0),
                  Number(src.startMs ?? 0),
                  Number(src.endMs ?? 0),
                  src.offsetMs === undefined ? null : src.offsetMs,
                ]
              );
            }
          }
        }
        return { status: 200, body: { ok: true } };
      }
      if (method === 'DELETE') {
        await ctx.db.query(`DELETE FROM mod_video_plays WHERE id = $1 AND team_id = $2`, [
          playId,
          teamId,
        ]);
        return { status: 200, body: { ok: true } };
      }
    }

    // --- 8. Telestrationen & Notizen ---
    const telMatch = pfad.match(/^\/plays\/([^/]+)\/telestrations$/);
    if (method === 'PUT' && telMatch) {
      const playId = decodeURIComponent(telMatch[1]);
      const body = (req.body ?? {}) as {
        reelId?: string;
        angleCode?: string;
        frameIndex?: number;
        elements?: TelestrationElement[];
      };
      if (!body.reelId || !body.angleCode || typeof body.frameIndex !== 'number') {
        return { status: 400, body: { fehler: 'reelId, angleCode und frameIndex erforderlich.' } };
      }
      if (istDemoReelId(body.reelId)) {
        return { status: 403, body: { fehler: 'Im Demo-Modus werden Zeichnungen nicht dauerhaft gespeichert.' } };
      }
      const zugriff = await loeseReelZugriffFuerTeamAuf(ctx, body.reelId);
      if (!zugriff) {
        return { status: 404, body: { fehler: 'Video-Reel nicht gefunden.' } };
      }

      const eingereichteElemente = (body.elements ?? []).map((el) => ({
        ...el,
        visibility: el.visibility ? normalisiereSichtbarkeit(el.visibility) : 'ALL_MEMBERS',
        authorUuid: el.authorUuid ?? ctx.user.uuid,
        authorName: el.authorName ?? ctx.user.vollerName,
      }));
      const hatGeteilteElemente = eingereichteElemente.some((el) => el.visibility !== 'PRIVATE');
      const darfPrivat = hatVideoRecht(zugriff.effectivePermissions, 'video:annotate_private');
      const darfGeteilt = hatVideoRecht(zugriff.effectivePermissions, 'video:annotate_shared');

      if (hatGeteilteElemente && !darfGeteilt) {
        return {
          status: 403,
          body: { fehler: 'Fehlende Berechtigung (video:annotate_shared) für geteilte Zeichnungen.' },
        };
      }
      if (!hatGeteilteElemente && !darfPrivat && !darfGeteilt) {
        return {
          status: 403,
          body: { fehler: 'Fehlende Berechtigung (video:annotate_private) für Zeichnungen.' },
        };
      }

      const zielTeamKey = darfGeteilt ? teamId : `private:${ctx.user.uuid}`;
      const frameIndex = Math.max(0, Math.round(body.frameIndex));

      // Fremde PRIVATE-Elemente im bestehenden Datensatz unbedingt erhalten
      const bestehendRes = await ctx.db.query<{ elements_json: unknown }>(
        `SELECT elements_json FROM mod_video_telestrations
         WHERE team_id = $1 AND play_id = $2 AND angle_code = $3 AND frame_index = $4 LIMIT 1`,
        [zielTeamKey, playId, body.angleCode, frameIndex]
      );
      const bestehend = parseJson<TelestrationElement[]>(bestehendRes.rows[0]?.elements_json, []);
      const fremdePrivate = bestehend.filter(
        (el) => normalisiereSichtbarkeit(el.visibility) === 'PRIVATE' && el.authorUuid !== ctx.user.uuid
      );
      const fremdeGeteilte =
        !darfGeteilt
          ? bestehend.filter((el) => normalisiereSichtbarkeit(el.visibility) !== 'PRIVATE')
          : [];
      const gemerged = [...fremdePrivate, ...fremdeGeteilte, ...eingereichteElemente];

      const now = new Date().toISOString();
      const id = `tel-${crypto.randomUUID()}`;
      await ctx.db.query(
        `INSERT INTO mod_video_telestrations (
           id, team_id, reel_id, play_id, angle_code, frame_index, elements_json, created_by, author_name, updated_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, $10)
         ON CONFLICT (team_id, play_id, angle_code, frame_index) DO UPDATE SET
           elements_json = EXCLUDED.elements_json,
           created_by = EXCLUDED.created_by,
           author_name = EXCLUDED.author_name,
           updated_at = EXCLUDED.updated_at`,
        [
          id,
          zielTeamKey,
          body.reelId,
          playId,
          body.angleCode,
          frameIndex,
          JSON.stringify(gemerged),
          ctx.user.uuid,
          ctx.user.vollerName,
          now,
        ]
      );
      return { status: 200, body: { ok: true, updatedAt: now } };
    }

    const noteCreateMatch = pfad.match(/^\/plays\/([^/]+)\/notes$/);
    if (method === 'POST' && noteCreateMatch) {
      const playId = decodeURIComponent(noteCreateMatch[1]);
      const body = (req.body ?? {}) as Partial<CoachNotiz>;
      if (!body.reelId || !body.angleCode || typeof body.frameIndex !== 'number' || !body.text?.trim()) {
        return { status: 400, body: { fehler: 'reelId, angleCode, frameIndex und text erforderlich.' } };
      }
      if (istDemoReelId(body.reelId)) {
        return { status: 403, body: { fehler: 'Im Demo-Modus werden Notizen nicht dauerhaft gespeichert.' } };
      }
      const zugriff = await loeseReelZugriffFuerTeamAuf(ctx, body.reelId);
      if (!zugriff) {
        return { status: 404, body: { fehler: 'Video-Reel nicht gefunden.' } };
      }

      const zielVis = normalisiereSichtbarkeit(body.visibility ?? 'ALL_MEMBERS');
      const istPrivateNotiz = zielVis === 'PRIVATE';

      if (istPrivateNotiz && !hatVideoRecht(zugriff.effectivePermissions, 'video:annotate_private')) {
        return {
          status: 403,
          body: { fehler: 'Fehlende Berechtigung (video:annotate_private) für private Notizen.' },
        };
      }
      if (!istPrivateNotiz && !hatVideoRecht(zugriff.effectivePermissions, 'video:annotate_shared')) {
        return {
          status: 403,
          body: { fehler: 'Fehlende Berechtigung (video:annotate_shared) für geteilte Notizen.' },
        };
      }

      const id = `note-${crypto.randomUUID()}`;
      const now = new Date().toISOString();
      await ctx.db.query(
        `INSERT INTO mod_video_notes (
           id, team_id, reel_id, play_id, angle_code, frame_index, text, status, visibility, color, corner_position, author_uuid, author_name, created_at, updated_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $14)`,
        [
          id,
          teamId,
          body.reelId,
          playId,
          body.angleCode,
          Math.max(0, Math.round(body.frameIndex)),
          body.text.trim(),
          istPrivateNotiz ? 'PUBLISHED' : body.status ?? 'DRAFT',
          zielVis,
          body.color ?? null,
          body.cornerPosition ?? 'top-right',
          ctx.user.uuid,
          ctx.user.vollerName,
          now,
        ]
      );
      return { status: 201, body: { id } };
    }

    const noteMatch = pfad.match(/^\/notes\/([^/]+)$/);
    if (noteMatch) {
      const noteId = decodeURIComponent(noteMatch[1]);
      const noteRes = await ctx.db.query<{
        id: string;
        reel_id: string;
        team_id: string;
        visibility: string;
        author_uuid: string;
      }>(
        `SELECT id, reel_id, team_id, visibility, author_uuid
         FROM mod_video_notes WHERE id = $1 LIMIT 1`,
        [noteId]
      );
      if (noteRes.rows.length === 0) {
        return { status: 404, body: { fehler: 'Notiz nicht gefunden.' } };
      }
      const noteRow = noteRes.rows[0];
      const normVis = normalisiereSichtbarkeit(noteRow.visibility);
      if (normVis === 'PRIVATE') {
        if (noteRow.author_uuid !== ctx.user.uuid) {
          return { status: 403, body: { fehler: 'Private Notizen dürfen nur vom Autor bearbeitet werden.' } };
        }
      } else {
        const zugriff = await loeseReelZugriffFuerTeamAuf(ctx, noteRow.reel_id);
        const darfGeteilt =
          zugriff
            ? hatVideoRecht(zugriff.effectivePermissions, 'video:annotate_shared')
            : istStaffOderAdmin;
        if (!darfGeteilt && noteRow.author_uuid !== ctx.user.uuid) {
          return { status: 403, body: { fehler: 'Keine Berechtigung zum Bearbeiten dieser Notiz.' } };
        }
      }

      if (method === 'PATCH') {
        const body = (req.body ?? {}) as Partial<CoachNotiz>;
        const now = new Date().toISOString();
        await ctx.db.query(
          `UPDATE mod_video_notes
           SET text = COALESCE($1, text),
               status = COALESCE($2, status),
               visibility = COALESCE($3, visibility),
               color = COALESCE($4, color),
               corner_position = COALESCE($5, corner_position),
               updated_at = $6
           WHERE id = $7`,
          [
            body.text ?? null,
            body.status ?? null,
            body.visibility ? normalisiereSichtbarkeit(body.visibility) : null,
            body.color ?? null,
            body.cornerPosition ?? null,
            now,
            noteId,
          ]
        );
        return { status: 200, body: { ok: true } };
      }
      if (method === 'DELETE') {
        await ctx.db.query(`DELETE FROM mod_video_notes WHERE id = $1`, [noteId]);
        return { status: 200, body: { ok: true } };
      }
    }

    // --- 9. Smart Playlists ---
    if (method === 'GET' && pfad === '/playlists') {
      const season = typeof req.query.season === 'string' ? req.query.season : 'ALL';
      const res = await ctx.db.query<{
        id: string;
        team_id: string;
        name: string;
        description: string;
        season: string;
        match_mode: 'ALL' | 'ANY';
        rules_json: unknown;
        play_ids_json: unknown;
        created_by: string;
        created_at: string;
        updated_at: string;
      }>(
        `SELECT * FROM mod_video_playlists
         WHERE team_id = $1 AND ($2 = 'ALL' OR season = $2)
         ORDER BY updated_at DESC`,
        [teamId, season]
      );
      const playlists: SmartPlaylist[] = res.rows.map((r) => ({
        id: r.id,
        teamId: r.team_id,
        name: r.name,
        description: r.description,
        season: r.season,
        matchMode: r.match_mode,
        rules: parseJson(r.rules_json, []),
        playIds: parseJson(r.play_ids_json, []),
        createdBy: r.created_by,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      }));
      return { status: 200, body: { playlists } };
    }

    if (method === 'POST' && pfad === '/playlists') {
      if (!istStaffOderAdmin) {
        return { status: 403, body: { fehler: 'Nur Staff oder Admins dürfen Playlists speichern.' } };
      }
      const body = (req.body ?? {}) as Partial<SmartPlaylist>;
      const name = (body.name ?? '').trim();
      if (!name) return { status: 400, body: { fehler: 'Name der Playlist erforderlich.' } };
      const saisonDaten = await ladeOderErstelleSaisons(ctx.db, teamId, clubId);
      const id = `pl-${crypto.randomUUID()}`;
      const now = new Date().toISOString();
      await ctx.db.query(
        `INSERT INTO mod_video_playlists (
           id, team_id, name, description, season, match_mode, rules_json, play_ids_json, created_by, created_at, updated_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9, $10, $10)`,
        [
          id,
          teamId,
          name,
          body.description ?? '',
          body.season ?? saisonDaten.activeSeason,
          body.matchMode === 'ANY' ? 'ANY' : 'ALL',
          JSON.stringify(body.rules ?? []),
          JSON.stringify(body.playIds ?? []),
          ctx.user.uuid,
          now,
        ]
      );
      return { status: 201, body: { id } };
    }

    const playlistMatch = pfad.match(/^\/playlists\/([^/]+)$/);
    if (playlistMatch && method === 'DELETE') {
      if (!istStaffOderAdmin) {
        return { status: 403, body: { fehler: 'Nur Staff oder Admins dürfen Playlists löschen.' } };
      }
      await ctx.db.query(`DELETE FROM mod_video_playlists WHERE id = $1 AND team_id = $2`, [
        decodeURIComponent(playlistMatch[1]),
        teamId,
      ]);
      return { status: 200, body: { ok: true } };
    }

    // --- 10. Einzel-Team-Sharing (abwärtskompatibel + accessMode) & Öffentliche Share-Links ---
    const shareTeamMatch = pfad.match(/^\/reels\/([^/]+)\/share-team$/);
    if (method === 'POST' && shareTeamMatch) {
      if (!istStaffOderAdmin && !istClubAdmin) {
        return { status: 403, body: { fehler: 'Nur Staff oder Admins dürfen Reels teilen.' } };
      }
      const reelId = decodeURIComponent(shareTeamMatch[1]);
      const body = (req.body ?? {}) as {
        targetTeamId?: string;
        accessMode?: Exclude<ReelAccessMode, 'OWNER'>;
        allowedFields?: string[];
        season?: string;
      };
      const targetTeamId = (body.targetTeamId ?? '').trim();
      if (!targetTeamId) {
        return { status: 400, body: { fehler: 'Ziel-Team (targetTeamId) erforderlich.' } };
      }
      const sourceAcc = await ctx.db.query<{
        season: string;
        title: string;
        category: VideoKategorie;
        event_date: string;
      }>(
        `SELECT season, title, category, event_date FROM mod_video_team_reel_access
         WHERE reel_id = $1 AND team_id = $2 LIMIT 1`,
        [reelId, teamId]
      );
      if (sourceAcc.rows.length === 0) {
        return { status: 404, body: { fehler: 'Quell-Reel nicht gefunden.' } };
      }
      const src = sourceAcc.rows[0];
      const accessMode: Exclude<ReelAccessMode, 'OWNER'> =
        body.accessMode === 'OWN_BREAKDOWN' ? 'OWN_BREAKDOWN' : 'READ_ONLY';
      const accessId = `acc-${crypto.randomUUID()}`;
      const now = new Date().toISOString();

      await ctx.db.query(
        `INSERT INTO mod_video_team_reel_access (
           id, team_id, club_id, reel_id, season, title, category, event_date, visibility,
           access_mode, shared_from_team_id, shared_from_team_name, allowed_fields_json,
           created_by, created_at, updated_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'ALL_MEMBERS', $9, $10, $11, $12::jsonb, $13, $14, $14)`,
        [
          accessId,
          targetTeamId,
          clubId,
          reelId,
          body.season ?? src.season,
          src.title,
          src.category,
          src.event_date,
          accessMode,
          teamId,
          ctx.space?.name ?? scopeDisplayName,
          body.allowedFields ? JSON.stringify(body.allowedFields) : null,
          ctx.user.uuid,
          now,
        ]
      );

      if (accessMode === 'OWN_BREAKDOWN') {
        await klonePlaysZeroCopyFuerTeam(
          ctx.db,
          reelId,
          teamId,
          targetTeamId,
          body.allowedFields ?? null,
          now
        );
      }

      await ctx.db.query(
        `UPDATE mod_video_media_reels
         SET ref_count = ref_count + 1,
             share_scope = CASE WHEN share_scope = 'CLUB_WIDE' THEN 'CLUB_WIDE' ELSE 'SELECTED_TEAMS' END
         WHERE id = $1`,
        [reelId]
      );
      return { status: 201, body: { accessId } };
    }

    const shareLinksMatch = pfad.match(/^\/reels\/([^/]+)\/share-links$/);
    if (shareLinksMatch) {
      if (!istStaffOderAdmin) {
        return { status: 403, body: { fehler: 'Nur Staff oder Admins dürfen öffentliche Share-Links verwalten.' } };
      }
      const reelId = decodeURIComponent(shareLinksMatch[1]);
      if (method === 'GET') {
        const res = await ctx.db.query<{
          id: string;
          reel_id: string;
          label: string;
          allowed_fields_json: unknown;
          include_metadata: boolean;
          expires_at: string;
          revoked_at: string | null;
          created_at: string;
        }>(
          `SELECT id, reel_id, label, allowed_fields_json, include_metadata, expires_at, revoked_at, created_at
           FROM mod_video_share_links
           WHERE team_id = $1 AND reel_id = $2
           ORDER BY created_at DESC`,
          [teamId, reelId]
        );
        return {
          status: 200,
          body: {
            links: res.rows.map((r) => ({
              id: r.id,
              reelId: r.reel_id,
              label: r.label,
              allowedFields: parseJson<string[]>(r.allowed_fields_json, []),
              includeMetadata: r.include_metadata !== false,
              expiresAt: r.expires_at,
              revokedAt: r.revoked_at,
              createdAt: r.created_at,
            })),
          },
        };
      }
      if (method === 'POST') {
        const accRes = await ctx.db.query<{ id: string }>(
          `SELECT id FROM mod_video_team_reel_access WHERE reel_id = $1 AND team_id = $2 LIMIT 1`,
          [reelId, teamId]
        );
        if (accRes.rows.length === 0) {
          return { status: 404, body: { fehler: 'Reel nicht gefunden.' } };
        }
        const body = (req.body ?? {}) as {
          label?: string;
          allowedFields?: string[];
          includeMetadata?: boolean;
          expiresInDays?: number;
        };
        const includeMetadata = body.includeMetadata !== false;
        const allowedFields = includeMetadata ? (body.allowedFields ?? []) : [];
        const tage = Math.max(1, Math.min(90, Math.round(Number(body.expiresInDays ?? 7))));
        const token = crypto.randomBytes(24).toString('base64url');
        const tokenHash = hashToken(token);
        const expiresAt = new Date(Date.now() + tage * 86_400_000).toISOString();
        const id = `shl-${crypto.randomUUID()}`;
        const now = new Date().toISOString();

        await ctx.db.query(
          `INSERT INTO mod_video_share_links (
             id, team_id, access_id, reel_id, token_hash, label, allowed_fields_json, include_metadata, expires_at, created_by, created_at
           ) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, $10, $11)`,
          [
            id,
            teamId,
            accRes.rows[0].id,
            reelId,
            tokenHash,
            (body.label ?? 'Öffentlicher Scouting-Link').trim(),
            JSON.stringify(allowedFields),
            includeMetadata,
            expiresAt,
            ctx.user.uuid,
            now,
          ]
        );
        return {
          status: 201,
          body: {
            link: {
              id,
              reelId,
              label: (body.label ?? 'Öffentlicher Scouting-Link').trim(),
              token,
              allowedFields,
              includeMetadata,
              expiresAt,
              createdAt: now,
            },
          },
        };
      }
    }

    const shareRevokeMatch = pfad.match(/^\/share-links\/([^/]+)$/);
    if (method === 'DELETE' && shareRevokeMatch) {
      if (!istStaffOderAdmin) {
        return { status: 403, body: { fehler: 'Nur Staff oder Admins dürfen Share-Links widerrufen.' } };
      }
      const id = decodeURIComponent(shareRevokeMatch[1]);
      await ctx.db.query(
        `UPDATE mod_video_share_links SET revoked_at = $1 WHERE id = $2 AND team_id = $3`,
        [new Date().toISOString(), id, teamId]
      );
      return { status: 200, body: { ok: true } };
    }

    return { status: 404, body: { fehler: `Unbekannte Video-Route: ${method} ${pfad}` } };
  },

  async handlePublicRequest(req, db, publicCtx): Promise<RouteAntwort> {
    const pfad = normalisierePfad(req.path);
    const match = pfad.match(/^\/share\/([^/]+)$/);
    if (req.method.toUpperCase() !== 'GET' || !match) {
      return { status: 404, body: { fehler: 'Öffentlicher Endpunkt nicht gefunden.' } };
    }

    const token = decodeURIComponent(match[1]);
    const tokenHash = hashToken(token);
    const linkRes = await db.query<{
      id: string;
      team_id: string;
      access_id: string;
      reel_id: string;
      allowed_fields_json: unknown;
      include_metadata: boolean;
      expires_at: string;
      revoked_at: string | null;
    }>(
      `SELECT id, team_id, access_id, reel_id, allowed_fields_json, include_metadata, expires_at, revoked_at
       FROM mod_video_share_links
       WHERE token_hash = $1 LIMIT 1`,
      [tokenHash]
    );

    if (linkRes.rows.length === 0) {
      return { status: 404, body: { fehler: 'Freigabe-Link nicht gefunden.' } };
    }
    const link = linkRes.rows[0];
    if (link.revoked_at || new Date(link.expires_at).getTime() <= Date.now()) {
      return {
        status: 410,
        body: { fehler: 'Dieser Freigabe-Link ist abgelaufen oder widerrufen.' },
      };
    }

    const accRes = await db.query<{
      reel_id: string;
      title: string;
      category: VideoKategorie;
      event_date: string;
      season: string;
    }>(
      `SELECT reel_id, title, category, event_date, season
       FROM mod_video_team_reel_access
       WHERE id = $1 LIMIT 1`,
      [link.access_id]
    );
    if (accRes.rows.length === 0) {
      return { status: 404, body: { fehler: 'Zugehöriges Reel existiert nicht mehr.' } };
    }
    const acc = accRes.rows[0];
    const includeMetadata = link.include_metadata !== false;
    const allowedFields = includeMetadata ? parseJson<string[]>(link.allowed_fields_json, []) : [];

    // Offizielle SDK v3.0 Signierung für Public-Share-Downloads (Space & User-Scope)
    let publicStorage: Pick<PluginStorageScope, 'prefix' | 'getSignedDownloadUrl'> | undefined;
    if (link.team_id.startsWith('user:') && publicCtx?.getSignedDownloadUrlForUser) {
      const userUuid = link.team_id.slice('user:'.length);
      const signer = publicCtx.getSignedDownloadUrlForUser;
      publicStorage = {
        prefix: '',
        getSignedDownloadUrl: ({ objectPath, expiresInSeconds }) =>
          signer({ userUuid, objectPath, expiresInSeconds }),
      };
    } else if (publicCtx?.getSignedDownloadUrlForSpace) {
      const signer = publicCtx.getSignedDownloadUrlForSpace;
      publicStorage = {
        prefix: '',
        getSignedDownloadUrl: ({ objectPath, expiresInSeconds }) =>
          signer({ spaceId: link.team_id, objectPath, expiresInSeconds }),
      };
    }

    // Strikt ohne Coach-Notizen oder Telestrationen ausliefern
    const plays = await ladePlaysFuerReel(
      db,
      link.reel_id,
      link.team_id,
      allowedFields,
      publicStorage
    );
    const hatStreamUrls = plays.some((p) => Object.values(p.sources).some((s) => Boolean(s.streamUrl)));

    const anglesSet = new Set<string>();
    plays.forEach((p) => Object.keys(p.sources).forEach((a) => anglesSet.add(a)));

    return {
      status: 200,
      body: {
        reel: {
          id: acc.reel_id,
          title: acc.title,
          category: acc.category,
          eventDate: acc.event_date,
          season: acc.season,
          angles: anglesSet.size > 0 ? Array.from(anglesSet) : ['SIDELINE'],
        },
        allowedFields,
        includeMetadata,
        s3DownloadVerfuegbar: hatStreamUrls,
        plays,
        expiresAt: link.expires_at,
      } satisfies PublicShareAnsichtDaten,
    };
  },

  async searchEntities(query, ctx): Promise<PluginSearchResultItem[]> {
    const suchbegriff = (query ?? '').trim();
    if (!suchbegriff) return [];

    const scopeIds = new Set<string>([`user:${ctx.user.uuid}`]);
    if (ctx.space?.id) scopeIds.add(ctx.space.id);
    for (const ms of ctx.memberSpaces ?? []) {
      scopeIds.add(ms.spaceId);
    }

    const pattern = `%${suchbegriff}%`;
    const ergebnisse: PluginSearchResultItem[] = [];
    const gesehen = new Set<string>();

    try {
      const res = await ctx.db.query<{
        reel_id: string;
        team_id: string;
        title: string;
        category: VideoKategorie;
        event_date: string;
        season: string;
        updated_at: string;
      }>(
        `SELECT DISTINCT ON (a.reel_id)
                a.reel_id, a.team_id, a.title, a.category, a.event_date, a.season, a.updated_at
         FROM mod_video_team_reel_access a
         WHERE a.team_id = ANY($1::text[])
           AND (a.title ILIKE $2 OR a.category ILIKE $2 OR a.season ILIKE $2)
         ORDER BY a.reel_id, a.updated_at DESC
         LIMIT 20`,
        [Array.from(scopeIds), pattern]
      );

      for (const row of res.rows) {
        if (ergebnisse.length >= 10 || gesehen.has(row.reel_id)) continue;
        gesehen.add(row.reel_id);
        ergebnisse.push({
          id: row.reel_id,
          entityType: 'reel',
          uri: `sideline://video/reel/${row.reel_id}`,
          title: row.title,
          subtitle: `${row.category} · ${row.event_date} · Saison ${row.season}`,
          spaceId: row.team_id?.startsWith('user:') ? null : row.team_id || null,
          badge: row.category,
        });
      }
    } catch {
      // Ignorieren bei minimalen DB-Mocks
    }

    if (ergebnisse.length < 10 && ctx.grants) {
      try {
        const grants = await ctx.grants.listAccessibleForCurrentUser('reel');
        const lower = suchbegriff.toLowerCase();
        for (const g of grants) {
          if (ergebnisse.length >= 10 || gesehen.has(g.resourceId)) continue;
          const accRes = await ctx.db.query<{
            team_id: string;
            title: string;
            category: VideoKategorie;
            event_date: string;
            season: string;
          }>(
            `SELECT team_id, title, category, event_date, season
             FROM mod_video_team_reel_access
             WHERE reel_id = $1
             ORDER BY updated_at DESC LIMIT 1`,
            [g.resourceId]
          );
          const row = accRes.rows[0];
          if (!row) continue;
          if (
            !row.title.toLowerCase().includes(lower) &&
            !row.category.toLowerCase().includes(lower) &&
            !row.season.toLowerCase().includes(lower)
          ) {
            continue;
          }
          gesehen.add(g.resourceId);
          ergebnisse.push({
            id: g.resourceId,
            entityType: 'reel',
            uri: `sideline://video/reel/${g.resourceId}`,
            title: row.title,
            subtitle: `${row.category} · ${row.event_date} · Geteilt`,
            spaceId: row.team_id?.startsWith('user:') ? null : row.team_id || null,
            badge: 'Geteilt',
          });
        }
      } catch {
        // Optionaler Grant-Such-Fallback
      }
    }

    return ergebnisse.slice(0, 10);
  },

  async listPickableEntities(params, ctx): Promise<readonly PickableEntityItem[]> {
    const suchbegriff = (params.query ?? '').trim();
    const entityTypeFilter = params.entityType?.trim() || undefined;
    const limit = Math.max(1, Math.min(50, Number(params.limit) || 20));
    const scopeIds = ermittleEntitySuchScopeIds(ctx);
    const pattern = suchbegriff ? `%${suchbegriff}%` : null;

    const ergebnisse: PickableEntityItem[] = [];
    const gesehenUris = new Set<string>();

    // 1. Reels (kind: 'item', type: 'reel')
    if (!entityTypeFilter || entityTypeFilter === 'reel') {
      try {
        const res = await ctx.db.query<{
          reel_id: string;
          team_id: string;
          title: string;
          category: VideoKategorie;
          event_date: string;
          season: string;
          updated_at: string;
        }>(
          pattern
            ? `SELECT DISTINCT ON (a.reel_id)
                      a.reel_id, a.team_id, a.title, a.category, a.event_date, a.season, a.updated_at
               FROM mod_video_team_reel_access a
               WHERE a.team_id = ANY($1::text[])
                 AND (a.title ILIKE $2 OR a.category ILIKE $2 OR a.season ILIKE $2)
               ORDER BY a.reel_id, a.updated_at DESC
               LIMIT $3`
            : `SELECT DISTINCT ON (a.reel_id)
                      a.reel_id, a.team_id, a.title, a.category, a.event_date, a.season, a.updated_at
               FROM mod_video_team_reel_access a
               WHERE a.team_id = ANY($1::text[])
               ORDER BY a.reel_id, a.updated_at DESC
               LIMIT $2`,
          pattern ? [scopeIds, pattern, limit * 2] : [scopeIds, limit * 2]
        );

        const sortiert = [...res.rows].sort((a, b) =>
          String(b.updated_at ?? '').localeCompare(String(a.updated_at ?? ''))
        );

        for (const row of sortiert) {
          if (ergebnisse.length >= limit) break;
          const uri = `sideline://video/reel/${row.reel_id}`;
          if (gesehenUris.has(uri)) continue;
          const check = await loeseReelZugriffFuerEntityHook(ctx, row.reel_id);
          if (check.status !== 'OK') continue;
          gesehenUris.add(uri);
          ergebnisse.push({
            uri,
            pluginId: ctx.pluginId || 'video',
            entityType: 'reel',
            id: row.reel_id,
            kind: 'item',
            title: check.zugriff.title,
            subtitle: `${kategorieAnzeigeName(check.zugriff.category)} · ${check.zugriff.eventDate} · Saison ${check.zugriff.season}`,
            badge: kategorieAnzeigeName(check.zugriff.category),
            icon: 'film',
            updatedAt: check.zugriff.updatedAt,
            spaceId: row.team_id?.startsWith('user:') ? null : row.team_id || null,
          });
        }
      } catch {
        // Ignorieren bei minimalen DB-Mocks
      }

      if (ergebnisse.length < limit && ctx.grants) {
        try {
          const grants = await ctx.grants.listAccessibleForCurrentUser('reel');
          const lower = suchbegriff.toLowerCase();
          for (const g of grants) {
            if (ergebnisse.length >= limit) break;
            const uri = `sideline://video/reel/${g.resourceId}`;
            if (gesehenUris.has(uri)) continue;
            const check = await loeseReelZugriffFuerEntityHook(ctx, g.resourceId);
            if (check.status !== 'OK') continue;
            if (
              lower &&
              !check.zugriff.title.toLowerCase().includes(lower) &&
              !check.zugriff.category.toLowerCase().includes(lower) &&
              !check.zugriff.season.toLowerCase().includes(lower)
            ) {
              continue;
            }
            gesehenUris.add(uri);
            ergebnisse.push({
              uri,
              pluginId: ctx.pluginId || 'video',
              entityType: 'reel',
              id: g.resourceId,
              kind: 'item',
              title: check.zugriff.title,
              subtitle: `${kategorieAnzeigeName(check.zugriff.category)} · ${check.zugriff.eventDate} · Geteilt`,
              badge: 'Geteilt',
              icon: 'film',
              updatedAt: check.zugriff.updatedAt,
              spaceId:
                check.zugriff.ownerTeamId && !check.zugriff.ownerTeamId.startsWith('user:')
                  ? check.zugriff.ownerTeamId
                  : null,
            });
          }
        } catch {
          // Optionaler Grant-Fallback
        }
      }
    }

    // 2. Clips / einzelne Spielzüge (kind: 'item', type: 'clip')
    if (ergebnisse.length < limit && (!entityTypeFilter || entityTypeFilter === 'clip')) {
      const restLimit = limit - ergebnisse.length;
      try {
        const clipRes = await ctx.db.query<{
          play_id: string;
          reel_id: string;
          team_id: string;
          play_number: number;
          breakdown_json: unknown;
          updated_at: string;
          reel_title: string;
          event_date: string;
        }>(
          pattern
            ? `SELECT p.id AS play_id, p.reel_id, p.team_id, p.play_number, p.breakdown_json,
                      p.updated_at, a.title AS reel_title, a.event_date
               FROM mod_video_plays p
               JOIN mod_video_team_reel_access a
                 ON a.reel_id = p.reel_id AND a.team_id = p.team_id
               WHERE p.team_id = ANY($1::text[])
                 AND (
                   a.title ILIKE $2
                   OR CAST(p.play_number AS text) ILIKE $2
                   OR COALESCE(p.breakdown_json::text, '') ILIKE $2
                 )
               ORDER BY p.updated_at DESC, p.play_number ASC
               LIMIT $3`
            : `SELECT p.id AS play_id, p.reel_id, p.team_id, p.play_number, p.breakdown_json,
                      p.updated_at, a.title AS reel_title, a.event_date
               FROM mod_video_plays p
               JOIN mod_video_team_reel_access a
                 ON a.reel_id = p.reel_id AND a.team_id = p.team_id
               WHERE p.team_id = ANY($1::text[])
               ORDER BY p.updated_at DESC, p.play_number ASC
               LIMIT $2`,
          pattern ? [scopeIds, pattern, restLimit * 2] : [scopeIds, restLimit * 2]
        );

        const reelCheckCache = new Map<string, Awaited<ReturnType<typeof loeseReelZugriffFuerEntityHook>>>();
        for (const row of clipRes.rows) {
          if (ergebnisse.length >= limit) break;
          const uri = `sideline://video/clip/${row.play_id}`;
          if (gesehenUris.has(uri)) continue;

          let check = reelCheckCache.get(row.reel_id);
          if (!check) {
            check = await loeseReelZugriffFuerEntityHook(ctx, row.reel_id);
            reelCheckCache.set(row.reel_id, check);
          }
          if (check.status !== 'OK') continue;

          const rawBreakdown = parseJson<PlayBreakdownDaten>(row.breakdown_json, {});
          const breakdown = check.zugriff.allowedFields
            ? filtereBreakdownAufFelder(rawBreakdown, check.zugriff.allowedFields)
            : rawBreakdown;
          const kurzInfo = formatiereClipBreakdownKurz(breakdown);

          gesehenUris.add(uri);
          ergebnisse.push({
            uri,
            pluginId: ctx.pluginId || 'video',
            entityType: 'clip',
            id: row.play_id,
            kind: 'item',
            title: `Play #${row.play_number} · ${check.zugriff.title}`,
            subtitle: kurzInfo ? `${kurzInfo} · ${row.event_date}` : `${row.event_date} · Spielzug #${row.play_number}`,
            badge: 'Clip',
            icon: 'film',
            updatedAt: row.updated_at,
            spaceId: row.team_id?.startsWith('user:') ? null : row.team_id || null,
          });
        }
      } catch {
        // Ignorieren bei minimalen DB-Mocks
      }
    }

    return ergebnisse.slice(0, limit);
  },

  async resolveEntities(params, ctx): Promise<readonly ResolvedEntitySummary[]> {
    const anfragen = (params.requests ?? []).slice(0, 50);
    const pluginId = ctx.pluginId || 'video';
    const ergebnisse: ResolvedEntitySummary[] = [];

    for (const req of anfragen) {
      // A) Dynamisches Preset: latest-edited-video (abwärtskompatibel auch last-edited-video)
      if (
        req.entityType === 'preset' &&
        (req.id === 'latest-edited-video' || req.id === 'last-edited-video')
      ) {
        const subjectMode =
          req.subjectMode ?? req.config?.subjectMode ?? (ctx.space ? 'space' : 'viewer');
        const subjectUserUuid =
          subjectMode === 'viewer'
            ? ctx.user.uuid
            : (req.subjectUserUuid ?? req.config?.subjectUserUuid ?? null);

        const kandidat = await findeNeuestesBearbeitetesReelFuerPreset(
          ctx,
          subjectMode,
          subjectUserUuid
        );

        if (!kandidat) {
          ergebnisse.push({
            uri: req.uri,
            pluginId,
            entityType: 'preset',
            id: req.id,
            kind: 'preset',
            accessible: true,
            title: 'Noch kein Video vorhanden',
            subtitle: 'Lade ein Video hoch, damit es hier direkt angezeigt wird.',
            badge: 'Video',
            icon: 'film',
            routeSegment: 'upload',
            supportedModes: ['card', 'embed'],
            summaryFields: [],
          });
          continue;
        }

        const stats = await ladeReelKompaktStatistik(ctx.db, kandidat.zugriff.reelId, kandidat.zugriff.ownerTeamId);
        ergebnisse.push({
          uri: req.uri,
          pluginId,
          entityType: 'preset',
          id: req.id,
          kind: 'preset',
          accessible: true,
          title: kandidat.zugriff.title,
          subtitle: `${kategorieAnzeigeName(kandidat.zugriff.category)} · ${kandidat.zugriff.eventDate} · ${stats.playCount} Spielzüge`,
          badge: kategorieAnzeigeName(kandidat.zugriff.category),
          icon: 'film',
          routeSegment: `film-room?reelId=${encodeURIComponent(kandidat.zugriff.reelId)}`,
          supportedModes: ['card', 'embed'],
          updatedAt: kandidat.zugriff.updatedAt,
          summaryFields: [
            { label: 'Datum', value: kandidat.zugriff.eventDate },
            { label: 'Kategorie', value: kategorieAnzeigeName(kandidat.zugriff.category) },
            { label: 'Spielzüge', value: String(stats.playCount) },
            { label: 'Saison', value: kandidat.zugriff.season || '—' },
          ],
        });
        continue;
      }

      // B) Konkretes Video-Reel
      if (req.entityType === 'reel') {
        const check = await loeseReelZugriffFuerEntityHook(ctx, req.id);
        if (check.status !== 'OK') {
          const istNichtGefunden = check.status === 'NOT_FOUND';
          ergebnisse.push({
            uri: req.uri,
            pluginId,
            entityType: 'reel',
            id: req.id,
            kind: 'item',
            accessible: false,
            title: istNichtGefunden ? 'Video nicht gefunden' : 'Geschützter Inhalt',
            icon: 'film',
            unavailableReason: istNichtGefunden ? 'NOT_FOUND' : 'FORBIDDEN',
          });
          continue;
        }

        const stats = await ladeReelKompaktStatistik(ctx.db, check.zugriff.reelId, check.zugriff.ownerTeamId);
        ergebnisse.push({
          uri: req.uri,
          pluginId,
          entityType: 'reel',
          id: req.id,
          kind: 'item',
          accessible: true,
          title: check.zugriff.title,
          subtitle: `${kategorieAnzeigeName(check.zugriff.category)} · ${check.zugriff.eventDate} · ${stats.playCount} Spielzüge`,
          badge: kategorieAnzeigeName(check.zugriff.category),
          icon: 'film',
          routeSegment: `film-room?reelId=${encodeURIComponent(check.zugriff.reelId)}`,
          supportedModes: ['chip', 'card', 'embed', 'stage'],
          updatedAt: check.zugriff.updatedAt,
          summaryFields: [
            { label: 'Datum', value: check.zugriff.eventDate },
            { label: 'Kategorie', value: kategorieAnzeigeName(check.zugriff.category) },
            { label: 'Spielzüge', value: String(stats.playCount) },
            { label: 'Winkel', value: stats.angles.join(' / ') || 'SIDELINE' },
          ],
        });
        continue;
      }

      // C) Einzelner Video-Clip (mod_video_plays)
      if (req.entityType === 'clip') {
        const playRes = await ctx.db.query<{
          id: string;
          reel_id: string;
          play_number: number;
          breakdown_json: unknown;
          updated_at: string;
        }>(
          `SELECT id, reel_id, play_number, breakdown_json, updated_at
           FROM mod_video_plays
           WHERE id = $1
           LIMIT 1`,
          [req.id]
        );
        const playRow = playRes.rows[0];
        if (!playRow) {
          ergebnisse.push({
            uri: req.uri,
            pluginId,
            entityType: 'clip',
            id: req.id,
            kind: 'item',
            accessible: false,
            title: 'Clip nicht gefunden',
            icon: 'film',
            unavailableReason: 'NOT_FOUND',
          });
          continue;
        }

        const check = await loeseReelZugriffFuerEntityHook(ctx, playRow.reel_id);
        if (check.status !== 'OK') {
          ergebnisse.push({
            uri: req.uri,
            pluginId,
            entityType: 'clip',
            id: req.id,
            kind: 'item',
            accessible: false,
            title: 'Geschützter Inhalt',
            icon: 'film',
            unavailableReason: check.status === 'NOT_FOUND' ? 'NOT_FOUND' : 'FORBIDDEN',
          });
          continue;
        }

        const rawBreakdown = parseJson<PlayBreakdownDaten>(playRow.breakdown_json, {});
        const breakdown = check.zugriff.allowedFields
          ? filtereBreakdownAufFelder(rawBreakdown, check.zugriff.allowedFields)
          : rawBreakdown;
        const kurzInfo = formatiereClipBreakdownKurz(breakdown);
        const summaryFields: Array<{ label: string; value: string }> = [
          { label: 'Video', value: check.zugriff.title },
          { label: 'Spielzug', value: `#${playRow.play_number}` },
        ];
        if (breakdown.odk) summaryFields.push({ label: 'ODK', value: String(breakdown.odk) });
        if (breakdown.off_form) summaryFields.push({ label: 'Formation', value: String(breakdown.off_form) });
        if (breakdown.off_play) summaryFields.push({ label: 'Play', value: String(breakdown.off_play) });

        ergebnisse.push({
          uri: req.uri,
          pluginId,
          entityType: 'clip',
          id: req.id,
          kind: 'item',
          accessible: true,
          title: `Play #${playRow.play_number} · ${check.zugriff.title}`,
          subtitle: kurzInfo || `${kategorieAnzeigeName(check.zugriff.category)} · ${check.zugriff.eventDate}`,
          badge: 'Clip',
          icon: 'film',
          routeSegment: `film-room?clipId=${encodeURIComponent(playRow.id)}`,
          supportedModes: ['chip', 'card', 'embed', 'stage'],
          updatedAt: playRow.updated_at,
          summaryFields: summaryFields.slice(0, 6),
        });
        continue;
      }

      ergebnisse.push({
        uri: req.uri,
        pluginId,
        entityType: req.entityType,
        id: req.id,
        kind: req.entityType === 'preset' ? 'preset' : 'item',
        accessible: false,
        title: 'Unbekannter Entitätstyp',
        icon: 'film',
        unavailableReason: 'NOT_FOUND',
      });
    }

    return ergebnisse;
  },

  async exportEntityData(params, ctx): Promise<unknown> {
    if (params.entityType !== 'reel') {
      const err = new Error(`Daten-Export für Entitätstyp "${params.entityType}" nicht unterstützt.`);
      (err as { status?: number }).status = 400;
      throw err;
    }
    if (params.schema !== 'sideline.play-dataset.v1') {
      const err = new Error(`Unbekanntes Daten-Schema "${params.schema}".`);
      (err as { status?: number }).status = 400;
      throw err;
    }

    const check = await loeseReelZugriffFuerEntityHook(ctx, params.id);
    if (check.status !== 'OK') {
      const istNichtGefunden = check.status === 'NOT_FOUND';
      const err = new Error(
        istNichtGefunden
          ? 'Video-Reel nicht gefunden.'
          : 'Keine Berechtigung zum Exportieren dieses Video-Reels.'
      );
      (err as { status?: number }).status = istNichtGefunden ? 404 : 403;
      throw err;
    }

    const quellTeam =
      check.zugriff.accessMode === 'READ_ONLY' ||
      check.zugriff.istVirtuellerClubZugriff ||
      !check.zugriff.isOwner
        ? check.zugriff.ownerTeamId || ermittleScopeWorkspaceId(check.evalCtx)
        : ermittleScopeWorkspaceId(check.evalCtx);

    const plays = await ladePlaysFuerReel(
      ctx.db,
      check.zugriff.reelId,
      quellTeam,
      check.zugriff.allowedFields
    );

    return {
      schema: 'sideline.play-dataset.v1',
      uri: params.uri,
      reelId: check.zugriff.reelId,
      title: check.zugriff.title,
      category: check.zugriff.category,
      eventDate: check.zugriff.eventDate,
      season: check.zugriff.season,
      playCount: plays.length,
      plays: plays.map((p) => ({
        playId: p.id,
        playNumber: p.playNumber,
        angles: Object.keys(p.sources),
        breakdown: p.breakdown,
      })),
    };
  },
};

function kategorieAnzeigeName(category: VideoKategorie): string {
  if (category === 'PRACTICE') return 'Training';
  if (category === 'SCOUTING') return 'Scouting';
  if (category === 'SELF_SCOUT') return 'Self-Scout';
  return 'Spiel';
}

function formatiereClipBreakdownKurz(breakdown: PlayBreakdownDaten): string {
  const teile: string[] = [];
  if (breakdown.odk) teile.push(String(breakdown.odk));
  if (breakdown.dn && breakdown.dist !== undefined) {
    teile.push(`${breakdown.dn}&${breakdown.dist}`);
  }
  if (breakdown.off_form) teile.push(String(breakdown.off_form));
  if (breakdown.off_play) teile.push(String(breakdown.off_play));
  return teile.slice(0, 3).join(' · ');
}

function ermittleEntitySuchScopeIds(ctx: EntityHookKontext): string[] {
  const ids: string[] = [];
  if (ctx.space?.id) ids.push(ctx.space.id);
  ids.push(`user:${ctx.user.uuid}`);
  for (const ms of ctx.memberSpaces ?? []) {
    if (!ids.includes(ms.spaceId)) ids.push(ms.spaceId);
  }
  return ids;
}

function erstelleEntityBackendKontext(
  ctx: EntityHookKontext,
  overrideScope?: { type: 'user' } | { type: 'space'; memberSpace: MemberSpaceSummary }
): PluginBackendKontext {
  if (overrideScope?.type === 'user') {
    return {
      pluginId: ctx.pluginId,
      manifest: ctx.manifest,
      db: ctx.db,
      grants: ctx.grants,
      user: ctx.user,
      locale: 'de',
      activeScope: { type: 'user', id: ctx.user.uuid },
      space: null,
      effectiveRole: 'SPACE_ADMIN',
      userTags: [],
      memberSpaces: ctx.memberSpaces ?? [],
      isReadOnly: false,
      hasPermission: () => true,
      hasApprovedCapability: () => false,
    };
  }

  if (overrideScope?.type === 'space') {
    const ms = overrideScope.memberSpace;
    return {
      pluginId: ctx.pluginId,
      manifest: ctx.manifest,
      db: ctx.db,
      grants: ctx.grants,
      user: ctx.user,
      locale: 'de',
      activeScope: { type: 'space', id: ms.spaceId, spaceId: ms.spaceId },
      space: {
        id: ms.spaceId,
        parentSpaceId: ms.parentSpaceId,
        rootSpaceId: ms.rootSpaceId,
        depth: ms.depth,
        slug: ms.slug,
        name: ms.name,
        kind: ms.kind,
        description: '',
        accentColor: ms.accentColor,
        visibility: 'org',
        joinPolicy: 'invite_only',
        memberListVisibility: 'members',
        status: ms.status,
        inheritParentAdmins: true,
        storageMode: 'own',
        speicher: {
          nodeId: 'default',
          quotaBytes: null,
          usedBytes: 0,
          softLimitPercent: 90,
          auslastungProzent: null,
          softLimitErreicht: false,
          hardLimitErreicht: false,
        },
        metadata: {},
        createdAt: '',
      },
      effectiveRole: ms.effectiveRole,
      userTags: ms.tags ?? [],
      memberSpaces: ctx.memberSpaces ?? [],
      isReadOnly: ms.status !== 'ACTIVE' || ms.effectiveRole === 'GUEST',
      hasPermission: () => true,
      hasApprovedCapability: () => false,
    };
  }

  return {
    pluginId: ctx.pluginId,
    manifest: ctx.manifest,
    db: ctx.db,
    grants: ctx.grants,
    user: ctx.user,
    locale: 'de',
    activeScope: ctx.activeScope,
    space: ctx.space,
    effectiveRole: ctx.effectiveRole,
    userTags: ctx.userTags ?? [],
    memberSpaces: ctx.memberSpaces ?? [],
    isReadOnly: ctx.space ? ctx.space.status !== 'ACTIVE' || ctx.effectiveRole === 'GUEST' : false,
    hasPermission: () => true,
    hasApprovedCapability: () => false,
  };
}

async function loeseReelZugriffFuerEntityHook(
  ctx: EntityHookKontext,
  reelId: string
): Promise<
  | { status: 'OK'; zugriff: GeloesterReelZugriff; evalCtx: PluginBackendKontext }
  | { status: 'FORBIDDEN' | 'NOT_FOUND' }
> {
  // 1. Primärer Scope (aktiver Kontext inkl. Shares & Core-Grants)
  const primaryCtx = erstelleEntityBackendKontext(ctx);
  const primaryZugriff = await loeseReelZugriffFuerTeamAuf(primaryCtx, reelId);
  if (primaryZugriff && darfBenutzerReelSehen(primaryCtx, primaryZugriff)) {
    return { status: 'OK', zugriff: primaryZugriff, evalCtx: primaryCtx };
  }

  // 2. Prüfen ob das Reel überhaupt existiert (und in welchem Scope)
  const accessRows = await ctx.db.query<{ team_id: string }>(
    `SELECT team_id FROM mod_video_team_reel_access WHERE reel_id = $1`,
    [reelId]
  );
  if (accessRows.rows.length === 0) {
    const mediaCheck = await ctx.db.query<{ id: string }>(
      `SELECT id FROM mod_video_media_reels WHERE id = $1 LIMIT 1`,
      [reelId]
    );
    if (mediaCheck.rows.length === 0) {
      return { status: 'NOT_FOUND' };
    }
  }

  // 3. Cross-Scope-Prüfung über User-Scope & alle memberSpaces des aktuellen Nutzers
  const teamIds = new Set(accessRows.rows.map((r) => r.team_id));
  const userScopeKey = `user:${ctx.user.uuid}`;
  if (ctx.space && teamIds.has(userScopeKey)) {
    const userCtx = erstelleEntityBackendKontext(ctx, { type: 'user' });
    const userZugriff = await loeseReelZugriffFuerTeamAuf(userCtx, reelId);
    if (userZugriff && darfBenutzerReelSehen(userCtx, userZugriff)) {
      return { status: 'OK', zugriff: userZugriff, evalCtx: userCtx };
    }
  }

  for (const ms of ctx.memberSpaces ?? []) {
    if (ms.spaceId === ctx.space?.id) continue;
    if (!teamIds.has(ms.spaceId)) continue;
    const msCtx = erstelleEntityBackendKontext(ctx, { type: 'space', memberSpace: ms });
    const msZugriff = await loeseReelZugriffFuerTeamAuf(msCtx, reelId);
    if (msZugriff && darfBenutzerReelSehen(msCtx, msZugriff)) {
      return { status: 'OK', zugriff: msZugriff, evalCtx: msCtx };
    }
  }

  return { status: 'FORBIDDEN' };
}

async function ladeReelKompaktStatistik(
  db: PluginDbScope,
  reelId: string,
  teamId: string
): Promise<{ playCount: number; angles: string[] }> {
  try {
    const [playRes, angleRes] = await Promise.all([
      db.query<{ cnt: number | string }>(
        `SELECT COUNT(*) AS cnt FROM mod_video_plays WHERE reel_id = $1 AND team_id = $2`,
        [reelId, teamId]
      ),
      db.query<{ angle_code: string }>(
        `SELECT DISTINCT angle_code FROM mod_video_play_angles WHERE reel_id = $1`,
        [reelId]
      ),
    ]);
    return {
      playCount: Number(playRes.rows[0]?.cnt ?? 0),
      angles: angleRes.rows.map((r) => r.angle_code).filter(Boolean),
    };
  } catch {
    return { playCount: 0, angles: [] };
  }
}

async function findeNeuestesBearbeitetesReelFuerPreset(
  ctx: EntityHookKontext,
  subjectMode: 'viewer' | 'space' | 'pin_creator' | 'member',
  subjectUserUuid: string | null
): Promise<{ zugriff: GeloesterReelZugriff; evalCtx: PluginBackendKontext } | null> {
  const scopeIds =
    subjectMode === 'space' && ctx.space?.id
      ? [ctx.space.id]
      : ermittleEntitySuchScopeIds(ctx);

  const filterUserId =
    subjectMode === 'viewer'
      ? ctx.user.uuid
      : subjectMode === 'pin_creator' || subjectMode === 'member'
        ? subjectUserUuid
        : null;

  try {
    const res = await ctx.db.query<{ reel_id: string; updated_at: string }>(
      filterUserId
        ? `SELECT a.reel_id, a.updated_at
           FROM mod_video_team_reel_access a
           WHERE a.team_id = ANY($1::text[])
             AND (a.created_by = $2 OR a.team_id = $3)
           ORDER BY a.updated_at DESC
           LIMIT 25`
        : `SELECT a.reel_id, a.updated_at
           FROM mod_video_team_reel_access a
           WHERE a.team_id = ANY($1::text[])
           ORDER BY a.updated_at DESC
           LIMIT 25`,
      filterUserId ? [scopeIds, filterUserId, `user:${filterUserId}`] : [scopeIds]
    );

    const gesehen = new Set<string>();
    for (const row of res.rows) {
      if (gesehen.has(row.reel_id)) continue;
      gesehen.add(row.reel_id);
      const check = await loeseReelZugriffFuerEntityHook(ctx, row.reel_id);
      if (check.status === 'OK') {
        return { zugriff: check.zugriff, evalCtx: check.evalCtx };
      }
    }
  } catch {
    // Fallback bei minimalen DB-Mocks
  }

  return null;
}

export default backendPlugin;
