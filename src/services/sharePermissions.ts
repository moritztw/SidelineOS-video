import type {
  ActiveScope,
  GrantPermission,
  MemberSpaceSummary,
  PluginStorageScope,
  PrincipalRef,
  SpaceKontext,
  SpaceRolle,
  SpeicherStatus,
} from '@sidelineos/plugin-sdk';
import { istStaffOderAdminRolle, normalisiereTagName } from './annotationVisibility';
import type {
  ReelAccessMode,
  ReelShareScope,
  ScopeSpeicherInfo,
  VideoOwnerScope,
  VideoShareEintrag,
  VideoSharePermission,
  VideoSharePresetId,
  VideoTargetScope,
} from '../types/video';

export const ALLE_SHARE_PERMISSIONS: readonly VideoSharePermission[] = [
  'video:view',
  'video:annotate_private',
  'video:annotate_shared',
  'video:manage',
  'video:share',
];

const SHARE_PERMISSION_SET = new Set<string>(ALLE_SHARE_PERMISSIONS);

export interface SharePresetDefinition {
  id: VideoSharePresetId;
  labelDe: string;
  labelEn: string;
  beschreibungDe: string;
  beschreibungEn: string;
  permissions: VideoSharePermission[];
  coreGrant: GrantPermission;
}

export const VIDEO_SHARE_PRESETS: readonly SharePresetDefinition[] = [
  {
    id: 'viewer',
    labelDe: 'Ansehen & eigene Notizen',
    labelEn: 'View & private notes',
    beschreibungDe: 'Video abspielen und streng private eigene Notizen/Zeichnungen anlegen.',
    beschreibungEn: 'Play footage and add strictly private notes or drawings.',
    permissions: ['video:view', 'video:annotate_private'],
    coreGrant: 'read',
  },
  {
    id: 'collaborator',
    labelDe: 'Mitkommentieren',
    labelEn: 'Collaborate',
    beschreibungDe: 'Zusätzlich geteilte Notizen und Zeichnungen für andere Berechtigte anlegen.',
    beschreibungEn: 'Also contribute shared notes and drawings for authorized viewers.',
    permissions: ['video:view', 'video:annotate_private', 'video:annotate_shared'],
    coreGrant: 'comment',
  },
  {
    id: 'manager',
    labelDe: 'Voll mitarbeiten',
    labelEn: 'Full edit access',
    beschreibungDe: 'Metadaten, Breakdown und Plays bearbeiten sowie optional weiterteilen.',
    beschreibungEn: 'Edit metadata, breakdown, and plays with full workspace control.',
    permissions: [
      'video:view',
      'video:annotate_private',
      'video:annotate_shared',
      'video:manage',
    ],
    coreGrant: 'write',
  },
];

export function normalisiereSharePermissions(raw: unknown): VideoSharePermission[] {
  const liste = Array.isArray(raw) ? raw : [];
  const bereinigt = new Set<VideoSharePermission>();
  for (const eintrag of liste) {
    if (typeof eintrag === 'string' && SHARE_PERMISSION_SET.has(eintrag)) {
      bereinigt.add(eintrag as VideoSharePermission);
    }
  }
  bereinigt.add('video:view');
  return ALLE_SHARE_PERMISSIONS.filter((p) => bereinigt.has(p));
}

/**
 * Bildet feingranulare Video-Rechte auf die Core-Grant-Stufe (`read` | `comment` | `write`) ab.
 */
export function videoPermissionsZuCoreGrant(
  permissions: readonly VideoSharePermission[]
): GrantPermission {
  if (permissions.includes('video:manage') || permissions.includes('video:share')) {
    return 'write';
  }
  if (permissions.includes('video:annotate_shared')) {
    return 'comment';
  }
  return 'read';
}

export function coreGrantZuVideoPermissions(permission: GrantPermission): VideoSharePermission[] {
  if (permission === 'write') {
    return ['video:view', 'video:annotate_private', 'video:annotate_shared', 'video:manage'];
  }
  if (permission === 'comment') {
    return ['video:view', 'video:annotate_private', 'video:annotate_shared'];
  }
  return ['video:view', 'video:annotate_private'];
}

