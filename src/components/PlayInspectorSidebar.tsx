import { useMemo, useRef, type RefObject } from 'react';
import type { SpaceRolle } from '@sidelineos/plugin-sdk';
import {
  ChevronLeft,
  ChevronRight,
  Film,
  Lock,
  MessageSquare,
  MessageSquarePlus,
  Pencil,
  Trash2,
} from 'lucide-react';
import {
  holeFarbeFuerSichtbarkeit,
  holeLabelFuerSichtbarkeit,
  istStaffOderAdminRolle,
  type TimelineAnmerkungsMarker,
} from '../services/annotationVisibility';
import { formatiereFrameTimecode, frameIndexZuMs } from '../services/frameAndHotkeys';
import {
  berechneGainLoss,
  berechneNeueFeldposition,
  ergaenzeTeamWoerterbuch,
  ermittleSichtbareSpalten,
} from '../services/taggingEngine';
import type {
  AnmerkungsFreigabeKonfig,
  CoachNotiz,
  EckPosition,
  PlayBreakdownDaten,
  PlayEintrag,
  SichtbarkeitsStufe,
  TeamTaggingSchema,
  WinkelCode,
} from '../types/video';

export type InspectorTab = 'breakdown' | 'notes';

interface ZielgruppenOption {
  id: SichtbarkeitsStufe;
  label: string;
  kurz: string;
  color: string;
}

interface PlayInspectorSidebarProps {
  tab: InspectorTab;
  onTabChange: (tab: InspectorTab) => void;
  play: PlayEintrag;
  playIndex: number;
  totalPlays: number;
  vorherigesPlay?: PlayEintrag;
  aktiverWinkel: WinkelCode;
  aktuellerFrame: number;
  aktuelleMs: number;
  schema: TeamTaggingSchema;
  teamRolle: SpaceRolle | null;
  viewerUuid: string;
  readOnly: boolean;
  canAnnotatePrivate: boolean;
  canAnnotateShared: boolean;
  erlaubteSpalten?: string[] | null;
  sharingKonfig: AnmerkungsFreigabeKonfig;
  zielgruppenOptionen: ZielgruppenOption[];
  locale: 'de' | 'en';
  playNotizen: CoachNotiz[];
  timelineMarker: TimelineAnmerkungsMarker[];
  noteFilter?: 'ALL' | SichtbarkeitsStufe;
  onNoteFilterChange?: (val: 'ALL' | SichtbarkeitsStufe) => void;
  notizEntwurfText: string;
  notizZielgruppe: SichtbarkeitsStufe;
  notizEcke: EckPosition;
  notizInputRef: RefObject<HTMLTextAreaElement | null>;
  onNotizTextChange: (val: string) => void;
  onNotizZielgruppeChange: (val: SichtbarkeitsStufe) => void;
  onNotizEckeChange: (val: EckPosition) => void;
  onNotizAnlegen: () => Promise<void>;
  onNotizLoeschen: (noteId: string) => Promise<void>;
  onSpringeZuFrame: (frameIndex: number) => void;
  onPrevPlay: () => void;
  onNextPlay: () => void;
  onUpdatePlay: (playId: string, breakdown: PlayBreakdownDaten) => Promise<void>;
  onSchemaLearn: (nextSchema: TeamTaggingSchema) => Promise<void>;
}

const SCHNELL_KEYS = new Set(['play_number', 'odk', 'dn', 'dist', 'yard_line', 'gn_ls', 'play_type']);

