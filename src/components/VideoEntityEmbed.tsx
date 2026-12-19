import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  EntityPresetSubjectMode,
  PluginEntityEmbedProps,
} from '@sidelineos/plugin-sdk';
import {
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Film,
  Lock,
  Pause,
  Play,
  Radio,
  Upload,
} from 'lucide-react';
import { erstelleVideoApi } from '../services/apiClient';
import type { PlayEintrag, VideoReelEintrag } from '../types/video';

interface VideoStageSyncState {
  playId?: string;
  angle?: string;
  timeMs?: number;
  playing?: boolean;
}

function formatiereZeitKurz(ms: number): string {
  const gesamtSek = Math.max(0, Math.floor(ms / 1000));
  const min = Math.floor(gesamtSek / 60);
  const sek = gesamtSek % 60;
  return `${String(min).padStart(2, '0')}:${String(sek).padStart(2, '0')}`;
}

function subjectModeLabel(mode?: EntityPresetSubjectMode): string | null {
  if (mode === 'viewer') return 'Für dich';
  if (mode === 'space') return 'Im Space';
  if (mode === 'pin_creator') return 'Vom Ersteller';
  if (mode === 'member') return 'Für Mitglied';
  return null;
}

function extrahiereReelIdAusRoute(routeSegment?: string): string | null {
  if (!routeSegment) return null;
  const query = routeSegment.split('?')[1];
  if (!query) return null;
  const reelId = new URLSearchParams(query).get('reelId')?.trim();
  return reelId || null;
}

/**
 * Universelle SDK v3.0 EntityEmbed-Komponente (Säule 1) für:
 * - Video-Reels (`sideline://video/reel/<id>`)
 * - Einzelne Clips/Spielzüge (`sideline://video/clip/<playId>`)
 * - Dynamische Presets (`sideline://video/preset/latest-edited-video`)
 *
 * Unterstützt alle 4 Darstellungsmodi (`chip`, `card`, `embed`, `stage`)
 * inklusive Live-Synchronisation (`liveSession`) für SidelineOS-rooms.
 */
