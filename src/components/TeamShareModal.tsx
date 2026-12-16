import { useEffect, useMemo, useState } from 'react';
import type { PluginLaufzeitKontext } from '@sidelineos/plugin-sdk';
import {
  Calendar,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Link2,
  Lock,
  Plus,
  Save,
  Tag,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useVideoAnalysis } from '../context/VideoAnalysisContext';
import { erstelleVideoTranslator } from '../i18n/woerterbuch';
import {
  VIDEO_SHARE_PRESETS,
  erkenneSharePreset,
  videoPermissionsZuCoreGrant,
} from '../services/sharePermissions';
import { erstelleStandardTeamSchema } from '../services/taggingEngine';
import type {
  PublicShareLinkInfo,
  ReelShareScope,
  VideoReelEintrag,
  VideoShareEintrag,
  VideoSharePermission,
  VideoSharePresetId,
  VideoTargetScope,
} from '../types/video';

const DIREKTE_RECHTE_META: Array<{ id: VideoSharePermission; label: string; kurz: string }> = [
  { id: 'video:view', label: 'Ansehen', kurz: 'Ansehen' },
  {
    id: 'video:annotate_private',
    label: 'Eigene private Notizen & Zeichnungen',
    kurz: 'Privat annotieren',
  },
  {
    id: 'video:annotate_shared',
    label: 'Geteilte Notizen & Zeichnungen',
    kurz: 'Geteilt annotieren',
  },
  { id: 'video:manage', label: 'Metadaten & Breakdown bearbeiten', kurz: 'Verwalten' },
  { id: 'video:share', label: 'Weiterteilen', kurz: 'Teilen' },
];

type ZielTyp = 'space' | 'user' | 'space-role';

function normalisiereInitialScope(scope?: ReelShareScope): 'PRIVATE_ADMIN' | 'SPACE_MEMBERS' | 'SELECTED_TAGS' {
  if (scope === 'PRIVATE_ADMIN') return 'PRIVATE_ADMIN';
  if (scope === 'SELECTED_TAGS') return 'SELECTED_TAGS';
  return 'SPACE_MEMBERS';
}