export function PlayInspectorSidebar({
  tab,
  onTabChange,
  play,
  playIndex,
  totalPlays,
  vorherigesPlay,
  aktiverWinkel,
  aktuellerFrame,
  aktuelleMs,
  schema,
  teamRolle,
  viewerUuid,
  readOnly,
  canAnnotatePrivate,
  canAnnotateShared,
  erlaubteSpalten,
  sharingKonfig,
  zielgruppenOptionen,
  locale,
  playNotizen,
  timelineMarker,
  noteFilter = 'ALL',
  onNoteFilterChange,
  notizEntwurfText,
  notizZielgruppe,
  notizEcke,
  notizInputRef,
  onNotizTextChange,
  onNotizZielgruppeChange,
  onNotizEckeChange,
  onNotizAnlegen,
  onNotizLoeschen,
  onSpringeZuFrame,
  onPrevPlay,
  onNextPlay,
  onUpdatePlay,
  onSchemaLearn,
}: PlayInspectorSidebarProps) {
  const istCoachOderAdmin = !readOnly && (istStaffOderAdminRolle(teamRolle) || teamRolle === null);
  const darfNotizErstellen = canAnnotatePrivate || canAnnotateShared;
  const istPrivatGewaehlt = notizZielgruppe === 'PRIVATE' || !canAnnotateShared;
  const feldRefs = useRef<Array<HTMLInputElement | HTMLSelectElement | null>>([]);

  const sichtbareSpalten = useMemo(
    () => ermittleSichtbareSpalten(schema, erlaubteSpalten),
    [schema, erlaubteSpalten]
  );

  const spaltenMap = useMemo(
    () => new Map(sichtbareSpalten.map((s) => [s.key, s])),
    [sichtbareSpalten]
  );

  const weitereSpalten = useMemo(
    () => sichtbareSpalten.filter((s) => !SCHNELL_KEYS.has(s.key)),
    [sichtbareSpalten]
  );

  const handleFeldAenderung = async (key: string, rohWert: string) => {
    if (!istCoachOderAdmin) return;
    const naechstesBreakdown: PlayBreakdownDaten = { ...play.breakdown };
    const feldKonfig = spaltenMap.get(key);

    if (feldKonfig?.typ === 'number') {
      naechstesBreakdown[key] = rohWert.trim() === '' ? undefined : Number(rohWert);
    } else {
      naechstesBreakdown[key] = rohWert === '' ? undefined : rohWert;
    }

    const vorherYardLn =
      typeof vorherigesPlay?.breakdown.yard_line === 'number'
        ? vorherigesPlay.breakdown.yard_line
        : undefined;

    if (key === 'yard_line') {
      const neueYardLn =
        typeof naechstesBreakdown.yard_line === 'number'
          ? naechstesBreakdown.yard_line
          : undefined;
      const berechneterGain = berechneGainLoss(
        vorherYardLn,
        neueYardLn,
        String(naechstesBreakdown.result ?? '')
      );
      if (berechneterGain !== undefined) {
        naechstesBreakdown.gn_ls = berechneterGain;
      }
    }

    if (key === 'gn_ls') {
      const startYard =
        typeof naechstesBreakdown.yard_line === 'number'
          ? naechstesBreakdown.yard_line
          : vorherYardLn;
      const neuerGain =
        typeof naechstesBreakdown.gn_ls === 'number' ? naechstesBreakdown.gn_ls : undefined;
      if (startYard !== undefined && neuerGain !== undefined) {
        const zielYard = berechneNeueFeldposition(
          startYard,
          neuerGain,
          String(naechstesBreakdown.result ?? '')
        );
        if (zielYard !== undefined && naechstesBreakdown.yard_line === undefined) {
          naechstesBreakdown.yard_line = zielYard;
        }
      }
    }

    await onUpdatePlay(play.id, naechstesBreakdown);

    if (feldKonfig?.typ === 'text' && rohWert.trim().length > 1) {
      const gelernt = ergaenzeTeamWoerterbuch(schema, key, rohWert);
      if (gelernt !== schema) {
        await onSchemaLearn(gelernt);
      }
    }
  };

  const odkFeld = spaltenMap.get('odk');
  const dnFeld = spaltenMap.get('dn');
  const distFeld = spaltenMap.get('dist');
  const yardFeld = spaltenMap.get('yard_line');
  const gainFeld = spaltenMap.get('gn_ls');
  const playTypeFeld = spaltenMap.get('play_type');

  const aktuellesOdk = String(play.breakdown.odk ?? '');
  const aktuellesDn = play.breakdown.dn !== undefined && play.breakdown.dn !== null ? Number(play.breakdown.dn) : null;
  const aktuellerPlayType = String(play.breakdown.play_type ?? '');

  const playTypeOptionen = playTypeFeld?.optionen?.length
    ? playTypeFeld.optionen
    : ['RUN', 'PASS', 'SCREEN', 'BLITZ', 'PUNT', 'KICK'];

  return (
    <aside
      aria-label="Play-Inspector"
      className="flex flex-col overflow-hidden rounded-xl border border-sl-border bg-sl-surface xl:sticky xl:top-4 xl:max-h-[calc(100vh-2rem)]"
    >
      {/* Kopfzeile mit Modus-Umschalter */}
      <div className="flex items-center justify-between gap-2 border-b border-sl-border px-4 py-3">
        <h2 className="text-sm font-semibold text-sl-heading">Play &amp; Breakdown</h2>
        <div className="inline-flex items-center rounded-lg border border-sl-border bg-sl-canvas p-0.5">
          <button
            type="button"
            onClick={() => onTabChange('breakdown')}
            className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
              tab === 'breakdown'
                ? 'bg-sl-surface text-sl-heading shadow-xs'
                : 'text-sl-muted hover:text-sl-primary'
            }`}
          >
            Breakdown
          </button>
          <button
            type="button"
            onClick={() => onTabChange('notes')}
            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
              tab === 'notes'
                ? 'bg-sl-surface text-sl-heading shadow-xs'
                : 'text-sl-muted hover:text-sl-primary'
            }`}
          >
            <span>Notizen</span>
            {playNotizen.length > 0 && (
              <span className="font-mono text-[10px] text-sl-accent video-tabular">
                {playNotizen.length}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Aktiver Spielzug – Auswahl-Kontextzeile */}
      <div className="flex items-center justify-between gap-2 border-b border-sl-border bg-sl-canvas/45 px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-sl-accent/15 text-sl-accent">
            <Film className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-sl-heading video-tabular">
              <span>Play #{play.playNumber}</span>
              <span className="text-sl-subtle">·</span>
              <span className="text-sl-muted font-normal">{aktiverWinkel}</span>
            </div>
            <div className="truncate font-mono text-[11px] text-sl-muted video-tabular">
              {formatiereFrameTimecode(aktuelleMs)} · Fr {aktuellerFrame}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={onPrevPlay}
            disabled={playIndex <= 0 && aktuelleMs <= 0}
            title="Vorheriger Spielzug / Clip-Start"
            className="rounded-md p-1.5 text-sl-muted hover:bg-sl-elevated hover:text-sl-heading disabled:opacity-35"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </button>
          <span className="px-1 font-mono text-[11px] text-sl-muted video-tabular">
            {playIndex + 1}/{Math.max(1, totalPlays)}
          </span>
          <button
            type="button"
            onClick={onNextPlay}
            disabled={playIndex < 0 || playIndex >= totalPlays - 1}
            title="Nächster Spielzug"
            className="rounded-md p-1.5 text-sl-muted hover:bg-sl-elevated hover:text-sl-heading disabled:opacity-35"
          >
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Scrollbarer Inspector-Inhalt */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {tab === 'breakdown' ? (
          <>
            {!istCoachOderAdmin && (
              <div className="flex items-center gap-1.5 text-[11px] text-sl-muted">
                <Lock className="h-3 w-3 shrink-0 text-sl-accent" aria-hidden="true" />
                <span>Nur-Lese-Ansicht für Spielzugdaten</span>
              </div>
            )}

            {/* ODK & Down als schnelle Segment-Auswahl */}
            {(odkFeld || dnFeld) && (
              <div className="space-y-3">
                {odkFeld && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-sl-primary">{odkFeld.label}</span>
                      <span className="text-[11px] text-sl-muted">Phase</span>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(odkFeld.optionen ?? ['O', 'D', 'K']).map((opt) => {
                        const aktiv = aktuellesOdk === opt;
                        const textMap: Record<string, string> = {
                          O: 'Offense',
                          D: 'Defense',
                          K: 'Kicking',
                        };
                        return (
                          <button
                            key={opt}
                            type="button"
                            disabled={!istCoachOderAdmin}
                            onClick={() => handleFeldAenderung('odk', aktiv ? '' : opt)}
                            className={`rounded-lg border px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                              aktiv
                                ? 'border-sl-accent bg-sl-accent text-sl-accent-contrast shadow-xs'
                                : 'border-sl-border bg-sl-canvas text-sl-primary hover:border-sl-border-strong hover:bg-sl-elevated disabled:hover:bg-sl-canvas'
                            }`}
                          >
                            {textMap[opt] ?? opt}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {dnFeld && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-sl-primary">{dnFeld.label}</span>
                      <span className="text-[11px] text-sl-muted">Down</span>
                    </div>
                    <div className="grid grid-cols-4 gap-1.5">
                      {[1, 2, 3, 4].map((dn) => {
                        const aktiv = aktuellesDn === dn;
                        return (
                          <button
                            key={dn}
                            type="button"
                            disabled={!istCoachOderAdmin}
                            onClick={() => handleFeldAenderung('dn', aktiv ? '' : String(dn))}
                            className={`rounded-lg border py-1.5 text-xs font-semibold video-tabular transition-colors ${
                              aktiv
                                ? 'border-sl-accent bg-sl-accent text-sl-accent-contrast shadow-xs'
                                : 'border-sl-border bg-sl-canvas text-sl-primary hover:border-sl-border-strong hover:bg-sl-elevated disabled:hover:bg-sl-canvas'
                            }`}
                          >
                            {dn}.
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Kompaktes 3-Spalten-Raster für Distanz, Yard Line & Gain/Loss */}
            {(distFeld || yardFeld || gainFeld) && (
              <div className="grid grid-cols-3 gap-2 border-t border-sl-border pt-3.5">
                {[distFeld, yardFeld, gainFeld].map((feld) => {
                  if (!feld) return null;
                  const val = play.breakdown[feld.key];
                  const strVal = val === undefined || val === null ? '' : String(val);
                  return (
                    <label key={feld.key} className="space-y-1">
                      <span className="block truncate text-[11px] font-medium text-sl-muted">
                        {feld.label}
                      </span>
                      {istCoachOderAdmin ? (
                        <input
                          type="number"
                          value={strVal}
                          placeholder="—"
                          onChange={(e) => handleFeldAenderung(feld.key, e.target.value)}
                          className="h-8 w-full rounded-lg border border-sl-border bg-sl-canvas px-2 font-mono text-xs text-sl-heading video-tabular focus:border-sl-accent focus:outline-none"
                        />
                      ) : (
                        <div className="flex h-8 items-center rounded-lg border border-sl-border/60 bg-sl-canvas/60 px-2 font-mono text-xs text-sl-heading video-tabular">
                          {strVal || '—'}
                        </div>
                      )}
                    </label>
                  );
                })}
              </div>
            )}

            {/* Play Type als 2-Spalten-Kachelgrid (inspiriert von der Route-Wahl im Layout-Beispiel) */}
            {playTypeFeld && (
              <div className="space-y-2 border-t border-sl-border pt-3.5">
                <span className="block text-xs font-medium text-sl-primary">
                  {playTypeFeld.label}
                </span>
                <div className="grid grid-cols-2 gap-1.5">
                  {playTypeOptionen.map((opt) => {
                    const aktiv = aktuellerPlayType === opt;
                    return (
                      <button
                        key={opt}
                        type="button"
                        disabled={!istCoachOderAdmin}
                        onClick={() => handleFeldAenderung('play_type', aktiv ? '' : opt)}
                        className={`rounded-lg border px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap truncate ${
                          aktiv
                            ? 'border-sl-accent bg-sl-accent text-sl-accent-contrast shadow-xs'
                            : 'border-sl-border bg-sl-canvas text-sl-primary hover:border-sl-border-strong hover:bg-sl-elevated disabled:hover:bg-sl-canvas'
                        }`}
                      >
                        {opt}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Weitere Schema- & Custom-Felder */}
            {weitereSpalten.length > 0 && (
              <div className="space-y-2.5 border-t border-sl-border pt-3.5">
                <span className="block text-xs font-medium text-sl-primary">
                  Details &amp; Formationen
                </span>
                {weitereSpalten.map((spalte, idx) => {
                  const rawVal = play.breakdown[spalte.key];
                  const strVal = rawVal === undefined || rawVal === null ? '' : String(rawVal);
                  const vorschlaege = schema.dictionary[spalte.key] ?? [];
                  const listId = `inspector-dict-${spalte.key}`;

                  if (!istCoachOderAdmin) {
                    return (
                      <div
                        key={spalte.key}
                        className="flex items-center justify-between gap-2 border-b border-sl-border/50 pb-1.5 text-xs"
                      >
                        <span className="text-sl-muted">{spalte.label}</span>
                        <span
                          className={`truncate font-medium text-sl-heading ${
                            spalte.typ === 'number' ? 'font-mono video-tabular' : ''
                          }`}
                        >
                          {strVal || '—'}
                        </span>
                      </div>
                    );
                  }

                  return (
                    <label key={spalte.key} className="block space-y-1">
                      <span className="block truncate text-[11px] text-sl-muted">
                        {spalte.label}
                      </span>
                      {spalte.typ === 'select' ? (
                        <select
                          ref={(node) => {
                            feldRefs.current[idx] = node;
                          }}
                          value={strVal}
                          onChange={(e) => handleFeldAenderung(spalte.key, e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              feldRefs.current[idx + 1]?.focus();
                            }
                          }}
                          className="h-8 w-full rounded-lg border border-sl-border bg-sl-canvas px-2.5 text-xs text-sl-heading focus:border-sl-accent focus:outline-none"
                        >
                          <option value="">—</option>
                          {(spalte.optionen ?? []).map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <>
                          <input
                            ref={(node) => {
                              feldRefs.current[idx] = node;
                            }}
                            type={spalte.typ === 'number' ? 'number' : 'text'}
                            list={vorschlaege.length > 0 ? listId : undefined}
                            value={strVal}
                            placeholder="—"
                            onChange={(e) => handleFeldAenderung(spalte.key, e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                feldRefs.current[idx + 1]?.focus();
                              }
                            }}
                            className={`h-8 w-full rounded-lg border border-sl-border bg-sl-canvas px-2.5 text-xs text-sl-heading placeholder:text-sl-subtle focus:border-sl-accent focus:outline-none ${
                              spalte.typ === 'number' ? 'font-mono video-tabular' : ''
                            }`}
                          />
                          {vorschlaege.length > 0 && (
                            <datalist id={listId}>
                              {vorschlaege.map((eintrag) => (
                                <option key={eintrag} value={eintrag} />
                              ))}
                            </datalist>
                          )}
                        </>
                      )}
                    </label>
                  );
                })}
              </div>
            )}
          </>
        ) : (
          /* Tab 2: Coaching-Notizen & Frame-Marker */
          <div className="space-y-4">
            {darfNotizErstellen && (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="inline-flex items-center gap-1.5 font-medium text-sl-heading">
                    <MessageSquarePlus className="h-3.5 w-3.5 text-sl-accent" aria-hidden="true" />
                    {istPrivatGewaehlt ? 'Neue private Notiz' : 'Neue Notiz'}
                  </span>
                  <span className="font-mono text-[11px] text-sl-muted video-tabular">
                    Fr {aktuellerFrame}
                  </span>
                </div>

                {/* Sportartneutrale Sichtbarkeit & Overlay-Position (von Zeichenfarbe entkoppelt) */}
                <div className="grid grid-cols-1 gap-1.5">
                  <label className="space-y-1">
                    <span className="block text-[11px] text-sl-muted">Sichtbarkeit</span>
                    <select
                      aria-label="Sichtbarkeit der Notiz"
                      value={istPrivatGewaehlt ? 'PRIVATE' : notizZielgruppe}
                      disabled={!canAnnotateShared}
                      onChange={(e) =>
                        onNotizZielgruppeChange(e.target.value as SichtbarkeitsStufe)
                      }
                      className="h-8 w-full rounded-lg border border-sl-border bg-sl-canvas px-2 text-xs text-sl-heading focus:border-sl-accent focus:outline-none disabled:opacity-70"
                    >
                      {canAnnotatePrivate && (
                        <option value="PRIVATE">Privat (nur ich)</option>
                      )}
                      {canAnnotateShared &&
                        zielgruppenOptionen.map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.label}
                          </option>
                        ))}
                    </select>
                  </label>
                  <select
                    aria-label="Ecke für Notiz-Overlay"
                    value={notizEcke}
                    onChange={(e) => onNotizEckeChange(e.target.value as EckPosition)}
                    className="h-8 w-full rounded-lg border border-sl-border bg-sl-canvas px-2 text-xs text-sl-heading focus:border-sl-accent focus:outline-none"
                  >
                    <option value="top-right">Overlay: Oben rechts</option>
                    <option value="top-left">Overlay: Oben links</option>
                    <option value="bottom-right">Overlay: Unten rechts</option>
                    <option value="bottom-left">Overlay: Unten links</option>
                  </select>
                </div>

                <textarea
                  ref={notizInputRef}
                  rows={3}
                  value={notizEntwurfText}
                  onChange={(e) => onNotizTextChange(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                      e.preventDefault();
                      void onNotizAnlegen();
                    }
                  }}
                  placeholder={
                    istPrivatGewaehlt
                      ? `Private Notiz (nur für dich sichtbar) an Frame ${aktuellerFrame} heften...`
                      : `Coaching-Hinweis exakt an Frame ${aktuellerFrame} (${formatiereFrameTimecode(aktuelleMs)}) heften...`
                  }
                  className="w-full rounded-lg border border-sl-border bg-sl-canvas p-2.5 text-xs text-sl-heading placeholder:text-sl-subtle focus:border-sl-accent focus:outline-none"
                />

                <button
                  type="button"
                  disabled={!notizEntwurfText.trim()}
                  onClick={() => void onNotizAnlegen()}
                  className="w-full rounded-lg bg-sl-accent px-3 py-2 text-xs font-semibold text-sl-accent-contrast transition-colors hover:bg-sl-accent-hover disabled:opacity-45"
                >
                  {istPrivatGewaehlt
                    ? `Private Notiz an Frame ${aktuellerFrame} anheften`
                    : `Notiz an Frame ${aktuellerFrame} anheften`}
                </button>
              </div>
            )}

            {/* Sprungliste aller annotierten Frames im aktiven Spielzug */}
            <div className="space-y-2 border-t border-sl-border pt-3.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-sl-primary">Annotierte Frames</span>
                <span className="font-mono text-[11px] text-sl-muted video-tabular">
                  {timelineMarker.length}
                </span>
              </div>
              {timelineMarker.length === 0 ? (
                <p className="text-xs text-sl-muted">
                  Noch keine Zeichnungen oder Notizen auf diesem Spielzug.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {timelineMarker.map((marker) => {
                    const istAktiv = marker.frameIndex === aktuellerFrame;
                    const ms = frameIndexZuMs(marker.frameIndex);
                    return (
                      <button
                        key={marker.frameIndex}
                        type="button"
                        onClick={() => onSpringeZuFrame(marker.frameIndex)}
                        className={`flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-left text-xs transition-colors ${
                          istAktiv
                            ? 'border-sl-accent bg-sl-accent/10 text-sl-heading'
                            : 'border-sl-border bg-sl-canvas text-sl-primary hover:border-sl-border-strong'
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: marker.primaryColor }}
                            aria-hidden="true"
                          />
                          <span className="font-mono text-[11px] video-tabular">
                            {formatiereFrameTimecode(ms)}
                          </span>
                          <span className="truncate text-[11px] text-sl-muted">
                            {marker.authors.join(', ') || `Fr ${marker.frameIndex}`}
                          </span>
                        </div>
                        <span className="flex items-center gap-1.5 text-sl-muted shrink-0">
                          {marker.hasDrawing && <Pencil className="h-3 w-3 text-sl-accent" aria-hidden="true" />}
                          {marker.hasNote && <MessageSquare className="h-3 w-3" aria-hidden="true" />}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Sichtbarkeitsfilter für Notizen & Zeichnungen */}
            {onNoteFilterChange && (
              <div className="flex items-center justify-between gap-2 border-t border-sl-border pt-3.5 text-xs">
                <span className="font-medium text-sl-primary">Filter</span>
                <select
                  aria-label="Notizen nach Sichtbarkeit filtern"
                  value={noteFilter}
                  onChange={(e) =>
                    onNoteFilterChange(e.target.value as 'ALL' | SichtbarkeitsStufe)
                  }
                  className="h-7 rounded-md border border-sl-border bg-sl-canvas px-2 text-[11px] text-sl-heading focus:border-sl-accent focus:outline-none"
                >
                  <option value="ALL">Alle sichtbaren</option>
                  <option value="PRIVATE">Nur Privat</option>
                  {zielgruppenOptionen.map((g) => (
                    <option key={g.id} value={g.id}>
                      Nur {g.kurz}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Notizenliste dieses Spielzugs */}
            {playNotizen.length > 0 && (
              <div className="space-y-2 border-t border-sl-border pt-3.5">
                <span className="block text-xs font-medium text-sl-primary">
                  Notizen im Spielzug ({playNotizen.length})
                </span>
                <div className="space-y-2">
                  {playNotizen.map((notiz) => {
                    const farbeHex =
                      notiz.color ??
                      (sharingKonfig.enabled
                        ? holeFarbeFuerSichtbarkeit(sharingKonfig, notiz.visibility)
                        : undefined);
                    return (
                      <div
                        key={notiz.id}
                        className="rounded-lg border border-sl-border bg-sl-canvas p-2.5 text-xs space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2 text-[11px] text-sl-muted">
                          <button
                            type="button"
                            onClick={() => onSpringeZuFrame(notiz.frameIndex)}
                            className="inline-flex min-w-0 items-center gap-1.5 hover:text-sl-heading"
                          >
                            {farbeHex && (
                              <span
                                className="h-2 w-2 shrink-0 rounded-full"
                                style={{ backgroundColor: farbeHex }}
                                aria-hidden="true"
                              />
                            )}
                            <span className="font-mono text-sl-accent video-tabular">
                              {formatiereFrameTimecode(frameIndexZuMs(notiz.frameIndex))}
                            </span>
                            <span className="truncate">{notiz.authorName}</span>
                          </button>
                          {((notiz.visibility === 'PRIVATE' && notiz.authorUuid === viewerUuid) ||
                            (notiz.visibility !== 'PRIVATE' && canAnnotateShared)) && (
                            <button
                              type="button"
                              title="Notiz löschen"
                              onClick={() => void onNotizLoeschen(notiz.id)}
                              className="rounded p-0.5 text-sl-subtle hover:text-sl-danger-text"
                            >
                              <Trash2 className="h-3 w-3" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                        <p className="leading-relaxed text-sl-primary">{notiz.text}</p>
                        {(sharingKonfig.enabled || notiz.visibility === 'PRIVATE') && (
                          <div className="text-[10px] text-sl-muted">
                            {holeLabelFuerSichtbarkeit(sharingKonfig, notiz.visibility, locale)}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
