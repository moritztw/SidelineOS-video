import { useEffect, useMemo, useState } from 'react';
import type {
  ObjectLocation,
  PluginLaufzeitKontext,
  StorageDriverNodeStatus,
  StorageNodeOwnerScope,
  StoragePoolType,
} from '@sidelineos/plugin-sdk';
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

function formatierePoolTyp(poolType: StoragePoolType): string {
  if (poolType === 'byo') return 'Eigener Pool (BYO)';
  if (poolType === 'inherited') return 'Geerbt';
  return 'System';
}

function formatierePoolStatus(status: StorageDriverNodeStatus): string {
  if (status === 'DRAINING') return 'Wird geleert';
  if (status === 'READONLY') return 'Nur Lesen';
  return 'Aktiv';
}

function zuRelativemStoragePfad(rawKey: string): string {
  const bereinigt = rawKey.trim().replace(/^\/+/, '');
  return bereinigt.replace(/^(?:spaces|users|teams)\/[^/]+\/video(?:[-_]analysis)?\//, '');
}

function ermittleZielScopeApiBasis(apiBaseUrl: string, zielScopeAuswahl: string): string {
  const basis = apiBaseUrl.replace(/\/(?:spaces\/[^/]+|me|user)\/?$/, '');
  return zielScopeAuswahl === 'user'
    ? `${basis}/me`
    : `${basis}/spaces/${encodeURIComponent(zielScopeAuswahl)}`;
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
  const [cleanupDelayMinutes, setCleanupDelayMinutes] = useState<number>(60);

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
        cleanupDelayMinutes,
      });
      if (res.result.failedCount > 0) {
        setFehler(
          `Teilweise fehlgeschlagen (${res.result.failedCount} Dateien): ${res.result.errors?.[0]?.message ?? ''}`
        );
      } else {
        setAktuellerPoolId(res.storageNodeId);
        setErfolg(
          `${res.result.migratedCount} Dateien (${formatiereGroesse(res.result.bytesMoved)}) in Pool "${zielPoolId}" übertragen.`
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
      const targetOwnerScope: StorageNodeOwnerScope =
        zielScopeAuswahl === 'user'
          ? `user:${ctx.user.uuid}`
          : `space:${zielScopeAuswahl}`;
      const neuerTitel = kopieTitel.trim() || `${reel.title} (Kopie)`;

      if (!ctx.isReadOnly) {
        const res = await api.kopiereReelInScope(reel.id, {
          targetOwnerScope,
          includeBreakdown,
          targetTitle: neuerTitel,
        });
        setErfolg(
          `Unabhängige Kopie erstellt (${res.copyResult.copiedCount} Dateien, ${formatiereGroesse(res.copyResult.bytesCopied)}).`
        );
        if (onAktualisiert) await onAktualisiert();
        return;
      }

      // ARCHIVED / LOCKED Quell-Space: Core blockiert Plugin-POSTs im Read-Only-Space,
      // erlaubt aber explizit GET-Routen + POST /_storage/copy-to-scope (2-Schritt-Kopie).
      const detail = await api.holeReelDetails(reel.id);
      const uniqueRelPaths: string[] = [];
      const rawToRel = new Map<string, string>();
      for (const play of detail.plays) {
        for (const src of Object.values(play.sources)) {
          if (!src.s3Key) continue;
          const rel = zuRelativemStoragePfad(src.s3Key);
          if (rel) {
            rawToRel.set(src.s3Key, rel);
            if (!uniqueRelPaths.includes(rel)) uniqueRelPaths.push(rel);
          }
        }
      }

      const copyStamp = Date.now();
      const copyRes =
        uniqueRelPaths.length > 0
          ? await api.kopiereObjekteUeberGateway({
              targetOwnerScope,
              items: uniqueRelPaths.map((relPath) => ({
                sourceKey: relPath,
                targetKey: `reels/copy-${copyStamp}/${relPath.split('/').pop() || 'clip.mp4'}`,
              })),
            })
          : {
              targetOwnerScope,
              targetNodeId: 'default',
              copiedCount: 0,
              failedCount: 0,
              bytesCopied: 0,
              items: [],
              errors: [],
            };

      if (copyRes.failedCount > 0 && copyRes.copiedCount === 0) {
        throw new Error(
          `Kopieren der Videodateien fehlgeschlagen: ${copyRes.errors?.[0]?.message ?? 'Unbekannter Fehler'}`
        );
      }

      const relToTargetKey = new Map<string, string>(
        copyRes.items.map((item) => [item.sourceKey, item.targetKey])
      );
      const zielApiBasis = ermittleZielScopeApiBasis(ctx.apiBaseUrl, zielScopeAuswahl);
      const zielIstUser = zielScopeAuswahl === 'user';
      const createRes = await fetch(`${zielApiBasis}/reels`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: neuerTitel,
          category: detail.reel.category,
          eventDate: detail.reel.eventDate,
          season: detail.reel.saison,
          visibility: zielIstUser ? 'PRIVATE' : 'STAFF_ONLY',
          shareScope: zielIstUser ? 'PRIVATE_ADMIN' : 'SPACE_MEMBERS',
          storageNodeId: copyRes.targetNodeId || 'default',
          plays: detail.plays.map((play) => ({
            playNumber: play.playNumber,
            breakdown: includeBreakdown ? play.breakdown : {},
            sources: Object.fromEntries(
              Object.entries(play.sources).map(([angleCode, src]) => {
                const rel = rawToRel.get(src.s3Key);
                return [
                  angleCode,
                  {
                    fileName: src.fileName,
                    s3Key: (rel && relToTargetKey.get(rel)) || src.s3Key,
                    sourceMode: src.sourceMode,
                    startMs: src.startMs,
                    endMs: src.endMs,
                    offsetMs: src.offsetMs ?? null,
                    fileSizeBytes: src.fileSizeBytes ?? 0,
                  },
                ];
              })
            ),
          })),
        }),
      });

      if (!createRes.ok) {
        const errBody = (await createRes.json().catch(() => ({}))) as { fehler?: string; error?: string };
        throw new Error(
          errBody.fehler ??
            errBody.error ??
            `Anlegen der Reel-Metadaten im Zielbereich fehlgeschlagen (HTTP ${createRes.status}).`
        );
      }

      setErfolg(
        `Unabhängige Kopie erstellt (${copyRes.copiedCount} Dateien, ${formatiereGroesse(copyRes.bytesCopied)}).`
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
                          {pool.nodeId} · {formatierePoolTyp(pool.poolType)} · {formatierePoolStatus(pool.status)}
                        </div>
                      </div>
                    </div>
                    {!istBeschreibbar && (
                      <span className="text-[11px] text-sl-muted shrink-0">
                        {formatierePoolStatus(pool.status)}
                      </span>
                    )}
                  </label>
                );
              })}
            </div>

            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-sl-muted">Bereinigung im Quell-Pool</span>
              <select
                value={cleanupDelayMinutes}
                onChange={(e) => setCleanupDelayMinutes(Number(e.target.value))}
                className="rounded-md border border-sl-border bg-sl-canvas px-2.5 py-1.5 text-xs text-sl-heading focus:border-sl-accent focus:outline-none"
              >
                <option value={0}>Sofort (0 Min. · spart direkt Speicher)</option>
                <option value={60}>Nach 60 Minuten (empfohlen)</option>
                <option value={1440}>Nach 24 Stunden (Sicherheits-Puffer)</option>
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
