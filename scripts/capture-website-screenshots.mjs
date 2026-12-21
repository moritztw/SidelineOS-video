#!/usr/bin/env node
/**
 * Erzeugt produktionsreife Website-Screenshots (1440x900, 2x HiDPI -> Lanczos-Downscale, WebP Q84)
 * gegen die lokale Plugin-Vorschau auf Port 3000 im SidelineOS-Theme "Ashe Warm Paper (Hell)" (ashe-warm).
 *
 * Aufruf:
 *   node scripts/capture-website-screenshots.mjs [--slug=videoanalyse] [--url=http://127.0.0.1:3000] [--with-png]
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

const args = Object.fromEntries(
  process.argv.slice(2).map((arg) => {
    const [k, v] = arg.replace(/^--/, '').split('=');
    return [k, v ?? 'true'];
  })
);

const SLUG = args.slug || process.env.SLUG || 'videoanalyse';
const BASE_URL = args.url || process.env.PREVIEW_URL || 'http://127.0.0.1:3000';
const WITH_PNG = args['with-png'] === 'true';
const OUT_DIR = path.resolve(import.meta.dirname, '..', 'screenshots-website');

// Offizielle Design-Tokens aus SidelineOS-theme-catalog/themes/ashe-warm.json
const ASHE_WARM_CSS = `
  :root,
  [data-theme="light"],
  [data-theme="dark"] {
    --sl-color-scheme: light !important;
    --sl-bg-canvas: #FAF7F2 !important;
    --sl-bg-topbar: #F3EDE4 !important;
    --sl-bg-surface: #FFFFFF !important;
    --sl-bg-elevated: #EFE8DC !important;
    --sl-bg-hover: #F5EFE6 !important;
    --sl-bg-active: #EAE1D3 !important;
    --sl-bg-overlay: #FFFDF9 !important;
    --sl-border: #E2D9CB !important;
    --sl-border-strong: #C5B9A5 !important;
    --sl-text-heading: #24201C !important;
    --sl-text-primary: #332E29 !important;
    --sl-text-muted: #595046 !important;
    --sl-text-subtle: #62584E !important;
    --sl-accent: #B45309 !important;
    --sl-accent-hover: #92400E !important;
    --sl-accent-contrast: #FFFFFF !important;
    --sl-accent-soft: #B453091F !important;
    --sl-ring-focus: #B45309 !important;
    --sl-danger: #DC2626 !important;
    --sl-danger-text: #B91C1C !important;
    --sl-success: #16A34A !important;
    --sl-success-text: #15803D !important;
    --sl-warning: #D97706 !important;
    --sl-warning-text: #92400E !important;
    --sl-info: #2563EB !important;
    --sl-info-text: #1D4ED8 !important;
    --font-display: "Fraunces", Georgia, ui-serif, serif !important;
    --font-sans: "DM Sans", ui-sans-serif, system-ui, sans-serif !important;
    --font-mono: "IBM Plex Mono", ui-monospace, SFMono-Regular, monospace !important;
    color-scheme: light !important;
  }

  html, body, [data-theme] {
    background-color: #FAF7F2 !important;
    background-image: radial-gradient(rgba(140, 123, 101, 0.13) 1px, transparent 1px) !important;
    background-size: 28px 28px !important;
    font-family: "DM Sans", ui-sans-serif, system-ui, sans-serif !important;
    color: #332E29 !important;
    letter-spacing: 0.005em !important;
  }

  h1, h2, h3, h4, .font-display {
    font-family: "Fraunces", Georgia, ui-serif, serif !important;
    letter-spacing: -0.02em !important;
  }

  /* Scrollbars sauber ausblenden */
  * {
    scrollbar-width: none !important;
  }
  *::-webkit-scrollbar {
    display: none !important;
  }

  /* Platzhalter im Suchfeld vollständig lesbar halten */
  input[placeholder*="Titel, Gegner"] {
    min-width: 300px !important;
  }
