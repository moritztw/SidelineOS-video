import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  ActiveScope,
  BenutzerKonto,
  MemberSpaceSummary,
  PluginLaufzeitKontext,
  PluginSettingsPanelProps,
  ScopePoolSummary,
  SettingsPanelZiel,
  SpaceKontext,
  SpaceRolle,
} from '@sidelineos/plugin-sdk';
import type { ApiFetchFn } from '../services/apiClient';
import plugin from '../client';
import {
  bereinigeAnmerkungsKonfig,
  filtereTelestrationElementeFuerBenutzer,
  istAnmerkungFuerBenutzerSichtbar,
  istStaffOderAdminRolle,
  normalisiereSichtbarkeit,
} from '../services/annotationVisibility';
import {
  erstelleDemoReelDetail,
  erstelleDemoReelUebersicht,
  istDemoReelId,
} from '../services/demoFallback';
import { STANDARD_HOTKEYS } from '../services/frameAndHotkeys';
import { erstelleStandardTeamSchema } from '../services/taggingEngine';
import type {
  BenutzerVideoPraeferenzen,
  ClubReelUebersicht,
  ClubTeamInfo,
  CoachNotiz,
  FrameTelestration,
  PlayBreakdownDaten,
  PlayEintrag,
  PluginSaisonEintrag,
  PublicShareLinkInfo,
  ReelAccessMode,
  ReelShareScope,
  SmartPlaylist,
  TeamTaggingSchema,
  VideoReelEintrag,
  VideoShareEintrag,
} from '../types/video';

interface SpeicherZustand {
  seasonsByScope: Record<string, PluginSaisonEintrag[]>;
  reels: VideoReelEintrag[];
  plays: PlayEintrag[];
  telestrations: FrameTelestration[];
  notizen: CoachNotiz[];
  schemaByScope: Record<string, TeamTaggingSchema>;
  prefs: BenutzerVideoPraeferenzen;
  playlists: SmartPlaylist[];
  shareLinks: Array<PublicShareLinkInfo & { token: string }>;
  videoShares: VideoShareEintrag[];
}

const DEMO_USER: BenutzerKonto = {
  uuid: 'user-coach-1',
  benutzername: 'hc_mueller',
  vollerName: 'Coach Müller',
  email: 'coach@munich-eagles.de',
  istSysadmin: true,
  preferredLocale: 'de',
  speicher: {
    nodeId: 'pool-hot-nvme',
    usedBytes: 420_000_000,
    quotaBytes: 5_368_709_120,
    softLimitPercent: 80,
    auslastungProzent: 8,
    softLimitErreicht: false,
    hardLimitErreicht: false,
  },
  metadata: {},
  erstelltAm: '2026-01-10T10:00:00.000Z',
};

const DEMO_SPACES: SpaceKontext[] = [
  {
    id: 'space-seniors',
    parentSpaceId: 'space-club-eagles',
    rootSpaceId: 'space-club-eagles',
    depth: 1,
    slug: 'seniors',
    name: 'Seniors (Herren)',
    kind: 'team',
    description: '1. Mannschaft',
    accentColor: '#D97706',
    visibility: 'org',
    joinPolicy: 'invite_only',
    memberListVisibility: 'members',
    status: 'ACTIVE',
    inheritParentAdmins: true,
    storageMode: 'own',
    storageNodeId: 'pool-hot-nvme',
    storageQuotaBytes: 10_737_418_240,
    storageUsedBytes: 1_850_000_000,
    storageSoftLimitPercent: 80,
    speicher: {
      nodeId: 'pool-hot-nvme',
      usedBytes: 1_850_000_000,
      quotaBytes: 10_737_418_240,
      softLimitPercent: 80,
      auslastungProzent: 17,
      softLimitErreicht: false,
      hardLimitErreicht: false,
    },
    metadata: {},
    createdAt: '2026-01-10T10:00:00.000Z',
  },
  {
    id: 'space-u19',
    parentSpaceId: 'space-club-eagles',
    rootSpaceId: 'space-club-eagles',
    depth: 1,
    slug: 'u19',
    name: 'U19 Juniors',
    kind: 'team',
    description: 'Jugendbereich',
    accentColor: '#2563EB',
    visibility: 'org',
    joinPolicy: 'invite_only',
    memberListVisibility: 'members',
    status: 'ACTIVE',
    inheritParentAdmins: true,
    storageMode: 'inherit_parent',
    storageNodeId: 'pool-hot-nvme',
    storageQuotaBytes: 10_737_418_240,
    storageUsedBytes: 620_000_000,
    storageSoftLimitPercent: 80,
    speicher: {
      nodeId: 'pool-hot-nvme',
      usedBytes: 620_000_000,
      quotaBytes: 10_737_418_240,
      softLimitPercent: 80,
      auslastungProzent: 6,
      softLimitErreicht: false,
      hardLimitErreicht: false,
    },
    metadata: {},
    createdAt: '2026-01-10T10:00:00.000Z',
  },
  {
    id: 'space-archiv-2024',
    parentSpaceId: 'space-club-eagles',
    rootSpaceId: 'space-club-eagles',
    depth: 1,
    slug: 'u16-2024',
    name: 'U16 (Archiv 2024)',
    kind: 'team',
    description: 'Archivierter Space',
    accentColor: '#64748B',
    visibility: 'private',
    joinPolicy: 'invite_only',
    memberListVisibility: 'members',
    status: 'ARCHIVED',
    inheritParentAdmins: true,
    storageMode: 'own',
    storageNodeId: 'pool-archive-s3',
    storageQuotaBytes: 5_368_709_120,
    storageUsedBytes: 2_100_000_000,
    storageSoftLimitPercent: 80,
    speicher: {
      nodeId: 'pool-archive-s3',
      usedBytes: 2_100_000_000,
      quotaBytes: 5_368_709_120,
      softLimitPercent: 80,
      auslastungProzent: 39,
      softLimitErreicht: false,
      hardLimitErreicht: false,
    },
    metadata: {},
    createdAt: '2024-01-10T10:00:00.000Z',
  },
  {
    id: 'space-locked-sync',
    parentSpaceId: 'space-club-eagles',
    rootSpaceId: 'space-club-eagles',
    depth: 1,
    slug: 'sync-lock',
    name: 'Scouting (Gesperrt)',
    kind: 'group',
    description: 'Migration/Lock aktiv',
    accentColor: '#F59E0B',
    visibility: 'private',
    joinPolicy: 'invite_only',
    memberListVisibility: 'admins_only',
    status: 'LOCKED',
    lockOwnerNode: 'sync-node-eu-1',
    lockExpiresAt: '2026-12-31T23:59:59.000Z',
    inheritParentAdmins: true,
    storageMode: 'own',
    storageNodeId: 'pool-hot-nvme',
    storageQuotaBytes: 5_368_709_120,
    storageUsedBytes: 900_000_000,
    storageSoftLimitPercent: 80,
    speicher: {
      nodeId: 'pool-hot-nvme',
      usedBytes: 900_000_000,
      quotaBytes: 5_368_709_120,
      softLimitPercent: 80,
      auslastungProzent: 17,
      softLimitErreicht: false,
      hardLimitErreicht: false,
    },
    metadata: {},
    createdAt: '2026-03-01T10:00:00.000Z',
  },
];

