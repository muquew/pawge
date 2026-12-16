import { createRigPuppet } from '@pawge/kit-render-2d';
import { createVerletChain } from '@pawge/kit-motion';
import { frameInput, TEST_VIEWPORT } from '@pawge/testkit';
import { it } from 'vitest';
import { commands } from 'vitest/browser';
import { BOOKMARK_CHARACTER, buildBookmarkRigPack } from '../src/index.js';

const ONLY_TURNS = false;
const BIG = true;
const POSES = BIG ? ['x-curlSleep', 'sleep', 'x-standInCard', 'read'] : ONLY_TURNS ? [] : ((globalThis as unknown as { __P?: string }).__P ?? 'idle,x-curlSleep,x-standInCard,x-adjustClip,x-pageTurn,windup,stomp,press,pull,grab,toss,catch,read,wave,shrug,sleep').split(',');
const TURNS: Array<[string, number | undefined, 1 | -1]> = [['front', 0, 1], ['tq', undefined, 1], ['side', 1, 1], ['tqL', undefined, -1], ['frontL', 0, -1]];

it('preview', async () => {
  const pack = buildBookmarkRigPack(BOOKMARK_CHARACTER);
  const cw = ONLY_TURNS || BIG ? 240 : 150, ch = ONLY_TURNS || BIG ? 220 : 140;
  const rows: Array<[string, number, number]> = [];
  for (const p of POSES) for (const ph of [0.15, 0.5]) rows.push([p, 0, ph]);
  if (!BIG) for (const [, t, f] of TURNS) rows.push(['idle', t ?? NaN, 0.05 + f]);
  if (!BIG) for (const [, t, f] of TURNS) rows.push(['walk', t ?? NaN, 0.3 + f]);
  const cols = ONLY_TURNS ? 5 : 8;
  const canvas = document.createElement('canvas');
  canvas.width = cols * cw; canvas.height = Math.ceil(rows.length / cols) * ch;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#f7f8fb'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  rows.forEach(([pose, turn, ph], i) => {
    const p = createRigPuppet({ character: BOOKMARK_CHARACTER, pack, chainFactory: createVerletChain });
    const vp = { ...TEST_VIEWPORT, scale: ONLY_TURNS || BIG ? 2 : 1 };
    p.mount(vp);
    const x = (i % cols) * cw + cw / 2, y = Math.floor(i / cols) * ch + ch - 12;
    const facing = ph > 0.9 ? 1 : ph < -0.1 ? -1 : 1;
    const n = Math.round(60 * (1.5 + Math.abs(ph % 1) * 2));
    for (let f = 0; f < n; f++) p.step(1 / 60, frameInput(pose, { x, y, facing, ...(Number.isNaN(turn) ? {} : { turnTarget: turn }), vx: pose === 'walk' ? 40 * facing : 0 }));
    p.render2D(ctx, vp);
    ctx.fillStyle = '#333'; ctx.font = '10px sans-serif'; ctx.fillText(`${pose} ${turn} ${ph}`, (i % cols) * cw + 4, Math.floor(i / cols) * ch + 14);
    const b = p.getBounds();
    if (b) { ctx.strokeStyle = 'rgba(255,0,0,.4)'; ctx.lineWidth = 1; ctx.strokeRect(b.x, b.y, b.width, b.height); }
    p.dispose();
  });
  await commands.writeFile('./.preview-sheet.b64', canvas.toDataURL('image/png').split(',')[1] ?? '');
});