export function erkenneSharePreset(
  permissions: readonly VideoSharePermission[]
): VideoSharePresetId | 'custom' {
  const norm = normalisiereSharePermissions(permissions).join(',');
  for (const preset of VIDEO_SHARE_PRESETS) {
    if (preset.permissions.join(',') === norm) {
      return preset.id;
    }
  }
  return 'custom';
}

/**
 * Validiert und normalisiert ein Ziel-Principal nach SDK v3.0:
 * - `user:<uuid>`
 * - `space:<spaceId>` (Legacy `team:<id>` und `club:<id>` werden nahtlos auf `space:<id>` normiert)
 * - `space-role:<spaceId>:<SPACE_ADMIN|STAFF|MEMBER|GUEST>`
 */
export function validiereTargetScope(
  raw: string
):
  | {
      ok: true;
      scope: VideoTargetScope;
      type: 'user' | 'space' | 'space-role';
      id: string;
      role?: SpaceRolle;
    }
  | { ok: false; fehler: string } {
  const bereinigt = raw.trim();

  const roleMatch = bereinigt.match(
    /^space-role:([a-zA-Z0-9._-]{2,120}):(SPACE_ADMIN|STAFF|MEMBER|GUEST)$/
  );
  if (roleMatch) {
    return {
      ok: true,
      scope: `space-role:${roleMatch[1]}:${roleMatch[2]}` as PrincipalRef,
      type: 'space-role',
      id: roleMatch[1],
      role: roleMatch[2] as SpaceRolle,
    };
  }

  const scopeMatch = bereinigt.match(/^(user|space|team|club):([a-zA-Z0-9._-]{2,120})$/);
  if (!scopeMatch) {
    return {
      ok: false,
      fehler:
        'Ungültiges Ziel-Format. Erwartet wird user:<id>, space:<id> oder space-role:<id>:<ROLLE>.',
    };
  }

  const typ = scopeMatch[1] === 'user' ? 'user' : 'space';
  return {
    ok: true,
    scope: `${typ}:${scopeMatch[2]}` as PrincipalRef,
    type: typ,
    id: scopeMatch[2],
  };
}

export function normalisiereOwnerScope(raw?: string | null): VideoOwnerScope {
  const bereinigt = (raw ?? '').trim();
  if (bereinigt.startsWith('user:') && bereinigt.length > 5) {
    return bereinigt as VideoOwnerScope;
  }
  if (bereinigt.startsWith('space:') && bereinigt.length > 6) {
    return bereinigt as VideoOwnerScope;
  }
  if (bereinigt.startsWith('club:') && bereinigt.length > 5) {
    return `space:${bereinigt.slice(5)}`;
  }
  if (bereinigt.startsWith('team:') && bereinigt.length > 5) {
    return `space:${bereinigt.slice(5)}`;
  }
  return 'space:unknown';
}

export function ermittleAktivenScope(ctx: {
  activeScope?: ActiveScope;
  user: { uuid: string };
  space?: SpaceKontext | null;
}): { type: 'user' | 'space'; spaceId?: string; id: string } {
  if (ctx.activeScope?.type === 'space') {
    const spaceId = ctx.activeScope.spaceId ?? ctx.activeScope.id ?? ctx.space?.id;
    if (spaceId) {
      return { type: 'space', spaceId, id: spaceId };
    }
  }
  if (ctx.activeScope?.type === 'user') {
    return { type: 'user', id: ctx.user.uuid };
  }
  if (ctx.space?.id) {
    return { type: 'space', spaceId: ctx.space.id, id: ctx.space.id };
  }
  return { type: 'user', id: ctx.user.uuid };
}

export function ermittleOwnerScope(ctx: {
  activeScope?: ActiveScope;
  user: { uuid: string };
  space?: SpaceKontext | null;
}): VideoOwnerScope {
  const aktiv = ermittleAktivenScope(ctx);
  if (aktiv.type === 'user') {
    return `user:${ctx.user.uuid}`;
  }
  return `space:${aktiv.id}`;
}

