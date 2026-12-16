import type { SpaceRolle } from '@sidelineos/plugin-sdk';
import type {
  AnmerkungsFreigabeKonfig,
  CoachNotiz,
  FrameTelestration,
  GruppenFarbEintrag,
  SichtbarkeitsStufe,
  TelestrationElement,
} from '../types/video';

export interface AufgeloesteZielgruppe {
  id: SichtbarkeitsStufe;
  label: string;
  kurz: string;
  color: string;
  istSystemGruppe: boolean;
  tagName?: string;
}

/**
 * Kuratierte, kontrastsichere Zeichenfarben für das Video-Overlay.
 * Seit SDK v3.0 strikt von der Sichtbarkeits-Zielgruppe entkoppelt (sportartagnostisch).
 */
export const FREIE_ZEICHENFARBEN: ReadonlyArray<{ hex: string; labelDe: string; labelEn: string }> = [
  { hex: '#F59E0B', labelDe: 'Amber', labelEn: 'Amber' },
  { hex: '#FFFFFF', labelDe: 'Weiß', labelEn: 'White' },
  { hex: '#EF4444', labelDe: 'Rot', labelEn: 'Red' },
  { hex: '#38BDF8', labelDe: 'Blau', labelEn: 'Blue' },
  { hex: '#22C55E', labelDe: 'Grün', labelEn: 'Green' },
  { hex: '#A855F7', labelDe: 'Violett', labelEn: 'Purple' },
];

/**
 * Neue Spaces starten sportartagnostisch ohne vorbefüllte Football-Gruppen (#11).
 * Bestehende Tag-/Gruppen-Konfigurationen werden verlustfrei geladen und weitergeführt.
 */
export const STANDARD_GRUPPEN_FARBEN: ReadonlyArray<GruppenFarbEintrag> = [];

export const STANDARD_PRIVATE_FARBE = '#94A3B8';
export const STANDARD_STAFF_FARBE = '#EF4444';
export const STANDARD_ALLE_FARBE = '#F59E0B';
export const STANDARD_TAG_FARBE = '#38BDF8';

export const STANDARD_ANMERKUNGS_FARBEN: Record<string, string> = {
  PRIVATE: STANDARD_PRIVATE_FARBE,
  STAFF_ONLY: STANDARD_STAFF_FARBE,
  COACHES_ONLY: STANDARD_STAFF_FARBE,
  ALL_MEMBERS: STANDARD_ALLE_FARBE,
  ALL_PLAYERS: STANDARD_ALLE_FARBE,
};

function istHexFarbe(val: unknown): val is string {
  return typeof val === 'string' && /^#[0-9a-fA-F]{6}$/.test(val.trim());
}

export function istStaffOderAdminRolle(rolle: SpaceRolle | string | null | undefined): boolean {
  return rolle === 'SPACE_ADMIN' || rolle === 'STAFF' || rolle === 'TEAM_ADMIN';
}

export function normalisiereTagName(raw: string): string {
  return raw.trim().toLowerCase().replace(/[\s_-]+/g, '');
}

/** Alias für Abwärtskompatibilität bestehender Aufrufer & Tests. */
export const normalisiereGruppenName = normalisiereTagName;

/**
 * Extrahiert den bereinigten Tag-Namen aus `TAG:<name>`, `GROUP:<name>` oder Legacy-Werten.
 */
export function extrahiereTagAusSichtbarkeit(visibility?: string | null): string | null {
  const norm = normalisiereSichtbarkeit(visibility);
  if (norm.startsWith('TAG:')) {
    return norm.slice(4).trim() || null;
  }
  return null;
}

/**
 * Wandelt Legacy-Sichtbarkeiten (SDK v1/v2 `UNIT_*`, `GROUP:*`, `COACHES_ONLY`, `ALL_PLAYERS`)
 * verlustfrei in die sportartagnostische SDK-v3-Darstellung (`PRIVATE`, `STAFF_ONLY`,
 * `ALL_MEMBERS`, `TAG:<name>`) um.
 */
export function normalisiereSichtbarkeit(raw?: string | null): SichtbarkeitsStufe {
  if (!raw) return 'ALL_MEMBERS';
  const trimmed = raw.trim();
  if (trimmed === 'PRIVATE') return 'PRIVATE';
  if (trimmed === 'COACHES_ONLY' || trimmed === 'STAFF_ONLY') return 'STAFF_ONLY';
  if (trimmed === 'ALL_PLAYERS' || trimmed === 'ALL_MEMBERS') return 'ALL_MEMBERS';
  if (trimmed === 'UNIT_OFFENSE') return 'TAG:Offense';
  if (trimmed === 'UNIT_DEFENSE') return 'TAG:Defense';
  if (trimmed === 'UNIT_SPECIAL_TEAMS') return 'TAG:Special Teams';
  if (trimmed.startsWith('TAG:') && trimmed.length > 4) {
    return `TAG:${trimmed.slice(4).trim()}` as SichtbarkeitsStufe;
  }
  if (trimmed.startsWith('GROUP:') && trimmed.length > 6) {
    return `TAG:${trimmed.slice(6).trim()}` as SichtbarkeitsStufe;
  }
  return 'ALL_MEMBERS';
}

