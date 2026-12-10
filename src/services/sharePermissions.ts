import type {
  ActiveScope,
  ClubKontext,
  ClubRolle,
  PluginStorageScope,
  TeamKontext,
  TeamRolle,
} from '@sidelineos/plugin-sdk';
import { istStaffOderAdminRolle } from './annotationVisibility';
import type {
  ReelAccessMode,
  ScopeSpeicherInfo,
  VideoOwnerScope,
  VideoShareEintrag,
  VideoSharePermission,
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

export function normalisiereSharePermissions(raw: unknown): VideoSharePermission[] {
  const liste = Array.isArray(raw) ? raw : [];
  const bereinigt = new Set<VideoSharePermission>();
  for (const eintrag of liste) {
    if (typeof eintrag === 'string' && SHARE_PERMISSION_SET.has(eintrag)) {
      bereinigt.add(eintrag as VideoSharePermission);
    }
  }
  if (bereinigt.size === 0) {
    bereinigt.add('video:view');
  } else {
    // Jede Schreib- oder Share-Berechtigung impliziert Leserecht
    bereinigt.add('video:view');
  }
  return ALLE_SHARE_PERMISSIONS.filter((p) => bereinigt.has(p));
}

export function validiereTargetScope(
  raw: string
):
  | { ok: true; scope: VideoTargetScope; type: 'user' | 'team' | 'club'; id: string }
  | { ok: false; fehler: string } {
  const bereinigt = raw.trim();
  const match = bereinigt.match(/^(user|team|club):([a-zA-Z0-9._-]{2,120})$/);
  if (!match) {
    return {
      ok: false,
      fehler: 'Ungültiges Ziel-Scope-Format. Erwartet wird user:<id>, team:<id> oder club:<id>.',
    };
  }
  return {
    ok: true,
    scope: bereinigt as VideoTargetScope,
    type: match[1] as 'user' | 'team' | 'club',
    id: match[2],
  };
}

export function ermittleAktivenScope(ctx: {
  activeScope?: ActiveScope;
  user: { uuid: string };
  club: ClubKontext | null;
  team: TeamKontext | null;
}): ActiveScope {
  if (ctx.activeScope?.type && ctx.activeScope?.id) {
    return ctx.activeScope;
  }
  if (ctx.team) {
    return { type: 'team', id: ctx.team.id };
  }
  if (ctx.club) {
    return { type: 'club', id: ctx.club.id };
  }
  return { type: 'user', id: ctx.user.uuid };
}

/**
 * Bestimmt den abrechnungsrelevanten Owner-Scope (`user:<uuid>` oder `club:<id>`).
 * Team-Uploads werden gemäß Issue #13 dem Vereins-Kontingent (`club:<id>`) zugerechnet.
 */
export function ermittleOwnerScope(ctx: {
  activeScope?: ActiveScope;
  user: { uuid: string };
  club: ClubKontext | null;
  team: TeamKontext | null;
}): VideoOwnerScope {
  const aktiv = ermittleAktivenScope(ctx);
  if (aktiv.type === 'user') {
    return `user:${ctx.user.uuid}`;
  }
  const clubId = ctx.club?.id ?? ctx.team?.clubId;
  if (clubId) {
    return `club:${clubId}`;
  }
  return `user:${ctx.user.uuid}`;
}

/**
 * Prüft gemäß Issue #13, ob der aktive Scope über nutzbaren Speicher verfügt
 * (Quota > 0 / unbegrenzt oder eigener BYO-Node). Bei `quota === 0` ohne BYO-Node
 * wird automatisch der schreibgeschützte Zero-Storage-Demo-Modus aktiviert.
 */
export function ermittleScopeSpeicherInfo(ctx: {
  activeScope?: ActiveScope;
  user: { uuid: string; speicher?: ClubKontext['speicher'] };
  club: ClubKontext | null;
  team: TeamKontext | null;
  storage?: PluginStorageScope;
}): ScopeSpeicherInfo {
  const aktiv = ermittleAktivenScope(ctx);
  const ownerScope = ermittleOwnerScope(ctx);

  if (aktiv.type === 'user') {
    const sp = ctx.user.speicher;
    const istByoNode = Boolean(sp?.istByoNode);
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
    };
  }

  const clubSp = ctx.club?.speicher;
  const teamSp = ctx.team?.speicher;
  const istByoNode = Boolean(clubSp?.istByoNode);
  const clubQuota = clubSp ? clubSp.quotaBytes : 0;
  const teamQuota = teamSp ? teamSp.quotaBytes : null;
  const usedBytes = Number(teamSp?.usedBytes ?? clubSp?.usedBytes ?? 0);

  if (
    !ctx.storage ||
    (!istByoNode && clubQuota === 0) ||
    (!istByoNode && teamQuota === 0)
  ) {
    return {
      mode: 'ZERO_STORAGE_DEMO',
      canUpload: false,
      ownerScope,
      quotaBytes: teamQuota === 0 ? 0 : clubQuota,
      usedBytes,
      istByoNode,
      reason:
        'Für diesen Verein bzw. dieses Team ist aktuell kein Speicherplatz konfiguriert (0 Byte Kontingent, kein BYO-Node).',
    };
  }

  return {
    mode: 'ACTIVE',
    canUpload: true,
    ownerScope,
    quotaBytes: teamQuota ?? clubQuota,
    usedBytes,
    istByoNode,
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

/**
 * Berechnet die effektiven Video-Berechtigungen für den aktuellen Nutzer aus
 * Ownership, Vereins-/Team-Rollen sowie expliziten `mod_video_shares`-Einträgen.
 */
export function ermittleEffektiveVideoRechte(params: {
  ownerScope: string;
  createdByUserId: string;
  ownerTeamId?: string | null;
  activeScope: ActiveScope;
  userUuid: string;
  istSysadmin: boolean;
  clubId?: string | null;
  teamId?: string | null;
  clubRolle: ClubRolle | null;
  effektiveTeamRolle: TeamRolle | null;
  isReadOnly: boolean;
  matchingShares?: readonly Pick<VideoShareEintrag, 'permissions'>[];
  legacyAccessMode?: ReelAccessMode | null;
}): EffektiveVideoRechteErgebnis {
  const perms = new Set<VideoSharePermission>();
  let isOwner = false;
  let canDelete = false;

  const istUserOwner = params.ownerScope === `user:${params.userUuid}`;
  const istClubOwner = Boolean(params.clubId && params.ownerScope === `club:${params.clubId}`);
  const istClubAdmin = params.clubRolle === 'CLUB_ADMIN' || params.istSysadmin;
  const istStaffOderAdmin = istStaffOderAdminRolle(params.effektiveTeamRolle);

  if (istUserOwner) {
    isOwner = true;
    canDelete = !params.isReadOnly;
    for (const p of ALLE_SHARE_PERMISSIONS) perms.add(p);
  } else if (istClubOwner) {
    const istImOwnerTeam = Boolean(params.teamId && params.ownerTeamId === params.teamId);
    if (istClubAdmin || (istImOwnerTeam && params.effektiveTeamRolle === 'TEAM_ADMIN')) {
      isOwner = true;
      canDelete = !params.isReadOnly;
      for (const p of ALLE_SHARE_PERMISSIONS) perms.add(p);
    } else if (istImOwnerTeam && istStaffOderAdmin) {
      isOwner = params.createdByUserId === params.userUuid;
      canDelete = !params.isReadOnly && (isOwner || params.legacyAccessMode === 'OWNER');
      for (const p of ALLE_SHARE_PERMISSIONS) perms.add(p);
    } else if (istImOwnerTeam || params.legacyAccessMode === 'OWNER') {
      perms.add('video:view');
      perms.add('video:annotate_private');
    }
  }

  // Abwärtskompatibilität für bestehende Team-Zugriffszeilen (READ_ONLY / OWN_BREAKDOWN)
  if (params.legacyAccessMode && params.legacyAccessMode !== 'OWNER') {
    const legacyPerms = accessModeZuSharePermissions(params.legacyAccessMode);
    for (const p of legacyPerms) {
      if (
        (p === 'video:annotate_shared' || p === 'video:manage') &&
        !istStaffOderAdmin &&
        !istClubAdmin
      ) {
        continue;
      }
      perms.add(p);
    }
  }

  // Explizite Zero-Copy-Shares aus mod_video_shares vereinigen
  for (const share of params.matchingShares ?? []) {
    for (const p of normalisiereSharePermissions(share.permissions)) {
      perms.add(p);
    }
  }

  // Archivierter Team-Kontext sperrt alle Schreibrechte, erlaubt aber weiterhin Wiedergabe
  if (params.isReadOnly) {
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

/**
 * Prüft, ob ein im `ownerScope` gespeichertes S3-Objekt im aktuellen `activeScope`
 * direkt über `ctx.storage.getSignedDownloadUrl()` signiert werden kann.
 */
export function kannDirektImScopeSignieren(params: {
  ownerScope: string;
  storagePrefix?: string;
  currentStoragePrefix?: string;
}): boolean {
  if (!params.currentStoragePrefix) return false;
  if (params.storagePrefix) {
    return params.storagePrefix === params.currentStoragePrefix;
  }
  return true;
}