export function ermittleAktivePrincipalsFuerKontext(ctx: {
  user: { uuid: string };
  space?: SpaceKontext | null;
  effectiveRole?: SpaceRolle | null;
  memberSpaces?: readonly MemberSpaceSummary[];
}): PrincipalRef[] {
  const principals = new Set<PrincipalRef>([`user:${ctx.user.uuid}`]);
  const rollenHierarchie: Record<SpaceRolle, SpaceRolle[]> = {
    SPACE_ADMIN: ['SPACE_ADMIN', 'STAFF', 'MEMBER', 'GUEST'],
    STAFF: ['STAFF', 'MEMBER', 'GUEST'],
    MEMBER: ['MEMBER', 'GUEST'],
    GUEST: ['GUEST'],
  };

  if (ctx.space?.id) {
    principals.add(`space:${ctx.space.id}`);
    if (ctx.effectiveRole) {
      for (const abgedeckteRolle of rollenHierarchie[ctx.effectiveRole] ?? []) {
        principals.add(`space-role:${ctx.space.id}:${abgedeckteRolle}`);
      }
    }
  }

  for (const ms of ctx.memberSpaces ?? []) {
    if (ms.status === 'ARCHIVED') {
      principals.add(`space:${ms.spaceId}`);
      continue;
    }
    principals.add(`space:${ms.spaceId}`);
    for (const abgedeckteRolle of rollenHierarchie[ms.effectiveRole] ?? []) {
      principals.add(`space-role:${ms.spaceId}:${abgedeckteRolle}`);
    }
  }

  return Array.from(principals);
}

/**
 * Prüft gemäß Issue #13 & SDK v3.0, ob der aktive Scope (User oder Space) über
 * nutzbaren Speicher verfügt (Quota > 0 / unbegrenzt oder BYO-Node).
 * Bei `quota === 0` ohne BYO-Node greift automatisch der Zero-Storage-Demo-Modus.
 */
export function ermittleScopeSpeicherInfo(ctx: {
  activeScope?: ActiveScope;
  user: { uuid: string; speicher?: SpeicherStatus };
  space?: SpaceKontext | null;
  storage?: PluginStorageScope;
}): ScopeSpeicherInfo {
  const aktiv = ermittleAktivenScope(ctx);
  const ownerScope = ermittleOwnerScope(ctx);

  if (aktiv.type === 'user') {
    const sp = ctx.user.speicher;
    const istByoNode = Boolean(sp?.istByoNode || (sp?.nodeId && sp.nodeId !== 'default'));
    const quotaBytes = sp ? sp.quotaBytes : 0;
    const usedBytes = Number(sp?.usedBytes ?? 0);

    if (!ctx.storage || (!istByoNode && quotaBytes === 0)) {
      return {
        mode: 'ZERO_STORAGE_DEMO',
        canUpload: false,
        ownerScope,
        quotaBytes,
        usedBytes,
        istByoNode,
        storageNodeId: sp?.nodeId ?? 'default',
        reason:
          'Für dein persönliches Konto ist kein Speicherplatz konfiguriert (0 Byte Kontingent, kein eigener Storage-Node).',
      };
    }

    return {
      mode: 'ACTIVE',
      canUpload: true,
      ownerScope,
      quotaBytes,
      usedBytes,
      istByoNode,
      storageNodeId: sp?.nodeId ?? 'default',
    };
  }

  const sp = ctx.space?.speicher;
  const nodeId = sp?.nodeId ?? ctx.space?.storageNodeId ?? 'default';
  const istByoNode = Boolean(sp?.istByoNode || (nodeId && nodeId !== 'default'));
  const quotaBytes: number | null =
    sp !== undefined
      ? sp.quotaBytes
      : ctx.space?.storageQuotaBytes !== undefined
        ? ctx.space.storageQuotaBytes
        : 0;
  const usedBytes = Number(sp?.usedBytes ?? ctx.space?.storageUsedBytes ?? 0);

  if (!ctx.storage || (!istByoNode && quotaBytes === 0)) {
    return {
      mode: 'ZERO_STORAGE_DEMO',
      canUpload: false,
      ownerScope,
      quotaBytes,
      usedBytes,
      istByoNode,
      storageMode: ctx.space?.storageMode,
      storageNodeId: nodeId,
      reason:
        'Für diesen Space ist aktuell kein Speicherplatz konfiguriert (0 Byte Kontingent, kein BYO-Node).',
    };
  }

  return {
    mode: 'ACTIVE',
    canUpload: true,
    ownerScope,
    quotaBytes,
    usedBytes,
    istByoNode,
    storageMode: ctx.space?.storageMode,
    storageNodeId: nodeId,
  };
}

