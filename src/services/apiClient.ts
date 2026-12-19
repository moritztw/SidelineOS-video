import type {
  CopyScopeObjectsItem,
  CopyScopeObjectsResult,
  MigrateScopeObjectsResult,
  ObjectLocation,
  ScopePoolSummary,
  SpeicherStatus,
} from '@sidelineos/plugin-sdk';
import type {
  BenutzerVideoPraeferenzen,
  ClubReelUebersicht,
  ClubTeamInfo,
  CoachNotiz,
  FrameTelestration,
  PlayBreakdownDaten,
  PlayEintrag,
  PluginSaisonEintrag,
  PublicShareAnsichtDaten,
  PublicShareLinkInfo,
  QuellenModus,
  ReelAccessMode,
  ReelShareScope,
  ScopeSpeicherInfo,
  SichtbarkeitsStufe,
  SmartPlaylist,
  TaggingFeldKonfig,
  TeamTaggingSchema,
  TelestrationElement,
  VideoKategorie,
  VideoReelEintrag,
  VideoShareEintrag,
  VideoSharePermission,
} from '../types/video';

export type ApiFetchFn = (subPfad: string, init?: RequestInit) => Promise<Response>;

export class VideoApiError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly lockOwnerNode?: string;
  readonly lockExpiresAt?: string | null;

  constructor(
    message: string,
    status: number,
    code?: string,
    extra?: { lockOwnerNode?: string; lockExpiresAt?: string | null }
  ) {
    super(message);
    this.name = 'VideoApiError';
    this.status = status;
    this.code = code;
    this.lockOwnerNode = extra?.lockOwnerNode;
    this.lockExpiresAt = extra?.lockExpiresAt;
  }
}

async function parseJsonResponse<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as {
      fehler?: string;
      error?: string;
      code?: string;
      lockOwnerNode?: string;
      lockExpiresAt?: string | null;
    };
    const code = body.code;
    if (res.status === 413 || code === 'STORAGE_QUOTA_EXCEEDED') {
      throw new VideoApiError(
        body.fehler ??
          'Speicherlimit erreicht (HTTP 413). Bitte Speicher freigeben, einen anderen Pool wählen oder das Kontingent erhöhen.',
        413,
        'STORAGE_QUOTA_EXCEEDED'
      );
    }
    if (res.status === 423 || code === 'SPACE_LOCKED') {
      throw new VideoApiError(
        body.fehler ??
          'Dieser Space ist vorübergehend extern gesperrt (HTTP 423). Änderungen sind derzeit nicht möglich.',
        423,
        'SPACE_LOCKED',
        { lockOwnerNode: body.lockOwnerNode, lockExpiresAt: body.lockExpiresAt }
      );
    }
    if (res.status === 409 && (code === 'SPACE_ARCHIVED' || code === 'TEAM_ARCHIVED_READ_ONLY')) {
      throw new VideoApiError(
        body.fehler ?? 'Dieser Space ist archiviert (Nur-Lese-Modus). Änderungen sind gesperrt.',
        409,
        'SPACE_ARCHIVED'
      );
    }
    if (res.status === 409 && code === 'STORAGE_NODE_UNAVAILABLE') {
      throw new VideoApiError(
        body.fehler ?? 'Der gewählte Speicher-Pool ist aktuell nicht beschreibbar (DRAINING/READ_ONLY).',
        409,
        'STORAGE_NODE_UNAVAILABLE'
      );
    }
    if (res.status === 403 && code === 'STORAGE_NODE_SCOPE_MISMATCH') {
      throw new VideoApiError(
        body.fehler ?? 'Der gewählte Speicher-Pool gehört nicht zum aktiven Scope.',
        403,
        'STORAGE_NODE_SCOPE_MISMATCH'
      );
    }
    throw new VideoApiError(body.fehler ?? body.error ?? `HTTP ${res.status}`, res.status, code);
  }
  return (await res.json()) as T;
}