export function baueColorMap(
  konfig: Pick<AnmerkungsFreigabeKonfig, 'staffColor' | 'allMembersColor' | 'groupColors'>
): Record<string, string> {
  const map: Record<string, string> = {
    PRIVATE: STANDARD_PRIVATE_FARBE,
    STAFF_ONLY: konfig.staffColor,
    COACHES_ONLY: konfig.staffColor,
    ALL_MEMBERS: konfig.allMembersColor,
    ALL_PLAYERS: konfig.allMembersColor,
  };
  for (const eintrag of konfig.groupColors) {
    map[`TAG:${eintrag.group}`] = eintrag.color;
    map[`GROUP:${eintrag.group}`] = eintrag.color;
  }
  return map;
}

export function erstelleStandardAnmerkungsKonfig(): AnmerkungsFreigabeKonfig {
  return {
    enabled: true,
    decoupleColorFromVisibility: true,
    staffColor: STANDARD_STAFF_FARBE,
    allMembersColor: STANDARD_ALLE_FARBE,
    groupColors: [],
    colorMap: baueColorMap({
      staffColor: STANDARD_STAFF_FARBE,
      allMembersColor: STANDARD_ALLE_FARBE,
      groupColors: [],
    }),
  };
}

export function bereinigeAnmerkungsKonfig(
  roh: Partial<AnmerkungsFreigabeKonfig> | null | undefined
): AnmerkungsFreigabeKonfig {
  const basis = erstelleStandardAnmerkungsKonfig();
  if (!roh || typeof roh !== 'object') return basis;

  const legacyMap =
    roh.colorMap && typeof roh.colorMap === 'object' ? (roh.colorMap as Record<string, string>) : {};

  const staffColor = istHexFarbe(roh.staffColor)
    ? roh.staffColor.trim().toUpperCase()
    : istHexFarbe(legacyMap.STAFF_ONLY ?? legacyMap.COACHES_ONLY)
      ? (legacyMap.STAFF_ONLY ?? legacyMap.COACHES_ONLY).trim().toUpperCase()
      : basis.staffColor;

  const allMembersColor = istHexFarbe(roh.allMembersColor)
    ? roh.allMembersColor.trim().toUpperCase()
    : istHexFarbe(legacyMap.ALL_MEMBERS ?? legacyMap.ALL_PLAYERS)
      ? (legacyMap.ALL_MEMBERS ?? legacyMap.ALL_PLAYERS).trim().toUpperCase()
      : basis.allMembersColor;

  const groupColors: GruppenFarbEintrag[] = [];
  if (Array.isArray(roh.groupColors)) {
    const seen = new Set<string>();
    for (const item of roh.groupColors) {
      if (!item || typeof item !== 'object') continue;
      const group = String(item.group ?? '').trim();
      if (!group) continue;
      const norm = normalisiereTagName(group);
      if (seen.has(norm)) continue;
      seen.add(norm);
      const color = istHexFarbe(item.color) ? item.color.trim().toUpperCase() : STANDARD_TAG_FARBE;
      groupColors.push({
        group,
        label: String(item.label ?? group).trim() || group,
        color,
      });
    }
  }

  return {
    enabled: roh.enabled !== false,
    decoupleColorFromVisibility: roh.decoupleColorFromVisibility !== false,
    staffColor,
    allMembersColor,
    groupColors,
    colorMap: baueColorMap({ staffColor, allMembersColor, groupColors }),
  };
}

/**
 * Liefert alle sportartagnostischen Sichtbarkeits-Zielgruppen für Film Room & Notiz-Composer:
 * System-Stufen (Privat, Staff & Admins, Alle im Space) + konfigurierte Space-Tag-Presets
 * + ggf. weitere dynamische Tags aus `ctx.userTags`.
 */