export interface EffektiveVideoRechteErgebnis {
  permissions: VideoSharePermission[];
  isOwner: boolean;
  canView: boolean;
  canAnnotatePrivate: boolean;
  canAnnotateShared: boolean;
  canManage: boolean;
  canShare: boolean;
  canDelete: boolean;
}

export function hatVideoRecht(
  permissions: readonly VideoSharePermission[] | undefined,
  recht: VideoSharePermission
): boolean {
  return Boolean(permissions?.includes(recht));
}

export function accessModeZuSharePermissions(mode: ReelAccessMode): VideoSharePermission[] {
  if (mode === 'OWNER') {
    return [...ALLE_SHARE_PERMISSIONS];
  }
  if (mode === 'OWN_BREAKDOWN') {
    return ['video:view', 'video:annotate_private', 'video:annotate_shared', 'video:manage'];
  }
  return ['video:view', 'video:annotate_private'];
}

export function hatPassendenSpaceTag(
  allowedTags: readonly string[] | null | undefined,
  userTags: readonly string[] | null | undefined
): boolean {
  if (!allowedTags || allowedTags.length === 0) return true;
  const nutzerSet = new Set((userTags ?? []).map(normalisiereTagName).filter(Boolean));
  return allowedTags.some((t) => nutzerSet.has(normalisiereTagName(t)));
}

/**
 * Berechnet die effektiven Video-Berechtigungen im SDK-v3-Hybrid-Modell aus:
 * 1. Eigentümerschaft (`user:<uuid>` oder `space:<spaceId>`) & Space-Rolle (`SPACE_ADMIN`, `STAFF`, `MEMBER`, `GUEST`)
 * 2. Space-Grundsichtbarkeit (`PRIVATE_ADMIN`, `SPACE_MEMBERS`, `SELECTED_TAGS` + `userTags`)
 * 3. Core Principal-Grants (`coreGrantPermissions`) + granulare `mod_video_shares`-Einträge
 * 4. Schreibschutz bei `isReadOnly` (`ARCHIVED`, `LOCKED`, `GUEST`)
 */