async function callApi<T>(apiFetch: ApiFetchFn, pfad: string, init: RequestInit = {}): Promise<T> {
  const cleanPath = pfad.startsWith('/') ? pfad : `/${pfad}`;
  const res = await apiFetch(cleanPath, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init.headers ?? {}),
    },
  });
  return parseJsonResponse<T>(res);
}

/**
 * SDK v3.0 API-Client: Nutzt ausschließlich das vom Core injizierte `ctx.apiFetch(subPfad, init)`
 * inklusive der Storage-Gateway-Subrouten (`/_storage/*`) sowie Plugin-Backend-Routen.
 */
export function erstelleVideoApi(apiFetch: ApiFetchFn) {
  return {
    // --- Saisons ---
    holeSaisons(): Promise<{ seasons: PluginSaisonEintrag[]; activeSeason: string }> {
      return callApi(apiFetch, '/seasons');
    },

    erstelleSaison(payload: {
      name: string;
      setActive?: boolean;
    }): Promise<{ season: PluginSaisonEintrag }> {
      return callApi(apiFetch, '/seasons', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },

    setzeAktiveSaison(seasonId: string): Promise<{ ok: boolean }> {
      return callApi(apiFetch, `/seasons/${encodeURIComponent(seasonId)}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: true }),
      });
    },

    // --- Speicher-Status, Multi-Pool-Ökosystem & 2-Ebenen-Migration ---
    holeStorageStatus(): Promise<{
      storageStatus: ScopeSpeicherInfo;
      isZeroStorageDemo: boolean;
    }> {
      return callApi(apiFetch, '/storage/status');
    },

    async holeStoragePools(): Promise<{ pools: ScopePoolSummary[] }> {
      try {
        const res = await callApi<{ pools?: ScopePoolSummary[] } | ScopePoolSummary[]>(
          apiFetch,
          '/_storage/pools'
        );
        return { pools: Array.isArray(res) ? res : (res.pools ?? []) };
      } catch {
        return callApi<{ pools: ScopePoolSummary[] }>(apiFetch, '/storage/pools').catch(() => ({
          pools: [],
        }));
      }
    },

    async holeStorageLocations(params?: {
      objectKeys?: string[];
      entityUri?: string;
      prefix?: string;
    }): Promise<{ locations: ObjectLocation[] }> {
      try {
        const res = await callApi<{ locations?: ObjectLocation[] } | ObjectLocation[]>(
          apiFetch,
          '/_storage/locations',
          {
            method: 'POST',
            body: JSON.stringify(params ?? {}),
          }
        );
        return { locations: Array.isArray(res) ? res : (res.locations ?? []) };
      } catch {
        return { locations: [] };
      }
    },

    migriereReelPool(
      reelId: string,
      payload: { targetNodeId: string; cleanupDelayMinutes?: number }
    ): Promise<{ ok: boolean; result: MigrateScopeObjectsResult; storageNodeId: string }> {
      return callApi(apiFetch, `/reels/${encodeURIComponent(reelId)}/storage/migrate`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },

    kopiereReelInScope(
      reelId: string,
      payload: {
        targetOwnerScope: `space:${string}` | `user:${string}`;
        targetNodeId?: string;
        targetTitle?: string;
        includeBreakdown?: boolean;
      }
    ): Promise<{
      ok: boolean;
      newReelId: string;
      copyResult: CopyScopeObjectsResult;
    }> {
      return callApi(apiFetch, `/reels/${encodeURIComponent(reelId)}/storage/copy-to-scope`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },

    /**
     * Direkter Aufruf des Core-Storage-Gateways (`/_storage/copy-to-scope`).
     * Vom Core ausdrücklich auch bei ARCHIVED (409) und LOCKED (423) Spaces als lesende Quelle erlaubt.
     */
    kopiereObjekteUeberGateway(payload: {
      targetOwnerScope: `space:${string}` | `user:${string}`;
      targetNodeId?: string;
      items: CopyScopeObjectsItem[];
    }): Promise<CopyScopeObjectsResult> {
      return callApi(apiFetch, '/_storage/copy-to-scope', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },

    // --- Reels (User- & Space-Scope inkl. Calendar-Event-Filter & Zero-Storage-Demo) ---
    holeReels(
      season: string,
      optionen?: { eventUri?: string }
    ): Promise<{
      reels: VideoReelEintrag[];
      storageStatus?: ScopeSpeicherInfo;
      isZeroStorageDemo?: boolean;
    }> {
      const qs = new URLSearchParams();
      if (season) qs.set('season', season);
      if (optionen?.eventUri) qs.set('eventUri', optionen.eventUri);
      return callApi(apiFetch, `/reels?${qs.toString()}`);
    },

    holeReelsFuerEvent(eventUri: string): Promise<{
      reels: VideoReelEintrag[];
      storageStatus?: ScopeSpeicherInfo;
      isZeroStorageDemo?: boolean;
    }> {
      return callApi(apiFetch, `/reels?season=ALL&eventUri=${encodeURIComponent(eventUri)}`);
    },

    holeReelDetails(reelId: string): Promise<{
      reel: VideoReelEintrag;
      plays: PlayEintrag[];
      telestrations: FrameTelestration[];
      notes: CoachNotiz[];
    }> {
      return callApi(apiFetch, `/reels/${encodeURIComponent(reelId)}`);
    },

    erstelleReel(payload: {
      bundle?: unknown;
      title?: string;
      category?: VideoKategorie;
      eventDate?: string;
      eventUri?: string | null;
      storageNodeId?: string;
      season?: string;
      visibility?: SichtbarkeitsStufe;
      allowedTags?: string[];
      shareScope?: ReelShareScope;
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
    }): Promise<{ reelId: string; accessId: string }> {
      return callApi(apiFetch, '/reels', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },

    holeClipDetails(clipId: string): Promise<{
      clipId: string;
      reelId: string;
      reel: Pick<VideoReelEintrag, 'id' | 'title' | 'category' | 'eventDate' | 'saison' | 'playCount' | 'angles' | 'storageNodeId'>;
      play: PlayEintrag;
    }> {
      return callApi(apiFetch, `/clips/${encodeURIComponent(clipId)}`);
    },

    aktualisiereReel(
      reelId: string,
      patch: {
        title?: string;
        category?: VideoKategorie;
        eventDate?: string;
        eventUri?: string | null;
        season?: string;
        visibility?: SichtbarkeitsStufe;
        allowedTags?: string[];
      }
    ): Promise<{ ok: boolean; updatedAt?: string }> {
      return callApi(apiFetch, `/reels/${encodeURIComponent(reelId)}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
    },

    importiereHudlCsvBulk(
      reelId: string,
      payload: {
        playPatches: Array<{
          playId?: string;
          playNumber: number;
          breakdown: PlayBreakdownDaten;
        }>;
        newCustomFields?: TaggingFeldKonfig[];
      }
    ): Promise<{ ok: boolean; updatedPlays: number; addedFields: number }> {
      return callApi(apiFetch, `/reels/${encodeURIComponent(reelId)}/breakdown-import`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },

    aktualisiereReelFreigabe(
      reelId: string,
      payload: {
        shareScope: ReelShareScope;
        allowedTags?: string[];
        clubWideAccessMode?: Exclude<ReelAccessMode, 'OWNER'>;
        sharedTeams?: Array<{
          teamId: string;
          teamName?: string;
          accessMode: Exclude<ReelAccessMode, 'OWNER'>;
          allowedFields?: string[] | null;
        }>;
      }
    ): Promise<{ ok: boolean; refCount: number }> {
      return callApi(apiFetch, `/reels/${encodeURIComponent(reelId)}/sharing`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
    },

    fuegeAngleHinzu(
      reelId: string,
      payload: {
        angleCode: string;
        mode: 'CLIPS' | 'FULL_TAPE';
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
      }
    ): Promise<{ ok: boolean; angleCode: string; assignedCount: number }> {
      return callApi(apiFetch, `/reels/${encodeURIComponent(reelId)}/angles`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },

    loescheReel(reelId: string): Promise<{ ok: boolean; refCount: number }> {
      return callApi(apiFetch, `/reels/${encodeURIComponent(reelId)}`, {
        method: 'DELETE',
      });
    },

    // --- Plays ---
    erstellePlay(
      reelId: string,
      payload: {
        playNumber: number;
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
      }
    ): Promise<{ id: string }> {
      return callApi(apiFetch, `/reels/${encodeURIComponent(reelId)}/plays`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },

    aktualisierePlay(
      playId: string,
      patch: {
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
      }
    ): Promise<{ ok: boolean }> {
      return callApi(apiFetch, `/plays/${encodeURIComponent(playId)}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
    },

    loeschePlay(playId: string): Promise<{ ok: boolean }> {
      return callApi(apiFetch, `/plays/${encodeURIComponent(playId)}`, {
        method: 'DELETE',
      });
    },

    // --- Telestrations & Notizen ---
    speichereTelestration(
      playId: string,
      payload: {
        reelId: string;
        angleCode: string;
        frameIndex: number;
        elements: TelestrationElement[];
      }
    ): Promise<{ ok: boolean; updatedAt: string }> {
      return callApi(apiFetch, `/plays/${encodeURIComponent(playId)}/telestrations`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
    },

    erstelleNotiz(
      playId: string,
      payload: Omit<CoachNotiz, 'id' | 'authorUuid' | 'authorName' | 'createdAt' | 'updatedAt'>
    ): Promise<{ id: string }> {
      return callApi(apiFetch, `/plays/${encodeURIComponent(playId)}/notes`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },

    aktualisiereNotiz(
      noteId: string,
      patch: Partial<Pick<CoachNotiz, 'text' | 'status' | 'visibility' | 'color' | 'cornerPosition'>>
    ): Promise<{ ok: boolean }> {
      return callApi(apiFetch, `/notes/${encodeURIComponent(noteId)}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
    },

    loescheNotiz(noteId: string): Promise<{ ok: boolean }> {
      return callApi(apiFetch, `/notes/${encodeURIComponent(noteId)}`, {
        method: 'DELETE',
      });
    },

    // --- Schema & Präferenzen ---
    holeSchema(): Promise<{ schema: TeamTaggingSchema }> {
      return callApi(apiFetch, '/schema');
    },

    speichereSchema(
      schema: Pick<TeamTaggingSchema, 'fields' | 'dictionary' | 'annotationSharing'>
    ): Promise<{ schema: TeamTaggingSchema }> {
      return callApi(apiFetch, '/schema', {
        method: 'PUT',
        body: JSON.stringify(schema),
      });
    },

    holePraeferenzen(): Promise<{ prefs: BenutzerVideoPraeferenzen }> {
      return callApi(apiFetch, '/prefs');
    },

    speicherePraeferenzen(
      prefs: Partial<BenutzerVideoPraeferenzen>
    ): Promise<{ prefs: BenutzerVideoPraeferenzen }> {
      return callApi(apiFetch, '/prefs', {
        method: 'PUT',
        body: JSON.stringify(prefs),
      });
    },

    // --- Smart Playlists ---
    holePlaylists(season: string): Promise<{ playlists: SmartPlaylist[] }> {
      return callApi(apiFetch, `/playlists?season=${encodeURIComponent(season)}`);
    },

    erstellePlaylist(
      payload: Omit<SmartPlaylist, 'id' | 'teamId' | 'createdBy' | 'createdAt' | 'updatedAt'>
    ): Promise<{ id: string }> {
      return callApi(apiFetch, '/playlists', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },

    loeschePlaylist(playlistId: string): Promise<{ ok: boolean }> {
      return callApi(apiFetch, `/playlists/${encodeURIComponent(playlistId)}`, {
        method: 'DELETE',
      });
    },

    // --- Space-Verwaltung (SDK v3.0 Space-Mediathek) ---
    holeClubTeams(): Promise<{ teams: ClubTeamInfo[] }> {
      return callApi(apiFetch, '/space/spaces');
    },

    holeClubReels(): Promise<{
      reels: ClubReelUebersicht[];
      teams: ClubTeamInfo[];
      speicher?: SpeicherStatus | null;
    }> {
      return callApi(apiFetch, '/space/reels');
    },

    aktualisiereClubReelFreigabe(
      reelId: string,
      payload: {
        shareScope: ReelShareScope;
        allowedTags?: string[];
        clubWideAccessMode?: Exclude<ReelAccessMode, 'OWNER'>;
        sharedTeams?: Array<{
          teamId: string;
          teamName?: string;
          accessMode: Exclude<ReelAccessMode, 'OWNER'>;
          allowedFields?: string[] | null;
        }>;
      }
    ): Promise<{ ok: boolean; refCount: number }> {
      return callApi(apiFetch, `/space/reels/${encodeURIComponent(reelId)}/sharing`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
    },

    loescheClubReel(reelId: string): Promise<{ ok: boolean }> {
      return callApi(apiFetch, `/space/reels/${encodeURIComponent(reelId)}`, {
        method: 'DELETE',
      });
    },

    // --- Public Links ---
    holeShareLinks(reelId: string): Promise<{ links: PublicShareLinkInfo[] }> {
      return callApi(apiFetch, `/reels/${encodeURIComponent(reelId)}/share-links`);
    },

    erstelleShareLink(
      reelId: string,
      payload: {
        label: string;
        allowedFields: string[];
        includeMetadata?: boolean;
        expiresInDays: number;
      }
    ): Promise<{ link: PublicShareLinkInfo }> {
      return callApi(apiFetch, `/reels/${encodeURIComponent(reelId)}/share-links`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },

    widerrufeShareLink(linkId: string): Promise<{ ok: boolean }> {
      return callApi(apiFetch, `/share-links/${encodeURIComponent(linkId)}`, {
        method: 'DELETE',
      });
    },

    // --- Hybrid Principal-Shares (Core ctx.grants + mod_video_shares) ---
    holeVideoShares(reelId: string): Promise<{ shares: VideoShareEintrag[] }> {
      return callApi(apiFetch, `/reels/${encodeURIComponent(reelId)}/shares`);
    },

    speichereVideoShare(
      reelId: string,
      payload: {
        targetScope: string;
        targetLabel?: string;
        permissions: VideoSharePermission[];
        allowedFields?: string[] | null;
        expiresAt?: string | null;
      }
    ): Promise<{ share: VideoShareEintrag }> {
      return callApi(apiFetch, `/reels/${encodeURIComponent(reelId)}/shares`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },

    aktualisiereVideoShare(
      reelId: string,
      shareId: string,
      patch: {
        targetLabel?: string;
        permissions?: VideoSharePermission[];
        allowedFields?: string[] | null;
        expiresAt?: string | null;
      }
    ): Promise<{ ok: boolean }> {
      return callApi(
        apiFetch,
        `/reels/${encodeURIComponent(reelId)}/shares/${encodeURIComponent(shareId)}`,
        {
          method: 'PATCH',
          body: JSON.stringify(patch),
        }
      );
    },

    entferneVideoShare(reelId: string, shareId: string): Promise<{ ok: boolean }> {
      return callApi(
        apiFetch,
        `/reels/${encodeURIComponent(reelId)}/shares/${encodeURIComponent(shareId)}`,
        {
          method: 'DELETE',
        }
      );
    },

    holeEingehendeShares(): Promise<{
      incoming: Array<{ share: VideoShareEintrag; reel: VideoReelEintrag }>;
    }> {
      return callApi(apiFetch, '/shares/incoming');
    },

    // --- Multi-Pool Storage Presign / Multipart Upload (SDK v3.0 inkl. targetNodeId & entityUri) ---
    async ladeDateiZuStorage(
      file: File,
      objectPath: string,
      onProgress?: (prozent: number) => void,
      optionen?: { targetNodeId?: string; entityUri?: string }
    ): Promise<{ key: string; nodeId?: string }> {
      const CHUNK_SIZE = 5 * 1024 * 1024;
      const basisPayload = {
        objectPath,
        contentType: file.type || 'video/mp4',
        fileSizeBytes: file.size,
        sizeBytes: file.size,
        ...(optionen?.targetNodeId ? { targetNodeId: optionen.targetNodeId } : {}),
        ...(optionen?.entityUri ? { entityUri: optionen.entityUri } : {}),
      };

      if (file.size <= CHUNK_SIZE) {
        const { url, key, nodeId } = await callApi<{ url: string; key: string; nodeId?: string }>(
          apiFetch,
          '/storage/presign-upload',
          {
            method: 'POST',
            body: JSON.stringify(basisPayload),
          }
        );
        const putRes = await fetch(url, {
          method: 'PUT',
          headers: { 'Content-Type': file.type || 'video/mp4' },
          body: file,
        });
        if (!putRes.ok) {
          throw new VideoApiError(`Storage-Upload fehlgeschlagen (HTTP ${putRes.status})`, putRes.status);
        }
        onProgress?.(100);
        return { key, nodeId };
      }

      const init = await callApi<{ uploadId: string; key: string; nodeId?: string }>(
        apiFetch,
        '/storage/multipart/init',
        {
          method: 'POST',
          body: JSON.stringify(basisPayload),
        }
      );

      const multipartNodeId = init.nodeId || optionen?.targetNodeId;
      const totalParts = Math.ceil(file.size / CHUNK_SIZE);
      const parts: Array<{ partNumber: number; etag: string }> = [];

      try {
        for (let i = 0; i < totalParts; i += 1) {
          const partNumber = i + 1;
          const start = i * CHUNK_SIZE;
          const end = Math.min(file.size, start + CHUNK_SIZE);
          const chunk = file.slice(start, end);

          const { url } = await callApi<{ url: string }>(apiFetch, '/storage/multipart/part', {
            method: 'POST',
            body: JSON.stringify({
              objectPath,
              uploadId: init.uploadId,
              partNumber,
              ...(multipartNodeId ? { targetNodeId: multipartNodeId } : {}),
            }),
          });

          const partRes = await fetch(url, { method: 'PUT', body: chunk });
          if (!partRes.ok) {
            throw new VideoApiError(
              `Multipart-Teil ${partNumber} fehlgeschlagen (HTTP ${partRes.status})`,
              partRes.status
            );
          }
          const etag = partRes.headers.get('ETag') ?? `"part-${partNumber}"`;
          parts.push({ partNumber, etag });
          onProgress?.(Math.round((partNumber / totalParts) * 100));
        }

        const done = await callApi<{ key: string }>(apiFetch, '/storage/multipart/complete', {
          method: 'POST',
          body: JSON.stringify({
            objectPath,
            uploadId: init.uploadId,
            parts,
            ...(multipartNodeId ? { targetNodeId: multipartNodeId } : {}),
          }),
        });
        return { key: done.key, nodeId: multipartNodeId };
      } catch (err) {
        await callApi(apiFetch, '/storage/multipart/abort', {
          method: 'POST',
          body: JSON.stringify({
            objectPath,
            uploadId: init.uploadId,
            ...(multipartNodeId ? { targetNodeId: multipartNodeId } : {}),
          }),
        }).catch(() => undefined);
        throw err;
      }
    },
  };
}

export type VideoApiClient = ReturnType<typeof erstelleVideoApi>;

export async function holeOeffentlichenShare(
  token: string
): Promise<{ status: number; data?: PublicShareAnsichtDaten; fehler?: string }> {
  const res = await fetch(
    `/api/v3/public/plugins/video/share/${encodeURIComponent(token)}`
  );
  const body = (await res.json().catch(() => ({}))) as PublicShareAnsichtDaten & {
    fehler?: string;
  };
  if (!res.ok) {
    return { status: res.status, fehler: body.fehler };
  }
  return { status: 200, data: body };
}