export function TeamShareModal({
  ctx,
  reel,
  clubScopeMode = false,
  onSchliessen,
  onAktualisiert,
}: {
  ctx: PluginLaufzeitKontext;
  reel: VideoReelEintrag;
  clubScopeMode?: boolean;
  onSchliessen: () => void;
  onAktualisiert?: () => Promise<void>;
}) {
  const t = erstelleVideoTranslator(ctx.locale);
  const { api, teamSchema } = useVideoAnalysis();
  const schema = teamSchema ?? erstelleStandardTeamSchema(ctx.space?.id ?? reel.teamId);
  const alleFelder = schema.fields.filter((f) => f.aktiv);

  // Ebene A: Basis-Sichtbarkeit im aktuellen Space
  const [shareScope, setShareScope] = useState<'PRIVATE_ADMIN' | 'SPACE_MEMBERS' | 'SELECTED_TAGS'>(
    () => normalisiereInitialScope(reel.shareScope)
  );
  const [allowedTags, setAllowedTags] = useState<string[]>(reel.allowedTags ?? []);
  const [neuerTag, setNeuerTag] = useState('');

  // Ebene B: Hybrid Core-Grants + granulare Video-Rechte
  const [direkteShares, setDirekteShares] = useState<VideoShareEintrag[]>(reel.shares ?? []);
  const [zielTyp, setZielTyp] = useState<ZielTyp>('space');
  const [zielId, setZielId] = useState('');
  const [zielRolle, setZielRolle] = useState<'SPACE_ADMIN' | 'STAFF' | 'MEMBER'>('STAFF');
  const [zielLabel, setZielLabel] = useState('');
  const [presetId, setPresetId] = useState<VideoSharePresetId | 'custom'>('viewer');
  const [zielRechte, setZielRechte] = useState<VideoSharePermission[]>([
    ...VIDEO_SHARE_PRESETS[0].permissions,
  ]);
  const [feinRechteOffen, setFeinRechteOffen] = useState(false);
  const [expiresAt, setExpiresAt] = useState('');

  // Metadaten-Freigabe & Ebene C (Public Share Link)
  const [includeMetadata, setIncludeMetadata] = useState(true);
  const [ausgewaehlteFelder, setAusgewaehlteFelder] = useState<string[]>(
    alleFelder.map((f) => f.key)
  );
  const [linkLabel, setLinkLabel] = useState('Scouting-Austausch');
  const [laufzeitTage, setLaufzeitTage] = useState(7);
  const [links, setLinks] = useState<PublicShareLinkInfo[]>([]);
  const [neuerToken, setNeuerToken] = useState<string | null>(null);

  const [speichert, setSpeichert] = useState(false);
  const [hinweis, setHinweis] = useState<string | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);

  const hatSpaceKontext = Boolean(ctx.space);
  const bekannteTags = useMemo(() => {
    const set = new Set<string>([
      ...(ctx.userTags ?? []),
      ...Object.keys(schema.annotationSharing?.groupColors ?? {}),
      ...allowedTags,
    ]);
    return Array.from(set).filter(Boolean).sort();
  }, [ctx.userTags, schema.annotationSharing?.groupColors, allowedTags]);

  const andereSpaces = useMemo(
    () => (ctx.memberSpaces ?? []).filter((ms) => ms.spaceId !== ctx.space?.id && ms.status === 'ACTIVE'),
    [ctx.memberSpaces, ctx.space?.id]
  );

  useEffect(() => {
    api
      .holeVideoShares(reel.id)
      .then((res) => setDirekteShares(res.shares))
      .catch(() => undefined);
    if (!clubScopeMode) {
      api
        .holeShareLinks(reel.id)
        .then((res) => setLinks(res.links))
        .catch(() => undefined);
    }
  }, [api, reel.id, clubScopeMode]);

  const toggleFeld = (key: string) => {
    setAusgewaehlteFelder((alt) =>
      alt.includes(key) ? alt.filter((k) => k !== key) : [...alt, key]
    );
  };

  const toggleAllowedTag = (tag: string) => {
    setAllowedTags((alt) => (alt.includes(tag) ? alt.filter((x) => x !== tag) : [...alt, tag]));
  };

  const handleTagHinzufuegen = () => {
    const clean = neuerTag.trim();
    if (!clean) return;
    if (!allowedTags.includes(clean)) {
      setAllowedTags((alt) => [...alt, clean]);
    }
    setNeuerTag('');
  };

  const handlePresetWahl = (id: VideoSharePresetId) => {
    setPresetId(id);
    const preset = VIDEO_SHARE_PRESETS.find((p) => p.id === id);
    if (preset) {
      setZielRechte([...preset.permissions]);
    }
  };

  const toggleDirektesRecht = (recht: VideoSharePermission) => {
    if (recht === 'video:view') return;
    setZielRechte((alt) => {
      const next = alt.includes(recht) ? alt.filter((r) => r !== recht) : [...alt, recht];
      setPresetId(erkenneSharePreset(next));
      return next;
    });
  };

  const handleSpaceBasisSpeichern = async () => {
    setFehler(null);
    setHinweis(null);
    setSpeichert(true);
    try {
      const payload = {
        shareScope,
        allowedTags: shareScope === 'SELECTED_TAGS' ? allowedTags : [],
      };
      if (clubScopeMode) {
        await api.aktualisiereClubReelFreigabe(reel.id, payload);
      } else {
        await api.aktualisiereReelFreigabe(reel.id, payload);
      }
      setHinweis('Basis-Sichtbarkeit im Space gespeichert.');
      if (onAktualisiert) await onAktualisiert();
    } catch (err) {
      setFehler(err instanceof Error ? err.message : 'Basis-Sichtbarkeit konnte nicht gespeichert werden.');
    } finally {
      setSpeichert(false);
    }
  };

  const handleDirektenShareAnlegen = async () => {
    const bereinigt = zielId.trim();
    if (!bereinigt) {
      setFehler('Bitte einen Ziel-Space oder eine Benutzer-UUID angeben.');
      return;
    }
    setFehler(null);
    setHinweis(null);
    setSpeichert(true);
    try {
      const targetScope: VideoTargetScope =
        zielTyp === 'space-role'
          ? (`space-role:${bereinigt}:${zielRolle}` as VideoTargetScope)
          : (`${zielTyp}:${bereinigt}` as VideoTargetScope);
      const isoExpires = expiresAt ? new Date(`${expiresAt}T23:59:59Z`).toISOString() : null;
      const spaceName = andereSpaces.find((ms) => ms.spaceId === bereinigt)?.name;
      const autoLabel =
        zielLabel.trim() ||
        (zielTyp === 'space' && spaceName
          ? spaceName
          : zielTyp === 'space-role' && spaceName
            ? `${spaceName} (${zielRolle})`
            : undefined);

      const res = await api.speichereVideoShare(reel.id, {
        targetScope,
        targetLabel: autoLabel,
        permissions: zielRechte,
        allowedFields: includeMetadata ? ausgewaehlteFelder : [],
        expiresAt: isoExpires,
      });
      setDirekteShares((alt) => [
        res.share,
        ...alt.filter((s) => s.targetScope !== res.share.targetScope),
      ]);
      setZielId('');
      setZielLabel('');
      setExpiresAt('');
      setHinweis(`Freigabe für ${res.share.targetLabel ?? res.share.targetScope} gespeichert.`);
      if (onAktualisiert) await onAktualisiert();
    } catch (err) {
      setFehler(err instanceof Error ? err.message : 'Freigabe konnte nicht gespeichert werden.');
    } finally {
      setSpeichert(false);
    }
  };

  const handleDirektenShareWiderrufen = async (shareId: string) => {
    setFehler(null);
    try {
      await api.entferneVideoShare(reel.id, shareId);
      setDirekteShares((alt) => alt.filter((s) => s.id !== shareId));
      if (onAktualisiert) await onAktualisiert();
    } catch (err) {
      setFehler(err instanceof Error ? err.message : 'Freigabe konnte nicht widerrufen werden.');
    }
  };

  const handleLinkErstellen = async () => {
    setFehler(null);
    try {
      const res = await api.erstelleShareLink(reel.id, {
        label: linkLabel,
        includeMetadata,
        allowedFields: includeMetadata ? ausgewaehlteFelder : [],
        expiresInDays: laufzeitTage,
      });
      setLinks((alt) => [res.link, ...alt]);
      if (res.link.token) setNeuerToken(res.link.token);
    } catch (err) {
      setFehler(err instanceof Error ? err.message : 'Link konnte nicht erstellt werden.');
    }
  };

  const aktuellesCoreLevel = videoPermissionsZuCoreGrant(zielRechte);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={t('shareModalTitle')}
    >
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-sl-border bg-sl-surface p-6 space-y-5">
        <div className="flex items-center justify-between border-b border-sl-border pb-4">
          <div className="min-w-0">
            <h2 className="text-lg font-semibold text-sl-heading">{t('shareModalTitle')}</h2>
            <p className="truncate text-xs text-sl-muted">
              {reel.title}
              {reel.ownerScope ? ` · Eigentümer: ${reel.ownerScope}` : ''}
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

        {/* Ebene A: Basis-Sichtbarkeit im aktuellen Space */}
        {hatSpaceKontext && (
          <div className="space-y-3 rounded-lg border border-sl-border bg-sl-canvas p-4">
            <div className="flex items-center gap-2 text-xs font-semibold text-sl-heading">
              <Users className="h-4 w-4 text-sl-accent" aria-hidden="true" />
              Basis-Sichtbarkeit im Space ({ctx.space?.name})
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {(
                [
                  {
                    id: 'PRIVATE_ADMIN',
                    label: t('scopePrivateAdmin'),
                    desc: 'Nur Uploader, Staff & Admins',
                    icon: Lock,
                  },
                  {
                    id: 'SPACE_MEMBERS',
                    label: t('scopeSpaceMembers'),
                    desc: 'Alle Mitglieder in diesem Space',
                    icon: Users,
                  },
                  {
                    id: 'SELECTED_TAGS',
                    label: t('scopeSelectedTags'),
                    desc: 'Nur Mitglieder mit gewählten Tags',
                    icon: Tag,
                  },
                ] as const
              ).map((opt) => {
                const Icon = opt.icon;
                const aktiv = shareScope === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setShareScope(opt.id)}
                    className={`flex items-start gap-2 rounded-lg border px-3 py-2.5 text-left transition-colors ${
                      aktiv
                        ? 'border-sl-accent bg-sl-accent/10 text-sl-heading'
                        : 'border-sl-border bg-sl-surface text-sl-primary hover:border-sl-border-strong'
                    }`}
                  >
                    <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sl-accent" aria-hidden="true" />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold">{opt.label}</div>
                      <div className="text-[11px] text-sl-muted">{opt.desc}</div>
                    </div>
                  </button>
                );
              })}
            </div>

            {shareScope === 'SELECTED_TAGS' && (
              <div className="space-y-2.5 border-t border-sl-border pt-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  {bekannteTags.map((tag) => {
                    const aktiv = allowedTags.includes(tag);
                    return (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => toggleAllowedTag(tag)}
                        className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                          aktiv
                            ? 'border-sl-accent bg-sl-accent/15 text-sl-accent'
                            : 'border-sl-border bg-sl-surface text-sl-muted hover:text-sl-heading'
                        }`}
                      >
                        {tag}
                      </button>
                    );
                  })}
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={neuerTag}
                    onChange={(e) => setNeuerTag(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleTagHinzufuegen();
                      }
                    }}
                    placeholder="Neuen Space-Tag hinzufügen (z. B. Angriff, U19, Torwart)..."
                    className="flex-1 rounded-md border border-sl-border bg-sl-surface px-3 py-1.5 text-xs text-sl-heading focus:border-sl-accent focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleTagHinzufuegen}
                    className="rounded-md bg-sl-elevated px-3 py-1.5 text-xs font-medium text-sl-heading hover:bg-sl-border-strong whitespace-nowrap"
                  >
                    Hinzufügen
                  </button>
                </div>
              </div>
            )}

            <div className="flex items-center justify-end border-t border-sl-border pt-3">
              <button
                type="button"
                disabled={speichert || ctx.isReadOnly}
                onClick={() => void handleSpaceBasisSpeichern()}
                className="inline-flex items-center gap-1.5 rounded-md bg-sl-accent px-3.5 py-1.5 text-xs font-semibold text-sl-accent-contrast hover:bg-sl-accent-hover disabled:opacity-45"
              >
                <Save className="h-3.5 w-3.5" aria-hidden="true" />
                {speichert ? 'Speichere...' : 'Basis-Sichtbarkeit speichern'}
              </button>
            </div>
          </div>
        )}

        {/* Ebene B: Hybrid Core-Grants + feingranulare Video-Rechte */}
        <div className="space-y-3 rounded-lg border border-sl-border bg-sl-canvas p-4">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-sl-heading">
              <UserPlus className="h-4 w-4 text-sl-accent" aria-hidden="true" />
              {t('directSharesTitle')}
            </div>
            <p className="text-[11px] text-sl-muted">{t('directSharesSubtitle')}</p>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-[140px_1fr_1fr]">
            <select
              aria-label="Ziel-Typ"
              value={zielTyp}
              onChange={(e) => {
                setZielTyp(e.target.value as ZielTyp);
                setZielId('');
              }}
              className="rounded-md border border-sl-border bg-sl-surface px-2.5 py-1.5 text-xs text-sl-heading focus:border-sl-accent focus:outline-none"
            >
              <option value="space">Space (space:)</option>
              <option value="user">Benutzer (user:)</option>
              <option value="space-role">Space-Rolle</option>
            </select>

            {(zielTyp === 'space' || zielTyp === 'space-role') && andereSpaces.length > 0 ? (
              <select
                aria-label="Ziel-Space wählen"
                value={zielId}
                onChange={(e) => setZielId(e.target.value)}
                className="rounded-md border border-sl-border bg-sl-surface px-2.5 py-1.5 text-xs text-sl-heading focus:border-sl-accent focus:outline-none"
              >
                <option value="">Space auswählen...</option>
                {andereSpaces.map((ms) => (
                  <option key={ms.spaceId} value={ms.spaceId}>
                    {ms.name} ({ms.spaceId})
                  </option>
                ))}
              </select>
            ) : (
              <input
                type="text"
                value={zielId}
                onChange={(e) => setZielId(e.target.value)}
                placeholder={
                  zielTyp === 'user' ? 'Benutzer-UUID eingeben...' : 'Space-ID eingeben...'
                }
                className="rounded-md border border-sl-border bg-sl-surface px-3 py-1.5 text-xs text-sl-heading focus:border-sl-accent focus:outline-none"
              />
            )}

            {zielTyp === 'space-role' ? (
              <select
                aria-label="Rolle im Ziel-Space"
                value={zielRolle}
                onChange={(e) => setZielRolle(e.target.value as 'SPACE_ADMIN' | 'STAFF' | 'MEMBER')}
                className="rounded-md border border-sl-border bg-sl-surface px-2.5 py-1.5 text-xs text-sl-heading focus:border-sl-accent focus:outline-none"
              >
                <option value="SPACE_ADMIN">Admins (SPACE_ADMIN)</option>
                <option value="STAFF">Staff / Trainer (STAFF)</option>
                <option value="MEMBER">Mitglieder (MEMBER)</option>
              </select>
            ) : (
              <input
                type="text"
                value={zielLabel}
                onChange={(e) => setZielLabel(e.target.value)}
                placeholder="Anzeigename (optional)"
                className="rounded-md border border-sl-border bg-sl-surface px-3 py-1.5 text-xs text-sl-heading focus:border-sl-accent focus:outline-none"
              />
            )}
          </div>

          {/* 3 Presets + ausklappbare Fein-Rechte */}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {VIDEO_SHARE_PRESETS.map((preset) => {
              const aktiv = presetId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => handlePresetWahl(preset.id)}
                  className={`rounded-lg border px-3 py-2 text-left transition-colors ${
                    aktiv
                      ? 'border-sl-accent bg-sl-accent/10 text-sl-heading'
                      : 'border-sl-border bg-sl-surface text-sl-primary hover:border-sl-border-strong'
                  }`}
                >
                  <div className="text-xs font-semibold">
                    {ctx.locale === 'en' ? preset.labelEn : preset.labelDe}
                  </div>
                  <div className="mt-0.5 text-[11px] text-sl-muted">
                    {ctx.locale === 'en' ? preset.beschreibungEn : preset.beschreibungDe}
                  </div>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <button
              type="button"
              onClick={() => setFeinRechteOffen((v) => !v)}
              className="inline-flex items-center gap-1 text-sl-muted hover:text-sl-heading"
            >
              {feinRechteOffen ? (
                <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>
                Fein-Rechte anpassen (Core-Grant:{' '}
                <span className="font-mono text-sl-accent">{aktuellesCoreLevel}</span>)
              </span>
            </button>

            <label className="inline-flex items-center gap-1.5 text-[11px] text-sl-muted">
              <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Ablauf (optional):</span>
              <input
                type="date"
                value={expiresAt}
                onChange={(e) => setExpiresAt(e.target.value)}
                className="rounded border border-sl-border bg-sl-surface px-2 py-0.5 text-xs text-sl-heading focus:border-sl-accent focus:outline-none"
              />
            </label>
          </div>

          {feinRechteOffen && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-md border border-sl-border bg-sl-surface p-3 text-xs">
              {DIREKTE_RECHTE_META.map((recht) => (
                <label key={recht.id} className="inline-flex items-center gap-1.5 text-sl-primary">
                  <input
                    type="checkbox"
                    checked={zielRechte.includes(recht.id)}
                    disabled={recht.id === 'video:view'}
                    onChange={() => toggleDirektesRecht(recht.id)}
                    className="accent-sl-accent"
                  />
                  <span>{recht.label}</span>
                </label>
              ))}
            </div>
          )}

          <div className="flex items-center justify-end border-t border-sl-border pt-2.5">
            <button
              type="button"
              disabled={speichert || ctx.isReadOnly || !zielId.trim()}
              onClick={() => void handleDirektenShareAnlegen()}
              className="inline-flex items-center gap-1.5 rounded-md bg-sl-elevated px-3 py-1.5 text-xs font-medium text-sl-heading hover:bg-sl-border-strong disabled:opacity-45"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Freigabe speichern
            </button>
          </div>

          {direkteShares.length > 0 && (
            <div className="space-y-1.5 border-t border-sl-border pt-2.5">
              {direkteShares.map((s) => {
                const coreLevel = s.coreGrantPermission ?? videoPermissionsZuCoreGrant(s.permissions);
                return (
                  <div
                    key={s.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-sl-border bg-sl-surface px-3 py-2 text-xs"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="truncate font-medium text-sl-heading">
                        {s.targetLabel ? `${s.targetLabel} · ` : ''}
                        <span className="font-mono text-[11px] text-sl-muted">{s.targetScope}</span>
                      </div>
                      <div className="text-[11px] text-sl-muted video-tabular">
                        Core: <span className="font-mono text-sl-accent">{coreLevel}</span> ·{' '}
                        {s.permissions
                          .map((p) => DIREKTE_RECHTE_META.find((m) => m.id === p)?.kurz ?? p)
                          .join(' · ')}
                        {s.expiresAt ? ` · bis ${s.expiresAt.slice(0, 10)}` : ''}
                      </div>
                    </div>
                    {!ctx.isReadOnly && (
                      <button
                        type="button"
                        onClick={() => void handleDirektenShareWiderrufen(s.id)}
                        className="inline-flex items-center gap-1 text-sl-danger-text hover:underline whitespace-nowrap shrink-0"
                      >
                        <Trash2 className="h-3 w-3" aria-hidden="true" />
                        Widerrufen
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Option: Metadaten mit freigeben */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <label className="inline-flex items-center gap-2 font-semibold text-sl-heading">
              <input
                type="checkbox"
                checked={includeMetadata}
                onChange={(e) => setIncludeMetadata(e.target.checked)}
                className="accent-sl-accent"
              />
              Breakdown-Metadaten mit freigeben (private Notizen &amp; Zeichnungen bleiben immer privat)
            </label>
            {includeMetadata && (
              <button
                type="button"
                onClick={() =>
                  setAusgewaehlteFelder(
                    ausgewaehlteFelder.length === alleFelder.length
                      ? []
                      : alleFelder.map((f) => f.key)
                  )
                }
                className="text-sl-accent hover:underline"
              >
                Alle umschalten
              </button>
            )}
          </div>

          {includeMetadata && (
            <div className="grid grid-cols-3 gap-2 rounded-lg border border-sl-border bg-sl-canvas p-3 sm:grid-cols-4">
              {alleFelder.map((feld) => (
                <label
                  key={feld.key}
                  className="inline-flex items-center gap-1.5 text-xs text-sl-primary"
                >
                  <input
                    type="checkbox"
                    checked={ausgewaehlteFelder.includes(feld.key)}
                    onChange={() => toggleFeld(feld.key)}
                    className="accent-sl-accent"
                  />
                  <span className="truncate">{feld.label}</span>
                </label>
              ))}
            </div>
          )}
        </div>

        {/* Ebene C: Öffentlicher Download-Link (/share/<token>) */}
        {!clubScopeMode && (
          <div className="space-y-3 rounded-lg border border-sl-border bg-sl-canvas p-4">
            <div className="flex items-center gap-2 text-xs font-semibold text-sl-heading">
              <Link2 className="h-4 w-4 text-sl-accent" aria-hidden="true" />
              Öffentlicher Download-Link (/share/&lt;token&gt;)
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={linkLabel}
                onChange={(e) => setLinkLabel(e.target.value)}
                className="flex-1 min-w-[160px] rounded-md border border-sl-border bg-sl-surface px-3 py-1.5 text-xs text-sl-heading"
              />
              <select
                value={laufzeitTage}
                onChange={(e) => setLaufzeitTage(Number(e.target.value))}
                className="rounded-md border border-sl-border bg-sl-surface px-2.5 py-1.5 text-xs text-sl-heading"
              >
                <option value={1}>1 Tag</option>
                <option value={7}>7 Tage</option>
                <option value={30}>30 Tage</option>
              </select>
              <button
                type="button"
                disabled={ctx.isReadOnly}
                onClick={() => void handleLinkErstellen()}
                className="rounded-md bg-sl-accent px-3 py-1.5 text-xs font-semibold text-sl-accent-contrast hover:bg-sl-accent-hover disabled:opacity-45 whitespace-nowrap"
              >
                Link erzeugen
              </button>
            </div>

            {neuerToken && (
              <div className="flex items-center justify-between gap-2 rounded-md border border-sl-accent/50 bg-sl-surface px-3 py-2 text-xs">
                <code className="truncate font-mono text-sl-accent">/share/{neuerToken}</code>
                <button
                  type="button"
                  onClick={() =>
                    navigator.clipboard?.writeText(`${window.location.origin}/share/${neuerToken}`)
                  }
                  className="inline-flex items-center gap-1 rounded bg-sl-elevated px-2 py-1 text-sl-heading shrink-0"
                >
                  <Copy className="h-3 w-3" aria-hidden="true" /> Kopieren
                </button>
              </div>
            )}

            {links.length > 0 && (
              <div className="space-y-1.5 pt-1">
                {links.map((l) => (
                  <div
                    key={l.id}
                    className="flex items-center justify-between gap-2 text-xs text-sl-muted"
                  >
                    <span>
                      {l.label} ·{' '}
                      {l.includeMetadata === false
                        ? 'Nur Video'
                        : `${l.allowedFields.length} Felder`}{' '}
                      · läuft ab {l.expiresAt.slice(0, 10)} {l.revokedAt ? '(widerrufen)' : ''}
                    </span>
                    {!l.revokedAt && !ctx.isReadOnly && (
                      <button
                        type="button"
                        onClick={async () => {
                          await api.widerrufeShareLink(l.id);
                          setLinks((alt) =>
                            alt.map((x) =>
                              x.id === l.id ? { ...x, revokedAt: new Date().toISOString() } : x
                            )
                          );
                        }}
                        className="inline-flex items-center gap-1 text-sl-danger-text hover:underline whitespace-nowrap"
                      >
                        <Trash2 className="h-3 w-3" aria-hidden="true" /> Widerrufen
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {fehler && (
          <div className="rounded-lg border border-sl-danger/40 bg-sl-danger/10 px-3 py-2 text-xs text-sl-danger-text">
            {fehler}
          </div>
        )}
        {hinweis && (
          <p className="inline-flex items-center gap-1.5 text-xs text-sl-accent">
            <Check className="h-3.5 w-3.5" aria-hidden="true" />
            {hinweis}
          </p>
        )}
      </div>
    </div>
  );
}
