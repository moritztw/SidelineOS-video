import { useEffect, useMemo, useRef, useState } from 'react';
import type { PluginLaufzeitKontext } from '@sidelineos/plugin-sdk';
import {
  ArrowLeft,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Circle,
  Eraser,
  FileSpreadsheet,
  Highlighter,
  Lock,
  Maximize2,
  Minimize2,
  Minus,
  MousePointer,
  PanelRightClose,
  PanelRightOpen,
  Pause,
  Pencil,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Trash2,
  Type,
  Undo2,
} from 'lucide-react';
import { useVideoAnalysis } from '../context/VideoAnalysisContext';
import { erstelleVideoTranslator } from '../i18n/woerterbuch';
import {
  FREIE_ZEICHENFARBEN,
  STANDARD_PRIVATE_FARBE,
  bereinigeAnmerkungsKonfig,
  ermittleZielgruppenOptionen,
  extrahiereTagAusSichtbarkeit,
  filtereTelestrationElementeFuerBenutzer,
  holeFarbeFuerSichtbarkeit,
  holeLabelFuerSichtbarkeit,
  istAnmerkungFuerBenutzerSichtbar,
  istStaffOderAdminRolle,
  normalisiereSichtbarkeit,
  sammleFrameAnmerkungsMarker,
  sammlePlayAnmerkungsZaehler,
} from '../services/annotationVisibility';
import {
  DEMO_STREAM_SENTINEL,
  loeseDemoVideoBlobUrlAuf,
} from '../services/demoFallback';
import {
  FRAME_MS,
  berechnePrevPlayOderClipStart,
  bereinigeHotkeyBelegung,
  findeUeberfahrenenAutoStopFrame,
  formatiereFrameTimecode,
  formatiereHotkeyAnzeige,
  frameIndexZuMs,
  hatExaktenFrameTreffer,
  matchesHotkeyEvent,
  msZuFrameIndex,
} from '../services/frameAndHotkeys';
import { ermittleAktivenScope } from '../services/sharePermissions';
import { erstelleStandardTeamSchema } from '../services/taggingEngine';
import type {
  CoachNotiz,
  EckPosition,
  HudlCsvImportErgebnis,
  NotizStatus,
  PlayBreakdownDaten,
  SichtbarkeitsStufe,
  TelestrationElement,
  TelestrationWerkzeug,
  WinkelCode,
} from '../types/video';
import { BreakdownGrid } from './BreakdownGrid';
import { BreakdownOverlay } from './BreakdownOverlay';
import { HudlCsvImportDialog } from './HudlCsvImportDialog';
import { PlayInspectorSidebar, type InspectorTab } from './PlayInspectorSidebar';
import {
  MAX_STRICH_STAERKE,
  MIN_STRICH_STAERKE,
  STANDARD_STRICH_STAERKE,
  TelestrationCanvas,
} from './TelestrationCanvas';

const STRICH_PRESETS = [
  { id: 'thin', labelKey: 'strokeWidthThin' as const, wert: 0.0018, px: 1.5 },
  { id: 'normal', labelKey: 'strokeWidthDefault' as const, wert: STANDARD_STRICH_STAERKE, px: 2.5 },
  { id: 'medium', labelKey: 'strokeWidthMedium' as const, wert: 0.0048, px: 4.5 },
  { id: 'bold', labelKey: 'strokeWidthBold' as const, wert: 0.0072, px: 7 },
];

const ECKEN_KLASSEN: Record<EckPosition, string> = {
  'top-left': 'top-3 left-3',
  'top-right': 'top-3 right-3',
  'bottom-left': 'bottom-16 left-3',
  'bottom-right': 'bottom-16 right-3',
};

function BlockLineIcon() {
  return (
    <svg
      viewBox="0 0 16 16"
      className="h-4 w-4"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <line x1="2.5" y1="13" x2="11.5" y2="4" />
      <line x1="8.5" y1="1.5" x2="14.5" y2="7.5" />
    </svg>
  );
}

function DashedLineIcon() {
  return (
    <svg
      viewBox="0 0 16 16"
      className="h-4 w-4"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeDasharray="2.5 2.5"
      aria-hidden="true"
    >
      <line x1="2.5" y1="13" x2="13.5" y2="2.5" />
    </svg>
  );
}