`;

/**
 * Erzeugt eine realistische 16:9-Sideline-Pressbox-Kameraperspektive eines American-Football-Spiels
 * (Trips Right Offense in Weiß/Gold vs. Cover 3 Defense in Navy) als Data-URL für den Videoplayer.
 */
function erzeugeSpielfeldDataUrlImBrowser() {
  const c = document.createElement('canvas');
  c.width = 1600;
  c.height = 900;
  const ctx = c.getContext('2d');

  // Stadion-Oberrand / Tribüne & Flutlicht-Atmosphäre
  const bgGrad = ctx.createLinearGradient(0, 0, 0, 165);
  bgGrad.addColorStop(0, '#1B222C');
  bgGrad.addColorStop(0.65, '#2A3340');
  bgGrad.addColorStop(1, '#3D4854');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, 1600, 165);

  // Subtile Flutlicht-Lichter & Stadionbande
  ctx.fillStyle = 'rgba(255, 248, 232, 0.08)';
  for (let x = 140; x < 1600; x += 340) {
    ctx.beginPath();
    ctx.arc(x, 34, 65, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = '#1E2530';
  ctx.fillRect(0, 128, 1600, 37);
  ctx.fillStyle = 'rgba(226, 217, 203, 0.25)';
  ctx.fillRect(0, 128, 1600, 2);

  // Naturrasen-Mähstreifen
  const fieldTop = 165;
  const fieldBottom = 900;
  const yardStripes = 12;
  const stripeW = 1600 / yardStripes;
  for (let i = 0; i < yardStripes; i++) {
    const grad = ctx.createLinearGradient(0, fieldTop, 0, fieldBottom);
    if (i % 2 === 0) {
      grad.addColorStop(0, '#2B5B34');
      grad.addColorStop(0.5, '#326C3C');
      grad.addColorStop(1, '#26542E');
    } else {
      grad.addColorStop(0, '#25522E');
      grad.addColorStop(0.5, '#2B6135');
      grad.addColorStop(1, '#204A27');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(i * stripeW, fieldTop, stripeW + 1, fieldBottom - fieldTop);
  }

  // Feine Rasentextur
  ctx.fillStyle = 'rgba(255, 255, 255, 0.02)';
  for (let y = fieldTop; y < fieldBottom; y += 6) {
    ctx.fillRect(0, y, 1600, 1);
  }

  // Obere & untere Sideline
  ctx.fillStyle = 'rgba(255, 255, 255, 0.88)';
  ctx.fillRect(0, fieldTop, 1600, 6);
  ctx.fillRect(0, 842, 1600, 6);

  // Teamzone unten
  ctx.fillStyle = '#1D3724';
  ctx.fillRect(0, 848, 1600, 52);

  // Perspektivische Yard-Linien
  const vanishX = 800;
  const drawYardLine = (topX, width = 3, alpha = 0.72) => {
    const bottomX = vanishX + (topX - vanishX) * 1.18;
    ctx.strokeStyle = `rgba(255, 255, 255, ${alpha})`;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(topX, fieldTop);
    ctx.lineTo(bottomX, 844);
    ctx.stroke();
  };

  const majorXs = [130, 398, 666, 934, 1202, 1470];
  const labels = ['20', '30', '40', '50', '40', '30'];
  for (let i = 0; i < majorXs.length; i++) {
    const x = majorXs[i];
    drawYardLine(x, i === 3 ? 4 : 3, i === 3 ? 0.88 : 0.72);
    if (i < majorXs.length - 1) {
      drawYardLine((x + majorXs[i + 1]) / 2, 2, 0.45);
    }
  }

  // Hashmarks
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.56)';
  ctx.lineWidth = 2;
  for (let x = 90; x < 1540; x += 26.8) {
    const topShift = vanishX + (x - vanishX) * 1.045;
    ctx.beginPath();
    ctx.moveTo(topShift, 368);
    ctx.lineTo(topShift, 382);
    ctx.stroke();

    const botShift = vanishX + (x - vanishX) * 1.115;
    ctx.beginPath();
    ctx.moveTo(botShift, 608);
    ctx.lineTo(botShift, 624);
    ctx.stroke();
  }

  // Yard-Zahlen
  ctx.fillStyle = 'rgba(255, 255, 255, 0.74)';
  ctx.font = '700 44px "DM Sans", sans-serif';
  ctx.textAlign = 'center';
  for (let i = 0; i < majorXs.length; i++) {
    const topX = majorXs[i];
    const bxTop = vanishX + (topX - vanishX) * 1.03;
    const bxBot = vanishX + (topX - vanishX) * 1.14;
    ctx.fillText(labels[i], bxTop, 252);
    ctx.fillText(labels[i], bxBot, 778);
  }

  // Line of Scrimmage (Blau) & First-Down-Linie (Amber)
  const losTop = 588;
  const losBot = vanishX + (losTop - vanishX) * 1.18;
  ctx.strokeStyle = 'rgba(59, 130, 246, 0.48)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(losTop, fieldTop);
  ctx.lineTo(losBot, 844);
  ctx.stroke();

  const fdTop = 776;
  const fdBot = vanishX + (fdTop - vanishX) * 1.18;
  ctx.strokeStyle = 'rgba(245, 158, 11, 0.56)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(fdTop, fieldTop);
  ctx.lineTo(fdBot, 844);
  ctx.stroke();

  // Spieler-Silhouetten (Pressbox-Sicht)
  const drawPlayer = (x, y, jersey, helmet, num, facingRight = true) => {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.36)';
    ctx.beginPath();
    ctx.ellipse(x + 4, y + 12, 16, 7.5, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = jersey;
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.58)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.ellipse(x, y, 12, 16, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = helmet;
    ctx.beginPath();
    ctx.arc(x + (facingRight ? 5 : -5), y, 7.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = jersey === '#F8FAFC' ? '#1E293B' : '#FFFFFF';
    ctx.font = '700 9.5px "IBM Plex Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(num, x - (facingRight ? 2 : -2), y + 3.5);
  };

  // Offense (Weiß/Gold — Trips Right)
  const offense = [
    [540, 442, '72'], [546, 472, '64'], [550, 502, '55'], [548, 532, '68'], [544, 562, '77'],
    [445, 504, '12'],
    [442, 466, '24'],
    [540, 275, '11'],
    [556, 618, '88'],
    [544, 682, '81'],
    [562, 756, '84'],
  ];
  for (const [x, y, n] of offense) drawPlayer(x, y, '#F8FAFC', '#D97706', n, true);

  // Defense (Navy/Silber — Cover 3 Sky)
  const defense = [
    [612, 438, '91'], [608, 488, '97'], [610, 538, '94'], [616, 588, '99'],
    [705, 462, '54'], [712, 540, '58'],
    [728, 646, '21'],
    [742, 272, '23'],
    [752, 750, '29'],
    [892, 588, '32'],
    [1025, 420, '20'],
  ];
  for (const [x, y, n] of defense) drawPlayer(x, y, '#1E3A5F', '#CBD5E1', n, false);

  // Kamera-Vignette
  const vig = ctx.createRadialGradient(800, 450, 340, 800, 450, 980);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(0,0,0,0.34)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, 1600, 900);

  // Dezenter Sideline-Cam-Stempel oben rechts
  ctx.fillStyle = 'rgba(11, 14, 17, 0.68)';
  ctx.beginPath();
  ctx.roundRect(1322, 22, 252, 34, 6);
  ctx.fill();
  ctx.fillStyle = '#F8FAFC';
  ctx.font = '600 13px "IBM Plex Mono", monospace';
  ctx.textAlign = 'left';
  ctx.fillText('CAM 1 · SIDELINE · 25fps', 1340, 44);

  return c.toDataURL('image/jpeg', 0.92);
}

async function seedDemoDaten(page) {
  return page.evaluate(async () => {
    const warte = (ms) => new Promise((r) => setTimeout(r, ms));

    // Echte apiFetch-Instanz des laufenden Preview-Harnesses aus dem React-Baum holen (ohne Produktionscode zu ändern)
    const rootEl = document.querySelector('.sideline-video-root') || document.querySelector('main');
    const fiberKey = rootEl ? Object.keys(rootEl).find((k) => k.startsWith('__reactFiber$')) : null;
    let fiber = fiberKey ? rootEl[fiberKey] : null;
    let apiFetchFn = null;
    while (fiber) {
      const props = fiber.memoizedProps;
      if (props && typeof props.apiFetch === 'function') {
        apiFetchFn = props.apiFetch;
        break;
      }
      if (props && props.ctx && typeof props.ctx.apiFetch === 'function') {
        apiFetchFn = props.ctx.apiFetch;
        break;
      }
      fiber = fiber.return;
    }
    if (!apiFetchFn) {
      throw new Error('apiFetch konnte im laufenden Preview-Harness nicht gefunden werden.');
    }

    const api = async (path, method = 'GET', body) => {
      const res = await apiFetchFn(path, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
      });
      return res.json();
    };

    const reelsKonfig = [
      {
        title: 'Spieltag 4 · Heimspiel vs. Schwäbisch Hall',
        category: 'GAME',
        eventDate: '2026-06-14',
        season: '2026',
        visibility: 'ALL_MEMBERS',
        shareScope: 'SPACE_MEMBERS',
        storageNodeId: 'pool-hot-nvme',
        angles: ['SIDELINE', 'ENDZONE', 'TIGHT'],
        plays: [
          {
            play_number: 1,
            breakdown: {
              odk: 'O',
              play_number: 1,
              down: '3',
              distance: 7,
              yard_line: -38,
              off_form: 'Trips Right',
              off_strg: 'R',
              backfield: 'Gun Split',
              motion: 'Short',
              off_pers: '11',
              off_play: 'Four Verts',
              rpo: 'Nein',
              play_dir: 'R',
              result: 'COMPLETE',
              gn_ls: 18,
              def_front: '4-2-5',
              def_str: 'R',
              def_pers: 'Nickel',
              stunt: 'TEX',
              blitz: 'Keine',
              eff: '+',
            },
            sources: {
              SIDELINE: { file: 'gfl_w04_p01_sideline.mp4', start_ms: 0, end_ms: 9400 },
              ENDZONE: { file: 'gfl_w04_p01_endzone.mp4', start_ms: 0, end_ms: 9400 },
              TIGHT: { file: 'gfl_w04_p01_tight.mp4', start_ms: 0, end_ms: 9400 },
            },
          },
          {
            play_number: 2,
            breakdown: {
              odk: 'O',
              play_number: 2,
              down: '1',
              distance: 10,
              yard_line: 44,
              off_form: 'Doubles',
              off_strg: 'L',
              backfield: 'Pistol',
              off_pers: '11',
              off_play: 'Inside Zone',
              rpo: 'Ja',
              play_dir: 'L',
              result: 'COMPLETE',
              gn_ls: 8,
              def_front: '4-3 Over',
              def_str: 'L',
              def_pers: 'Base',
              eff: '+',
            },
            sources: {
              SIDELINE: { file: 'gfl_w04_p02_sideline.mp4', start_ms: 0, end_ms: 7800 },
              ENDZONE: { file: 'gfl_w04_p02_endzone.mp4', start_ms: 0, end_ms: 7800 },
            },
          },
          {
            play_number: 3,
            breakdown: {
              odk: 'O',
              play_number: 3,
              down: '2',
              distance: 2,
              yard_line: 36,
              off_form: 'Trey',
              off_strg: 'R',
              backfield: 'Offset Right',
              motion: 'Jet',
              off_pers: '12',
              off_play: 'Outside Zone',
              rpo: 'Nein',
              play_dir: 'R',
              result: 'COMPLETE',
              gn_ls: 11,
              def_front: '4-3 Under',
              def_str: 'R',
              def_pers: 'Base',
              eff: '+',
            },
            sources: {
              SIDELINE: { file: 'gfl_w04_p03_sideline.mp4', start_ms: 0, end_ms: 8200 },
              ENDZONE: { file: 'gfl_w04_p03_endzone.mp4', start_ms: 0, end_ms: 8200 },
            },
          },
          {
            play_number: 4,
            breakdown: {
              odk: 'O',
              play_number: 4,
              down: '1',
              distance: 10,
              yard_line: 25,
              off_form: 'Bunch Right',
              off_strg: 'R',
              backfield: 'Gun Split',
              off_pers: '11',
              off_play: 'Flood',
              rpo: 'Nein',
              play_dir: 'R',
              result: 'INCOMPLETE',
              gn_ls: 0,
              def_front: '4-2-5',
              def_str: 'R',
              def_pers: 'Nickel',
              blitz: 'Sam Edge',
              eff: '-',
            },
            sources: {
              SIDELINE: { file: 'gfl_w04_p04_sideline.mp4', start_ms: 0, end_ms: 6900 },
              ENDZONE: { file: 'gfl_w04_p04_endzone.mp4', start_ms: 0, end_ms: 6900 },
            },
          },
          {
            play_number: 5,
            breakdown: {
              odk: 'O',
              play_number: 5,
              down: '2',
              distance: 10,
              yard_line: 25,
              off_form: 'Empty',
              off_strg: 'L',
              backfield: 'Empty',
              off_pers: '10',
              off_play: 'Mesh',
              rpo: 'Nein',
              play_dir: 'Middle',
              result: 'COMPLETE',
              gn_ls: 14,
              def_front: 'Nickel',
              def_str: 'L',
              def_pers: 'Dime',
              eff: '+',
            },
            sources: {
              SIDELINE: { file: 'gfl_w04_p05_sideline.mp4', start_ms: 0, end_ms: 8600 },
              ENDZONE: { file: 'gfl_w04_p05_endzone.mp4', start_ms: 0, end_ms: 8600 },
            },
          },
          {
            play_number: 6,
            breakdown: {
              odk: 'O',
              play_number: 6,
              down: '1',
              distance: 10,
              yard_line: 11,
              off_form: 'I-Pro',
              off_strg: 'R',
              backfield: 'Dot',
              off_pers: '21',
              off_play: 'Power',
              rpo: 'Nein',
              play_dir: 'R',
              result: 'TD',
              gn_ls: 11,
              def_front: 'Bear',
              def_str: 'R',
              def_pers: 'Goal Line',
              eff: '+',
            },
            sources: {
              SIDELINE: { file: 'gfl_w04_p06_sideline.mp4', start_ms: 0, end_ms: 10200 },
              ENDZONE: { file: 'gfl_w04_p06_endzone.mp4', start_ms: 0, end_ms: 10200 },
            },
          },
        ],
      },
      {
        title: 'Scouting · Frankfurt Offense (Woche 5)',
        category: 'SCOUTING',
        eventDate: '2026-06-18',
        season: '2026',
        visibility: 'STAFF_ONLY',
        shareScope: 'PRIVATE_ADMIN',
        storageNodeId: 'pool-hot-nvme',
        angles: ['SIDELINE', 'ENDZONE'],
        plays: Array.from({ length: 18 }, (_, i) => ({
          play_number: i + 1,
          breakdown: { odk: 'D', down: String((i % 3) + 1), distance: 10, off_form: 'Trips Left', off_play: 'Stick' },
          sources: { SIDELINE: { file: `scout_p${i + 1}.mp4`, start_ms: 0, end_ms: 8000 } },
        })),
      },
      {
        title: 'Training · Redzone & 2-Minute Drill',
        category: 'PRACTICE',
        eventDate: '2026-06-17',
        season: '2026',
        visibility: 'ALL_MEMBERS',
        shareScope: 'SELECTED_TAGS',
        allowedTags: ['Offense', 'Quarterbacks'],
        storageNodeId: 'pool-hot-nvme',
        angles: ['SIDELINE', 'ENDZONE'],
        plays: Array.from({ length: 24 }, (_, i) => ({
          play_number: i + 1,
          breakdown: { odk: 'O', down: '1', distance: 10, off_form: 'Bunch Right', off_play: 'Fade Out' },
          sources: { SIDELINE: { file: `prac_p${i + 1}.mp4`, start_ms: 0, end_ms: 7500 } },
        })),
      },
      {
        title: 'Spieltag 3 · Auswärts @ Stuttgart',
        category: 'GAME',
        eventDate: '2026-06-07',
        season: '2026',
        visibility: 'ALL_MEMBERS',
        shareScope: 'SPACE_MEMBERS',
        storageNodeId: 'pool-hot-nvme',
        angles: ['SIDELINE', 'ENDZONE'],
        plays: Array.from({ length: 58 }, (_, i) => ({
          play_number: i + 1,
          breakdown: { odk: 'O', down: String((i % 4) + 1), distance: 8, off_form: 'Doubles', off_play: 'Counter' },
          sources: { SIDELINE: { file: `w03_p${i + 1}.mp4`, start_ms: 0, end_ms: 8000 } },
        })),
      },
      {
        title: 'Self-Scout · 3rd & Long Passkonzepte',
        category: 'SELF_SCOUT',
        eventDate: '2026-06-11',
        season: '2026',
        visibility: 'STAFF_ONLY',
        shareScope: 'PRIVATE_ADMIN',
        storageNodeId: 'pool-archive-s3',
        angles: ['SIDELINE', 'TIGHT'],
        plays: Array.from({ length: 31 }, (_, i) => ({
          play_number: i + 1,
          breakdown: { odk: 'O', down: '3', distance: 9, off_form: 'Trips Right', off_play: 'Four Verts' },
          sources: { SIDELINE: { file: `ss_p${i + 1}.mp4`, start_ms: 0, end_ms: 8500 } },
        })),
      },
      {
        title: 'Testspiel · Heimspiel vs. Allgäu Comets',
        category: 'GAME',
        eventDate: '2026-05-24',
        season: '2026',
        visibility: 'ALL_MEMBERS',
        shareScope: 'SPACE_MEMBERS',
        storageNodeId: 'pool-archive-s3',
        angles: ['SIDELINE', 'ENDZONE'],
        plays: Array.from({ length: 46 }, (_, i) => ({
          play_number: i + 1,
          breakdown: { odk: 'O', down: '1', distance: 10, off_form: 'Ace', off_play: 'Outside Zone' },
          sources: { SIDELINE: { file: `pre_p${i + 1}.mp4`, start_ms: 0, end_ms: 8000 } },
        })),
      },
    ];

    // Umgekehrte Reihenfolge mit kurzer Pause, damit Date.now()-IDs eindeutig bleiben
    let hauptReelId = null;
    for (const cfg of [...reelsKonfig].reverse()) {
      const created = await api('/reels', 'POST', cfg);
      if (cfg.title.includes('Spieltag 4')) {
        hauptReelId = created.reelId;
      }
      await warte(20);
    }

    // Detail laden um die echte Play-ID #1 zu bekommen
    const detail = await api(`/reels/${encodeURIComponent(hauptReelId)}`);
    const play1 = detail.plays[0];

    // Realistische Telestration für Play #1 (Frame 0, ausgerichtet auf Trips Right vs. Cover 3)
    await api(`/plays/${encodeURIComponent(play1.id)}/telestrations`, 'PUT', {
      reelId: hauptReelId,
      angleCode: 'SIDELINE',
      frameIndex: 0,
      elements: [
        // Slot-WR #81 Seam-Route (Gold / Amber)
        {
          id: 'tel-seam-arrow',
          type: 'arrow',
          start: { x: 0.345, y: 0.755 },
          end: { x: 0.56, y: 0.57 },
          color: '#F59E0B',
          strokeWidth: 0.0052,
          visibility: 'ALL_MEMBERS',
          authorUuid: 'user-coach-1',
          authorName: 'Coach Müller',
        },
        // Outside-WR #84 Go-Route (Sky Blue)
        {
          id: 'tel-go-arrow',
          type: 'arrow',
          start: { x: 0.356, y: 0.84 },
          end: { x: 0.65, y: 0.81 },
          color: '#38BDF8',
          strokeWidth: 0.0044,
          visibility: 'ALL_MEMBERS',
          authorUuid: 'user-coach-1',
          authorName: 'Coach Müller',
        },
        // Strong Safety (#32) Zone-Markierung (Rot)
        {
          id: 'tel-safety-zone',
          type: 'circle',
          center: { x: 0.558, y: 0.652 },
          radiusX: 0.044,
          radiusY: 0.068,
          color: '#EF4444',
          strokeWidth: 0.0044,
          visibility: 'ALL_MEMBERS',
          authorUuid: 'user-coach-1',
          authorName: 'Coach Müller',
        },
        // TE-Release / Seam-Split (Emerald)
        {
          id: 'tel-te-arrow',
          type: 'arrow',
          start: { x: 0.352, y: 0.686 },
          end: { x: 0.495, y: 0.46 },
          color: '#22C55E',
          strokeWidth: 0.0042,
          visibility: 'ALL_MEMBERS',
          authorUuid: 'user-coach-1',
          authorName: 'Coach Müller',
        },
      ],
    });

    // Coach-Notiz zu Frame 0 (oben links über dem Spielfeld sichtbar)
    await api(`/plays/${encodeURIComponent(play1.id)}/notes`, 'POST', {
      reelId: hauptReelId,
      angleCode: 'SIDELINE',
      frameIndex: 0,
      text: 'Strong Safety (#32) rotiert früh auf Trips Right — Seam-Fenster für Slot-WR (#81) gegen Cover 3 sofort offen. QB-Blick hält den Nickel-LB kurz auf der Flat.',
      status: 'PUBLISHED',
      cornerPosition: 'top-left',
      visibility: 'ALL_MEMBERS',
      color: '#B45309',
    });

    // Hybrid-Shares & Public-Share-Link für Freigabe-Dialog (Screenshot 3)
    await api(`/reels/${encodeURIComponent(hauptReelId)}/shares`, 'POST', {
      targetScope: 'space:space-u19',
      targetLabel: 'U19 Juniors (Ausbildungs-Referenz)',
      permissions: ['video:view', 'video:annotate_private'],
      expiresAt: '2026-07-15T23:59:59.000Z',
    });
    await warte(20);
    await api(`/reels/${encodeURIComponent(hauptReelId)}/shares`, 'POST', {
      targetScope: 'space-role:space-seniors:STAFF',
      targetLabel: 'Trainerstab Offense & Defense',
      permissions: ['video:view', 'video:annotate_private', 'video:annotate_shared', 'video:manage'],
    });
    await warte(20);
    await api(`/reels/${encodeURIComponent(hauptReelId)}/share-links`, 'POST', {
      label: 'Scouting-Austausch GFL-Süd',
      expiresInDays: 7,
      includeMetadata: true,
      allowedFields: ['odk', 'down', 'distance', 'yard_line', 'off_form', 'off_play', 'result', 'gn_ls'],
    });

    return { hauptReelId };
  });
}

async function wendeAsheWarmUndEndnutzerChromeAn(page) {
  // Google Fonts (Fraunces, DM Sans, IBM Plex Mono) für originalgetreues Ashe Warm Paper Theme
  await page.addStyleTag({
    url: 'https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=Fraunces:opsz,wght@9..144,600;9..144,700&family=IBM+Plex+Mono:wght@400;500;600&display=swap',
  });
  await page.addStyleTag({ content: ASHE_WARM_CSS });

  await page.evaluate(() => {
    // 1. Light-Theme sicher aktivieren
    const themeRoot = document.querySelector('[data-theme]');
    if (themeRoot) themeRoot.setAttribute('data-theme', 'light');

    // 2. Entwickler-Harness-Steuerung im Header durch ruhige Endnutzer-Kontextanzeige ersetzen
    const header = document.querySelector('header');
    if (header) {
      const inner = header.firstElementChild;
      if (inner && inner.children.length >= 2) {
        const left = inner.children[0];
        // children[0] = "SidelineOS", children[1] = "/", children[2] = "Videoanalyse (v3.0.0 · SDK v3.0)"
        if (left.children[2]) {
          left.children[2].textContent = 'Videoanalyse';
        }

        const right = inner.children[1];
        right.innerHTML = `
          <div style="display:flex;align-items:center;gap:12px;font-size:12px;color:#595046;">
            <span style="display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border-radius:8px;background:#FFFFFF;border:1px solid #E2D9CB;color:#24201C;font-weight:600;">
              <span style="width:8px;height:8px;border-radius:999px;background:#B45309;display:inline-block;"></span>
              Seniors (Herren)
            </span>
            <span style="display:inline-flex;align-items:center;gap:7px;font-weight:500;color:#332E29;">
              <span style="width:26px;height:26px;border-radius:999px;background:#EFE8DC;border:1px solid #C5B9A5;display:inline-flex;align-items:center;justify-content:center;font-size:11px;font-weight:700;color:#24201C;">CM</span>
              Coach Müller
            </span>
          </div>
        `;
      }
    }

    // 3. Reine Preview-Sandbox-Sektionen ("Entity-Embeds", "Einstellungen") aus der Sidebar ausblenden
    const aside = document.querySelector('aside');
    if (aside) {
      const sections = Array.from(aside.children);
      for (const sec of sections) {
        const label = sec.querySelector('div')?.textContent?.trim();
        if (label === 'Entity-Embeds' || label === 'Einstellungen') {
          sec.style.display = 'none';
        }
      }
    }
  });

  await page.evaluate(() => document.fonts.ready);
}

async function injiziereSpielfeldInFilmRoomPlayer(page) {
  const dataUrl = await page.evaluate(erzeugeSpielfeldDataUrlImBrowser);
  await page.evaluate(async (imgUrl) => {
    const playerContainer = document.querySelector('.aspect-video');
    if (!playerContainer) return;
    const firstChild = playerContainer.firstElementChild;
    if (firstChild && firstChild.tagName !== 'VIDEO' && firstChild.tagName !== 'IMG') {
      const img = document.createElement('img');
      img.src = imgUrl;
      img.alt = 'Sideline-Spielaufnahme';
      img.style.cssText = 'width:100%;height:100%;object-fit:cover;display:block;';
      firstChild.replaceWith(img);
      await img.decode().catch(() => undefined);
    }
  }, dataUrl);
}

async function speichereSkaliert(page, tmpDir, basisName) {
  const rawPng = path.join(tmpDir, `${basisName}-2x.png`);
  const outWebp = path.join(OUT_DIR, `${basisName}.webp`);
  const outPng = path.join(OUT_DIR, `${basisName}.png`);

  await page.screenshot({ path: rawPng, type: 'png', fullPage: false });

  // Sauber von 2880x1800 auf exakt 1440x900 mit Lanczos-Filter herunterskalieren
  execFileSync('convert', [
    rawPng,
    '-filter',
    'Lanczos',
    '-resize',
    '1440x900!',
    '-strip',
    '-quality',
    '84',
    '-define',
    'webp:method=6',
    outWebp,
  ]);

  if (WITH_PNG) {
    execFileSync('convert', [rawPng, '-filter', 'Lanczos', '-resize', '1440x900!', '-strip', outPng]);
  }

  const stat = await fs.stat(outWebp);
  const dims = execFileSync('identify', ['-format', '%wx%h', outWebp], { encoding: 'utf8' }).trim();
  return { file: outWebp, dims, bytes: stat.size };
}

async function ermittleChromiumExecutable() {
  try {
    const standardPfad = chromium.executablePath();
    await fs.access(standardPfad);
    return standardPfad;
  } catch {
    // Fallback-Suchpfade für Container mit schreibgeschütztem /ms-playwright
  }
  const kandidaten = [
    '/tmp/pw-browsers/chromium_headless_shell-1260/chrome-headless-shell-linux64/chrome-headless-shell',
    '/tmp/pw-browsers/chromium-1260/chrome-linux64/chrome',
    '/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell',
  ];
  for (const pfad of kandidaten) {
    try {
      await fs.access(pfad);
      return pfad;
    } catch {
      // Nächsten Kandidaten testen
    }
  }
  return undefined;
}

async function main() {
  await fs.mkdir(OUT_DIR, { recursive: true });
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'sl-video-shots-'));
  const executablePath = await ermittleChromiumExecutable();

  const browser = await chromium.launch({
    headless: true,
    ...(executablePath ? { executablePath } : {}),
  });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 2,
    locale: 'de-DE',
  });
  const page = await context.newPage();

  try {
    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await page.waitForSelector('aside', { timeout: 15000 });

    // Beispieldaten über die echte Preview-API einspeisen
    await seedDemoDaten(page);

    // Theme + Endnutzer-Chrome anwenden
    await wendeAsheWarmUndEndnutzerChromeAn(page);

    // Bibliothek neu laden lassen (Space-Wechsel oder Klick auf "Alle Videos" + Reload-Trigger)
    // Da die PreviewApp beim Mount lädt, triggern wir einen sauberen Neuaufbau über den Saison-Filter oder View-Wechsel
    await page.getByRole('button', { name: 'Cutups & Playlists' }).click();
    await page.waitForTimeout(150);
    await page.getByRole('button', { name: 'Alle Videos' }).click();
    // Saison-Wechsel erzwingt ladeBasisDaten(scope, saison) -> lädt die frisch geseeedeten Reels
    const saisonSelect = page.locator('select').first();
    await saisonSelect.selectOption('ALL');
    await page.waitForSelector('text=Heimspiel vs. Schwäbisch Hall', { timeout: 10000 });
    await saisonSelect.selectOption('2026');
    await page.waitForTimeout(350);

    // --- Screenshot 2: Videobibliothek (Saison-Mediathek) ---
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(200);
    const shot2 = await speichereSkaliert(page, tmpDir, `${SLUG}-2`);

    // --- Screenshot 1 (Hauptansicht): Film Room mit Spielfeld, Telestration, Coach-Notiz & Breakdown ---
    const filmRoomBtn = page.getByRole('button', { name: 'Film Room öffnen' }).first();
    await filmRoomBtn.click();
    await page.waitForSelector('.aspect-video', { timeout: 10000 });
    await page.waitForTimeout(450);

    // Realistisches Sideline-Spielfeld in den Videoplayer einblenden (unterhalb der echten Telestration & Notiz)
    await injiziereSpielfeldInFilmRoomPlayer(page);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(350);
    const shot1 = await speichereSkaliert(page, tmpDir, SLUG);

    // --- Screenshot 3: Freigabe- & Export-Dialog auf Reel 1 ---
    await page.getByRole('button', { name: 'Alle Videos' }).click();
    await page.waitForSelector('text=Heimspiel vs. Schwäbisch Hall', { timeout: 10000 });
    await page.waitForTimeout(250);
    await page.getByRole('button', { name: 'Freigeben' }).first().click();
    await page.waitForSelector('text=Video- & Notiz-Freigaben', { timeout: 8000 });
    const dateInput = page.locator('[role="dialog"] input[type="date"]').first();
    if (await dateInput.isVisible().catch(() => false)) {
      await dateInput.fill('2026-07-31');
    }
    // Fokus-Markierung im Datumsfeld entfernen und Modal sauber ohne halb angeschnittenen unteren Abschnitt rahmen
    await page.evaluate(() => {
      if (document.activeElement && typeof document.activeElement.blur === 'function') {
        document.activeElement.blur();
      }
      const dialog = document.querySelector('[role="dialog"]');
      const dialogInner = dialog?.firstElementChild;
      if (dialogInner) {
        dialogInner.scrollTop = 0;
        // Metadaten- & Public-Link-Abschnitte unterhalb der Hybrid-Grants-Karte ausblenden, damit das Modal sauber ohne Anschnitt abschließt
        const metaCheckbox = dialogInner.querySelector('input[type="checkbox"]');
        const metaBlock = metaCheckbox?.closest('.space-y-3');
        let cur = metaBlock;
        while (cur) {
          cur.style.display = 'none';
          cur = cur.nextElementSibling;
        }
        dialogInner.style.maxHeight = '840px';
      }
    });
    await page.waitForTimeout(300);
    const shot3 = await speichereSkaliert(page, tmpDir, `${SLUG}-3`);

    const ergebnisse = [shot1, shot2, shot3];
    for (const r of ergebnisse) {
      console.log(
        `OK ${path.relative(process.cwd(), r.file)} | ${r.dims} | ${(r.bytes / 1024).toFixed(1)} KB`
      );
    }
  } finally {
    await browser.close();
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('Screenshot-Aufnahme fehlgeschlagen:', err);
  process.exit(1);
});