export function ermittleZielgruppenOptionen(
  konfig: AnmerkungsFreigabeKonfig,
  locale: string = 'de',
  extraTags: readonly string[] = [],
  includePrivate = false
): AufgeloesteZielgruppe[] {
  const isEn = locale.toLowerCase().startsWith('en');
  const ergebnis: AufgeloesteZielgruppe[] = [];

  if (includePrivate) {
    ergebnis.push({
      id: 'PRIVATE',
      label: isEn ? 'Private (only me)' : 'Privat (nur ich)',
      kurz: isEn ? 'Private' : 'Privat',
      color: STANDARD_PRIVATE_FARBE,
      istSystemGruppe: true,
    });
  }

  ergebnis.push(
    {
      id: 'STAFF_ONLY',
      label: isEn ? 'Staff & Admins' : 'Staff & Admins',
      kurz: 'Staff',
      color: konfig.staffColor,
      istSystemGruppe: true,
    },
    {
      id: 'ALL_MEMBERS',
      label: isEn ? 'All Space Members' : 'Alle im Space',
      kurz: isEn ? 'All' : 'Alle',
      color: konfig.allMembersColor,
      istSystemGruppe: true,
    }
  );

  const gesehen = new Set<string>();
  for (const g of konfig.groupColors) {
    const norm = normalisiereTagName(g.group);
    if (!norm || gesehen.has(norm)) continue;
    gesehen.add(norm);
    ergebnis.push({
      id: `TAG:${g.group}`,
      label: g.label || g.group,
      kurz: (g.label || g.group).slice(0, 14),
      color: g.color,
      istSystemGruppe: false,
      tagName: g.group,
    });
  }

  for (const tag of extraTags) {
    const bereinigt = tag.trim();
    const norm = normalisiereTagName(bereinigt);
    if (!norm || gesehen.has(norm)) continue;
    gesehen.add(norm);
    ergebnis.push({
      id: `TAG:${bereinigt}`,
      label: bereinigt,
      kurz: bereinigt.slice(0, 14),
      color: STANDARD_TAG_FARBE,
      istSystemGruppe: false,
      tagName: bereinigt,
    });
  }

  return ergebnis;
}

export function holeFarbeFuerSichtbarkeit(
  konfig: AnmerkungsFreigabeKonfig,
  visibility: SichtbarkeitsStufe | undefined
): string {
  const norm = normalisiereSichtbarkeit(visibility);
  if (norm === 'PRIVATE') return STANDARD_PRIVATE_FARBE;
  if (norm === 'STAFF_ONLY') return konfig.staffColor;
  if (norm === 'ALL_MEMBERS') return konfig.allMembersColor;
  if (norm.startsWith('TAG:')) {
    const zielName = normalisiereTagName(norm.slice(4));
    const gefunden = konfig.groupColors.find(
      (g) => normalisiereTagName(g.group) === zielName
    );
    if (gefunden) return gefunden.color;
    return STANDARD_TAG_FARBE;
  }
  return konfig.allMembersColor;
}

export function holeLabelFuerSichtbarkeit(
  konfig: AnmerkungsFreigabeKonfig,
  visibility: SichtbarkeitsStufe | undefined,
  locale: string = 'de'
): string {
  const isEn = locale.toLowerCase().startsWith('en');
  const norm = normalisiereSichtbarkeit(visibility);
  if (norm === 'PRIVATE') return isEn ? 'Private (only me)' : 'Privat (nur ich)';
  if (norm === 'STAFF_ONLY') return isEn ? 'Staff & Admins' : 'Staff & Admins';
  if (norm === 'ALL_MEMBERS') return isEn ? 'All Space Members' : 'Alle im Space';
  if (norm.startsWith('TAG:')) {
    const name = norm.slice(4);
    const gefunden = konfig.groupColors.find(
      (g) => normalisiereTagName(g.group) === normalisiereTagName(name)
    );
    return gefunden?.label || name;
  }
  return isEn ? 'All Space Members' : 'Alle im Space';
}

/**
 * Prüft, ob eine Anmerkung (Notiz oder Einzeichnung) für den aktuellen Benutzer sichtbar ist:
 * - PRIVATE: strikt nur für den eigenen Autor (`authorUuid === viewerUuid`) — niemals für Admins/Staff.
 * - SPACE_ADMIN & STAFF: sehen alle nicht-privaten Sichtbarkeitsstufen.
 * - MEMBER & GUEST: sehen nie STAFF_ONLY; sehen ALL_MEMBERS; sehen TAG:<name> nur bei passendem `ctx.userTags`.
 */
export function istAnmerkungFuerBenutzerSichtbar(
  visibility: SichtbarkeitsStufe | undefined,
  effectiveRole: SpaceRolle | string | null | undefined,
  userTags?: readonly string[],
  sharingEnabled = true,
  authorUuid?: string | null,
  viewerUuid?: string | null
): boolean {
  const ziel = normalisiereSichtbarkeit(visibility);
  if (ziel === 'PRIVATE') {
    return Boolean(authorUuid && viewerUuid && authorUuid === viewerUuid);
  }
  if (istStaffOderAdminRolle(effectiveRole)) {
    return true;
  }
  if (ziel === 'STAFF_ONLY') {
    return false;
  }
  if (!sharingEnabled) {
    return true;
  }
  if (ziel === 'ALL_MEMBERS') {
    return true;
  }
  if (ziel.startsWith('TAG:')) {
    const zielNorm = normalisiereTagName(ziel.slice(4));
    const nutzerTags = (userTags ?? []).map(normalisiereTagName);
    return nutzerTags.includes(zielNorm);
  }
  return false;
}