export function VideoEntityEmbed({
  uri,
  entityType,
  entityId,
  kind,
  mode,
  config,
  resolved,
  subjectMode,
  liveSession,
  ctx,
  onOpenFull,
}: PluginEntityEmbedProps) {
  const api = useMemo(() => erstelleVideoApi(ctx.apiFetch), [ctx.apiFetch]);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const letzteSyncZeitRef = useRef<number>(0);

  const istUnzugaenglich = resolved !== undefined && resolved !== null && !resolved.accessible;
  const titel =
    (typeof config?.titleOverride === 'string' && config.titleOverride.trim()) ||
    resolved?.title ||
    (entityType === 'clip' ? `Clip #${entityId}` : 'Video-Reel');
  const untertitel = resolved?.subtitle ?? '';
  const badge = resolved?.badge ?? (entityType === 'clip' ? 'Clip' : 'Video');
  const routeSegment =
    resolved?.routeSegment ??
    (entityType === 'clip'
      ? `film-room?clipId=${encodeURIComponent(entityId)}`
      : entityType === 'reel'
        ? `film-room?reelId=${encodeURIComponent(entityId)}`
        : 'library');
  const istLeeresPreset = kind === 'preset' && routeSegment === 'upload';

  const zielReelIdFuerPlayer = useMemo(() => {
    if (entityType === 'reel') return entityId;
    if (kind === 'preset') return extrahiereReelIdAusRoute(resolved?.routeSegment);
    return null;
  }, [entityType, entityId, kind, resolved?.routeSegment]);

  const benoetigtPlayer =
    (mode === 'embed' || mode === 'stage') && !istUnzugaenglich && !istLeeresPreset;

  const [laedtPlayer, setLaedtPlayer] = useState(false);
  const [playerFehler, setPlayerFehler] = useState<string | null>(null);
  const [geladenesReel, setGeladenesReel] = useState<Pick<
    VideoReelEintrag,
    'id' | 'title' | 'eventDate' | 'category'
  > | null>(null);
  const [plays, setPlays] = useState<PlayEintrag[]>([]);
  const [aktivesPlayId, setAktivesPlayId] = useState<string | null>(null);
  const [aktiverWinkel, setAktiverWinkel] = useState<string>('SIDELINE');
  const [laeuft, setLaeuft] = useState(false);
  const [aktuelleMs, setAktuelleMs] = useState(0);
  const [dauerMs, setDauerMs] = useState(0);
  const [tempo, setTempo] = useState<number>(1);

  const handleOeffnen = useCallback(() => {
    if (onOpenFull) {
      onOpenFull();
      return;
    }
    if (!istLeeresPreset && kind === 'item' && ctx.navigateToUri?.(uri)) {
      return;
    }
    ctx.navigateToView(routeSegment);
  }, [onOpenFull, istLeeresPreset, kind, ctx, uri, routeSegment]);

  // Medien- & Stream-Daten nur für `embed` und `stage` nachladen (KISS: `chip`/`card` bleiben 0-Request!)
  useEffect(() => {
    if (!benoetigtPlayer) return;
    let aktiv = true;
    setLaedtPlayer(true);
    setPlayerFehler(null);

    const laden = async () => {
      try {
        if (entityType === 'clip') {
          const clipRes = await api.holeClipDetails(entityId);
          if (!aktiv) return;
          setGeladenesReel(clipRes.reel);
          setPlays([clipRes.play]);
          setAktivesPlayId(clipRes.play.id);
          const ersterWinkel = Object.keys(clipRes.play.sources)[0] ?? 'SIDELINE';
          setAktiverWinkel(ersterWinkel);
        } else if (zielReelIdFuerPlayer) {
          const detail = await api.holeReelDetails(zielReelIdFuerPlayer);
          if (!aktiv) return;
          setGeladenesReel(detail.reel);
          setPlays(detail.plays);
          const erstesPlay = detail.plays[0] ?? null;
          setAktivesPlayId(erstesPlay?.id ?? null);
          const ersterWinkel = erstesPlay ? Object.keys(erstesPlay.sources)[0] ?? 'SIDELINE' : 'SIDELINE';
          setAktiverWinkel(ersterWinkel);
        }
      } catch (err) {
        if (!aktiv) return;
        setPlayerFehler(
          err instanceof Error ? err.message : 'Videodaten konnten nicht geladen werden.'
        );
      } finally {
        if (aktiv) setLaedtPlayer(false);
      }
    };

    void laden();
    return () => {
      aktiv = false;
    };
  }, [api, benoetigtPlayer, entityType, entityId, zielReelIdFuerPlayer]);

  const aktivesPlay = useMemo(
    () => plays.find((p) => p.id === aktivesPlayId) ?? plays[0] ?? null,
    [plays, aktivesPlayId]
  );
  const aktivesPlayIndex = useMemo(
    () => (aktivesPlay ? plays.findIndex((p) => p.id === aktivesPlay.id) : -1),
    [plays, aktivesPlay]
  );
  const verfuegbareWinkel = useMemo(
    () => (aktivesPlay ? Object.keys(aktivesPlay.sources) : []),
    [aktivesPlay]
  );
  const aktiveQuelle = useMemo(() => {
    if (!aktivesPlay) return null;
    return aktivesPlay.sources[aktiverWinkel] ?? Object.values(aktivesPlay.sources)[0] ?? null;
  }, [aktivesPlay, aktiverWinkel]);

  const istSpectator = mode === 'stage' && liveSession?.role === 'spectator';
  const istPresenter = mode === 'stage' && liveSession?.role === 'presenter';

  const sendeStageSync = useCallback(
    (patch: Partial<VideoStageSyncState>, erzwingen = false) => {
      if (!istPresenter || !liveSession?.onStateChange) return;
      const jetzt = Date.now();
      if (!erzwingen && jetzt - letzteSyncZeitRef.current < 250) return;
      letzteSyncZeitRef.current = jetzt;
      liveSession.onStateChange(patch);
    },
    [istPresenter, liveSession]
  );

  // Spectator folgt dem Live-Session-State (Play, Winkel, Zeitcode, Play/Pause)
  useEffect(() => {
    if (!istSpectator || !liveSession?.state) return;
    const sync = liveSession.state as VideoStageSyncState;
    if (sync.playId && plays.some((p) => p.id === sync.playId) && sync.playId !== aktivesPlayId) {
      setAktivesPlayId(sync.playId);
    }
    if (sync.angle && sync.angle !== aktiverWinkel) {
      setAktiverWinkel(sync.angle);
    }
    const video = videoRef.current;
    if (!video) return;
    if (typeof sync.timeMs === 'number' && Number.isFinite(sync.timeMs)) {
      const zielSek = Math.max(0, sync.timeMs / 1000);
      if (Math.abs(video.currentTime - zielSek) > 0.35) {
        video.currentTime = zielSek;
        setAktuelleMs(sync.timeMs);
      }
    }
    if (typeof sync.playing === 'boolean') {
      if (sync.playing && video.paused) {
        void video.play().catch(() => undefined);
        setLaeuft(true);
      } else if (!sync.playing && !video.paused) {
        video.pause();
        setLaeuft(false);
      }
    }
  }, [istSpectator, liveSession?.state, plays, aktivesPlayId, aktiverWinkel]);

  const handleTogglePlay = () => {
    if (istSpectator) return;
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      void video.play().catch(() => undefined);
      setLaeuft(true);
      sendeStageSync(
        {
          playId: aktivesPlay?.id,
          angle: aktiverWinkel,
          timeMs: Math.round(video.currentTime * 1000),
          playing: true,
        },
        true
      );
    } else {
      video.pause();
      setLaeuft(false);
      sendeStageSync(
        {
          playId: aktivesPlay?.id,
          angle: aktiverWinkel,
          timeMs: Math.round(video.currentTime * 1000),
          playing: false,
        },
        true
      );
    }
  };

  const handlePlayWechsel = (naechsterIndex: number) => {
    if (istSpectator) return;
    const ziel = plays[naechsterIndex];
    if (!ziel) return;
    const zielWinkel = ziel.sources[aktiverWinkel]
      ? aktiverWinkel
      : Object.keys(ziel.sources)[0] ?? 'SIDELINE';
    setAktivesPlayId(ziel.id);
    setAktiverWinkel(zielWinkel);
    setAktuelleMs(0);
    setLaeuft(false);
    sendeStageSync({ playId: ziel.id, angle: zielWinkel, timeMs: 0, playing: false }, true);
  };

  const handleWinkelWechsel = (winkel: string) => {
    if (istSpectator) return;
    const aktuelleZeitMs = Math.round((videoRef.current?.currentTime ?? 0) * 1000);
    setAktiverWinkel(winkel);
    sendeStageSync({ playId: aktivesPlay?.id, angle: winkel, timeMs: aktuelleZeitMs }, true);
  };

  const handleScrub = (ms: number) => {
    if (istSpectator) return;
    const video = videoRef.current;
    if (video) {
      video.currentTime = Math.max(0, ms / 1000);
    }
    setAktuelleMs(ms);
    sendeStageSync({ playId: aktivesPlay?.id, angle: aktiverWinkel, timeMs: ms }, true);
  };

  const handleTempoWechsel = (neuesTempo: number) => {
    setTempo(neuesTempo);
    if (videoRef.current) {
      videoRef.current.playbackRate = neuesTempo;
    }
  };

  // --- Geschützter / nicht verfügbarer Zustand (kein Metadaten-Leak) ---
  if (istUnzugaenglich) {
    if (mode === 'chip') {
      return (
        <span className="sideline-video-root inline-flex items-center gap-1.5 rounded-md border border-sl-border bg-sl-surface px-2.5 py-1 text-xs text-sl-muted">
          <Lock className="h-3 w-3 shrink-0" aria-hidden="true" />
          <span className="truncate max-w-[200px]">{resolved.title || 'Geschützter Inhalt'}</span>
        </span>
      );
    }
    return (
      <div className="sideline-video-root flex items-center gap-3 rounded-xl border border-sl-border bg-sl-surface p-4 text-xs text-sl-muted">
        <Lock className="h-4 w-4 shrink-0 text-sl-subtle" aria-hidden="true" />
        <div className="min-w-0">
          <div className="font-semibold text-sl-heading">
            {resolved.title || 'Geschützter Inhalt'}
          </div>
          <p className="mt-0.5 text-sl-muted">
            {resolved.unavailableReason === 'NOT_FOUND'
              ? 'Dieses Video ist nicht mehr vorhanden.'
              : 'Keine Leseberechtigung für dieses Video.'}
          </p>
        </div>
      </div>
    );
  }

  // --- 1. Modus: CHIP ---
  if (mode === 'chip') {
    return (
      <button
        type="button"
        onClick={handleOeffnen}
        className="sideline-video-root inline-flex max-w-full items-center gap-1.5 rounded-md border border-sl-border bg-sl-surface px-2.5 py-1 text-xs font-medium text-sl-heading transition-colors hover:border-sl-accent hover:bg-sl-elevated"
      >
        <Film className="h-3.5 w-3.5 shrink-0 text-sl-accent" aria-hidden="true" />
        <span className="truncate">{titel}</span>
        {badge && (
          <span className="shrink-0 border-l border-sl-border pl-1.5 text-[11px] font-normal text-sl-muted">
            {badge}
          </span>
        )}
      </button>
    );
  }

  // --- 2. Modus: CARD ---
  if (mode === 'card' || istLeeresPreset) {
    const bezugLabel = kind === 'preset' ? subjectModeLabel(subjectMode ?? config?.subjectMode) : null;
    const felder = resolved?.summaryFields ?? [];
    return (
      <div className="sideline-video-root flex flex-col justify-between gap-3 rounded-xl border border-sl-border bg-sl-surface p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-sl-border bg-sl-canvas text-sl-accent">
              <Film className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold text-sl-heading">{titel}</div>
              {untertitel && (
                <p className="mt-0.5 truncate text-xs text-sl-muted video-tabular">{untertitel}</p>
              )}
            </div>
          </div>
          {(bezugLabel || badge) && (
            <span className="shrink-0 text-[11px] font-medium text-sl-muted">
              {bezugLabel ? `${bezugLabel} · ${badge}` : badge}
            </span>
          )}
        </div>

        {felder.length > 0 && (
          <dl className="grid grid-cols-2 gap-2 border-t border-sl-border pt-3 sm:grid-cols-4">
            {felder.slice(0, 4).map((feld) => (
              <div key={feld.label} className="min-w-0">
                <dt className="text-[11px] text-sl-muted">{feld.label}</dt>
                <dd className="truncate text-xs font-medium text-sl-heading video-tabular">
                  {feld.value}
                </dd>
              </div>
            ))}
          </dl>
        )}

        <div className="flex items-center justify-end gap-2 border-t border-sl-border pt-3">
          <button
            type="button"
            onClick={handleOeffnen}
            className="inline-flex items-center gap-1.5 rounded-lg bg-sl-accent px-3 py-1.5 text-xs font-semibold text-sl-accent-contrast hover:bg-sl-accent-hover"
          >
            {istLeeresPreset ? (
              <>
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Video hochladen</span>
              </>
            ) : (
              <>
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Im Film Room öffnen</span>
              </>
            )}
          </button>
        </div>
      </div>
    );
  }

  // --- 3 & 4. Modus: EMBED & STAGE ---
  const istStage = mode === 'stage';
  const anzeigeTitel = geladenesReel?.title || titel;

  return (
    <div
      className={`sideline-video-root flex flex-col overflow-hidden rounded-xl border border-sl-border bg-sl-surface ${
        istStage ? 'h-full min-h-[360px]' : ''
      }`}
    >
      {/* Kopfzeile */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-sl-border px-3.5 py-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <Film className="h-4 w-4 shrink-0 text-sl-accent" aria-hidden="true" />
          <span className="truncate text-xs font-semibold text-sl-heading">{anzeigeTitel}</span>
          {aktivesPlay && (
            <span className="shrink-0 font-mono text-[11px] text-sl-muted video-tabular">
              Play #{aktivesPlay.playNumber}
              {plays.length > 1 ? ` / ${plays.length}` : ''}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {liveSession && istStage && (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-sl-accent">
              <Radio className="h-3 w-3" aria-hidden="true" />
              {istPresenter ? 'Präsentator' : 'Live-Sync'}
            </span>
          )}

          {verfuegbareWinkel.length > 1 && (
            <div className="inline-flex items-center rounded-md border border-sl-border bg-sl-canvas p-0.5">
              {verfuegbareWinkel.map((winkel) => (
                <button
                  key={winkel}
                  type="button"
                  disabled={istSpectator}
                  onClick={() => handleWinkelWechsel(winkel)}
                  className={`rounded px-2 py-0.5 text-[11px] font-medium transition-colors disabled:opacity-60 ${
                    winkel === aktiverWinkel
                      ? 'bg-sl-accent text-sl-accent-contrast'
                      : 'text-sl-muted hover:text-sl-heading'
                  }`}
                >
                  {winkel}
                </button>
              ))}
            </div>
          )}

          <button
            type="button"
            onClick={handleOeffnen}
            title="Im Film Room öffnen"
            className="inline-flex items-center gap-1 rounded-md border border-sl-border bg-sl-canvas px-2 py-1 text-[11px] font-medium text-sl-heading hover:border-sl-accent"
          >
            <ExternalLink className="h-3 w-3" aria-hidden="true" />
            <span className="hidden sm:inline">Film Room</span>
          </button>
        </div>
      </div>

      {/* Video-Bühne */}
      <div
        className={`relative flex items-center justify-center bg-black ${
          istStage ? 'flex-1 min-h-[240px]' : 'aspect-video'
        }`}
      >
        {laedtPlayer ? (
          <div className="text-xs text-neutral-400">Lade Videostream...</div>
        ) : playerFehler ? (
          <div className="px-4 text-center text-xs text-red-300">{playerFehler}</div>
        ) : aktiveQuelle?.streamUrl ? (
          <video
            ref={videoRef}
            key={aktiveQuelle.streamUrl}
            src={aktiveQuelle.streamUrl}
            playsInline
            preload="metadata"
            onClick={handleTogglePlay}
            onLoadedMetadata={(e) => {
              const dur = e.currentTarget.duration;
              if (Number.isFinite(dur) && dur > 0) {
                setDauerMs(Math.round(dur * 1000));
              }
              e.currentTarget.playbackRate = tempo;
            }}
            onTimeUpdate={(e) => {
              const ms = Math.round(e.currentTarget.currentTime * 1000);
              setAktuelleMs(ms);
              if (istPresenter && !e.currentTarget.paused) {
                sendeStageSync({ playId: aktivesPlay?.id, angle: aktiverWinkel, timeMs: ms, playing: true });
              }
            }}
            onEnded={() => {
              setLaeuft(false);
              sendeStageSync({ playing: false }, true);
            }}
            className={`h-full w-full object-contain ${istSpectator ? 'pointer-events-none' : 'cursor-pointer'}`}
          />
        ) : (
          <div className="flex flex-col items-center gap-2 px-4 text-center text-xs text-neutral-400">
            <Film className="h-6 w-6 opacity-60" aria-hidden="true" />
            <span>Keine direkte Stream-URL für diesen Clip verfügbar.</span>
            <button
              type="button"
              onClick={handleOeffnen}
              className="rounded-md bg-sl-accent px-3 py-1 text-xs font-semibold text-sl-accent-contrast"
            >
              Im Film Room öffnen
            </button>
          </div>
        )}
      </div>

      {/* Transport-Leiste */}
      <div className="flex items-center gap-2.5 border-t border-sl-border bg-sl-canvas px-3 py-2 text-xs">
        <button
          type="button"
          disabled={istSpectator || !aktiveQuelle?.streamUrl}
          onClick={handleTogglePlay}
          aria-label={laeuft ? 'Pause' : 'Abspielen'}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-sl-accent text-sl-accent-contrast hover:bg-sl-accent-hover disabled:opacity-45"
        >
          {laeuft ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
        </button>

        {plays.length > 1 && (
          <div className="inline-flex items-center gap-1 shrink-0">
            <button
              type="button"
              disabled={istSpectator || aktivesPlayIndex <= 0}
              onClick={() => handlePlayWechsel(aktivesPlayIndex - 1)}
              aria-label="Vorheriger Spielzug"
              className="rounded border border-sl-border p-1 text-sl-muted hover:text-sl-heading disabled:opacity-40"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              disabled={istSpectator || aktivesPlayIndex >= plays.length - 1}
              onClick={() => handlePlayWechsel(aktivesPlayIndex + 1)}
              aria-label="Nächster Spielzug"
              className="rounded border border-sl-border p-1 text-sl-muted hover:text-sl-heading disabled:opacity-40"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        <input
          type="range"
          min={0}
          max={Math.max(dauerMs, 1000)}
          value={Math.min(aktuelleMs, Math.max(dauerMs, 1000))}
          disabled={istSpectator || !aktiveQuelle?.streamUrl}
          onChange={(e) => handleScrub(Number(e.target.value))}
          aria-label="Wiedergabeposition"
          className="h-1.5 flex-1 accent-sl-accent disabled:opacity-55"
        />

        <span className="shrink-0 font-mono text-[11px] text-sl-muted video-tabular">
          {formatiereZeitKurz(aktuelleMs)} / {formatiereZeitKurz(dauerMs)}
        </span>

        {istStage && !istSpectator && (
          <select
            aria-label="Wiedergabegeschwindigkeit"
            value={tempo}
            onChange={(e) => handleTempoWechsel(Number(e.target.value))}
            className="rounded border border-sl-border bg-sl-surface px-1.5 py-0.5 text-[11px] text-sl-heading video-tabular"
          >
            <option value={0.5}>0.5x</option>
            <option value={1}>1.0x</option>
            <option value={1.5}>1.5x</option>
          </select>
        )}
      </div>
    </div>
  );
}