const DEMO_POOLS: ScopePoolSummary[] = [
  {
    nodeId: 'pool-hot-nvme',
    qualifiedNodeId: 'sys:pool-hot-nvme',
    driverId: 'local-nvme',
    label: 'Hot NVMe (Standard)',
    poolType: 'system',
    ownerScope: 'system',
    status: 'ACTIVE',
    isDefault: true,
    isByo: false,
  },
  {
    nodeId: 'pool-archive-s3',
    qualifiedNodeId: 'byo:space:space-seniors:pool-archive-s3',
    driverId: 'cloudflare-r2',
    label: 'Archiv S3 (Cold Storage)',
    poolType: 'byo',
    ownerScope: 'space:space-seniors',
    status: 'ACTIVE',
    isDefault: false,
    isByo: true,
  },
];

const DEMO_EVENT_URI = 'sideline://calendar/event/evt-demo-heimspiel-1';

function erstelleInitialSpeicher(): SpeicherZustand {
  const now = new Date().toISOString();
  const seasonsByScope: Record<string, PluginSaisonEintrag[]> = {};
  const schemaByScope: Record<string, TeamTaggingSchema> = {};

  for (const sp of DEMO_SPACES) {
    seasonsByScope[sp.id] = [
      { id: `ssn-${sp.id}-2026`, clubId: sp.rootSpaceId, teamId: sp.id, name: '2026', isActive: true, sortOrder: 100, createdAt: now },
      { id: `ssn-${sp.id}-2025`, clubId: sp.rootSpaceId, teamId: sp.id, name: '2025', isActive: false, sortOrder: 90, createdAt: now },
    ];
    schemaByScope[sp.id] = erstelleStandardTeamSchema(sp.id);
  }
  const userScopeId = `user:${DEMO_USER.uuid}`;
  seasonsByScope[userScopeId] = [
    { id: 'ssn-user-2026', clubId: '', teamId: userScopeId, name: '2026', isActive: true, sortOrder: 100, createdAt: now },
  ];
  schemaByScope[userScopeId] = erstelleStandardTeamSchema(userScopeId);

  return {
    seasonsByScope,
    reels: [],
    plays: [],
    telestrations: [],
    notizen: [],
    schemaByScope,
    prefs: {
      userUuid: DEMO_USER.uuid,
      hotkeys: STANDARD_HOTKEYS,
      defaultCorner: 'top-right',
      defaultPlaybackRate: 1,
      autoStopEnabled: true,
      updatedAt: now,
    },
    playlists: [],
    shareLinks: [],
    videoShares: [],
  };
}