export function FilmRoomView({ ctx }: { ctx: PluginLaufzeitKontext }) {
  const t = erstelleVideoTranslator(ctx.locale);
  const {
    api,
    aktivesReel,
    aktivePlays,
    telestrations,
    notizen,
    teamSchema,
    userPrefs,
    aktiverPlaylistFilterIds,
    setAktiverPlaylistFilterIds,
    pendingPlayId,
    setPendingPlayId,
    oeffneReel,
    aktualisierePlaysLokal,
    aktualisiereTelestrationsLokal,
    aktualisiereNotizenLokal,
    setTeamSchema,
  } = useVideoAnalysis();

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const notizInputRef = useRef<HTMLTextAreaElement | null>(null);
  const letzteMsRef = useRef(0);

  const aktiverScope = ermittleAktivenScope(ctx);
  const istUserScope = aktiverScope.type === 'user';
  const istDemo = Boolean(aktivesReel?.isDemo);
  const istStaffOderAdmin = istUserScope || istStaffOderAdminRolle(ctx.effectiveRole);
  const effektiveRechte = aktivesReel?.effectivePermissions;

  // Granulare Rechte (#13): Breakdown-Verwaltung vs. Private/Geteilte Notizen & Telestration
  const istCoachOderAdmin =
    !istDemo &&
    !ctx.isReadOnly &&
    (effektiveRechte
      ? effektiveRechte.includes('video:manage')
      : istStaffOderAdmin && aktivesReel?.canEdit !== false);
  const darfPrivatAnnotieren =
    !ctx.isReadOnly &&
    (istDemo ||
      (effektiveRechte
        ? effektiveRechte.includes('video:annotate_private')
        : true));
  const darfGeteiltAnnotieren =
    !istDemo &&
    !ctx.isReadOnly &&
    (effektiveRechte
      ? effektiveRechte.includes('video:annotate_shared')
      : istCoachOderAdmin);
  const darfZeichnen = darfPrivatAnnotieren || darfGeteiltAnnotieren;

  const schema = teamSchema ?? erstelleStandardTeamSchema(ctx.space?.id ?? `user:${ctx.user.uuid}`);
  const sharingKonfig = useMemo(
    () => bereinigeAnmerkungsKonfig(schema.annotationSharing),
    [schema.annotationSharing]
  );
  const zielgruppenOptionen = useMemo(
    () => ermittleZielgruppenOptionen(sharingKonfig, ctx.locale, ctx.userTags),
    [sharingKonfig, ctx.locale, ctx.userTags]
  );
  const hotkeys = useMemo(
    () => bereinigeHotkeyBelegung(userPrefs?.hotkeys),
    [userPrefs?.hotkeys]
  );

  const sichtbarePlays = useMemo(() => {
    if (!aktiverPlaylistFilterIds) return aktivePlays;
    const set = new Set(aktiverPlaylistFilterIds);
    return aktivePlays.filter((p) => set.has(p.id));
  }, [aktivePlays, aktiverPlaylistFilterIds]);

  const [aktivesPlayId, setAktivesPlayId] = useState<string | null>(null);
  const [aktiverWinkel, setAktiverWinkel] = useState<WinkelCode>('SIDELINE');
  const [laeuft, setLaeuft] = useState(false);
  const [aktuelleMs, setAktuelleMs] = useState(0);
  const [realeClipDauerMs, setRealeClipDauerMs] = useState<number | null>(null);
  const [videoFehler, setVideoFehler] = useState<string | null>(null);
  const [demoBlobUrl, setDemoBlobUrl] = useState<string | null>(null);
  const [tempo, setTempo] = useState<number>(userPrefs?.defaultPlaybackRate ?? 1);
  const [autoStop, setAutoStop] = useState<boolean>(userPrefs?.autoStopEnabled ?? true);
  const [istVollbild, setIstVollbild] = useState(false);
  const [werkzeug, setWerkzeug] = useState<TelestrationWerkzeug>('select');
  const [aktiveZielgruppe, setAktiveZielgruppe] = useState<SichtbarkeitsStufe>(
    darfGeteiltAnnotieren ? 'ALL_MEMBERS' : 'PRIVATE'
  );
  const [farbe, setFarbe] = useState<string>(FREIE_ZEICHENFARBEN[0].hex);
  const [strichStaerke, setStrichStaerke] = useState<number>(STANDARD_STRICH_STAERKE);
  const [strichStaerkeOffen, setStrichStaerkeOffen] = useState(false);
  const [selectedElId, setSelectedElId] = useState<string | null>(null);
  const [zeichenBarSichtbar, setZeichenBarSichtbar] = useState(true);
  const [inspectorOffen, setInspectorOffen] = useState(true);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('breakdown');
  const [breakdownOverlayOffen, setBreakdownOverlayOffen] = useState(false);
  const [hudlCsvModalOffen, setHudlCsvModalOffen] = useState(false);
  const [coachFilterGruppe, setCoachFilterGruppe] = useState<'ALL' | SichtbarkeitsStufe>('ALL');
  const [notizEntwurfText, setNotizEntwurfText] = useState('');
  const [notizZielgruppe, setNotizZielgruppe] = useState<SichtbarkeitsStufe>(
    darfGeteiltAnnotieren ? 'ALL_MEMBERS' : 'PRIVATE'
  );
  const [notizEcke, setNotizEcke] = useState<EckPosition>(
    userPrefs?.defaultCorner ?? 'top-right'
  );
  const [editNotizId, setEditNotizId] = useState<string | null>(null);

  useEffect(() => {
    if (!darfGeteiltAnnotieren) {
      setAktiveZielgruppe('PRIVATE');
      setNotizZielgruppe('PRIVATE');
    }
  }, [darfGeteiltAnnotieren]);

  const handleZielgruppeImDockWechseln = (naechste: SichtbarkeitsStufe) => {
    setAktiveZielgruppe(naechste);
    setNotizZielgruppe(naechste);
    // Optionales Farb-Preset nur übernehmen, falls im Space explizit für diesen Tag hinterlegt
    const tag = extrahiereTagAusSichtbarkeit(naechste);
    if (tag) {
      const eintrag = sharingKonfig.groupColors.find(
        (g) => g.group.toLowerCase() === tag.toLowerCase()
      );
      if (eintrag?.color) {
        setFarbe(eintrag.color);
      }
    }
  };

  const aktivesPlay = useMemo(
    () => sichtbarePlays.find((p) => p.id === aktivesPlayId) ?? sichtbarePlays[0] ?? null,
    [sichtbarePlays, aktivesPlayId]
  );

  const aktivesPlayIndex = useMemo(
    () => (aktivesPlay ? sichtbarePlays.findIndex((p) => p.id === aktivesPlay.id) : -1),
    [sichtbarePlays, aktivesPlay]
  );

  useEffect(() => {
    if (pendingPlayId && sichtbarePlays.some((p) => p.id === pendingPlayId)) {
      setAktivesPlayId(pendingPlayId);
      setPendingPlayId(null);
      return;
    }
    if (sichtbarePlays.length > 0 && !sichtbarePlays.some((p) => p.id === aktivesPlayId)) {
      setAktivesPlayId(sichtbarePlays[0].id);
    }
  }, [sichtbarePlays, aktivesPlayId, pendingPlayId, setPendingPlayId]);

  useEffect(() => {
    if (!aktivesPlay) return;
    if (!aktivesPlay.sources[aktiverWinkel]) {
      const ersterWinkel = Object.keys(aktivesPlay.sources)[0];
      if (ersterWinkel) setAktiverWinkel(ersterWinkel);
    }
  }, [aktivesPlay, aktiverWinkel]);

  const aktiveQuelle =
    aktivesPlay?.sources[aktiverWinkel] ??
    (aktivesPlay ? Object.values(aktivesPlay.sources)[0] : undefined);

  const benoetigtDemoBlob =
    aktiveQuelle?.streamUrl === DEMO_STREAM_SENTINEL || Boolean(aktivesReel?.isDemo);

  useEffect(() => {
    if (!benoetigtDemoBlob) {
      setDemoBlobUrl(null);
      return;
    }
    let abgebrochen = false;
    loeseDemoVideoBlobUrlAuf()
      .then((url) => {
        if (!abgebrochen) {
          setDemoBlobUrl(url);
        }
      })
      .catch(() => {
        if (!abgebrochen) {
          setVideoFehler('Beispielvideo konnte nicht aus dem Plugin-Bundle geladen werden.');
        }
      });
    return () => {
      abgebrochen = true;
    };
  }, [benoetigtDemoBlob]);

  const aufgeloesteStreamUrl = benoetigtDemoBlob ? demoBlobUrl : aktiveQuelle?.streamUrl;

  const playStartMs = aktiveQuelle?.startMs ?? 0;
  const gespeicherteDauerMs = Math.max(
    FRAME_MS,
    (aktiveQuelle?.endMs ?? 12000) - playStartMs
  );
  const effektiveDauerMs =
    aktiveQuelle?.sourceMode === 'TIME_SLICE'
      ? gespeicherteDauerMs
      : realeClipDauerMs ?? gespeicherteDauerMs;
  const effektiverOffset = aktiveQuelle?.offsetMs ?? 0;
  const aktuellerFrame = msZuFrameIndex(aktuelleMs);

  useEffect(() => {
    setRealeClipDauerMs(null);
    setVideoFehler(null);
  }, [aufgeloesteStreamUrl, aktivesPlay?.id, aktiverWinkel]);

  const sichtbareTelestrations = useMemo(() => {
    return telestrations
      .map((tel) => {
        let filtered = filtereTelestrationElementeFuerBenutzer(
          tel.elements,
          ctx.effectiveRole,
          ctx.userTags,
          sharingKonfig.enabled,
          ctx.user.uuid
        );
        if (coachFilterGruppe !== 'ALL') {
          filtered = filtered.filter(
            (el) => normalisiereSichtbarkeit(el.visibility) === coachFilterGruppe
          );
        }
        return { ...tel, elements: filtered };
      })
      .filter((tel) => tel.elements.length > 0);
  }, [
    telestrations,
    ctx.effectiveRole,
    ctx.userTags,
    ctx.user.uuid,
    sharingKonfig.enabled,
    coachFilterGruppe,
  ]);

  const sichtbareNotizen = useMemo(() => {
    return notizen.filter((n) => {
      const istEigenePrivate = n.visibility === 'PRIVATE' && n.authorUuid === ctx.user.uuid;
      if (!istEigenePrivate && !istStaffOderAdmin && n.status !== 'PUBLISHED') return false;
      if (
        !istAnmerkungFuerBenutzerSichtbar(
          n.visibility,
          ctx.effectiveRole,
          ctx.userTags,
          sharingKonfig.enabled,
          n.authorUuid,
          ctx.user.uuid
        )
      ) {
        return false;
      }
      if (coachFilterGruppe !== 'ALL') {
        return normalisiereSichtbarkeit(n.visibility) === coachFilterGruppe;
      }
      return true;
    });
  }, [
    notizen,
    istStaffOderAdmin,
    ctx.effectiveRole,
    ctx.userTags,
    ctx.user.uuid,
    sharingKonfig.enabled,
    coachFilterGruppe,
  ]);

  const roheFrameTelestration = useMemo(
    () =>
      telestrations.find(
        (tel) =>
          tel.playId === aktivesPlay?.id &&
          tel.angleCode === aktiverWinkel &&
          hatExaktenFrameTreffer(aktuelleMs, tel.frameIndex)
      ),
    [telestrations, aktivesPlay?.id, aktiverWinkel, aktuelleMs]
  );

  const frameTelestration = useMemo(
    () =>
      sichtbareTelestrations.find(
        (tel) =>
          tel.playId === aktivesPlay?.id &&
          tel.angleCode === aktiverWinkel &&
          hatExaktenFrameTreffer(aktuelleMs, tel.frameIndex)
      ),
    [sichtbareTelestrations, aktivesPlay?.id, aktiverWinkel, aktuelleMs]
  );

  const playNotizen = useMemo(
    () =>
      sichtbareNotizen
        .filter((n) => n.playId === aktivesPlay?.id && n.angleCode === aktiverWinkel)
        .sort((a, b) => a.frameIndex - b.frameIndex),
    [sichtbareNotizen, aktivesPlay?.id, aktiverWinkel]
  );

  const frameNotizen = useMemo(
    () => playNotizen.filter((n) => hatExaktenFrameTreffer(aktuelleMs, n.frameIndex)),
    [playNotizen, aktuelleMs]
  );

  const timelineMarker = useMemo(() => {
    if (!aktivesPlay) return [];
    return sammleFrameAnmerkungsMarker(
      sichtbareTelestrations,
      sichtbareNotizen,
      aktivesPlay.id,
      aktiverWinkel
    );
  }, [sichtbareTelestrations, sichtbareNotizen, aktivesPlay, aktiverWinkel]);

  const playAnmerkungen = useMemo(
    () => sammlePlayAnmerkungsZaehler(sichtbareTelestrations, sichtbareNotizen),
    [sichtbareTelestrations, sichtbareNotizen]
  );

  const frameZeichnungsAutoren = useMemo(() => {
    if (!frameTelestration || frameTelestration.elements.length === 0) return [];
    const namen = new Set<string>();
    if (frameTelestration.authorName) namen.add(frameTelestration.authorName);
    for (const el of frameTelestration.elements) {
      if (el.authorName) namen.add(el.authorName);
    }
    return Array.from(namen);
  }, [frameTelestration]);

  const freieAutorenEcke: EckPosition = useMemo(() => {
    const belegt = new Set(frameNotizen.map((n) => n.cornerPosition));
    const praeferenz: EckPosition[] = ['top-left', 'bottom-left', 'top-right', 'bottom-right'];
    return praeferenz.find((ecke) => !belegt.has(ecke)) ?? 'top-left';
  }, [frameNotizen]);

  const autoStopZielFrames = useMemo(
    () => timelineMarker.map((m) => m.frameIndex),
    [timelineMarker]
  );

  useEffect(() => {
    const videoEl = videoRef.current;
    if (!videoEl || !aufgeloesteStreamUrl) return;
    videoEl.playbackRate = tempo;
    if (laeuft) {
      const zielSek = Math.max(0, (playStartMs + effektiverOffset + letzteMsRef.current) / 1000);
      if (videoEl.readyState >= 1 && Math.abs(videoEl.currentTime - zielSek) > 0.25) {
        videoEl.currentTime = zielSek;
      }
      videoEl.play().catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setVideoFehler(err instanceof Error ? err.message : 'Videowiedergabe blockiert.');
        setLaeuft(false);
      });
    } else {
      videoEl.pause();
    }
  }, [laeuft, tempo, aufgeloesteStreamUrl, aktivesPlay?.id, aktiverWinkel]);

  useEffect(() => {
    if (!laeuft) return;
    let timerId: number;
    let letzterTick = performance.now();

    const tick = () => {
      const jetzt = performance.now();
      const deltaMs = (jetzt - letzterTick) * tempo;
      letzterTick = jetzt;

      const videoEl = videoRef.current;
      const hatEchtesVideo = Boolean(aufgeloesteStreamUrl) && !videoFehler;

      setAktuelleMs((alt) => {
        let naechsteRoh: number;
        if (hatEchtesVideo && videoEl) {
          if (videoEl.readyState < 2 || videoEl.paused) {
            return alt;
          }
          naechsteRoh = Math.max(0, videoEl.currentTime * 1000 - playStartMs - effektiverOffset);
        } else {
          naechsteRoh = alt + deltaMs;
        }

        if (autoStop) {
          const trefferFrame = findeUeberfahrenenAutoStopFrame(
            letzteMsRef.current,
            naechsteRoh,
            autoStopZielFrames
          );
          if (trefferFrame !== null) {
            const stopMs = frameIndexZuMs(trefferFrame);
            letzteMsRef.current = stopMs;
            setLaeuft(false);
            if (videoEl) {
              videoEl.pause();
              if (videoEl.readyState >= 1) {
                videoEl.currentTime = Math.max(0, (playStartMs + effektiverOffset + stopMs) / 1000);
              }
            }
            return stopMs;
          }
        }

        if (naechsteRoh >= effektiveDauerMs || (hatEchtesVideo && videoEl?.ended)) {
          setLaeuft(false);
          letzteMsRef.current = 0;
          if (videoEl) {
            videoEl.pause();
            if (videoEl.readyState >= 1) {
              videoEl.currentTime = Math.max(0, (playStartMs + effektiverOffset) / 1000);
            }
          }
          return 0;
        }
        letzteMsRef.current = naechsteRoh;
        return naechsteRoh;
      });
      timerId = window.setTimeout(tick, FRAME_MS);
    };

    timerId = window.setTimeout(tick, FRAME_MS);
    return () => window.clearTimeout(timerId);
  }, [
    laeuft,
    tempo,
    autoStop,
    autoStopZielFrames,
    playStartMs,
    effektiveDauerMs,
    effektiverOffset,
    aufgeloesteStreamUrl,
    videoFehler,
  ]);

  const springeZuMs = (zielMs: number) => {
    const dauer = Math.max(FRAME_MS, effektiveDauerMs);
    const geclampt = Math.max(0, Math.min(dauer, Math.round(zielMs / FRAME_MS) * FRAME_MS));
    letzteMsRef.current = geclampt;
    setAktuelleMs(geclampt);
    if (videoRef.current && videoRef.current.readyState >= 1) {
      videoRef.current.currentTime = Math.max(
        0,
        (playStartMs + effektiverOffset + geclampt) / 1000
      );
    }
  };

  const handlePlayWechsel = (playId: string) => {
    setLaeuft(false);
    if (videoRef.current) videoRef.current.pause();
    setAktivesPlayId(playId);
    setAktuelleMs(0);
    letzteMsRef.current = 0;
    setSelectedElId(null);
  };

  const handlePrevPlayOderClipStart = () => {
    if (!aktivesPlay) return;
    const aktion = berechnePrevPlayOderClipStart(aktuelleMs, aktivesPlayIndex);
    if (aktion.aktion === 'clipStart') {
      setLaeuft(false);
      videoRef.current?.pause();
      springeZuMs(0);
    } else if (sichtbarePlays[aktion.zielIndex]) {
      handlePlayWechsel(sichtbarePlays[aktion.zielIndex].id);
    }
  };

  const handleNextPlay = () => {
    if (aktivesPlayIndex >= 0 && aktivesPlayIndex < sichtbarePlays.length - 1) {
      handlePlayWechsel(sichtbarePlays[aktivesPlayIndex + 1].id);
    }
  };

  const handleWinkelWechsel = (winkel: WinkelCode) => {
    setAktiverWinkel(winkel);
    setSelectedElId(null);
    if (videoRef.current && videoRef.current.readyState >= 1) {
      const zielQuelle = aktivesPlay?.sources[winkel];
      const neuerStart = zielQuelle?.startMs ?? 0;
      const neuerOffset = zielQuelle?.offsetMs ?? 0;
      videoRef.current.currentTime = Math.max(0, (neuerStart + neuerOffset + aktuelleMs) / 1000);
    }
  };

  const toggleBreakdownAnsicht = () => {
    if (istVollbild) {
      setBreakdownOverlayOffen((offen) => {
        const naechster = !offen;
        if (naechster) {
          setLaeuft(false);
          videoRef.current?.pause();
        }
        return naechster;
      });
    } else {
      setInspectorOffen((offen) => {
        const naechster = !offen;
        if (naechster) {
          setInspectorTab('breakdown');
          setLaeuft(false);
          videoRef.current?.pause();
        }
        return naechster;
      });
    }
  };

  useEffect(() => {
    const onFsChange = () => {
      const fs = document.fullscreenElement === stageRef.current;
      setIstVollbild(fs);
      if (!fs) setBreakdownOverlayOffen(false);
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleVollbild = async () => {
    if (!stageRef.current) return;
    if (document.fullscreenElement) {
      await document.exitFullscreen().catch(() => undefined);
    } else {
      await stageRef.current.requestFullscreen().catch(() => undefined);
    }
  };

  const speichereZeichnung = async (sichtbareElemente: TelestrationElement[]) => {
    if (!darfZeichnen || !aktivesReel || !aktivesPlay) return;
    const frameIndex = aktuellerFrame;

    // Nutzer ohne video:annotate_shared dürfen nur eigene PRIVATE-Elemente erzeugen/ändern
    const bereinigteEingabe = darfGeteiltAnnotieren
      ? sichtbareElemente
      : sichtbareElemente.map((el) =>
          el.authorUuid === ctx.user.uuid || !el.authorUuid
            ? { ...el, visibility: 'PRIVATE' as const, authorUuid: ctx.user.uuid, authorName: ctx.user.vollerName }
            : el
        );

    let gesamtElemente = bereinigteEingabe;
    if (roheFrameTelestration) {
      if (!darfGeteiltAnnotieren) {
        // Geteilte Elemente anderer Autoren sowie fremde private Elemente unverändert erhalten
        const geschuetzt = roheFrameTelestration.elements.filter(
          (el) => !(el.visibility === 'PRIVATE' && el.authorUuid === ctx.user.uuid)
        );
        const eigenePrivat = bereinigteEingabe.filter(
          (el) => el.visibility === 'PRIVATE' && el.authorUuid === ctx.user.uuid
        );
        gesamtElemente = [...geschuetzt, ...eigenePrivat];
      } else if (coachFilterGruppe !== 'ALL') {
        const ausgeblendete = roheFrameTelestration.elements.filter(
          (el) => normalisiereSichtbarkeit(el.visibility) !== coachFilterGruppe
        );
        gesamtElemente = [...ausgeblendete, ...bereinigteEingabe];
      }
    }

    aktualisiereTelestrationsLokal((alt) => {
      const ohne = alt.filter(
        (x) =>
          !(
            x.playId === aktivesPlay.id &&
            x.angleCode === aktiverWinkel &&
            x.frameIndex === frameIndex
          )
      );
      if (gesamtElemente.length === 0) return ohne;
      return [
        ...ohne,
        {
          id: `tel-${aktivesPlay.id}-${frameIndex}`,
          reelId: aktivesReel.id,
          playId: aktivesPlay.id,
          angleCode: aktiverWinkel,
          frameIndex,
          elements: gesamtElemente,
          authorUuid: ctx.user.uuid,
          authorName: ctx.user.vollerName,
          updatedAt: new Date().toISOString(),
        },
      ];
    });

    if (istDemo) return;

    await api.speichereTelestration(aktivesPlay.id, {
      reelId: aktivesReel.id,
      angleCode: aktiverWinkel,
      frameIndex,
      elements: gesamtElemente,
    });
  };

  const loescheAusgewaehlteZeichnung = () => {
    if (!darfZeichnen || !selectedElId) return;
    const aktuell = frameTelestration?.elements ?? [];
    const ziel = aktuell.find((el) => el.id === selectedElId);
    if (!ziel) return;
    if (!darfGeteiltAnnotieren && !(ziel.visibility === 'PRIVATE' && ziel.authorUuid === ctx.user.uuid)) {
      return;
    }
    const verbleibend = aktuell.filter((el) => el.id !== selectedElId);
    setSelectedElId(null);
    void speichereZeichnung(verbleibend);
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;

      if (matchesHotkeyEvent(e, hotkeys.playPause)) {
        e.preventDefault();
        setLaeuft((v) => !v);
      } else if (matchesHotkeyEvent(e, hotkeys.stepBack)) {
        e.preventDefault();
        setLaeuft(false);
        springeZuMs(aktuelleMs - FRAME_MS);
      } else if (matchesHotkeyEvent(e, hotkeys.stepForward)) {
        e.preventDefault();
        setLaeuft(false);
        springeZuMs(aktuelleMs + FRAME_MS);
      } else if (matchesHotkeyEvent(e, hotkeys.prevPlay) && aktivesPlay) {
        e.preventDefault();
        handlePrevPlayOderClipStart();
      } else if (matchesHotkeyEvent(e, hotkeys.nextPlay) && aktivesPlay) {
        e.preventDefault();
        handleNextPlay();
      } else if (matchesHotkeyEvent(e, hotkeys.toggleFullscreen)) {
        e.preventDefault();
        toggleVollbild();
      } else if (matchesHotkeyEvent(e, hotkeys.toggleBreakdownOverlay)) {
        e.preventDefault();
        toggleBreakdownAnsicht();
      } else if (matchesHotkeyEvent(e, hotkeys.toggleDraw) && darfZeichnen) {
        e.preventDefault();
        setZeichenBarSichtbar((v) => !v);
      } else if (matchesHotkeyEvent(e, hotkeys.addNote) && darfZeichnen) {
        e.preventDefault();
        setLaeuft(false);
        setInspectorOffen(true);
        setInspectorTab('notes');
        window.setTimeout(() => notizInputRef.current?.focus(), 40);
      } else if (
        darfZeichnen &&
        selectedElId &&
        (matchesHotkeyEvent(e, hotkeys.deleteAnnotation) ||
          (!e.ctrlKey && !e.altKey && !e.metaKey && e.code === 'Backspace'))
      ) {
        e.preventDefault();
        loescheAusgewaehlteZeichnung();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  if (!aktivesReel || !aktivesPlay) {
    return (
      <div className="rounded-xl border border-sl-border bg-sl-surface p-10 text-center text-sm text-sl-muted">
        {t('filmRoomEmpty')}
      </div>
    );
  }

  const handleNotizAnlegen = async () => {
    if (!notizEntwurfText.trim() || !darfZeichnen) return;
    const zielVis: SichtbarkeitsStufe = !darfGeteiltAnnotieren
      ? 'PRIVATE'
      : notizZielgruppe === 'PRIVATE'
        ? 'PRIVATE'
        : sharingKonfig.enabled
          ? notizZielgruppe
          : 'ALL_MEMBERS';
    const notizFarbe =
      zielVis === 'PRIVATE'
        ? STANDARD_PRIVATE_FARBE
        : sharingKonfig.enabled
          ? holeFarbeFuerSichtbarkeit(sharingKonfig, zielVis)
          : farbe;

    if (istDemo) {
      aktualisiereNotizenLokal((alt) => [
        ...alt,
        {
          id: `demo-note-${Date.now()}`,
          reelId: aktivesReel.id,
          playId: aktivesPlay.id,
          angleCode: aktiverWinkel,
          frameIndex: aktuellerFrame,
          text: notizEntwurfText.trim(),
          status: 'PUBLISHED',
          cornerPosition: notizEcke,
          visibility: 'PRIVATE',
          color: STANDARD_PRIVATE_FARBE,
          authorUuid: ctx.user.uuid,
          authorName: ctx.user.vollerName,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      ]);
      setNotizEntwurfText('');
      return;
    }

    const res = await api.erstelleNotiz(aktivesPlay.id, {
      reelId: aktivesReel.id,
      playId: aktivesPlay.id,
      angleCode: aktiverWinkel,
      frameIndex: aktuellerFrame,
      text: notizEntwurfText.trim(),
      status: 'PUBLISHED',
      cornerPosition: notizEcke,
      visibility: zielVis,
      color: notizFarbe,
    });
    aktualisiereNotizenLokal((alt) => [
      ...alt,
      {
        id: res.id,
        reelId: aktivesReel.id,
        playId: aktivesPlay.id,
        angleCode: aktiverWinkel,
        frameIndex: aktuellerFrame,
        text: notizEntwurfText.trim(),
        status: 'PUBLISHED',
        cornerPosition: notizEcke,
        visibility: zielVis,
        color: notizFarbe,
        authorUuid: ctx.user.uuid,
        authorName: ctx.user.vollerName,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ]);
    setNotizEntwurfText('');
  };

  const darfNotizBearbeiten = (note: CoachNotiz): boolean => {
    if (ctx.isReadOnly) return false;
    if (note.visibility === 'PRIVATE') return note.authorUuid === ctx.user.uuid;
    return darfGeteiltAnnotieren;
  };

  const handleNotizUpdate = async (
    note: CoachNotiz,
    patch: Partial<Pick<CoachNotiz, 'text' | 'status' | 'cornerPosition' | 'visibility' | 'color'>>
  ) => {
    if (!darfNotizBearbeiten(note)) return;
    aktualisiereNotizenLokal((alt) =>
      alt.map((n) => (n.id === note.id ? { ...n, ...patch } : n))
    );
    if (istDemo) return;
    await api.aktualisiereNotiz(note.id, patch);
  };

  const handleNotizLoeschen = async (noteId: string) => {
    const ziel = notizen.find((n) => n.id === noteId);
    if (!ziel || !darfNotizBearbeiten(ziel)) return;
    aktualisiereNotizenLokal((alt) => alt.filter((n) => n.id !== noteId));
    if (istDemo) return;
    await api.loescheNotiz(noteId);
  };

  const handlePlayUpdate = async (playId: string, breakdown: PlayBreakdownDaten) => {
    if (!istCoachOderAdmin) return;
    aktualisierePlaysLokal((alt) =>
      alt.map((p) => (p.id === playId ? { ...p, breakdown } : p))
    );
    await api.aktualisierePlay(playId, { breakdown });
  };

  const handleSchemaLearn = async (nextSchema: typeof schema) => {
    if (!istCoachOderAdmin) return;
    setTeamSchema(nextSchema);
    await api.speichereSchema(nextSchema);
  };

  const handleHudlCsvImport = async (ergebnis: HudlCsvImportErgebnis) => {
    const res = await api.importiereHudlCsvBulk(aktivesReel.id, {
      playPatches: ergebnis.playPatches,
      newCustomFields: ergebnis.newCustomFields,
    });
    if (res.addedFields > 0) {
      const schemaRes = await api.holeSchema().catch(() => null);
      if (schemaRes?.schema) {
        setTeamSchema(schemaRes.schema);
      }
    }
    await oeffneReel(aktivesReel.id);
    setHudlCsvModalOffen(false);
  };

  const gruppenLabel = (vis?: SichtbarkeitsStufe): string =>
    holeLabelFuerSichtbarkeit(sharingKonfig, vis, ctx.locale);

  const vorherigesPlay =
    aktivesPlayIndex > 0 ? sichtbarePlays[aktivesPlayIndex - 1] : undefined;

  return (
    <section className="space-y-4">
      {/* Kompakte Workspace-Aktionsleiste (angelehnt an SidelineOS Editor-Layout) */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sl-border bg-sl-surface px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={() => ctx.navigateToView('library')}
            title="Zurück zur Videothek"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-sl-border bg-sl-canvas text-sl-muted transition-colors hover:border-sl-border-strong hover:text-sl-heading"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          </button>
          <div className="min-w-0">
            <h1 className="truncate text-sm font-semibold text-sl-heading">
              {aktivesReel.title}
            </h1>
            <div className="flex flex-wrap items-center gap-1.5 text-xs text-sl-muted video-tabular">
              <span>{aktivesReel.eventDate}</span>
              <span aria-hidden="true">·</span>
              <span>{sichtbarePlays.length} Plays</span>
              {istDemo ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 text-sl-accent">
                    <Lock className="h-3 w-3" aria-hidden="true" />
                    Demo · Schreibgeschützt (lokale Notizen temporär)
                  </span>
                </>
              ) : aktivesReel.canEdit === false ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 text-sl-accent">
                    <Lock className="h-3 w-3" aria-hidden="true" />
                    Nur Lesen ({aktivesReel.sharedFromTeamName ?? 'Geteilt'})
                  </span>
                </>
              ) : null}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {aktiverPlaylistFilterIds && (
            <button
              type="button"
              onClick={() => setAktiverPlaylistFilterIds(null)}
              className="rounded-lg border border-sl-accent/50 bg-sl-accent/10 px-3 py-1.5 text-xs font-medium text-sl-accent hover:bg-sl-accent/15 whitespace-nowrap shrink-0"
            >
              Playlist-Filter ({sichtbarePlays.length}) ×
            </button>
          )}

          {/* Kamera-Winkel Segment-Umschalter */}
          <div className="inline-flex items-center rounded-lg border border-sl-border bg-sl-canvas p-0.5">
            {aktivesReel.angles.map((angle) => {
              const verfuegbar = Boolean(aktivesPlay.sources[angle]);
              return (
                <button
                  key={angle}
                  type="button"
                  disabled={!verfuegbar}
                  onClick={() => handleWinkelWechsel(angle)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    aktiverWinkel === angle
                      ? 'bg-sl-surface text-sl-heading shadow-xs'
                      : verfuegbar
                        ? 'text-sl-muted hover:text-sl-primary'
                        : 'cursor-not-allowed text-sl-subtle opacity-40'
                  }`}
                >
                  {angle}
                </button>
              );
            })}
          </div>

          <select
            aria-label="Anmerkungen nach Sichtbarkeit filtern"
            value={coachFilterGruppe}
            onChange={(e) =>
              setCoachFilterGruppe(e.target.value as 'ALL' | SichtbarkeitsStufe)
            }
            className="h-8 rounded-lg border border-sl-border bg-sl-canvas px-2.5 text-xs text-sl-primary focus:border-sl-accent focus:outline-none"
          >
            <option value="ALL">Alle Anmerkungen</option>
            <option value="PRIVATE">Nur Privat</option>
            {zielgruppenOptionen.map((g) => (
              <option key={g.id} value={g.id}>
                Nur {g.label}
              </option>
            ))}
          </select>

          {istCoachOderAdmin && (
            <button
              type="button"
              onClick={() => setHudlCsvModalOffen(true)}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-sl-border bg-sl-canvas px-3 text-xs font-medium text-sl-primary transition-colors hover:border-sl-border-strong hover:text-sl-heading whitespace-nowrap shrink-0"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-sl-accent" aria-hidden="true" />
              <span>Hudl CSV</span>
            </button>
          )}

          {darfZeichnen && (
            <button
              type="button"
              onClick={() => setZeichenBarSichtbar((v) => !v)}
              title={`Zeichenleiste ein-/ausblenden (${formatiereHotkeyAnzeige(hotkeys.toggleDraw)})`}
              className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                zeichenBarSichtbar
                  ? 'border-sl-accent/60 bg-sl-accent/10 text-sl-accent'
                  : 'border-sl-border bg-sl-canvas text-sl-primary hover:border-sl-border-strong'
              }`}
            >
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Zeichnen</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setInspectorOffen((v) => !v)}
            title={`Inspector-Seitenleiste (${formatiereHotkeyAnzeige(hotkeys.toggleBreakdownOverlay)})`}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-sl-border bg-sl-canvas px-3 text-xs font-medium text-sl-primary transition-colors hover:border-sl-border-strong hover:text-sl-heading whitespace-nowrap shrink-0"
          >
            {inspectorOffen ? (
              <PanelRightClose className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <PanelRightOpen className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>Inspector</span>
          </button>
        </div>
      </div>

      {/* 2-Spalten-Arbeitsbereich: Links Video-Stage + Breakdown-Tabelle, Rechts Play-Inspector */}
      <div
        className={`grid grid-cols-1 gap-4 items-start ${
          inspectorOffen ? 'xl:grid-cols-[minmax(0,1fr)_320px]' : ''
        }`}
      >
        {/* Linke Hauptspalte */}
        <div className="min-w-0 space-y-4">
          {/* Video-Stage inkl. Floating Zeichen-Dock & Transportleiste */}
          <div
            ref={stageRef}
            className={
              istVollbild
                ? 'flex h-screen w-screen flex-col overflow-hidden bg-sl-canvas'
                : 'overflow-hidden rounded-xl border border-sl-border bg-sl-surface'
            }
          >
            {/* Kompakte Bühnen-Statusleiste */}
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-sl-border bg-sl-surface px-4 py-2 text-xs">
              <div className="flex items-center gap-2 text-sl-primary video-tabular">
                <span className="font-semibold text-sl-heading">
                  Play #{aktivesPlay.playNumber}
                </span>
                <span className="text-sl-subtle" aria-hidden="true">
                  ·
                </span>
                <span className="font-mono text-sl-accent">
                  {formatiereFrameTimecode(aktuelleMs)}
                </span>
                <span className="text-sl-subtle" aria-hidden="true">
                  ·
                </span>
                <span className="text-sl-muted">Frame {aktuellerFrame}</span>
              </div>

              <div className="flex items-center gap-2">
                {istVollbild && (
                  <div className="inline-flex items-center rounded-lg border border-sl-border bg-sl-canvas p-0.5">
                    {aktivesReel.angles.map((angle) => {
                      const verfuegbar = Boolean(aktivesPlay.sources[angle]);
                      return (
                        <button
                          key={angle}
                          type="button"
                          disabled={!verfuegbar}
                          onClick={() => handleWinkelWechsel(angle)}
                          className={`rounded px-2 py-0.5 text-[11px] font-medium ${
                            aktiverWinkel === angle
                              ? 'bg-sl-accent text-sl-accent-contrast'
                              : verfuegbar
                                ? 'text-sl-primary hover:bg-sl-elevated'
                                : 'cursor-not-allowed text-sl-subtle opacity-40'
                          }`}
                        >
                          {angle}
                        </button>
                      );
                    })}
                  </div>
                )}

                <select
                  aria-label="Wiedergabetempo"
                  value={tempo}
                  onChange={(e) => setTempo(Number(e.target.value))}
                  className="h-7 rounded-md border border-sl-border bg-sl-canvas px-2 text-xs text-sl-primary video-tabular focus:border-sl-accent focus:outline-none"
                >
                  <option value={0.25}>0.25×</option>
                  <option value={0.5}>0.5×</option>
                  <option value={1}>1.0×</option>
                  <option value={1.5}>1.5×</option>
                  <option value={2}>2.0×</option>
                </select>

                <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-sl-primary whitespace-nowrap">
                  <input
                    type="checkbox"
                    checked={autoStop}
                    onChange={(e) => setAutoStop(e.target.checked)}
                    className="accent-sl-accent"
                  />
                  <span>{t('autoStop')}</span>
                </label>

                {istVollbild && (
                  <button
                    type="button"
                    onClick={toggleBreakdownAnsicht}
                    title={`${t('breakdownOverlayTitle')} (${formatiereHotkeyAnzeige(hotkeys.toggleBreakdownOverlay)})`}
                    className={`inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs font-medium whitespace-nowrap ${
                      breakdownOverlayOffen
                        ? 'bg-sl-accent text-sl-accent-contrast'
                        : 'text-sl-primary hover:bg-sl-elevated'
                    }`}
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Breakdown</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={toggleVollbild}
                  title={`${istVollbild ? t('exitFullscreen') : t('fullscreen')} (${formatiereHotkeyAnzeige(hotkeys.toggleFullscreen)})`}
                  className="rounded-md p-1.5 text-sl-muted transition-colors hover:bg-sl-elevated hover:text-sl-heading"
                >
                  {istVollbild ? (
                    <Minimize2 className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Maximize2 className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            {/* 16:9 Videobühne */}
            <div
              className={
                istVollbild
                  ? 'flex flex-1 min-h-0 w-full items-center justify-center overflow-hidden bg-[#07090C]'
                  : 'w-full bg-[#07090C]'
              }
              style={istVollbild ? { containerType: 'size' } : undefined}
            >
              <div
                className="relative aspect-video w-full bg-[#07090C]"
                style={
                  istVollbild
                    ? { width: 'min(100cqw, calc(100cqh * 16 / 9))' }
                    : undefined
                }
              >
                {aufgeloesteStreamUrl && !videoFehler ? (
                  <video
                    key={`${aktivesPlay.id}-${aktiverWinkel}-${aufgeloesteStreamUrl}`}
                    ref={videoRef}
                    src={aufgeloesteStreamUrl}
                    preload="auto"
                    playsInline
                    muted
                    onLoadedMetadata={(e) => {
                      const v = e.currentTarget;
                      if (Number.isFinite(v.duration) && v.duration > 0) {
                        setRealeClipDauerMs(Math.round(v.duration * 1000));
                      }
                      const startSek = Math.max(
                        0,
                        (playStartMs + effektiverOffset + letzteMsRef.current) / 1000
                      );
                      if (startSek > 0) {
                        v.currentTime = startSek;
                      }
                      if (laeuft && v.paused) {
                        v.playbackRate = tempo;
                        v.play().catch((err: unknown) => {
                          if (err instanceof DOMException && err.name === 'AbortError') return;
                          setVideoFehler(
                            err instanceof Error ? err.message : 'Videowiedergabe blockiert.'
                          );
                          setLaeuft(false);
                        });
                      }
                    }}
                    onError={() =>
                      setVideoFehler('Videodatei konnte vom S3-Stream nicht geladen werden.')
                    }
                    className="h-full w-full object-contain"
                  />
                ) : (
                  <div className="flex h-full w-full flex-col items-center justify-center bg-[radial-gradient(circle_at_center,#18202B_0%,#07090C_75%)] px-4 text-center">
                    <div className="font-mono text-2xl font-semibold text-white video-tabular">
                      PLAY #{aktivesPlay.playNumber} · {aktiverWinkel}
                    </div>
                    <div className="mt-1 font-mono text-xs text-[#8B949E] video-tabular">
                      {videoFehler ??
                        (aktivesReel.playbackBridgeRequired
                          ? 'Geteiltes Video aus anderem Scope · Direkter Stream erfordert Core Cross-Scope-Signierung.'
                          : `${aktiveQuelle?.fileName ?? 'Kein Video-Asset hinterlegt'} · ${formatiereFrameTimecode(aktuelleMs)} (25 fps)`)}
                    </div>
                  </div>
                )}

                {/* Vektor-Canvas mit individueller Strichstärke (Issue #15) und entkoppelter Sichtbarkeit */}
                <TelestrationCanvas
                  elements={frameTelestration?.elements ?? []}
                  werkzeug={darfZeichnen ? werkzeug : 'select'}
                  farbe={farbe}
                  strokeWidth={strichStaerke}
                  visibility={
                    !darfGeteiltAnnotieren
                      ? 'PRIVATE'
                      : aktiveZielgruppe
                  }
                  authorUuid={ctx.user.uuid}
                  authorName={ctx.user.vollerName}
                  readOnly={!darfZeichnen}
                  selectedId={selectedElId}
                  onSelect={setSelectedElId}
                  onChange={speichereZeichnung}
                />

                {/* Autoren-Hinweis in freier Ecke für Zeichnungen */}
                {frameTelestration && frameTelestration.elements.length > 0 && (
                  <div
                    className={`pointer-events-none absolute z-20 inline-flex items-center gap-1.5 rounded-lg border border-sl-border bg-sl-surface/90 px-2.5 py-1 text-[11px] text-sl-primary shadow-sm backdrop-blur-xs ${ECKEN_KLASSEN[freieAutorenEcke]}`}
                  >
                    <Pencil className="h-3 w-3 text-sl-accent" aria-hidden="true" />
                    <span className="font-medium text-sl-heading">
                      {frameZeichnungsAutoren.length > 0
                        ? frameZeichnungsAutoren.join(', ')
                        : 'Coach-Zeichnung'}
                    </span>
                    <span className="text-sl-muted video-tabular">
                      · {frameTelestration.elements.length}
                    </span>
                  </div>
                )}

                {/* Kommentar-Overlays in frei wählbaren Bildecken */}
                {frameNotizen.map((notiz) => {
                  const notizFarbe =
                    notiz.color ??
                    (sharingKonfig.enabled
                      ? holeFarbeFuerSichtbarkeit(sharingKonfig, notiz.visibility)
                      : undefined);
                  return (
                    <div
                      key={notiz.id}
                      className={`absolute z-20 w-72 rounded-xl border border-sl-border bg-sl-surface/94 p-3 shadow-md backdrop-blur-sm ${ECKEN_KLASSEN[notiz.cornerPosition]}`}
                      style={notizFarbe ? { borderColor: `${notizFarbe}99` } : undefined}
                    >
                      <div className="mb-1.5 flex items-center justify-between gap-2 text-[11px] text-sl-muted">
                        <span className="inline-flex min-w-0 items-center gap-1.5 truncate font-medium text-sl-heading">
                          {notizFarbe && (
                            <span
                              className="h-2 w-2 shrink-0 rounded-full"
                              style={{ backgroundColor: notizFarbe }}
                              aria-hidden="true"
                            />
                          )}
                          <span className="truncate">{notiz.authorName}</span>
                          {sharingKonfig.enabled && (
                            <span className="text-[10px] font-normal text-sl-muted">
                              · {gruppenLabel(notiz.visibility)}
                            </span>
                          )}
                          {notiz.status === 'DRAFT' && (
                            <span className="text-[10px] font-normal text-sl-muted">· Entwurf</span>
                          )}
                        </span>
                        {darfNotizBearbeiten(notiz) && (
                          <div className="flex items-center gap-1 shrink-0">
                            <select
                              aria-label="Overlay-Ecke wählen"
                              value={notiz.cornerPosition}
                              onChange={(e) =>
                                handleNotizUpdate(notiz, {
                                  cornerPosition: e.target.value as EckPosition,
                                })
                              }
                              className="rounded border border-sl-border bg-sl-canvas px-1 py-0.5 text-[10px] text-sl-primary"
                            >
                              <option value="top-left">Oben L</option>
                              <option value="top-right">Oben R</option>
                              <option value="bottom-left">Unten L</option>
                              <option value="bottom-right">Unten R</option>
                            </select>
                            <button
                              type="button"
                              title="Notiz löschen"
                              onClick={() => handleNotizLoeschen(notiz.id)}
                              className="rounded p-0.5 text-sl-muted hover:text-sl-danger-text"
                            >
                              <Trash2 className="h-3 w-3" aria-hidden="true" />
                            </button>
                          </div>
                        )}
                      </div>

                      {editNotizId === notiz.id && darfNotizBearbeiten(notiz) ? (
                        <div className="space-y-1.5">
                          <textarea
                            rows={2}
                            value={notiz.text}
                            onChange={(e) =>
                              aktualisiereNotizenLokal((alt) =>
                                alt.map((n) =>
                                  n.id === notiz.id ? { ...n, text: e.target.value } : n
                                )
                              )
                            }
                            className="w-full rounded-lg border border-sl-accent bg-sl-canvas p-1.5 text-xs text-sl-heading focus:outline-none"
                          />
                          <div className="flex flex-wrap items-center justify-between gap-1.5">
                            <div className="flex items-center gap-1">
                              {notiz.visibility !== 'PRIVATE' && (
                                <select
                                  value={notiz.status}
                                  onChange={(e) =>
                                    handleNotizUpdate(notiz, {
                                      status: e.target.value as NotizStatus,
                                    })
                                  }
                                  className="rounded border border-sl-border bg-sl-canvas px-1.5 py-0.5 text-[11px] text-sl-primary"
                                >
                                  <option value="DRAFT">Entwurf</option>
                                  <option value="PUBLISHED">Veröffentlicht</option>
                                </select>
                              )}
                              {sharingKonfig.enabled && darfGeteiltAnnotieren && notiz.visibility !== 'PRIVATE' && (
                                <select
                                  value={notiz.visibility ?? 'ALL_MEMBERS'}
                                  onChange={(e) => {
                                    const vis = e.target.value as SichtbarkeitsStufe;
                                    handleNotizUpdate(notiz, {
                                      visibility: vis,
                                      color: holeFarbeFuerSichtbarkeit(sharingKonfig, vis),
                                    });
                                  }}
                                  className="rounded border border-sl-border bg-sl-canvas px-1.5 py-0.5 text-[11px] text-sl-primary"
                                >
                                  {zielgruppenOptionen.map((g) => (
                                    <option key={g.id} value={g.id}>
                                      {g.kurz}
                                    </option>
                                  ))}
                                </select>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={async () => {
                                await handleNotizUpdate(notiz, { text: notiz.text });
                                setEditNotizId(null);
                              }}
                              className="rounded-md bg-sl-accent px-2.5 py-0.5 text-[11px] font-semibold text-sl-accent-contrast hover:bg-sl-accent-hover"
                            >
                              Fertig
                            </button>
                          </div>
                        </div>
                      ) : (
                        <p
                          onClick={() => darfNotizBearbeiten(notiz) && setEditNotizId(notiz.id)}
                          className={`text-xs leading-relaxed text-sl-primary ${
                            darfNotizBearbeiten(notiz) ? 'cursor-text' : ''
                          }`}
                        >
                          {notiz.text}
                        </p>
                      )}
                    </div>
                  );
                })}

                {/* Vollbild-Breakdown-Overlay (Hotkey B im Vollbild) */}
                {istVollbild && breakdownOverlayOffen && (
                  <BreakdownOverlay
                    play={aktivesPlay}
                    vorherigesPlay={vorherigesPlay}
                    schema={schema}
                    teamRolle={ctx.effectiveRole}
                    readOnly={!istCoachOderAdmin}
                    erlaubteSpalten={aktivesReel.allowedFields}
                    hotkeyLabel={formatiereHotkeyAnzeige(hotkeys.toggleBreakdownOverlay)}
                    onClose={() => setBreakdownOverlayOffen(false)}
                    onUpdatePlay={handlePlayUpdate}
                    onSchemaLearn={handleSchemaLearn}
                  />
                )}

                {/* Schwebendes Zeichen-Dock am unteren Bühnenrand inkl. ausklappbarer Strichstärke (#15) & entkoppelter Sichtbarkeit (#11) */}
                {darfZeichnen && zeichenBarSichtbar && (
                  <div
                    role="toolbar"
                    aria-label="Telestration-Werkzeugleiste"
                    className="absolute bottom-3 left-1/2 z-20 flex max-w-[96%] -translate-x-1/2 flex-wrap items-center justify-center gap-1 rounded-xl border border-sl-border bg-sl-surface/95 px-2.5 py-1.5 shadow-lg backdrop-blur-md"
                  >
                    {(
                      [
                        { id: 'select', icon: MousePointer, title: 'Auswählen / Verschieben' },
                        { id: 'freehand', icon: Pencil, title: 'Freihand' },
                        { id: 'line', icon: Minus, title: 'Linie' },
                        { id: 'arrow', icon: ArrowUpRight, title: 'Pfeil' },
                        { id: 'block_line', icon: BlockLineIcon, title: 'Block-Linie (T-Ende)' },
                        { id: 'dashed_line', icon: DashedLineIcon, title: 'Gestrichelte Linie' },
                        { id: 'circle', icon: Circle, title: 'Kreis / Zone' },
                        { id: 'spotlight', icon: Highlighter, title: 'Spotlight' },
                        { id: 'text', icon: Type, title: 'Textbox' },
                      ] as const
                    ).map((tool) => {
                      const Icon = tool.icon;
                      const aktiv = werkzeug === tool.id;
                      return (
                        <button
                          key={tool.id}
                          type="button"
                          title={tool.title}
                          aria-pressed={aktiv}
                          onClick={() => setWerkzeug(tool.id)}
                          className={`inline-flex h-8 w-8 items-center justify-center rounded-lg transition-colors ${
                            aktiv
                              ? 'bg-sl-accent text-sl-accent-contrast shadow-xs'
                              : 'text-sl-primary hover:bg-sl-elevated hover:text-sl-heading'
                          }`}
                        >
                          <Icon className="h-4 w-4" aria-hidden="true" />
                        </button>
                      );
                    })}

                    <span className="mx-1 h-5 w-px bg-sl-border" aria-hidden="true" />

                    {/* Issue #15: Ausklappbares Strichstärken-Popover oberhalb des Docks */}
                    <div className="relative">
                      <button
                        type="button"
                        title={t('strokeWidthLabel')}
                        aria-label={t('strokeWidthLabel')}
                        aria-expanded={strichStaerkeOffen}
                        onClick={() => setStrichStaerkeOffen((v) => !v)}
                        className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2 text-[11px] font-medium transition-colors ${
                          strichStaerkeOffen || Math.abs(strichStaerke - STANDARD_STRICH_STAERKE) > 0.0001
                            ? 'border-sl-accent/70 bg-sl-accent/12 text-sl-heading'
                            : 'border-transparent text-sl-primary hover:bg-sl-elevated hover:text-sl-heading'
                        }`}
                      >
                        <span
                          className="block w-4 rounded-full"
                          style={{
                            height: `${Math.max(1.5, Math.min(7, Math.round((strichStaerke / STANDARD_STRICH_STAERKE) * 2.5)))}px`,
                            backgroundColor: farbe,
                          }}
                          aria-hidden="true"
                        />
                        <span className="font-mono text-[10px] text-sl-muted video-tabular">
                          {Math.round((strichStaerke / MIN_STRICH_STAERKE) * 10) / 10}×
                        </span>
                      </button>

                      {strichStaerkeOffen && (
                        <div
                          role="dialog"
                          aria-label={t('strokeWidthLabel')}
                          className="absolute bottom-full left-1/2 z-30 mb-2 w-60 -translate-x-1/2 rounded-xl border border-sl-border bg-sl-surface p-3 shadow-xl"
                        >
                          <div className="mb-2 flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-sl-heading">
                              {t('strokeWidthLabel')}
                            </span>
                            <button
                              type="button"
                              onClick={() => setStrichStaerke(STANDARD_STRICH_STAERKE)}
                              disabled={Math.abs(strichStaerke - STANDARD_STRICH_STAERKE) < 0.0001}
                              className="inline-flex items-center gap-1 rounded-md border border-sl-border bg-sl-canvas px-2 py-0.5 text-[11px] text-sl-muted hover:text-sl-heading disabled:opacity-40"
                            >
                              <RotateCcw className="h-3 w-3" aria-hidden="true" />
                              <span>{t('strokeWidthReset')}</span>
                            </button>
                          </div>

                          {/* Live-Vorschau der gewählten Linie */}
                          <div className="mb-2.5 flex h-7 items-center justify-center rounded-lg border border-sl-border bg-[#07090C] px-3">
                            <span
                              className="block w-full rounded-full transition-all"
                              style={{
                                height: `${Math.max(1.5, Math.min(10, (strichStaerke / STANDARD_STRICH_STAERKE) * 3))}px`,
                                backgroundColor: farbe,
                              }}
                            />
                          </div>

                          <input
                            type="range"
                            aria-label={t('strokeWidthLabel')}
                            min={MIN_STRICH_STAERKE}
                            max={MAX_STRICH_STAERKE}
                            step={0.0004}
                            value={strichStaerke}
                            onChange={(e) => setStrichStaerke(Number(e.target.value))}
                            className="mb-2.5 h-1.5 w-full accent-sl-accent"
                          />

                          <div className="grid grid-cols-4 gap-1">
                            {STRICH_PRESETS.map((preset) => {
                              const aktiv = Math.abs(strichStaerke - preset.wert) < 0.0002;
                              return (
                                <button
                                  key={preset.id}
                                  type="button"
                                  onClick={() => setStrichStaerke(preset.wert)}
                                  className={`flex flex-col items-center justify-center gap-1 rounded-md border px-1.5 py-1.5 text-[10px] font-medium transition-colors ${
                                    aktiv
                                      ? 'border-sl-accent bg-sl-accent/15 text-sl-accent'
                                      : 'border-sl-border bg-sl-canvas text-sl-muted hover:text-sl-heading'
                                  }`}
                                >
                                  <span
                                    className="block w-5 rounded-full bg-current"
                                    style={{ height: `${preset.px}px` }}
                                    aria-hidden="true"
                                  />
                                  <span>{t(preset.labelKey)}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      title="Letztes Element rückgängig"
                      onClick={() => {
                        const aktuell = frameTelestration?.elements ?? [];
                        if (aktuell.length > 0) void speichereZeichnung(aktuell.slice(0, -1));
                      }}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-sl-muted transition-colors hover:bg-sl-elevated hover:text-sl-heading"
                    >
                      <Undo2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      disabled={!selectedElId}
                      title={`Ausgewählte Einzeichnung löschen (${formatiereHotkeyAnzeige(hotkeys.deleteAnnotation)})`}
                      onClick={loescheAusgewaehlteZeichnung}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-sl-muted transition-colors hover:bg-sl-danger/15 hover:text-sl-danger-text disabled:opacity-35"
                    >
                      <Eraser className="h-4 w-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      title="Alle Frame-Zeichnungen leeren"
                      onClick={() => {
                        setSelectedElId(null);
                        void speichereZeichnung([]);
                      }}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-sl-muted transition-colors hover:bg-sl-danger/15 hover:text-sl-danger-text"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>

                    <span className="mx-1 h-5 w-px bg-sl-border" aria-hidden="true" />

                    {/* Freie Zeichenfarben (entkoppelt von der Sichtbarkeit) */}
                    <div className="flex items-center gap-1 px-0.5" aria-label={t('drawingColorLabel')}>
                      {FREIE_ZEICHENFARBEN.map((c) => {
                        const aktiv = farbe.toUpperCase() === c.hex.toUpperCase();
                        const farbLabel = ctx.locale === 'en' ? c.labelEn : c.labelDe;
                        return (
                          <button
                            key={c.hex}
                            type="button"
                            aria-label={`${t('drawingColorLabel')} ${farbLabel}`}
                            title={farbLabel}
                            aria-pressed={aktiv}
                            onClick={() => setFarbe(c.hex)}
                            className={`h-5 w-5 rounded-full border transition-transform ${
                              aktiv
                                ? 'scale-110 border-sl-heading ring-2 ring-sl-accent/70 ring-offset-1 ring-offset-sl-surface'
                                : 'border-sl-border-strong hover:scale-105'
                            }`}
                            style={{ backgroundColor: c.hex }}
                          />
                        );
                      })}
                    </div>

                    <span className="mx-1 h-5 w-px bg-sl-border" aria-hidden="true" />

                    {/* Explizite Sichtbarkeitswahl für neue Zeichnungen */}
                    {darfGeteiltAnnotieren ? (
                      <select
                        aria-label={t('drawingVisibilityLabel')}
                        title={t('drawingVisibilityLabel')}
                        value={aktiveZielgruppe}
                        onChange={(e) =>
                          handleZielgruppeImDockWechseln(e.target.value as SichtbarkeitsStufe)
                        }
                        className="h-7 rounded-md border border-sl-border bg-sl-canvas px-2 text-[11px] font-medium text-sl-heading focus:border-sl-accent focus:outline-none"
                      >
                        {darfPrivatAnnotieren && (
                          <option value="PRIVATE">{t('visibilityPrivate')}</option>
                        )}
                        {zielgruppenOptionen.map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.kurz}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className="inline-flex h-7 items-center gap-1 rounded-md border border-sl-border bg-sl-canvas px-2 text-[11px] font-medium text-sl-muted">
                        <Lock className="h-3 w-3 text-sl-accent" aria-hidden="true" />
                        <span>Privat</span>
                      </span>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Transportleiste & Scrubber direkt unter dem Video */}
            <div className="shrink-0 border-t border-sl-border bg-sl-surface">
              <div className="flex flex-wrap items-center gap-3 px-4 py-2.5">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    title={`Clip-Beginn / Vorheriger Spielzug (${formatiereHotkeyAnzeige(hotkeys.prevPlay)})`}
                    onClick={handlePrevPlayOderClipStart}
                    className="rounded-lg p-1.5 text-sl-primary transition-colors hover:bg-sl-elevated"
                  >
                    <SkipBack className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    title={`-1 Frame (${formatiereHotkeyAnzeige(hotkeys.stepBack)})`}
                    onClick={() => {
                      setLaeuft(false);
                      springeZuMs(aktuelleMs - FRAME_MS);
                    }}
                    className="rounded-lg p-1.5 text-sl-primary transition-colors hover:bg-sl-elevated"
                  >
                    <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    title={`Wiedergabe / Pause (${formatiereHotkeyAnzeige(hotkeys.playPause)})`}
                    onClick={() => setLaeuft((v) => !v)}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-sl-accent text-sl-accent-contrast shadow-xs transition-colors hover:bg-sl-accent-hover"
                  >
                    {laeuft ? (
                      <Pause className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Play className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                  <button
                    type="button"
                    title={`+1 Frame (${formatiereHotkeyAnzeige(hotkeys.stepForward)})`}
                    onClick={() => {
                      setLaeuft(false);
                      springeZuMs(aktuelleMs + FRAME_MS);
                    }}
                    className="rounded-lg p-1.5 text-sl-primary transition-colors hover:bg-sl-elevated"
                  >
                    <ChevronRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    title={`Nächster Spielzug (${formatiereHotkeyAnzeige(hotkeys.nextPlay)})`}
                    onClick={handleNextPlay}
                    className="rounded-lg p-1.5 text-sl-primary transition-colors hover:bg-sl-elevated"
                  >
                    <SkipForward className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>

                {/* Zeitleiste mit klickbaren Anmerkungs-Markern */}
                <div className="relative flex flex-1 min-w-[180px] items-center py-2">
                  <input
                    type="range"
                    min={0}
                    max={Math.max(FRAME_MS, effektiveDauerMs)}
                    step={FRAME_MS}
                    value={Math.min(aktuelleMs, Math.max(FRAME_MS, effektiveDauerMs))}
                    onChange={(e) => {
                      setLaeuft(false);
                      springeZuMs(Number(e.target.value));
                    }}
                    className="relative z-10 h-1.5 w-full accent-sl-accent"
                  />
                  {timelineMarker.map((marker) => {
                    const ms = frameIndexZuMs(marker.frameIndex);
                    const prozent = Math.min(
                      99,
                      Math.max(1, (ms / Math.max(FRAME_MS, effektiveDauerMs)) * 100)
                    );
                    const art = [
                      marker.hasDrawing ? 'Zeichnung' : null,
                      marker.hasNote ? 'Notiz' : null,
                    ]
                      .filter(Boolean)
                      .join(' & ');
                    const autorText =
                      marker.authors.length > 0 ? ` · ${marker.authors.join(', ')}` : '';
                    return (
                      <button
                        key={marker.frameIndex}
                        type="button"
                        title={`Frame ${marker.frameIndex} (${formatiereFrameTimecode(ms)}) · ${art}${autorText}`}
                        onClick={() => {
                          setLaeuft(false);
                          videoRef.current?.pause();
                          springeZuMs(ms);
                        }}
                        className="absolute top-0.5 z-20 h-3 w-2 -translate-x-1/2 rounded-xs border border-sl-surface transition-transform hover:scale-125"
                        style={{
                          left: `${prozent}%`,
                          backgroundColor: marker.primaryColor,
                        }}
                        aria-label={`Zu Anmerkung bei Frame ${marker.frameIndex} springen`}
                      />
                    );
                  })}
                </div>

                <span className="hidden font-mono text-[11px] text-sl-muted video-tabular sm:inline">
                  {formatiereFrameTimecode(effektiveDauerMs)}
                </span>
              </div>

              {/* Dezente Tastaturkürzel-Zeile */}
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-sl-border/70 bg-sl-canvas/55 px-4 py-1.5 text-[11px] text-sl-muted">
                {[
                  { key: hotkeys.playPause, label: 'Play/Pause' },
                  { key: hotkeys.stepBack, label: '-1 Fr' },
                  { key: hotkeys.stepForward, label: '+1 Fr' },
                  { key: hotkeys.prevPlay, label: 'Zurück' },
                  { key: hotkeys.nextPlay, label: 'Nächster Play' },
                  { key: hotkeys.toggleBreakdownOverlay, label: 'Inspector' },
                  ...(istCoachOderAdmin
                    ? [
                        { key: hotkeys.toggleDraw, label: 'Zeichnen' },
                        { key: hotkeys.addNote, label: 'Notiz' },
                      ]
                    : []),
                  { key: hotkeys.toggleFullscreen, label: 'Vollbild' },
                ].map((item) => (
                  <span key={item.label} className="inline-flex items-center gap-1 whitespace-nowrap">
                    <kbd className="rounded border border-sl-border bg-sl-surface px-1.5 py-0.5 font-mono text-[10px] text-sl-heading">
                      {formatiereHotkeyAnzeige(item.key)}
                    </kbd>
                    <span>{item.label}</span>
                  </span>
                ))}
              </div>
            </div>
          </div>

          {/* Untere Karte: Hudl-Breakdown Tabelle aller Spielzüge */}
          <BreakdownGrid
            plays={sichtbarePlays}
            aktivesPlayId={aktivesPlay.id}
            schema={schema}
            teamRolle={ctx.effectiveRole}
            readOnly={!istCoachOderAdmin}
            erlaubteSpalten={aktivesReel.allowedFields}
            anmerkungenProPlay={playAnmerkungen}
            onSelectPlay={handlePlayWechsel}
            onUpdatePlay={handlePlayUpdate}
            onOpenHudlCsvImport={istCoachOderAdmin ? () => setHudlCsvModalOffen(true) : undefined}
            onAddPlay={
              istCoachOderAdmin
                ? async () => {
                    const nr =
                      aktivePlays.reduce((max, p) => Math.max(max, p.playNumber), 0) + 1;
                    const res = await api.erstellePlay(aktivesReel.id, {
                      playNumber: nr,
                      breakdown: { odk: 'O', play_number: nr },
                    });
                    aktualisierePlaysLokal((alt) => [
                      ...alt,
                      {
                        id: res.id,
                        reelId: aktivesReel.id,
                        playNumber: nr,
                        sortOrder: nr,
                        breakdown: { odk: 'O', play_number: nr },
                        sources: {},
                      },
                    ]);
                  }
                : undefined
            }
            onDeletePlay={
              istCoachOderAdmin
                ? async (playId) => {
                    aktualisierePlaysLokal((alt) => alt.filter((p) => p.id !== playId));
                    await api.loeschePlay(playId);
                  }
                : undefined
            }
            onSchemaLearn={handleSchemaLearn}
          />
        </div>

        {/* Rechte Inspector-Spalte (Play-Breakdown & Coaching-Notizen) */}
        {inspectorOffen && (
          <PlayInspectorSidebar
            tab={inspectorTab}
            onTabChange={setInspectorTab}
            play={aktivesPlay}
            playIndex={aktivesPlayIndex}
            totalPlays={sichtbarePlays.length}
            vorherigesPlay={vorherigesPlay}
            aktiverWinkel={aktiverWinkel}
            aktuellerFrame={aktuellerFrame}
            aktuelleMs={aktuelleMs}
            schema={schema}
            teamRolle={ctx.effectiveRole}
            viewerUuid={ctx.user.uuid}
            readOnly={!istCoachOderAdmin}
            canAnnotatePrivate={darfPrivatAnnotieren}
            canAnnotateShared={darfGeteiltAnnotieren}
            erlaubteSpalten={aktivesReel.allowedFields}
            sharingKonfig={sharingKonfig}
            zielgruppenOptionen={zielgruppenOptionen}
            locale={ctx.locale}
            playNotizen={playNotizen}
            timelineMarker={timelineMarker}
            noteFilter={coachFilterGruppe}
            onNoteFilterChange={setCoachFilterGruppe}
            notizEntwurfText={notizEntwurfText}
            notizZielgruppe={notizZielgruppe}
            notizEcke={notizEcke}
            notizInputRef={notizInputRef}
            onNotizTextChange={setNotizEntwurfText}
            onNotizZielgruppeChange={setNotizZielgruppe}
            onNotizEckeChange={setNotizEcke}
            onNotizAnlegen={handleNotizAnlegen}
            onNotizLoeschen={handleNotizLoeschen}
            onSpringeZuFrame={(frameIdx) => {
              setLaeuft(false);
              videoRef.current?.pause();
              springeZuMs(frameIndexZuMs(frameIdx));
            }}
            onPrevPlay={handlePrevPlayOderClipStart}
            onNextPlay={handleNextPlay}
            onUpdatePlay={handlePlayUpdate}
            onSchemaLearn={handleSchemaLearn}
          />
        )}
      </div>

      {hudlCsvModalOffen && istCoachOderAdmin && (
        <HudlCsvImportDialog
          variant="modal"
          locale={ctx.locale}
          schema={schema}
          zielPlays={aktivePlays.map((p) => ({
            id: p.id,
            playNumber: p.playNumber,
            breakdown: p.breakdown,
          }))}
          onImportBestaetigen={handleHudlCsvImport}
          onSchliessen={() => setHudlCsvModalOffen(false)}
        />
      )}
    </section>
  );
}
