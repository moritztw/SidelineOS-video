import type {
  CoachNotiz,
  FrameTelestration,
  PlayEintrag,
  VideoOwnerScope,
  VideoReelEintrag,
} from '../types/video';

export const DEMO_REEL_ID = 'demo-sideline-sample';
export const DEMO_STREAM_SENTINEL = 'demo://bundle/demo-sample.mp4';

export function istDemoReelId(reelId: string | null | undefined): boolean {
  return reelId === DEMO_REEL_ID;
}

export function erstelleDemoReelUebersicht(
  scopeId: string,
  ownerScope: VideoOwnerScope
): VideoReelEintrag {
  const stand = '2026-09-12T14:00:00.000Z';
  return {
    id: DEMO_REEL_ID,
    accessId: `demo-acc-${scopeId}`,
    teamId: scopeId,
    spaceId: scopeId,
    saison: '2026',
    title: 'Beispielspiel · Demo-Analyse (Schreibgeschützt)',
    category: 'GAME',
    eventDate: '2026-09-12',
    eventUri: null,
    storageNodeId: 'demo',
    visibility: 'ALL_MEMBERS',
    angles: ['SIDELINE'],
    playCount: 2,
    shareScope: 'PRIVATE_ADMIN',
    accessMode: 'READ_ONLY',
    canEdit: false,
    canManageSharing: false,
    canDelete: false,
    ownerScope,
    ownerSpaceId: ownerScope.startsWith('space:') ? ownerScope.slice(6) : null,
    ownerTeamId: null,
    createdByUserId: 'system-demo',
    effectivePermissions: ['video:view'],
    isDemo: true,
    refCount: 1,
    totalSizeBytes: 0,
    createdBy: 'system-demo',
    createdAt: stand,
    updatedAt: stand,
  };
}

export function erstelleDemoReelDetail(
  scopeId: string,
  ownerScope: VideoOwnerScope
): {
  reel: VideoReelEintrag;
  plays: PlayEintrag[];
  telestrations: FrameTelestration[];
  notes: CoachNotiz[];
} {
  const reel = erstelleDemoReelUebersicht(scopeId, ownerScope);
  const plays: PlayEintrag[] = [
    {
      id: 'demo-play-1',
      reelId: DEMO_REEL_ID,
      playNumber: 1,
      sortOrder: 1,
      breakdown: {
        odk: 'O',
        play_number: 1,
        down: 1,
        distance: 10,
        yard_line: -25,
        off_form: 'Trips Right',
        off_play: 'Quick Slant',
        def_front: 'Cover 3',
        result: 'Complete',
        gn_ls: 11,
      },
      sources: {
        SIDELINE: {
          id: 'demo-ang-1',
          angleCode: 'SIDELINE',
          sourceMode: 'TIME_SLICE',
          s3Key: 'demo/demo-sample.mp4',
          fileName: 'demo-sample.mp4',
          fileSizeBytes: 0,
          startMs: 0,
          endMs: 3000,
          offsetMs: 0,
          streamUrl: DEMO_STREAM_SENTINEL,
        },
      },
    },
    {
      id: 'demo-play-2',
      reelId: DEMO_REEL_ID,
      playNumber: 2,
      sortOrder: 2,
      breakdown: {
        odk: 'O',
        play_number: 2,
        down: 1,
        distance: 10,
        yard_line: -36,
        off_form: 'Singleback',
        off_play: 'Outside Zone R',
        def_front: '4-3 Over',
        result: 'Rush',
        gn_ls: 9,
      },
      sources: {
        SIDELINE: {
          id: 'demo-ang-2',
          angleCode: 'SIDELINE',
          sourceMode: 'TIME_SLICE',
          s3Key: 'demo/demo-sample.mp4',
          fileName: 'demo-sample.mp4',
          fileSizeBytes: 0,
          startMs: 3000,
          endMs: 6000,
          offsetMs: 0,
          streamUrl: DEMO_STREAM_SENTINEL,
        },
      },
    },
  ];

  const telestrations: FrameTelestration[] = [
    {
      id: 'demo-tel-1',
      reelId: DEMO_REEL_ID,
      playId: 'demo-play-1',
      angleCode: 'SIDELINE',
      frameIndex: 12,
      authorUuid: 'system-demo',
      authorName: 'SidelineOS Demo',
      updatedAt: reel.updatedAt,
      elements: [
        {
          id: 'demo-el-1',
          type: 'arrow',
          start: { x: 0.28, y: 0.64 },
          end: { x: 0.68, y: 0.36 },
          color: '#F59E0B',
          strokeWidth: 0.0045,
          visibility: 'ALL_MEMBERS',
          authorUuid: 'system-demo',
          authorName: 'SidelineOS Demo',
        },
        {
          id: 'demo-el-2',
          type: 'circle',
          center: { x: 0.68, y: 0.36 },
          radiusX: 0.06,
          radiusY: 0.08,
          color: '#38BDF8',
          strokeWidth: 0.004,
          visibility: 'ALL_MEMBERS',
          authorUuid: 'system-demo',
          authorName: 'SidelineOS Demo',
        },
      ],
    },
  ];

  const notes: CoachNotiz[] = [
    {
      id: 'demo-note-1',
      reelId: DEMO_REEL_ID,
      playId: 'demo-play-1',
      angleCode: 'SIDELINE',
      frameIndex: 12,
      text: 'Demo-Beispielnotiz: Zeichnungen, Linienstärke und Frame-Navigation lassen sich hier direkt testen. Änderungen bleiben im Demo-Modus temporär.',
      status: 'PUBLISHED',
      visibility: 'ALL_MEMBERS',
      color: '#F59E0B',
      cornerPosition: 'top-left',
      authorUuid: 'system-demo',
      authorName: 'SidelineOS Demo',
      createdAt: reel.createdAt,
      updatedAt: reel.updatedAt,
    },
  ];

  return { reel, plays, telestrations, notes };
}

let cachedDemoBlobUrl: string | null = null;
let cachedDemoLadePromise: Promise<string> | null = null;

/**
 * Lädt das statisch mitgelieferte MP4-Beispielvideo (`dist/assets/demo-sample.mp4`)
 * relativ zum geladenen Plugin-Modul als lokalen `video/mp4` Blob-URL.
 */
export async function loeseDemoVideoBlobUrlAuf(): Promise<string> {
  if (cachedDemoBlobUrl) return cachedDemoBlobUrl;
  if (cachedDemoLadePromise) return cachedDemoLadePromise;

  cachedDemoLadePromise = (async () => {
    const kandidaten = [
      new URL('./assets/demo-sample.mp4', import.meta.url).toString(),
      '/assets/demo-sample.mp4',
    ];
    for (const url of kandidaten) {
      try {
        const res = await fetch(url);
        if (!res.ok) continue;
        const blob = await res.blob();
        if (blob.size > 0) {
          const mp4Blob = blob.type === 'video/mp4' ? blob : new Blob([blob], { type: 'video/mp4' });
          cachedDemoBlobUrl = URL.createObjectURL(mp4Blob);
          return cachedDemoBlobUrl;
        }
      } catch {
        // Nächsten Pfad probieren
      }
    }
    throw new Error('Demo-Video-Asset konnte nicht geladen werden.');
  })().finally(() => {
    cachedDemoLadePromise = null;
  });

  return cachedDemoLadePromise;
}