export function PreviewApp() {
  const [speicher] = useState<SpeicherZustand>(() => erstelleInitialSpeicher());
  const [scopeAuswahl, setScopeAuswahl] = useState<string>(DEMO_SPACES[0].id);
  const [zeroStorageModus, setZeroStorageModus] = useState<boolean>(false);
  const [rolle, setRolle] = useState<SpaceRolle>('SPACE_ADMIN');
  const [tagPreset, setTagPreset] = useState<'ALL' | 'Angriff' | 'Abwehr' | 'Torhüter' | 'NONE'>('Angriff');
  const [aktiveRoute, setAktiveRoute] = useState<string>('library');
  const [ansicht, setAnsicht] = useState<'plugin' | 'settings' | 'event-slot' | 'entity-embed' | 'share'>('plugin');
  const [stageSyncState, setStageSyncState] = useState<Record<string, unknown>>({});
  const [settingsZiel, setSettingsZiel] = useState<SettingsPanelZiel>('space');
  const [shareToken, setShareToken] = useState<string | null>(null);
  const [themeModus, setThemeModus] = useState<'light' | 'dark'>('light');

  const istUserScope = scopeAuswahl === '__USER__';
  const aktiverSpace = useMemo(
    () => (istUserScope ? null : DEMO_SPACES.find((s) => s.id === scopeAuswahl) ?? DEMO_SPACES[0]),
    [istUserScope, scopeAuswahl]
  );
  const workspaceId = istUserScope ? `user:${DEMO_USER.uuid}` : aktiverSpace!.id;
  const activeScope: ActiveScope = istUserScope
    ? { type: 'user', id: DEMO_USER.uuid }
    : { type: 'space', spaceId: aktiverSpace!.id, id: aktiverSpace!.id };

  const effectiveRole: SpaceRolle | null = istUserScope ? 'SPACE_ADMIN' : rolle;
  const isReadOnly =
    !istUserScope &&
    (aktiverSpace?.status === 'ARCHIVED' ||
      aktiverSpace?.status === 'LOCKED' ||
      rolle === 'GUEST');

  const userTags = useMemo<string[]>(() => {
    if (tagPreset === 'ALL') return ['Angriff', 'Abwehr', 'Torhüter'];
    if (tagPreset === 'NONE') return [];
    return [tagPreset];
  }, [tagPreset]);

  const memberSpaces = useMemo<MemberSpaceSummary[]>(
    () =>
      DEMO_SPACES.map((s) => ({
        spaceId: s.id,
        parentSpaceId: s.parentSpaceId,
        rootSpaceId: s.rootSpaceId,
        depth: s.depth,
        slug: s.slug,
        name: s.name,
        kind: s.kind,
        accentColor: s.accentColor,
        status: s.status,
        effectiveRole: s.id === aktiverSpace?.id ? rolle : 'SPACE_ADMIN',
        tags: userTags,
      })),
    [aktiverSpace?.id, rolle, userTags]
  );

  const kontextRef = useRef({
    istUserScope,
    space: aktiverSpace,
    workspaceId,
    effectiveRole,
    userTags,
    isReadOnly,
    zeroStorageModus,
  });
  kontextRef.current = {
    istUserScope,
    space: aktiverSpace,
    workspaceId,
    effectiveRole,
    userTags,
    isReadOnly,
    zeroStorageModus,
  };

  // Öffentliche Share-Route & Mock-Presigned-PUT für Browser-Uploads abfangen
  useEffect(() => {
    const originalFetch = window.fetch.bind(window);
    const originalDescriptor = Object.getOwnPropertyDescriptor(window, 'fetch');

    const previewFetch: typeof window.fetch = async (
      input: RequestInfo | URL,
      init?: RequestInit
    ): Promise<Response> => {
      const urlStr =
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;

      if (urlStr.startsWith('https://preview-storage.invalid/')) {
        return new Response(null, { status: 200 });
      }

      const publicPrefix = '/api/v3/public/plugins/video/share/';
      if (!urlStr.startsWith(publicPrefix)) {
        return originalFetch(input, init);
      }

      const token = decodeURIComponent(urlStr.slice(publicPrefix.length));
      const link = speicher.shareLinks.find((l) => l.token === token);
      if (!link) {
        return new Response(JSON.stringify({ fehler: 'Link nicht gefunden.' }), { status: 404 });
      }
      if (link.revokedAt || new Date(link.expiresAt).getTime() <= Date.now()) {
        return new Response(JSON.stringify({ fehler: 'Link abgelaufen oder widerrufen.' }), { status: 410 });
      }
      const reel = speicher.reels.find((r) => r.id === link.reelId);
      const plays = speicher.plays
        .filter((p) => p.reelId === link.reelId)
        .map((p) => ({
          ...p,
          breakdown:
            link.includeMetadata === false
              ? {}
              : link.allowedFields
                ? Object.fromEntries(
                    Object.entries(p.breakdown).filter(([k]) => link.allowedFields!.includes(k))
                  )
                : p.breakdown,
        }));
      const hatStreamUrl = plays.some((p) =>
        Object.values(p.sources).some((s) => Boolean(s.streamUrl))
      );

      return new Response(
        JSON.stringify({
          reel: {
            id: reel?.id ?? link.reelId,
            title: reel?.title ?? 'Geteiltes Reel',
            category: reel?.category ?? 'GAME',
            eventDate: reel?.eventDate ?? '2026-11-14',
            season: reel?.saison ?? '2026',
            angles: reel?.angles ?? ['SIDELINE'],
          },
          allowedFields: link.includeMetadata === false ? [] : link.allowedFields,
          includeMetadata: link.includeMetadata !== false,
          s3DownloadVerfuegbar: hatStreamUrl,
          plays,
          expiresAt: link.expiresAt,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };

    let installiert = false;
    try {
      if (!originalDescriptor || originalDescriptor.writable) {
        window.fetch = previewFetch;
        installiert = true;
      } else if (originalDescriptor.configurable) {
        Object.defineProperty(window, 'fetch', {
          value: previewFetch,
          configurable: true,
          writable: true,
        });
        installiert = true;
      }
    } catch {
      installiert = false;
    }

    return () => {
      if (!installiert) return;
      try {
        if (originalDescriptor) {
          Object.defineProperty(window, 'fetch', originalDescriptor);
        } else {
          window.fetch = originalFetch;
        }
      } catch {
        // Ignorieren, falls Sandbox das Zurücksetzen sperrt
      }
    };
  }, [speicher]);

  const apiFetch: ApiFetchFn = useCallback(
    async (subPfad, init) => {
      const {
        istUserScope: curUserScope,
        space: curSpace,
        workspaceId: curWsId,
        effectiveRole: curRolle,
        userTags: curTags,
        isReadOnly: curRo,
        zeroStorageModus: curZeroStorage,
      } = kontextRef.current;
      const method = (init?.method ?? 'GET').toUpperCase();
      const [pfadRaw, queryStr = ''] = (subPfad.startsWith('/') ? subPfad : `/${subPfad}`).split('?');
      const pfad = pfadRaw;
      const queryParams = new URLSearchParams(queryStr);
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      const istAdmin = curUserScope || curRolle === 'SPACE_ADMIN';
      const istStaff = curUserScope || istStaffOderAdminRolle(curRolle);
      const schema = speicher.schemaByScope[curWsId] ?? erstelleStandardTeamSchema(curWsId);
      const sharingKonfig = bereinigeAnmerkungsKonfig(schema.annotationSharing);
      const ownerScopeStr = curUserScope
        ? (`user:${DEMO_USER.uuid}` as const)
        : (`space:${curSpace!.id}` as const);
      const previewStorageStatus = curZeroStorage
        ? {
            mode: 'ZERO_STORAGE_DEMO' as const,
            canUpload: false,
            ownerScope: ownerScopeStr,
            quotaBytes: 0,
            usedBytes: 0,
            istByoNode: false,
            reason: 'Kein Speicher konfiguriert. Demo-Modus aktiv.',
          }
        : {
            mode: 'ACTIVE' as const,
            canUpload: true,
            ownerScope: ownerScopeStr,
            quotaBytes: curSpace?.speicher?.quotaBytes ?? DEMO_USER.speicher?.quotaBytes ?? null,
            usedBytes: curSpace?.speicher?.usedBytes ?? DEMO_USER.speicher?.usedBytes ?? 0,
            istByoNode: false,
          };

      const jsonRes = (data: unknown, status = 200) =>
        new Response(JSON.stringify(data), {
          status,
          headers: { 'Content-Type': 'application/json' },
        });

      // Storage Status, Multi-Pool & Locations
      if (method === 'GET' && pfad === '/storage/status') {
        return jsonRes({
          activeScope: curUserScope
            ? { type: 'user', id: DEMO_USER.uuid }
            : { type: 'space', id: curSpace!.id, spaceId: curSpace!.id },
          storageStatus: previewStorageStatus,
          isZeroStorageDemo: curZeroStorage,
        });
      }
      if (method === 'GET' && (pfad === '/_storage/pools' || pfad === '/storage/pools')) {
        return jsonRes({ pools: curZeroStorage ? [] : DEMO_POOLS });
      }
      if (method === 'POST' && pfad === '/_storage/locations') {
        return jsonRes({ locations: [] });
      }
      if (method === 'POST' && pfad === '/_storage/copy-to-scope') {
        const items = Array.isArray(body.items) ? body.items : [];
        return jsonRes({
          targetOwnerScope: String(body.targetOwnerScope ?? `user:${DEMO_USER.uuid}`),
          targetNodeId: String(body.targetNodeId || 'pool-hot-nvme'),
          copiedCount: items.length,
          failedCount: 0,
          bytesCopied: items.length * 1024 * 1024,
          items: items.map((it: { sourceKey: string; targetKey?: string }) => ({
            sourceKey: it.sourceKey,
            targetKey: it.targetKey ?? it.sourceKey,
            sizeBytes: 1024 * 1024,
            nodeId: String(body.targetNodeId || 'pool-hot-nvme'),
          })),
          errors: [],
        });
      }
      const locMatch = pfad.match(/^\/reels\/([^/]+)\/storage\/locations$/);
      if (method === 'GET' && locMatch) {
        const reelId = decodeURIComponent(locMatch[1]);
        const target = speicher.reels.find((r) => r.id === reelId);
        return jsonRes({
          storageNodeId: target?.storageNodeId ?? 'pool-hot-nvme',
          locations: [],
        });
      }

      // Level-2 Cross-Scope Copy ist auch bei ARCHIVED/LOCKED erlaubt!
      const copyScopeMatch = pfad.match(/^\/reels\/([^/]+)\/storage\/copy-to-scope$/);
      if (method === 'POST' && copyScopeMatch) {
        if (curRolle === 'GUEST') {
          return jsonRes({ fehler: 'Gäste haben nur Leserechte.', code: 'GUEST_READ_ONLY' }, 403);
        }
        const reelId = decodeURIComponent(copyScopeMatch[1]);
        const quelle = speicher.reels.find((r) => r.id === reelId);
        if (!quelle) return jsonRes({ fehler: 'Nicht gefunden.' }, 404);
        const rawTargetOwnerScope = typeof body.targetOwnerScope === 'string' ? body.targetOwnerScope : '';
        const zielIstUser = rawTargetOwnerScope
          ? rawTargetOwnerScope.startsWith('user:')
          : (body.targetScope?.type ?? body.targetScope?.kind) === 'user';
        const targetWs = zielIstUser
          ? `user:${DEMO_USER.uuid}`
          : rawTargetOwnerScope.startsWith('space:')
            ? rawTargetOwnerScope.slice('space:'.length)
            : String(body.targetScope?.spaceId ?? '');
        const newReelId = `reel-copy-${Date.now()}`;
        const kopie: VideoReelEintrag = {
          ...quelle,
          id: newReelId,
          accessId: `acc-${Date.now()}`,
          teamId: targetWs,
          title: body.targetTitle || `${quelle.title} (Kopie)`,
          storageNodeId: body.targetNodeId || 'pool-hot-nvme',
          eventUri: null,
          updatedAt: new Date().toISOString(),
        };
        speicher.reels = [kopie, ...speicher.reels];
        return jsonRes(
          {
            ok: true,
            newReelId,
            copyResult: {
              targetOwnerScope: zielIstUser ? `user:${DEMO_USER.uuid}` : `space:${targetWs}`,
              targetNodeId: kopie.storageNodeId,
              copiedCount: 1,
              failedCount: 0,
              bytesCopied: quelle.totalSizeBytes ?? 0,
              items: [],
              errors: [],
            },
          },
          201
        );
      }

      if (method === 'GET' && pfad === '/shares/incoming') return jsonRes({ shares: [] });
      if (method === 'GET' && pfad === '/prefs') return jsonRes({ prefs: speicher.prefs });
      if (method === 'PUT' && pfad === '/prefs') {
        speicher.prefs = { ...speicher.prefs, ...body, updatedAt: new Date().toISOString() };
        return jsonRes({ prefs: speicher.prefs });
      }

      // Space-Mediathek
      if (method === 'GET' && pfad === '/space/spaces') {
        const infos: ClubTeamInfo[] = DEMO_SPACES.map((s) => ({
          clubId: s.rootSpaceId,
          teamId: s.id,
          teamName: s.name,
          teamSlug: s.slug,
          teamStatus: s.status,
          lastSeenAt: new Date().toISOString(),
        }));
        return jsonRes({ teams: infos });
      }
      if (method === 'GET' && pfad === '/space/reels') {
        if (!istAdmin) return jsonRes({ fehler: 'Nur für Space-Admins.' }, 403);
        const clubReels: ClubReelUebersicht[] = speicher.reels.map((r) => ({
          reelId: r.id,
          ownerClubId: r.clubId ?? curSpace?.rootSpaceId ?? '',
          ownerTeamId: r.teamId,
          ownerTeamName: DEMO_SPACES.find((s) => s.id === r.teamId)?.name ?? r.teamId,
          season: r.saison,
          title: r.title,
          category: r.category,
          eventDate: r.eventDate,
          visibility: r.visibility,
          shareScope: r.shareScope ?? 'SPACE_MEMBERS',
          clubWideAccessMode: r.clubWideAccessMode ?? 'READ_ONLY',
          sharedTeams: r.sharedTeams ?? [],
          refCount: r.refCount ?? 1,
          totalSizeBytes: r.totalSizeBytes ?? 0,
          playCount: r.playCount,
          angles: r.angles,
          createdBy: r.createdBy,
          createdAt: r.createdAt,
          updatedAt: r.updatedAt,
        }));
        return jsonRes({ reels: clubReels, teams: [], speicher: curSpace?.speicher ?? null });
      }

      // Lifecycle & Guest Write-Guards
      if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
        if (!curUserScope && curSpace?.status === 'LOCKED') {
          return jsonRes(
            { fehler: 'Space ist gesperrt (Wartung/Sync).', code: 'SPACE_LOCKED' },
            423
          );
        }
        if (!curUserScope && curSpace?.status === 'ARCHIVED') {
          return jsonRes(
            { fehler: 'Space ist archiviert (Nur-Lese-Modus).', code: 'SPACE_ARCHIVED' },
            409
          );
        }
        if (!curUserScope && curRolle === 'GUEST') {
          return jsonRes(
            { fehler: 'Gäste haben ausschließlich Leserechte.', code: 'GUEST_READ_ONLY' },
            403
          );
        }
      }

      // Level-1 Pool-Migration
      const migrateMatch = pfad.match(/^\/reels\/([^/]+)\/storage\/migrate$/);
      if (method === 'POST' && migrateMatch) {
        const reelId = decodeURIComponent(migrateMatch[1]);
        const target = speicher.reels.find((r) => r.id === reelId);
        if (!target) return jsonRes({ fehler: 'Nicht gefunden.' }, 404);
        target.storageNodeId = String(body.targetNodeId || 'pool-archive-s3');
        return jsonRes({
          ok: true,
          storageNodeId: target.storageNodeId,
          result: {
            targetNodeId: target.storageNodeId,
            migratedCount: 1,
            skippedCount: 0,
            failedCount: 0,
            bytesMoved: target.totalSizeBytes ?? 0,
            errors: [],
          },
        });
      }

      // Storage Presigned Upload-URL
      if (method === 'POST' && (pfad === '/storage/presign-upload' || pfad === '/storage/upload-url')) {
        const objectPath = String(body.objectPath ?? `reels/${Date.now()}-${body.fileName ?? 'clip.mp4'}`);
        const key = `${curUserScope ? `users/${DEMO_USER.uuid}` : `spaces/${curSpace!.id}`}/video/${objectPath}`;
        return jsonRes({
          url: `https://preview-storage.invalid/${objectPath}`,
          uploadUrl: `https://preview-storage.invalid/${objectPath}`,
          key,
          s3Key: key,
          objectPath,
          nodeId: body.targetNodeId ?? 'pool-hot-nvme',
          expiresIn: 900,
        });
      }

      // Saisons
      if (method === 'GET' && pfad === '/seasons') {
        const list = speicher.seasonsByScope[curWsId] ?? [];
        const active = list.find((s) => s.isActive)?.name ?? list[0]?.name ?? '2026';
        return jsonRes({ seasons: list, activeSeason: active });
      }
      if (method === 'POST' && pfad === '/seasons') {
        if (!istStaff) return jsonRes({ fehler: 'Nur Staff/Admins.' }, 403);
        const name = String(body.name ?? '').trim();
        const list = speicher.seasonsByScope[curWsId] ?? [];
        const setActive = body.setActive !== false;
        if (setActive) list.forEach((s) => (s.isActive = false));
        const neu: PluginSaisonEintrag = {
          id: `ssn-${Date.now()}`,
          clubId: curSpace?.rootSpaceId ?? '',
          teamId: curWsId,
          name,
          isActive: setActive,
          sortOrder: 100,
          createdAt: new Date().toISOString(),
        };
        speicher.seasonsByScope[curWsId] = [neu, ...list.filter((s) => s.name !== name)];
        return jsonRes({ season: neu }, 201);
      }

      // Reels auflisten (inkl. eventUri-Filter & Zero-Storage-Demo)
      if (method === 'GET' && pfad === '/reels') {
        const eventUriFilter = queryParams.get('eventUri');
        const sichtbar: VideoReelEintrag[] = [];
        for (const r of speicher.reels) {
          if (r.teamId !== curWsId) continue;
          if (eventUriFilter && r.eventUri !== eventUriFilter) continue;
          if (r.shareScope === 'PRIVATE_ADMIN' && !istAdmin) continue;
          if (
            !istStaff &&
            !istAdmin &&
            !istAnmerkungFuerBenutzerSichtbar(
              r.visibility,
              curRolle,
              curTags,
              sharingKonfig.enabled,
              r.createdBy,
              DEMO_USER.uuid
            )
          ) {
            continue;
          }
          sichtbar.push({
            ...r,
            accessMode: 'OWNER',
            canEdit: !curRo && (istAdmin || istStaff),
            canManageSharing: !curRo && (istAdmin || istStaff),
            canDelete: !curRo && (istAdmin || r.createdBy === DEMO_USER.uuid),
          });
        }
        if (curZeroStorage && !eventUriFilter && sichtbar.length === 0) {
          sichtbar.push(erstelleDemoReelUebersicht(curWsId, ownerScopeStr));
        }
        return jsonRes({
          reels: sichtbar,
          storageStatus: previewStorageStatus,
          isZeroStorageDemo: curZeroStorage,
        });
      }

      // Einzelner Clip (GET /clips/:id)
      const clipDetailMatch = pfad.match(/^\/clips\/([^/]+)$/);
      if (method === 'GET' && clipDetailMatch) {
        const clipId = decodeURIComponent(clipDetailMatch[1]);
        const play = speicher.plays.find((p) => p.id === clipId);
        if (!play) return jsonRes({ fehler: 'Video-Clip nicht gefunden.' }, 404);
        const reel = speicher.reels.find((r) => r.id === play.reelId);
        if (!reel) return jsonRes({ fehler: 'Zugehöriges Reel nicht gefunden.' }, 404);
        return jsonRes({ clipId: play.id, reelId: reel.id, reel, play });
      }

      // Reel erstellen
      if (method === 'POST' && pfad === '/reels') {
        if (!istStaff && !istAdmin) return jsonRes({ fehler: 'Nur Staff/Admins.' }, 403);
        const reelId = `reel-${Date.now()}`;
        const b = body.bundle;
        const title = b?.reel?.title ?? body.title ?? 'Neues Reel';
        const playsInput = b?.plays ?? body.plays ?? [];
        const eventDate = b?.reel?.event_date ?? body.eventDate ?? '2026-11-14';
        const season = body.season ?? eventDate.slice(0, 4);
        const neuReel: VideoReelEintrag = {
          id: reelId,
          accessId: `acc-${Date.now()}`,
          teamId: curWsId,
          clubId: curSpace?.rootSpaceId ?? '',
          saison: season,
          title,
          category: b?.reel?.category ?? body.category ?? 'GAME',
          eventDate,
          eventUri: body.eventUri ?? null,
          storageNodeId: body.storageNodeId ?? 'pool-hot-nvme',
          visibility: normalisiereSichtbarkeit(b?.reel?.visibility ?? body.visibility ?? 'STAFF_ONLY'),
          angles: b?.angles ?? body.angles ?? ['SIDELINE'],
          playCount: playsInput.length,
          shareScope: (body.shareScope as ReelShareScope) ?? 'SPACE_MEMBERS',
          allowedTags: Array.isArray(body.allowedTags) ? body.allowedTags : [],
          clubWideAccessMode: 'READ_ONLY',
          accessMode: 'OWNER',
          canEdit: true,
          canManageSharing: true,
          canDelete: true,
          refCount: 1,
          totalSizeBytes: 0,
          sharedTeams: [],
          createdBy: DEMO_USER.uuid,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        speicher.reels = [neuReel, ...speicher.reels];
        for (let i = 0; i < playsInput.length; i += 1) {
          const p = playsInput[i];
          speicher.plays.push({
            id: `play-${Date.now()}-${i}`,
            reelId,
            playNumber: p.play_number ?? p.playNumber ?? i + 1,
            sortOrder: i + 1,
            breakdown: p.breakdown ?? {},
            sources: Object.fromEntries(
              Object.entries(p.sources ?? {}).map(([ang, s]: [string, any]) => [
                ang,
                {
                  id: `ang-${Date.now()}-${ang}`,
                  angleCode: ang,
                  sourceMode: s.source_mode ?? s.sourceMode ?? 'CLIP_FILE',
                  s3Key: s.s3Key ?? s.file ?? '',
                  fileName: s.file ?? s.fileName ?? 'clip.mp4',
                  fileSizeBytes: s.fileSizeBytes ?? 0,
                  startMs: s.start_ms ?? s.startMs ?? 0,
                  endMs: s.end_ms ?? s.endMs ?? 12000,
                  offsetMs: s.offset_ms ?? s.offsetMs ?? null,
                },
              ])
            ),
          });
        }
        return jsonRes({ reelId, accessId: neuReel.accessId }, 201);
      }

      // Reel Freigabe-Basis
      const shareMatch = pfad.match(/^\/(?:space\/)?reels\/([^/]+)\/sharing$/);
      if (method === 'PATCH' && shareMatch) {
        const reelId = decodeURIComponent(shareMatch[1]);
        const target = speicher.reels.find((r) => r.id === reelId);
        if (!target) return jsonRes({ fehler: 'Nicht gefunden.' }, 404);
        target.shareScope = (body.shareScope as ReelShareScope) ?? target.shareScope ?? 'SPACE_MEMBERS';
        if (Array.isArray(body.allowedTags)) target.allowedTags = body.allowedTags;
        target.updatedAt = new Date().toISOString();
        return jsonRes({ ok: true, refCount: target.refCount ?? 1 });
      }

      // Direkte Video-Shares (Hybrid)
      const directSharesMatch = pfad.match(/^\/reels\/([^/]+)\/shares$/);
      if (directSharesMatch) {
        const reelId = decodeURIComponent(directSharesMatch[1]);
        if (method === 'GET') {
          return jsonRes({ shares: speicher.videoShares.filter((s) => s.reelId === reelId) });
        }
        if (method === 'POST') {
          const neu: VideoShareEintrag = {
            id: `vsh-${Date.now()}`,
            reelId,
            targetScope: body.targetScope,
            targetLabel: body.targetLabel ?? null,
            permissions: Array.isArray(body.permissions) ? body.permissions : ['video:view'],
            allowedFields: Array.isArray(body.allowedFields) ? body.allowedFields : null,
            expiresAt: body.expiresAt ?? null,
            coreGrantId: `grant-${Date.now()}`,
            grantedByUserId: DEMO_USER.uuid,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          };
          speicher.videoShares = [
            neu,
            ...speicher.videoShares.filter(
              (s) => !(s.reelId === reelId && s.targetScope === neu.targetScope)
            ),
          ];
          return jsonRes({ share: neu }, 201);
        }
      }
      const directShareItemMatch = pfad.match(/^\/reels\/([^/]+)\/shares\/([^/]+)$/);
      if (directShareItemMatch && method === 'DELETE') {
        const shareId = decodeURIComponent(directShareItemMatch[2]);
        speicher.videoShares = speicher.videoShares.filter((s) => s.id !== shareId);
        return jsonRes({ ok: true });
      }

      // Public Share Links
      const shareLinksMatch = pfad.match(/^\/reels\/([^/]+)\/share-links$/);
      if (shareLinksMatch) {
        const reelId = decodeURIComponent(shareLinksMatch[1]);
        if (method === 'GET') {
          return jsonRes({ links: speicher.shareLinks.filter((l) => l.reelId === reelId) });
        }
        if (method === 'POST') {
          const token = `demo_${Date.now().toString(36)}`;
          const tage = Math.min(90, Math.max(1, Number(body.expiresInDays) || 14));
          const expiresAt = new Date(Date.now() + tage * 86400 * 1000).toISOString();
          const neu = {
            id: `sl-${Date.now()}`,
            reelId,
            label: String(body.label ?? 'Public Share'),
            token,
            allowedFields: Array.isArray(body.allowedFields) ? body.allowedFields : null,
            includeMetadata: body.includeMetadata !== false,
            expiresAt,
            revokedAt: null,
            createdAt: new Date().toISOString(),
          };
          speicher.shareLinks.unshift(neu);
          return jsonRes(
            {
              id: neu.id,
              token,
              publicPath: `/public/video-share/${token}`,
              expiresAt,
              includeMetadata: neu.includeMetadata,
            },
            201
          );
        }
      }

      // Reel Details / Update / Delete
      const reelMatch = pfad.match(/^\/(?:space\/)?reels\/([^/]+)$/);
      if (reelMatch) {
        const reelId = decodeURIComponent(reelMatch[1]);
        if (method === 'GET') {
          if (istDemoReelId(reelId)) {
            return jsonRes(erstelleDemoReelDetail(curWsId, ownerScopeStr));
          }
          const reel = speicher.reels.find((r) => r.id === reelId);
          if (!reel) return jsonRes({ fehler: 'Nicht gefunden.' }, 404);
          const filteredTel = speicher.telestrations
            .filter((t) => t.reelId === reelId)
            .map((t) => ({
              ...t,
              elements: filtereTelestrationElementeFuerBenutzer(
                t.elements,
                curRolle,
                curTags,
                sharingKonfig.enabled,
                DEMO_USER.uuid
              ),
            }))
            .filter((t) => istStaff || t.elements.length > 0);
          const filteredNotizen = speicher.notizen.filter(
            (n) =>
              n.reelId === reelId &&
              istAnmerkungFuerBenutzerSichtbar(
                n.visibility,
                curRolle,
                curTags,
                sharingKonfig.enabled,
                n.authorUuid,
                DEMO_USER.uuid
              )
          );
          return jsonRes({
            reel: {
              ...reel,
              accessMode: 'OWNER',
              canEdit: !curRo && (istAdmin || istStaff),
              canManageSharing: !curRo && (istAdmin || istStaff),
            },
            plays: speicher.plays.filter((p) => p.reelId === reelId),
            telestrations: filteredTel,
            notes: filteredNotizen,
          });
        }
        if (method === 'PATCH') {
          speicher.reels = speicher.reels.map((r) =>
            r.id === reelId
              ? {
                  ...r,
                  ...(body.title ? { title: String(body.title) } : {}),
                  ...(body.category ? { category: body.category } : {}),
                  ...(body.eventDate ? { eventDate: String(body.eventDate) } : {}),
                  ...(body.season ? { saison: String(body.season) } : {}),
                  ...(body.eventUri !== undefined ? { eventUri: body.eventUri } : {}),
                  ...(body.visibility ? { visibility: normalisiereSichtbarkeit(body.visibility) } : {}),
                  updatedAt: new Date().toISOString(),
                }
              : r
          );
          return jsonRes({ ok: true });
        }
        if (method === 'DELETE') {
          speicher.reels = speicher.reels.filter((r) => r.id !== reelId);
          speicher.plays = speicher.plays.filter((p) => p.reelId !== reelId);
          return jsonRes({ ok: true, refCount: 0 });
        }
      }

      // Telestrations & Notizen
      const telMatch = pfad.match(/^\/plays\/([^/]+)\/telestrations$/);
      if (telMatch && method === 'PUT') {
        const playId = decodeURIComponent(telMatch[1]);
        const frameIndex = Number(body.frameIndex) || 0;
        const angleCode = String(body.angleCode ?? 'SIDELINE');
        speicher.telestrations = speicher.telestrations.filter(
          (t) => !(t.playId === playId && t.angleCode === angleCode && t.frameIndex === frameIndex)
        );
        if (Array.isArray(body.elements) && body.elements.length > 0) {
          speicher.telestrations.push({
            id: `tel-${Date.now()}`,
            reelId: body.reelId,
            playId,
            angleCode,
            frameIndex,
            elements: body.elements,
            authorUuid: DEMO_USER.uuid,
            authorName: DEMO_USER.vollerName,
            updatedAt: new Date().toISOString(),
          });
        }
        return jsonRes({ ok: true });
      }

      const playNotesMatch = pfad.match(/^\/plays\/([^/]+)\/notes$/);
      if (playNotesMatch && method === 'POST') {
        const playId = decodeURIComponent(playNotesMatch[1]);
        const id = `note-${Date.now()}`;
        speicher.notizen.push({
          id,
          reelId: body.reelId,
          playId,
          angleCode: body.angleCode ?? 'SIDELINE',
          frameIndex: Number(body.frameIndex) || 0,
          text: String(body.text ?? ''),
          status: body.status ?? 'PUBLISHED',
          cornerPosition: body.cornerPosition ?? 'top-right',
          visibility: normalisiereSichtbarkeit(body.visibility ?? 'ALL_MEMBERS'),
          color: body.color,
          authorUuid: DEMO_USER.uuid,
          authorName: DEMO_USER.vollerName,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        });
        return jsonRes({ id }, 201);
      }

      const csvImportMatch = pfad.match(/^\/reels\/([^/]+)\/breakdown-import$/);
      if (method === 'POST' && csvImportMatch) {
        const reelId = decodeURIComponent(csvImportMatch[1]);
        const patches: Array<{ playId?: string; playNumber: number; breakdown: PlayBreakdownDaten }> =
          Array.isArray(body.playPatches) ? body.playPatches : [];
        let updatedPlays = 0;
        for (const patch of patches) {
          const zielPlay = speicher.plays.find(
            (p) =>
              p.reelId === reelId &&
              (patch.playId ? p.id === patch.playId : p.playNumber === patch.playNumber)
          );
          if (zielPlay) {
            zielPlay.breakdown = { ...zielPlay.breakdown, ...(patch.breakdown ?? {}) };
            updatedPlays += 1;
          }
        }
        return jsonRes({ ok: true, updatedPlays, addedFields: 0 });
      }

      // Schema & Playlists
      if (method === 'GET' && pfad === '/schema') return jsonRes({ schema });
      if (method === 'PUT' && pfad === '/schema') {
        speicher.schemaByScope[curWsId] = {
          ...schema,
          ...body,
          updatedAt: new Date().toISOString(),
        };
        return jsonRes({ schema: speicher.schemaByScope[curWsId] });
      }
      if (method === 'GET' && pfad === '/playlists') {
        return jsonRes({ playlists: speicher.playlists.filter((p) => p.teamId === curWsId) });
      }
      if (method === 'POST' && pfad === '/playlists') {
        const id = `pl-${Date.now()}`;
        speicher.playlists.unshift({
          id,
          teamId: curWsId,
          ...body,
          createdBy: DEMO_USER.uuid,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        });
        return jsonRes({ id }, 201);
      }

      return jsonRes({ ok: true });
    },
    [speicher]
  );

  const laufzeitCtx: PluginLaufzeitKontext = useMemo(
    () => ({
      pluginId: plugin.manifest.id,
      activeScope,
      space: aktiverSpace,
      spaceBreadcrumbs: aktiverSpace
        ? [
            {
              id: aktiverSpace.id,
              name: aktiverSpace.name,
              slug: aktiverSpace.slug,
              kind: aktiverSpace.kind,
              depth: aktiverSpace.depth,
            },
          ]
        : [],
      effectiveRole,
      userTags,
      memberSpaces,
      isReadOnly,
      lockInfo:
        aktiverSpace?.status === 'LOCKED'
          ? {
              ownerNode: aktiverSpace.lockOwnerNode ?? 'sync-node-eu-1',
              expiresAt: aktiverSpace.lockExpiresAt ?? null,
            }
          : null,
      user: DEMO_USER,
      locale: 'de',
      activeView: aktiveRoute,
      apiBaseUrl: istUserScope
        ? `/api/v3/plugins/${plugin.manifest.id}/me`
        : `/api/v3/plugins/${plugin.manifest.id}/spaces/${aktiverSpace!.id}`,
      apiFetch,
      navigateToView: (segment: string) => {
        setAnsicht('plugin');
        setAktiveRoute(segment);
      },
      navigateToUri: (uri: string) => {
        if (uri.startsWith('sideline://video/reel/')) {
          const id = uri.slice('sideline://video/reel/'.length);
          setAnsicht('plugin');
          setAktiveRoute(`film-room?reelId=${encodeURIComponent(id)}`);
          return true;
        }
        if (uri.startsWith('sideline://video/clip/')) {
          const id = uri.slice('sideline://video/clip/'.length);
          setAnsicht('plugin');
          setAktiveRoute(`film-room?clipId=${encodeURIComponent(id)}`);
          return true;
        }
        return false;
      },
    }),
    [
      activeScope,
      aktiverSpace,
      effectiveRole,
      userTags,
      memberSpaces,
      isReadOnly,
      aktiveRoute,
      istUserScope,
      apiFetch,
    ]
  );

  const settingsProps: PluginSettingsPanelProps = useMemo(
    () => ({
      panelId:
        settingsZiel === 'account'
          ? 'video-hotkeys'
          : settingsZiel === 'space'
            ? 'video-schema'
            : 'video-storage',
      target: settingsZiel,
      space: aktiverSpace,
      user: DEMO_USER,
      locale: 'de',
      apiFetch,
      onContextRefresh: async () => undefined,
    }),
    [settingsZiel, aktiverSpace, apiFetch]
  );

  const sidebarGroups = plugin.manifest.navigation?.sidebarGroups ?? [];
  const HauptAnsicht = plugin.HauptAnsicht;
  const SettingsPanel = plugin.SettingsPanel;
  const EntitySlotComp = plugin.EntitySlot;
  const EntityEmbedComp = plugin.EntityEmbed;
  const OeffentlicheAnsicht = plugin.OeffentlicheAnsicht;

  return (
    <div
      data-theme={themeModus}
      className="min-h-screen bg-sl-canvas text-sl-primary flex flex-col"
    >
      <header className="sticky top-0 z-30 border-b border-sl-border bg-sl-topbar/95 backdrop-blur-sm">
        <div className="mx-auto flex h-14 max-w-[1600px] items-center justify-between gap-4 px-5">
          <div className="flex items-center gap-2.5 shrink-0">
            <span className="font-display text-base font-bold text-sl-heading">
              Sideline<span className="text-sl-accent">OS</span>
            </span>
            <span className="text-sl-border-strong">/</span>
            <span className="text-xs font-medium text-sl-muted">
              {plugin.manifest.name} (v{plugin.manifest.version} · SDK v{plugin.manifest.sdkVersion})
            </span>
          </div>

          <div className="flex items-center gap-2 flex-wrap justify-end">
            <button
              type="button"
              onClick={() => setZeroStorageModus((v) => !v)}
              className={`rounded-md border px-2.5 py-1 text-xs font-medium whitespace-nowrap ${
                zeroStorageModus
                  ? 'border-sl-accent bg-sl-accent/15 text-sl-accent'
                  : 'border-sl-border bg-sl-surface text-sl-heading hover:bg-sl-elevated'
              }`}
            >
              {zeroStorageModus ? 'Zero-Storage: Aktiv' : 'Zero-Storage: Aus'}
            </button>
            <button
              type="button"
              onClick={() => setThemeModus((m) => (m === 'light' ? 'dark' : 'light'))}
              className="rounded-md border border-sl-border bg-sl-surface px-2.5 py-1 text-xs font-medium text-sl-heading hover:bg-sl-elevated whitespace-nowrap"
            >
              {themeModus === 'light' ? 'Hell' : 'Dunkel'}
            </button>
            <select
              aria-label="Scope / Space wählen"
              value={scopeAuswahl}
              onChange={(e) => setScopeAuswahl(e.target.value)}
              className="rounded-md border border-sl-border bg-sl-surface px-2.5 py-1 text-xs text-sl-heading"
            >
              <option value="__USER__">Mein Bereich (User-Scope)</option>
              {DEMO_SPACES.map((s) => (
                <option key={s.id} value={s.id}>
                  Space: {s.name}
                  {s.status !== 'ACTIVE' ? ` (${s.status})` : ''}
                </option>
              ))}
            </select>

            {!istUserScope && (
              <select
                aria-label="Space-Rolle testen"
                value={rolle}
                onChange={(e) => setRolle(e.target.value as SpaceRolle)}
                className="rounded-md border border-sl-border bg-sl-surface px-2.5 py-1 text-xs text-sl-heading"
              >
                <option value="SPACE_ADMIN">Space-Admin</option>
                <option value="STAFF">Staff / Trainer</option>
                <option value="MEMBER">Mitglied</option>
                <option value="GUEST">Gast (Read-Only)</option>
              </select>
            )}

            {!istUserScope && rolle === 'MEMBER' && (
              <select
                aria-label="Space-Tags testen"
                value={tagPreset}
                onChange={(e) => setTagPreset(e.target.value as typeof tagPreset)}
                className="rounded-md border border-sl-border bg-sl-surface px-2.5 py-1 text-xs text-sl-heading"
              >
                <option value="Angriff">Tag: Angriff</option>
                <option value="Abwehr">Tag: Abwehr</option>
                <option value="Torhüter">Tag: Torhüter</option>
                <option value="ALL">Alle Tags</option>
                <option value="NONE">Keine Tags</option>
              </select>
            )}
          </div>
        </div>
      </header>

      <div className="mx-auto flex w-full max-w-[1600px] flex-1">
        <aside className="hidden w-56 shrink-0 border-r border-sl-border bg-sl-surface/40 p-4 md:flex md:flex-col md:gap-5">
          {sidebarGroups.map((gruppe) => {
            const sichtbareItems = gruppe.items.filter((item) => {
              if (
                item.requiredRoles?.length &&
                (!effectiveRole || !item.requiredRoles.includes(effectiveRole))
              ) {
                return false;
              }
              return true;
            });
            if (sichtbareItems.length === 0) return null;
            return (
              <div key={gruppe.id} className="space-y-1">
                <div className="px-2.5 text-[10px] font-semibold uppercase tracking-wider text-sl-muted">
                  {gruppe.label}
                </div>
                {sichtbareItems.map((item) => {
                  const aktiv = ansicht === 'plugin' && aktiveRoute === item.routeSegment;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setAnsicht('plugin');
                        setAktiveRoute(item.routeSegment);
                      }}
                      className={`w-full rounded-md px-2.5 py-1.5 text-left text-xs font-medium transition-colors ${
                        aktiv
                          ? 'bg-sl-accent/15 text-sl-accent'
                          : 'text-sl-primary hover:bg-sl-elevated hover:text-sl-heading'
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            );
          })}

          <div className="space-y-1 border-t border-sl-border pt-4">
            <div className="px-2.5 text-[10px] font-semibold uppercase tracking-wider text-sl-muted">
              Embeds &amp; Slots
            </div>
            <button
              type="button"
              onClick={() => setAnsicht('entity-embed')}
              className={`w-full rounded-md px-2.5 py-1.5 text-left text-xs font-medium transition-colors ${
                ansicht === 'entity-embed'
                  ? 'bg-sl-accent/15 text-sl-accent'
                  : 'text-sl-primary hover:bg-sl-elevated hover:text-sl-heading'
              }`}
            >
              Entity-Embeds (4 Modi)
            </button>
            <button
              type="button"
              onClick={() => setAnsicht('event-slot')}
              className={`w-full rounded-md px-2.5 py-1.5 text-left text-xs font-medium transition-colors ${
                ansicht === 'event-slot'
                  ? 'bg-sl-accent/15 text-sl-accent'
                  : 'text-sl-primary hover:bg-sl-elevated hover:text-sl-heading'
              }`}
            >
              Termin-Slot „Videos“
            </button>
          </div>

          <div className="space-y-1 border-t border-sl-border pt-4">
            <div className="px-2.5 text-[10px] font-semibold uppercase tracking-wider text-sl-muted">
              Einstellungen
            </div>
            {(
              [
                ['account', 'Account: Hotkeys'],
                ['space', 'Space: Schema & Tags'],
                ['system', 'System: Multi-Pool'],
              ] as const
            ).map(([ziel, label]) => (
              <button
                key={ziel}
                type="button"
                onClick={() => {
                  setSettingsZiel(ziel);
                  setAnsicht('settings');
                }}
                className={`w-full rounded-md px-2.5 py-1.5 text-left text-xs font-medium transition-colors ${
                  ansicht === 'settings' && settingsZiel === ziel
                    ? 'bg-sl-accent/15 text-sl-accent'
                    : 'text-sl-primary hover:bg-sl-elevated hover:text-sl-heading'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </aside>

        <main className="min-w-0 flex-1 p-5">
          {ansicht === 'share' && shareToken && OeffentlicheAnsicht ? (
            <div className="space-y-3">
              <button
                type="button"
                onClick={() => {
                  setShareToken(null);
                  setAnsicht('plugin');
                }}
                className="rounded border border-sl-border bg-sl-surface px-3 py-1 text-xs text-sl-heading"
              >
                Zurück zur Vorschau
              </button>
              <OeffentlicheAnsicht token={shareToken} locale="de" />
            </div>
          ) : ansicht === 'entity-embed' && EntityEmbedComp ? (
            <div className="mx-auto max-w-5xl space-y-6">
              <div className="rounded-xl border border-sl-border bg-sl-surface p-4">
                <div className="text-xs font-semibold text-sl-accent">
                  SDK v3.0 Entity-Embed Vorschau (Säule 1)
                </div>
                <p className="mt-1 text-xs text-sl-muted">
                  Demonstriert Chip, Karte, Preset, Inline-Embed und Stage-Live-Sync.
                </p>
              </div>

              <div className="space-y-2">
                <div className="text-xs font-semibold text-sl-heading">1. Chip-Modus</div>
                <div className="flex flex-wrap gap-2">
                  <EntityEmbedComp
                    uri="sideline://video/reel/demo-sample-reel"
                    entityType="reel"
                    entityId="demo-sample-reel"
                    kind="item"
                    mode="chip"
                    resolved={{
                      uri: 'sideline://video/reel/demo-sample-reel',
                      pluginId: 'video',
                      entityType: 'reel',
                      id: 'demo-sample-reel',
                      kind: 'item',
                      accessible: true,
                      title: 'Demo-Spiel vs. Berlin Rebels',
                      badge: 'Spiel',
                      routeSegment: 'film-room?reelId=demo-sample-reel',
                    }}
                    ctx={laufzeitCtx}
                  />
                  <EntityEmbedComp
                    uri="sideline://video/reel/secret-reel"
                    entityType="reel"
                    entityId="secret-reel"
                    kind="item"
                    mode="chip"
                    resolved={{
                      uri: 'sideline://video/reel/secret-reel',
                      pluginId: 'video',
                      entityType: 'reel',
                      id: 'secret-reel',
                      kind: 'item',
                      accessible: false,
                      title: 'Geschützter Inhalt',
                      unavailableReason: 'FORBIDDEN',
                    }}
                    ctx={laufzeitCtx}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-sl-heading">2. Card-Modus (Reel)</div>
                  <EntityEmbedComp
                    uri="sideline://video/reel/demo-sample-reel"
                    entityType="reel"
                    entityId="demo-sample-reel"
                    kind="item"
                    mode="card"
                    resolved={{
                      uri: 'sideline://video/reel/demo-sample-reel',
                      pluginId: 'video',
                      entityType: 'reel',
                      id: 'demo-sample-reel',
                      kind: 'item',
                      accessible: true,
                      title: 'Demo-Spiel vs. Berlin Rebels',
                      subtitle: 'Spiel · 2026-11-14 · 3 Spielzüge',
                      badge: 'Spiel',
                      routeSegment: 'film-room?reelId=demo-sample-reel',
                      summaryFields: [
                        { label: 'Datum', value: '2026-11-14' },
                        { label: 'Kategorie', value: 'Spiel' },
                        { label: 'Spielzüge', value: '3' },
                        { label: 'Winkel', value: 'SIDELINE' },
                      ],
                    }}
                    ctx={laufzeitCtx}
                  />
                </div>

                <div className="space-y-2">
                  <div className="text-xs font-semibold text-sl-heading">
                    3. Preset-Card (latest-edited-video)
                  </div>
                  <EntityEmbedComp
                    uri="sideline://video/preset/latest-edited-video"
                    entityType="preset"
                    entityId="latest-edited-video"
                    kind="preset"
                    mode="card"
                    subjectMode="space"
                    resolved={{
                      uri: 'sideline://video/preset/latest-edited-video',
                      pluginId: 'video',
                      entityType: 'preset',
                      id: 'latest-edited-video',
                      kind: 'preset',
                      accessible: true,
                      title: speicher.reels[0]?.title ?? 'Noch kein Video vorhanden',
                      subtitle: speicher.reels[0]
                        ? `Zuletzt bearbeitet · ${speicher.reels[0].eventDate}`
                        : 'Lade ein Video hoch, damit es hier direkt angezeigt wird.',
                      badge: 'Video',
                      routeSegment: speicher.reels[0]
                        ? `film-room?reelId=${encodeURIComponent(speicher.reels[0].id)}`
                        : 'upload',
                    }}
                    ctx={laufzeitCtx}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-sl-heading">
                    4a. Stage-Modus (Presenter)
                  </div>
                  <EntityEmbedComp
                    uri="sideline://video/reel/demo-sample-reel"
                    entityType="reel"
                    entityId={speicher.reels[0]?.id ?? 'demo-sample-reel'}
                    kind="item"
                    mode="stage"
                    liveSession={{
                      sessionId: 'demo-room-1',
                      role: 'presenter',
                      state: stageSyncState,
                      onStateChange: (patch) =>
                        setStageSyncState((prev) => ({ ...prev, ...patch })),
                    }}
                    ctx={laufzeitCtx}
                  />
                </div>
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-sl-heading">
                    4b. Stage-Modus (Spectator Live-Sync)
                  </div>
                  <EntityEmbedComp
                    uri="sideline://video/reel/demo-sample-reel"
                    entityType="reel"
                    entityId={speicher.reels[0]?.id ?? 'demo-sample-reel'}
                    kind="item"
                    mode="stage"
                    liveSession={{
                      sessionId: 'demo-room-1',
                      role: 'spectator',
                      state: stageSyncState,
                    }}
                    ctx={laufzeitCtx}
                  />
                </div>
              </div>
            </div>
          ) : ansicht === 'event-slot' && EntitySlotComp ? (
            <div className="mx-auto max-w-4xl space-y-4">
              <div className="rounded-xl border border-sl-border bg-sl-surface p-4">
                <div className="text-xs font-semibold text-sl-accent">
                  Simulierter Kalender-Termin ({DEMO_EVENT_URI})
                </div>
                <h1 className="mt-1 text-lg font-bold text-sl-heading">
                  Heimspiel vs. Berlin Rebels
                </h1>
              </div>
              <EntitySlotComp
                slotId="event-videos"
                entityType="event"
                entityUri={DEMO_EVENT_URI}
                entityMeta={{ title: 'Heimspiel vs. Berlin Rebels', date: '2026-11-14' }}
                ctx={laufzeitCtx}
              />
            </div>
          ) : ansicht === 'settings' && SettingsPanel ? (
            <SettingsPanel {...settingsProps} />
          ) : HauptAnsicht ? (
            <HauptAnsicht ctx={laufzeitCtx} />
          ) : null}
        </main>
      </div>
    </div>
  );
}