export function ermittleEffektiveVideoRechte(params: {
  ownerScope: string;
  createdByUserId: string;
  ownerSpaceId?: string | null;
  activeScope: { type: 'user' | 'space'; spaceId?: string; id?: string };
  userUuid: string;
  istSysadmin: boolean;
  spaceId?: string | null;
  effectiveRole: SpaceRolle | null;
  userTags?: readonly string[];
  isReadOnly: boolean;
  shareScope?: ReelShareScope | null;
  allowedTags?: readonly string[] | null;
  matchingShares?: readonly Pick<VideoShareEintrag, 'permissions'>[];
  coreGrantPermissions?: readonly GrantPermission[];
  legacyAccessMode?: ReelAccessMode | null;
}): EffektiveVideoRechteErgebnis {
  const perms = new Set<VideoSharePermission>();
  let isOwner = false;
  let canDelete = false;

  const normOwner = normalisiereOwnerScope(params.ownerScope);
  const istUserOwner = normOwner === `user:${params.userUuid}`;
  const aktiverSpaceId = params.spaceId ?? params.activeScope.spaceId ?? params.activeScope.id ?? null;
  const istSpaceOwner = Boolean(
    aktiverSpaceId &&
      (normOwner === `space:${aktiverSpaceId}` || params.ownerSpaceId === aktiverSpaceId)
  );
  const istSpaceAdmin = params.effectiveRole === 'SPACE_ADMIN' || params.istSysadmin;
  const istStaffOderAdmin = istSpaceAdmin || istStaffOderAdminRolle(params.effectiveRole);
  const istGast = params.effectiveRole === 'GUEST';

  if (istUserOwner) {
    isOwner = true;
    canDelete = !params.isReadOnly;
    for (const p of ALLE_SHARE_PERMISSIONS) perms.add(p);
  } else if (istSpaceOwner) {
    if (istSpaceAdmin) {
      isOwner = true;
      canDelete = !params.isReadOnly;
      for (const p of ALLE_SHARE_PERMISSIONS) perms.add(p);
    } else if (istStaffOderAdmin) {
      isOwner = params.createdByUserId === params.userUuid;
      canDelete = !params.isReadOnly && (isOwner || params.legacyAccessMode === 'OWNER');
      for (const p of ALLE_SHARE_PERMISSIONS) perms.add(p);
    } else {
      // MEMBER / GUEST im Eigentümer-Space: Space-Grundsichtbarkeit (Schicht A) prüfen
      const grundSichtbarkeit = params.shareScope ?? 'SPACE_MEMBERS';
      const darfImSpaceSehen =
        grundSichtbarkeit === 'PRIVATE_ADMIN'
          ? params.createdByUserId === params.userUuid
          : grundSichtbarkeit === 'SELECTED_TAGS'
            ? hatPassendenSpaceTag(params.allowedTags, params.userTags)
            : true;

      if (darfImSpaceSehen) {
        perms.add('video:view');
        if (!istGast) {
          perms.add('video:annotate_private');
        }
      }
    }
  }

  // Abwärtskompatibilität für bestehende Access-Zeilen (READ_ONLY / OWN_BREAKDOWN)
  if (params.legacyAccessMode && params.legacyAccessMode !== 'OWNER') {
    const legacyPerms = accessModeZuSharePermissions(params.legacyAccessMode);
    for (const p of legacyPerms) {
      if ((p === 'video:annotate_shared' || p === 'video:manage') && !istStaffOderAdmin) {
        continue;
      }
      perms.add(p);
    }
  }

  // Hybrid-Sharing: Core Principal-Grants einbeziehen
  for (const grantPerm of params.coreGrantPermissions ?? []) {
    for (const p of coreGrantZuVideoPermissions(grantPerm)) {
      perms.add(p);
    }
  }

  // Granulare Video-Shares aus mod_video_shares vereinigen
  for (const share of params.matchingShares ?? []) {
    for (const p of normalisiereSharePermissions(share.permissions)) {
      perms.add(p);
    }
  }

  // Schreibschutz: ARCHIVED (409), LOCKED (423) oder GUEST erlauben ausschließlich Wiedergabe
  if (params.isReadOnly || istGast) {
    perms.delete('video:annotate_private');
    perms.delete('video:annotate_shared');
    perms.delete('video:manage');
    perms.delete('video:share');
    canDelete = false;
  }

  const liste = ALLE_SHARE_PERMISSIONS.filter((p) => perms.has(p));
  return {
    permissions: liste,
    isOwner,
    canView: perms.has('video:view'),
    canAnnotatePrivate: perms.has('video:annotate_private'),
    canAnnotateShared: perms.has('video:annotate_shared'),
    canManage: perms.has('video:manage'),
    canShare: perms.has('video:share'),
    canDelete,
  };
}

function normalisiereStoragePrefix(prefix: string): string {
  return prefix.trim().replace(/^\/+|\/+$/g, '');
}

export function kannDirektImScopeSignieren(params: {
  ownerScope: string;
  storagePrefix?: string;
  currentStoragePrefix?: string;
}): boolean {
  if (!params.currentStoragePrefix) return false;
  const aktuell = normalisiereStoragePrefix(params.currentStoragePrefix);
  if (!aktuell) return false;
  if (params.storagePrefix) {
    return normalisiereStoragePrefix(params.storagePrefix) === aktuell;
  }
  return true;
}