export function filtereTelestrationElementeFuerBenutzer(
  elements: readonly TelestrationElement[],
  effectiveRole: SpaceRolle | string | null | undefined,
  userTags?: readonly string[],
  sharingEnabled = true,
  viewerUuid?: string | null
): TelestrationElement[] {
  return elements.filter((el) =>
    istAnmerkungFuerBenutzerSichtbar(
      el.visibility,
      effectiveRole,
      userTags,
      sharingEnabled,
      el.authorUuid,
      viewerUuid
    )
  );
}

/**
 * Optionaler Komfort-Lookup für Tag-Vorschlagsfarben; bei entkoppelter Farbwahl
 * wird die Sichtbarkeit im UI explizit gewählt.
 */
export function findeZielgruppeZuFarbe(
  konfig: AnmerkungsFreigabeKonfig,
  farbe: string
): SichtbarkeitsStufe {
  const norm = farbe.trim().toUpperCase();
  if (konfig.staffColor.toUpperCase() === norm) return 'STAFF_ONLY';
  if (konfig.allMembersColor.toUpperCase() === norm) return 'ALL_MEMBERS';
  for (const g of konfig.groupColors) {
    if (g.color.toUpperCase() === norm) {
      return `TAG:${g.group}`;
    }
  }
  return 'ALL_MEMBERS';
}

export interface TimelineAnmerkungsMarker {
  frameIndex: number;
  hasDrawing: boolean;
  hasNote: boolean;
  authors: string[];
  primaryColor: string;
  count: number;
}

export function sammleFrameAnmerkungsMarker(
  telestrations: readonly FrameTelestration[],
  notizen: readonly CoachNotiz[],
  playId: string,
  angleCode: string
): TimelineAnmerkungsMarker[] {
  const byFrame = new Map<
    number,
    { hasDrawing: boolean; hasNote: boolean; authors: Set<string>; primaryColor: string; count: number }
  >();

  for (const tel of telestrations) {
    if (tel.playId !== playId || tel.angleCode !== angleCode || tel.elements.length === 0) continue;
    const eintrag = byFrame.get(tel.frameIndex) ?? {
      hasDrawing: false,
      hasNote: false,
      authors: new Set<string>(),
      primaryColor: tel.elements[0]?.color ?? STANDARD_ALLE_FARBE,
      count: 0,
    };
    eintrag.hasDrawing = true;
    eintrag.count += tel.elements.length;
    if (tel.authorName) eintrag.authors.add(tel.authorName);
    for (const el of tel.elements) {
      if (el.authorName) eintrag.authors.add(el.authorName);
    }
    byFrame.set(tel.frameIndex, eintrag);
  }

  for (const n of notizen) {
    if (n.playId !== playId || n.angleCode !== angleCode) continue;
    const eintrag = byFrame.get(n.frameIndex) ?? {
      hasDrawing: false,
      hasNote: false,
      authors: new Set<string>(),
      primaryColor: n.color ?? STANDARD_ALLE_FARBE,
      count: 0,
    };
    eintrag.hasNote = true;
    eintrag.count += 1;
    if (n.color) eintrag.primaryColor = n.color;
    if (n.authorName) eintrag.authors.add(n.authorName);
    byFrame.set(n.frameIndex, eintrag);
  }

  return Array.from(byFrame.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([frameIndex, info]) => ({
      frameIndex,
      hasDrawing: info.hasDrawing,
      hasNote: info.hasNote,
      authors: Array.from(info.authors),
      primaryColor: info.primaryColor,
      count: info.count,
    }));
}

export interface PlayAnmerkungsZaehler {
  drawingFrames: number;
  noteCount: number;
}

export function sammlePlayAnmerkungsZaehler(
  telestrations: readonly FrameTelestration[],
  notizen: readonly CoachNotiz[]
): Record<string, PlayAnmerkungsZaehler> {
  const result: Record<string, PlayAnmerkungsZaehler> = {};

  for (const tel of telestrations) {
    if (tel.elements.length === 0) continue;
    const item = result[tel.playId] ?? { drawingFrames: 0, noteCount: 0 };
    item.drawingFrames += 1;
    result[tel.playId] = item;
  }

  for (const n of notizen) {
    const item = result[n.playId] ?? { drawingFrames: 0, noteCount: 0 };
    item.noteCount += 1;
    result[n.playId] = item;
  }

  return result;
}
