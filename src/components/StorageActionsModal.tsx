import { useEffect, useMemo, useState } from 'react';
import type { ObjectLocation, PluginLaufzeitKontext } from '@sidelineos/plugin-sdk';
import { ArrowLeftRight, Check, Copy, HardDrive, X } from 'lucide-react';
import { useVideoAnalysis } from '../context/VideoAnalysisContext';
import { erstelleVideoTranslator } from '../i18n/woerterbuch';
import type { VideoReelEintrag } from '../types/video';

function formatiereGroesse(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function StorageActionsModal({
  ctx,
  reel,
  onSchliessen,
  onAktualisiert,
}: {
  ctx: PluginLaufzeitKontext;
  reel: VideoReelEintrag;
  onSchliessen: () => void;
  onAktualisiert?: () => Promise<void>;
}) {
  const t = erstelleVideoTranslator(ctx.locale);
  const { api, storagePools } = useVideoAnalysis();

  const istEigentuemerOderAdmin =
    !ctx.isReadOnly &&
    (reel.canDelete === true ||
      ctx.effectiveRole === 'SPACE_ADMIN' ||
      ctx.user.istSysadmin ||
      !ctx.space);
  const kannPoolWechseln = istEigentuemerOderAdmin && storagePools.length > 1;

  const [aktiverTab, setAktiverTab] = useState<'migrate' | 'copy'>(
    kannPoolWechseln ? 'migrate' : 'copy'
  );
  const [aktuellerPoolId, setAktuellerPoolId] = useState<string>(reel.storageNodeId || 'default');
  const [locations, setLocations] = useState<ObjectLocation[]>([]);

  // Ebene 1: Pool-Wechsel (Tiering)
  const [zielPoolId, setZielPoolId] = useState<string>(() => {
    const anderer = storagePools.find(
      (p) => p.status === 'ACTIVE' && p.nodeId !== (reel.storageNodeId || 'default')
    );
    return anderer?.nodeId ?? storagePools.find((p) => p.status === 'ACTIVE')?.nodeId ?? '';
  });
  const [migrationsModus, setMigrationsModus] = useState<'move' | 'copy'>('move');

  // Ebene 2: Cross-Scope-Kopie (auch aus ARCHIVED / LOCKED erlaubt)
  const beschreibbareSpaces = useMemo(
    () =>
      (ctx.memberSpaces ?? []).filter(
        (ms) =>
          ms.status === 'ACTIVE' &&
          ms.spaceId !== ctx.space?.id &&
          (ctx.user.istSysadmin || ms.effectiveRole === 'SPACE_ADMIN' || ms.effectiveRole === 'STAFF')
      ),
    [ctx.memberSpaces, ctx.space?.id, ctx.user.istSysadmin]
  );

  const [zielScopeAuswahl, setZielScopeAuswahl] = useState<string>('user');
  const [kopieTitel, setKopieTitel] = useState<string>(`${reel.title} (Kopie)`);
  const [includeBreakdown, setIncludeBreakdown] = useState<boolean>(true);

  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const [erfolg, setErfolg] = useState<string | null>(null);

  useEffect(() => {
    api
      .holeStorageLocations({ entityUri: `sideline://video/reel/${reel.id}` })
      .then((res) => {
        if (res.locations?.[0]?.nodeId) setAktuellerPoolId(res.locations[0].nodeId);
        setLocations(res.locations ?? []);
      })
      .catch(() => undefined);
  }, [api, reel.id]);

  const handlePoolMigrieren = async () => {
    if (!zielPoolId) return;
    setLaeuft(true);
    setFehler(null);
    setErfolg(null);
    try {
      const res = await api.migriereReelPool(reel.id, {
        targetNodeId: zielPoolId,
        deleteSource: migrationsModus === 'move',
      });
      if (res.result.failed.length > 0) {
        setFehler(
          `Teilweise fehlgeschlagen (${res.result.failed.length} Dateien): ${res.result.failed[0]?.error ?? ''}`
        );
      } else {
        setAktuellerPoolId(res.storageNodeId);
        setErfolg(
          `${res.result.migrated.length} Dateien (${formatiereGroesse(res.result.bytesMigrated)}) in Pool "${zielPoolId}" übertragen.`
        );
        if (onAktualisiert) await onAktualisiert();
      }
    } catch (err) {
      setFehler(err instanceof Error ? err.message : 'Pool-Wechsel fehlgeschlagen.');
    } finally {
      setLaeuft(false);
    }
  };

  const handleCrossScopeKopie = async () => {
    setLaeuft(true);
    setFehler(null);
    setErfolg(null);
    try {
      const targetScope =
        zielScopeAuswahl === 'user'
          ? ({ type: 'user' } as const)
          : ({ type: 'space', spaceId: zielScopeAuswahl } as const);
      const res = await api.kopiereReelInScope(reel.id, {
        targetScope,
        includeBreakdown,
        targetTitle: kopieTitel.trim() || undefined,
      });
      setErfolg(
        `Unabhängige Kopie erstellt (${res.copyResult.copied.length} Dateien, ${formatiereGroesse(res.copyResult.bytesCopied)}).`
      );
      if (onAktualisiert) await onAktualisiert();
    } catch (err) {
      setFehler(err instanceof Error ? err.message : 'Cross-Scope-Kopie fehlgeschlagen.');
    } finally {
      setLaeuft(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={t('storageActionsTitle')}
    >
      <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-xl border border-sl-border bg-sl-surface p-6 space-y-5">
        <div className="flex items-start justify-between gap-3 border-b border-sl-border pb-4">
          <div className="min-w-0 space-y-0.5">
            <h2 className="text-base font-semibold text-sl-heading">{t('storageActionsTitle')}</h2>
            <p className="truncate text-xs text-sl-muted video-tabular">
              {reel.title} · Pool: <span className="font-mono text-sl-primary">{aktuellerPoolId}</span>
              {' · '}
              <span className="font-mono">{formatiereGroesse(reel.totalSizeBytes ?? 0)}</span>
              {locations.length > 0 ? ` · ${locations.length} Objekte` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onSchliessen}
            className="rounded-md p-1.5 text-sl-muted hover:bg-sl-elevated hover:text-sl-heading"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Ebene-1 / Ebene-2 Umschalter */}
        <div className="grid grid-cols-2 gap-1 rounded-lg border border-sl-border bg-sl-canvas p-1">
          <button
            type="button"
            disabled={!kannPoolWechseln}
            onClick={() => setAktiverTab('migrate')}
            className={`inline-flex items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors disabled:opacity-45 ${
              aktiverTab === 'migrate'
                ? 'bg-sl-elevated text-sl-heading'
                : 'text-sl-muted hover:text-sl-primary'
            }`}
          >
            <HardDrive className="h-3.5 w-3.5 text-sl-accent" aria-hidden="true" />
            <span>{t('storageTieringTitle')}</span>
          </button>
          <button
            type="button"
            onClick={() => setAktiverTab('copy')}
            className={`inline-flex items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              aktiverTab === 'copy'
                ? 'bg-sl-elevated text-sl-heading'
                : 'text-sl-muted hover:text-sl-primary'
            }`}
          >
            <Copy className="h-3.5 w-3.5 text-sl-accent" aria-hidden="true" />
            <span>{t('storageCopyToScopeTitle')}</span>
          </button>
        </div>

        {aktiverTab === 'migrate' && kannPoolWechseln ? (
          <div className="space-y-4">
            <p className="text-xs text-sl-muted">
              Verschiebt alle Videodateien dieses Reels innerhalb desselben Scopes auf einen anderen
              Speicher-Pool (z. B. Hot-Storage zu Archiv-Storage). Freigaben und Links bleiben
              erhalten.
            </p>

            <div className="space-y-2">
              {storagePools.map((pool) => {
                const istAktuell = pool.nodeId === aktuellerPoolId;
                const istBeschreibbar = pool.status === 'ACTIVE';
                const ausgewaehlt = zielPoolId === pool.nodeId;
                const verfuegbar =
                  pool.availableBytes !== null ? formatiereGroesse(pool.availableBytes) : 'Unbegrenzt';
                return (
                  <label
                    key={pool.nodeId}
                    className={`flex cursor-pointer items-center justify-between gap-3 rounded-lg border px-3.5 py-2.5 text-xs transition-colors ${
                      !istBeschreibbar || istAktuell
                        ? 'cursor-not-allowed border-sl-border bg-sl-canvas/60 opacity-55'
                        : ausgewaehlt
                          ? 'border-sl-accent bg-sl-accent/10 text-sl-heading'
                          : 'border-sl-border bg-sl-canvas text-sl-primary hover:border-sl-border-strong'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <input
                        type="radio"
                        name="targetPool"
                        disabled={!istBeschreibbar || istAktuell}
                        checked={ausgewaehlt}
                        onChange={() => setZielPoolId(pool.nodeId)}
                        className="accent-sl-accent"
                      />
                      <div className="min-w-0">
                        <div className="truncate font-semibold text-sl-heading">
                          {pool.label}
                          {istAktuell ? ' (Aktuell)' : ''}
                        </div>
                        <div className="font-mono text-[11px] text-sl-muted video-tabular">
                          {pool.nodeId} · {pool.status} · Frei: {verfuegbar}
                        </div>
                      </div>
                    </div>
                    {!istBeschreibbar && (
                      <span className="text-[11px] text-sl-muted shrink-0">Nur Lesen</span>
                    )}
                  </label>
                );
              })}
            </div>

            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-sl-muted">Übertragungsmodus</span>
              <select
                value={migrationsModus}
                onChange={(e) => setMigrationsModus(e.target.value as 'move' | 'copy')}
                className="rounded-md border border-sl-border bg-sl-canvas px-2.5 py-1.5 text-xs text-sl-heading focus:border-sl-accent focus:outline-none"
              >
                <option value="move">Verschieben (empfohlen · spart Speicher)</option>
                <option value="copy">Kopieren (Original im Quell-Pool behalten)</option>
              </select>
            </div>

            <div className="flex justify-end border-t border-sl-border pt-4">
              <button
                type="button"
                disabled={laeuft || !zielPoolId || zielPoolId === aktuellerPoolId}
                onClick={() => void handlePoolMigrieren()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-sl-accent px-4 py-2 text-xs font-semibold text-sl-accent-contrast hover:bg-sl-accent-hover disabled:opacity-45"
              >
                <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden="true" />
                {laeuft ? 'Übertrage...' : 'In gewählten Pool verschieben'}
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <p className="text-xs text-sl-muted">
              Erzeugt eine eigenständige Kopie dieses Videos (inkl. Mediendateien) in deinem
              persönlichen Bereich oder einem anderen aktiven Space. Funktioniert auch aus
              archivierten oder gesperrten Spaces.
            </p>

            <label className="block space-y-1 text-xs">
              <span className="text-sl-muted">Zielbereich</span>
              <select
                value={zielScopeAuswahl}
                onChange={(e) => setZielScopeAuswahl(e.target.value)}
                className="w-full rounded-lg border border-sl-border bg-sl-canvas px-3 py-2 text-xs text-sl-heading focus:border-sl-accent focus:outline-none"
              >
                <option value="user">Mein Bereich ({ctx.user.vollerName})</option>
                {beschreibbareSpaces.map((ms) => (
                  <option key={ms.spaceId} value={ms.spaceId}>
                    Space: {ms.name} ({ms.effectiveRole})
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1 text-xs">
              <span className="text-sl-muted">Titel der Kopie</span>
              <input
                type="text"
                value={kopieTitel}
                onChange={(e) => setKopieTitel(e.target.value)}
                className="w-full rounded-lg border border-sl-border bg-sl-canvas px-3 py-2 text-xs text-sl-heading focus:border-sl-accent focus:outline-none"
              />
            </label>

            <label className="inline-flex items-center gap-2 text-xs text-sl-primary">
              <input
                type="checkbox"
                checked={includeBreakdown}
                onChange={(e) => setIncludeBreakdown(e.target.checked)}
                className="accent-sl-accent"
              />
              <span>Spielzug-Breakdown-Daten mit in die Kopie übernehmen</span>
            </label>

            <div className="flex justify-end border-t border-sl-border pt-4">
              <button
                type="button"
                disabled={laeuft}
                onClick={() => void handleCrossScopeKopie()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-sl-accent px-4 py-2 text-xs font-semibold text-sl-accent-contrast hover:bg-sl-accent-hover disabled:opacity-45"
              >
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                {laeuft ? 'Kopiere...' : 'Kopie im Zielbereich anlegen'}
              </button>
            </div>
          </div>
        )}

        {fehler && (
          <div className="rounded-lg border border-sl-danger/40 bg-sl-danger/10 px-3 py-2 text-xs text-sl-danger-text">
            {fehler}
          </div>
        )}
        {erfolg && (
          <p className="inline-flex items-center gap-1.5 text-xs text-sl-accent">
            <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{erfolg}</span>
          </p>
        )}
      </div>
    </div>
  );
}
