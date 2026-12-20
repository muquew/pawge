/**
 * Design sheet: renders a grid of real puppet frames (the same factories the pets ship with) for review and for
 * the design sheets in pets/<pet>/design/. Query: subject, cells (pose:expression:turn:t;...), size, cols, theme, dpr.
 * scripts/render-design-sheets.mjs drives it; window.__pawgeSheet resolves when the canvas is ready.
 */
import type { PuppetAdapter, PuppetFrameInput } from '@pawge/contracts';
import { BOOKMARK_CHARACTER, createBookmarkPuppet, whenBookmarkArtReady } from '@pawge/pet-bookmark';
import { CHAMELEON_CHARACTER, createChameleonPuppet } from '@pawge/pet-chameleon';
import { cellViewport } from './backends.js';

declare global {
  interface Window {
    __pawgeSheet?: Promise<{ readonly width: number; readonly height: number }>;
  }
}

interface Cell {
  readonly pose: string;
  readonly expression: string;
  readonly turn: number;
  readonly t: number;
  readonly label: string;
  readonly facing: 1 | -1;
  readonly palette: readonly [number, number, number] | null;
}

const SUBJECTS = {
  bookmark: { character: BOOKMARK_CHARACTER, create: () => createBookmarkPuppet() },
  chameleon: { character: CHAMELEON_CHARACTER, create: () => createChameleonPuppet('pixel') },
} as const;

const GAIT: Readonly<Record<string, number>> = { walk: 1.25, run: 2, climb: 1 };

function parseCells(spec: string): Cell[] {
  return spec
    .split(';')
    .filter(Boolean)
    .map((c) => {
      const [pose = 'idle', expression = 'neutral', turn = '0.6', t = '1', label, facing, pal] = c.split(':');
      const rgb = pal ? (pal.match(/[0-9a-f]{2}/gi) ?? []).map((h) => parseInt(h, 16)) : null;
      return {
        pose,
        expression,
        turn: Number(turn),
        t: Number(t),
        label: label ?? pose,
        facing: facing === '-1' ? -1 : 1,
        palette: rgb && rgb.length === 3 ? [rgb[0] ?? 0, rgb[1] ?? 0, rgb[2] ?? 0] : null,
      };
    });
}

function render(): { width: number; height: number } {
  const q = new URLSearchParams(location.search);
  const name = q.get('subject');
  const subject = name === 'chameleon' ? SUBJECTS.chameleon : SUBJECTS.bookmark;
  const cells = parseCells(q.get('cells') ?? 'idle:neutral:0.6:1');
  const size = Number(q.get('size') ?? 200);
  const cols = Number(q.get('cols') ?? Math.min(6, cells.length));
  const dpr = Number(q.get('dpr') ?? 2);
  const theme = (q.get('theme') ?? 'light') as 'light' | 'dark';
  const labels = q.get('labels') !== '0';
  // Cell aspect: `aspect` (width / height of the figure box); the chameleon is long, the bookmark tall
  const cw = Math.round(size * Number(q.get('aspect') ?? 1.35));
  const ch = Math.round(size * 1.5) + (labels ? 26 : 0);
  const rows = Math.ceil(cells.length / cols);
  const canvas = document.getElementById('sheet') as HTMLCanvasElement;
  canvas.width = cw * cols * dpr;
  canvas.height = ch * rows * dpr;
  canvas.style.width = `${String(cw * cols)}px`;
  canvas.style.height = `${String(ch * rows)}px`;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('no 2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = theme === 'dark' ? '#16161a' : q.get('bg') ?? '#ffffff';
  ctx.fillRect(0, 0, cw * cols, ch * rows);
  const scale = size / subject.character.heightPx;
  cells.forEach((c, i) => {
    const ox = (i % cols) * cw;
    const oy = Math.floor(i / cols) * ch;
    const gx = ox + cw / 2;
    const gy = oy + size * 1.28;
    // ground and contact shadow, as the render pipeline would draw them
    ctx.save();
    const sh = ctx.createRadialGradient(gx, gy, 0, gx, gy, size * 0.3);
    sh.addColorStop(0, theme === 'dark' ? 'rgba(0,0,0,0.5)' : 'rgba(40,30,20,0.16)');
    sh.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = sh;
    ctx.beginPath();
    ctx.ellipse(gx, gy, size * 0.3, size * 0.045, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    const vp = cellViewport(cw * cols, ch * rows, scale, dpr, theme);
    const puppet: PuppetAdapter = subject.create();
    puppet.mount(vp);
    const input = (time: number): PuppetFrameInput => ({
      x: gx,
      y: gy,
      vx: 0,
      vy: 0,
      facing: c.facing,
      pose: c.pose,
      gaitPhase: ((GAIT[c.pose] ?? 0) * time) % 1,
      expression: c.expression,
      gazeTarget: null,
      turnTarget: c.turn * c.facing,
      blinkMode: 'slow',
      chainMoodScale: { stiffness: 1, amplitude: 1 },
      squashStretch: { sx: 1, sy: 1, tiltRad: 0 },
      groundDistancePx: 0,
      paletteOverride: c.palette,
    });
    // settle on the idle pose first, then play the pose up to t
    for (let k = 0; k < 40; k++) puppet.step(1 / 60, { ...input(0), pose: 'idle' });
    const steps = Math.max(1, Math.round(c.t * 60));
    for (let k = 0; k < steps; k++) puppet.step(1 / 60, input(k / 60));
    puppet.render2D?.(ctx, vp);
    puppet.dispose();
    if (labels) {
      ctx.fillStyle = theme === 'dark' ? '#9a9aa2' : '#6b6b70';
      ctx.font = '13px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(c.label, gx, oy + ch - 10);
    }
  });
  return { width: canvas.width, height: canvas.height };
}

function start(): void {
  // the cut-out art decodes asynchronously: wait for it, or the first cells show the plain stand-in
  window.__pawgeSheet = whenBookmarkArtReady().then(render);
}

start();
