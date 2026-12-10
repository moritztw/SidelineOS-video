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
    saison: '2026',
    title: 'Beispielspiel · Demo-Analyse (Schreibgeschützt)',
    category: 'GAME',
    eventDate: '2026-09-12',
    visibility: 'ALL_MEMBERS',
    angles: ['SIDELINE'],
    playCount: 2,
    shareScope: 'PRIVATE_ADMIN',
    accessMode: 'READ_ONLY',
    canEdit: false,
    canManageSharing: false,
    canDelete: false,
    ownerScope,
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
      frameIndex: 25,
      authorUuid: 'system-demo',
      authorName: 'SidelineOS Demo',
      updatedAt: reel.updatedAt,
      elements: [
        {
          id: 'demo-el-arrow-1',
          type: 'arrow',
          color: '#F59E0B',
          strokeWidth: 0.0032,
          visibility: 'ALL_MEMBERS',
          authorName: 'SidelineOS Demo',
          start: { x: 0.42, y: 0.22 },
          end: { x: 0.65, y: 0.41 },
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
      frameIndex: 25,
      text: 'Demo-Hinweis: Nutze Pfeiltasten für 25-fps-Einzelbilder und teste Breakdown & Telestration.',
      status: 'PUBLISHED',
      visibility: 'ALL_MEMBERS',
      color: '#F59E0B',
      cornerPosition: 'top-right',
      authorUuid: 'system-demo',
      authorName: 'SidelineOS Demo',
      createdAt: reel.createdAt,
      updatedAt: reel.updatedAt,
    },
  ];

  return { reel, plays, telestrations, notes };
}

let gecachteDemoBlobUrl: string | null = null;
let laufenderDemoLadevorgang: Promise<string> | null = null;

/**
 * Lädt die statisch gebündelte Demo-MP4 relativ zum Plugin-Bundle und stellt sie als
 * lokale `video/mp4`-Blob-URL bereit (sofortiges 25-fps-Scrubbing ohne Range-Abhängigkeit).
 */
export async function loeseDemoVideoBlobUrlAuf(): Promise<string> {
  if (gecachteDemoBlobUrl) return gecachteDemoBlobUrl;
  if (laufenderDemoLadevorgang) return laufenderDemoLadevorgang;

  laufenderDemoLadevorgang = (async () => {
    const kandidaten: string[] = [];
    try {
      kandidaten.push(new URL('./assets/demo-sample.mp4', import.meta.url).href);
    } catch {
      // Fallback unten
    }
    kandidaten.push('/src/assets/demo-sample.mp4', '/assets/demo-sample.mp4');

    for (const url of kandidaten) {
      try {
        const res = await fetch(url);
        if (!res.ok) continue;
        const buf = await res.arrayBuffer();
        if (buf.byteLength < 256) continue;
        const blob = new Blob([buf], { type: 'video/mp4' });
        gecachteDemoBlobUrl = URL.createObjectURL(blob);
        return gecachteDemoBlobUrl;
      } catch {
        // Nächsten Kandidaten probieren
      }
    }
    throw new Error('Statisches Demo-Video konnte nicht aus dem Plugin-Bundle geladen werden.');
  })();

  try {
    return await laufenderDemoLadevorgang;
  } finally {
    laufenderDemoLadevorgang = null;
  }
}
