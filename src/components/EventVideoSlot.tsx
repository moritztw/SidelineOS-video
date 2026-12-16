import { useCallback, useEffect, useMemo, useState } from 'react';
import type { PluginEntitySlotProps } from '@sidelineos/plugin-sdk';
import { Film, Link2, Play, Plus, Unlink } from 'lucide-react';
import { erstelleVideoTranslator } from '../i18n/woerterbuch';
import { istStaffOderAdminRolle } from '../services/annotationVisibility';
import { erstelleVideoApi } from '../services/apiClient';
import type { VideoReelEintrag } from '../types/video';

export const PENDING_EVENT_URI_STORAGE_KEY = 'sideline_video_pending_event_uri';

/**
 * SDK v3.0 Entity-Slot für das Kalender-Plugin (targetEntityType: "event", id: "event-videos").
 * Zeigt alle mit der Event-URI verknüpften Videos und erlaubt Verknüpfen, Lösen & Direkt-Upload.
 */
export function EventVideoSlot({
  entityUri,
  entityType,
  entityMeta,
  ctx,
}: PluginEntitySlotProps) {
  const entityTitle = typeof entityMeta?.title === 'string' ? entityMeta.title : undefined;
  const t = erstelleVideoTranslator(ctx.locale);
  const api = useMemo(() => erstelleVideoApi(ctx.apiFetch), [ctx.apiFetch]);

  const [verknuepfteReels, setVerknuepfteReels] = useState<VideoReelEintrag[]>([]);
  const [alleScopeReels, setAlleScopeReels] = useState<VideoReelEintrag[]>([]);
  const [auswahlReelId, setAuswahlReelId] = useState('');
  const [laedt, setLaedt] = useState(true);
  const [speichert, setSpeichert] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);

  const darfVerwalten =
    !ctx.isReadOnly && (!ctx.space || istStaffOderAdminRolle(ctx.effectiveRole));

  const ladeDaten = useCallback(async () => {
    setLaedt(true);
    setFehler(null);
    try {
      const [eventRes, scopeRes] = await Promise.all([
        api.holeReelsFuerEvent(entityUri),
        darfVerwalten ? api.holeReels('ALL').catch(() => ({ reels: [] as VideoReelEintrag[] })) : Promise.resolve({ reels: [] as VideoReelEintrag[] }),
      ]);
      setVerknuepfteReels(eventRes.reels.filter((r) => !r.isDemo));
      setAlleScopeReels(scopeRes.reels.filter((r) => !r.isDemo));
    } catch (err) {
      setFehler(err instanceof Error ? err.message : 'Verknüpfte Videos konnten nicht geladen werden.');
    } finally {
      setLaedt(false);
    }
  }, [api, entityUri, darfVerwalten]);

  useEffect(() => {
    void ladeDaten();
  }, [ladeDaten]);

  const unverknuepfteReels = useMemo(() => {
    const verknuepftIds = new Set(verknuepfteReels.map((r) => r.id));
    return alleScopeReels.filter((r) => !verknuepftIds.has(r.id) && r.canEdit !== false);
  }, [alleScopeReels, verknuepfteReels]);

  const handleVerknuepfen = async () => {
    if (!auswahlReelId) return;
    setSpeichert(true);
    setFehler(null);
    try {
      await api.aktualisiereReel(auswahlReelId, { eventUri: entityUri });
      setAuswahlReelId('');
      await ladeDaten();
    } catch (err) {
      setFehler(err instanceof Error ? err.message : 'Video konnte nicht verknüpft werden.');
    } finally {
      setSpeichert(false);
    }
  };

  const handleVerknuepfungLoesen = async (reelId: string) => {
    setSpeichert(true);
    setFehler(null);
    try {
      await api.aktualisiereReel(reelId, { eventUri: null });
      await ladeDaten();
    } catch (err) {
      setFehler(err instanceof Error ? err.message : 'Verknüpfung konnte nicht gelöst werden.');
    } finally {
      setSpeichert(false);
    }
  };

  const handleOeffnenImFilmRoom = (reelId: string) => {
    const uri = `sideline://video/reel/${reelId}`;
    if (ctx.navigateToUri) {
      ctx.navigateToUri(uri);
    } else {
      ctx.navigateToView('film-room');
    }
  };

  const handleUploadFuerEvent = () => {
    try {
      window.sessionStorage.setItem(PENDING_EVENT_URI_STORAGE_KEY, entityUri);
    } catch {
      // SessionStorage optional
    }
    ctx.navigateToView('upload');
  };

  if (entityType !== 'event') {
    return null;
  }

  return (
    <div className="sideline-video-root space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5">
          <h3 className="text-sm font-semibold text-sl-heading">
            {t('eventSlotTitle')}
            {entityTitle ? ` · ${entityTitle}` : ''}
          </h3>
          <p className="font-mono text-[11px] text-sl-muted">{entityUri}</p>
        </div>

        {darfVerwalten && (
          <button
            type="button"
            onClick={handleUploadFuerEvent}
            className="inline-flex items-center gap-1.5 rounded-lg bg-sl-accent px-3 py-1.5 text-xs font-semibold text-sl-accent-contrast hover:bg-sl-accent-hover whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            {t('eventSlotUploadAction')}
          </button>
        )}
      </div>

      {fehler && (
        <div className="rounded-lg border border-sl-danger/40 bg-sl-danger/10 px-3 py-2 text-xs text-sl-danger-text">
          {fehler}
        </div>
      )}

      {laedt ? (
        <div className="h-24 animate-pulse rounded-xl border border-sl-border bg-sl-surface" />
      ) : verknuepfteReels.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-sl-border bg-sl-surface px-4 py-8 text-center">
          <Film className="h-6 w-6 text-sl-subtle" aria-hidden="true" />
          <p className="mt-2 text-xs text-sl-muted">{t('eventSlotEmpty')}</p>
        </div>
      ) : (
        <div className="space-y-2">
          {verknuepfteReels.map((reel) => (
            <div
              key={reel.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sl-border bg-sl-surface px-4 py-3"
            >
              <div className="min-w-0 space-y-0.5">
                <div className="truncate text-sm font-semibold text-sl-heading">{reel.title}</div>
                <div className="text-xs text-sl-muted video-tabular">
                  {reel.eventDate} · {reel.playCount} {t('playsSuffix')} · {reel.angles.join(' / ')}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => handleOeffnenImFilmRoom(reel.id)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-sl-accent px-3 py-1.5 text-xs font-semibold text-sl-accent-contrast hover:bg-sl-accent-hover whitespace-nowrap"
                >
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  {t('openFilmRoom')}
                </button>
                {darfVerwalten && reel.canEdit !== false && (
                  <button
                    type="button"
                    disabled={speichert}
                    title={t('eventSlotUnlinkAction')}
                    onClick={() => void handleVerknuepfungLoesen(reel.id)}
                    className="rounded-md p-1.5 text-sl-muted hover:bg-sl-elevated hover:text-sl-danger-text disabled:opacity-40"
                  >
                    <Unlink className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {darfVerwalten && unverknuepfteReels.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-sl-border bg-sl-surface p-3">
          <Link2 className="h-4 w-4 shrink-0 text-sl-accent" aria-hidden="true" />
          <select
            aria-label={t('eventSlotLinkAction')}
            value={auswahlReelId}
            onChange={(e) => setAuswahlReelId(e.target.value)}
            className="flex-1 min-w-[200px] rounded-lg border border-sl-border bg-sl-canvas px-2.5 py-1.5 text-xs text-sl-heading focus:border-sl-accent focus:outline-none"
          >
            <option value="">Vorhandenes Video aus diesem Space wählen...</option>
            {unverknuepfteReels.map((r) => (
              <option key={r.id} value={r.id}>
                {r.title} ({r.eventDate})
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={!auswahlReelId || speichert}
            onClick={() => void handleVerknuepfen()}
            className="rounded-lg border border-sl-border bg-sl-elevated px-3 py-1.5 text-xs font-medium text-sl-heading hover:border-sl-border-strong disabled:opacity-45 whitespace-nowrap"
          >
            {t('eventSlotLinkAction')}
          </button>
        </div>
      )}
    </div>
  );
}
