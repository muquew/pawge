/**
 * 立绘渲染页（门面与官网素材用，蓝图 BRAND 第 6 条“宠物立绘取自宠物的真实渲染”）：
 * 用真实躯体后端按查询参数摆好姿态，确定性地推进到指定时刻，画在透明画布上，裁到绘制包围盒。
 * 参数：subject（bookmark / chameleon / dummy-box）、backend、pose、expression、size（站立高度 px）、
 * t（秒）、turn（-1..1，0 正面、0.5 侧前、1 侧面）、facing（1 / -1）、pad（留白 px）、dpr（倍率）；
 * 变色龙另有 tongue（舌头水平伸出 px）、rise（每 px 上抬多少）与 bend（舌头弧度倍数），并回传嘴的位置（裁剪后的像素坐标）；
 * camo（如 ffe14a）让它拟态成这个颜色，和伪装技能走同一条调色通道。
 * scripts/render-portraits.mjs 读取 window.__pawgePortrait 拿到 PNG。
 */
import type { PuppetFrameInput } from '@pawge/contracts';
import { mouthAt as chameleonMouthAt, TongueProp } from '@pawge/pet-chameleon';
import { artSubjects, cellViewport, createPuppetFor, type BackendId } from './backends.js';

declare global {
  interface Window {
    __pawgePortrait?: Promise<{ readonly png: string; readonly width: number; readonly height: number; readonly groundY: number; readonly mouth?: { x: number; y: number } }>;
  }
}

async function render(): Promise<{ png: string; width: number; height: number; groundY: number; mouth?: { x: number; y: number } }> {
  const q = new URLSearchParams(location.search);
  const num = (k: string, d: number): number => {
    const v = Number(q.get(k));
    return q.has(k) && Number.isFinite(v) ? v : d;
  };
  const subjects = await artSubjects();
  const wanted = q.get('subject') ?? 'bookmark';
  const subject = subjects.find((s) => s.id === wanted);
  if (!subject) throw new Error(`portrait: artSubjects() (art/backends.ts) has no "${wanted}"`);
  const backend = (q.get('backend') ?? subject.backends[0] ?? 'vector') as BackendId;
  const size = num('size', 240);
  const dpr = num('dpr', 2);
  const pad = num('pad', 8);
  const facing: 1 | -1 = num('facing', 1) < 0 ? -1 : 1;
  const turn = num('turn', 0.5) * facing;
  const t = num('t', 2);
  const pose = q.get('pose') ?? 'idle';
  const expression = q.get('expression') ?? 'neutral';
  const camoHex = /^[0-9a-f]{6}$/i.exec(q.get('camo') ?? '')?.[0];
  const camo: readonly [number, number, number] | null = camoHex
    ? [parseInt(camoHex.slice(0, 2), 16), parseInt(camoHex.slice(2, 4), 16), parseInt(camoHex.slice(4, 6), 16)]
    : null;
  // 足够大的工作画布：宽 4 倍、高 2.4 倍站高，脚底在下方三成处；伸出的舌头另外留够地方
  const reach = num('tongue', 0);
  const w = Math.round(size * 4 + reach * 2);
  const h = Math.round(size * 2.4 + reach * Math.abs(num('rise', 0.08)));
  const scale = size / subject.character.heightPx;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('no 2d');
  const vp = cellViewport(w, h, scale, dpr, 'light');
  const puppet = createPuppetFor(backend, subject.character, subject.assets);
  puppet.mount(vp);
  const x = Math.round((w / 2) * dpr) / dpr;
  const y = Math.round((h - size * 0.672) * dpr) / dpr;
  const input = (time: number): PuppetFrameInput => ({
    x,
    y,
    vx: 0,
    vy: 0,
    facing,
    pose,
    gaitPhase: (time * 1.25) % 1,
    expression,
    gazeTarget: null,
    turnTarget: turn,
    blinkMode: 'slow',
    chainMoodScale: { stiffness: 1, amplitude: 1 },
    squashStretch: { sx: 1, sy: 1, tiltRad: 0 },
    groundDistancePx: 0,
    ...(camo ? { paletteOverride: camo } : {}),
  });
  const steps = Math.max(1, Math.round(t * 60));
  for (let i = 0; i < steps; i++) puppet.step(1 / 60, input(i / 60));
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (puppet.renderWebGL2) {
    // 3D 后端：画进离屏 WebGL2 画布，同一任务内立即拷进 2D 画布（与 Studio 对比台相同）
    const glc = document.createElement('canvas');
    glc.width = canvas.width;
    glc.height = canvas.height;
    const gl = glc.getContext('webgl2', { premultipliedAlpha: true, antialias: true });
    if (!gl) throw new Error('no webgl2');
    gl.viewport(0, 0, glc.width, glc.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clearDepth(1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    puppet.renderWebGL2(gl, { x: 0, y: 0, width: w, height: h }, [], vp);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(glc, 0, 0);
  } else {
    puppet.render2D?.(ctx, vp);
  }
  // 变色龙：嘴在哪里（门面图要让舌头对准页面上的按钮）；弹射吐舌那一帧把真实的舌头道具也画上
  // （tongue = 舌头水平伸出多远，rise = 每伸出 1 px 向上抬多少，CSS px）
  const tongue = reach;
  const rise = num('rise', 0.08);
  // 木偶自己报正在播哪一帧（和技能里给舌根定位用的是同一个口径）
  const pf = subject.id === 'chameleon' ? (puppet.getPoseFrame?.() ?? null) : null;
  let mouthAt: { x: number; y: number } | null = null;
  if (pf) {
    // 这里直接画木偶、锚点不吸附：舌根那一格按给定的脚底点算
    const from = chameleonMouthAt(x, y, facing, scale, pf.pose, pf.frame, false);
    mouthAt = from;
    if (tongue > 0) {
      const prop = new TongueProp(() => from, () => ({ x: from.x + facing * tongue, y: from.y - tongue * rise }), () => scale);
      prop.extension = 1;
      // bend：舌头的弧度倍数（1 = 粘住时那道弧，0 = 拉直，更大 = 刚甩出去）
      prop.bendScale = num('bend', 1);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      prop.renderForegroundProps(ctx);
    }
  }
  // Crop to the painted pixels (paint bounds are conservative: a curled-up pose keeps its standing box)
  const px = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  let bx0 = canvas.width;
  let by0 = canvas.height;
  let bx1 = -1;
  let by1 = -1;
  for (let yy = 0; yy < canvas.height; yy++) {
    for (let xx = 0; xx < canvas.width; xx++) {
      if ((px[(yy * canvas.width + xx) * 4 + 3] ?? 0) < 8) continue;
      if (xx < bx0) bx0 = xx;
      if (xx > bx1) bx1 = xx;
      if (yy < by0) by0 = yy;
      if (yy > by1) by1 = yy;
    }
  }
  if (bx1 < 0) throw new Error('nothing painted');
  const padPx = Math.round(pad * dpr);
  const x0 = Math.max(0, bx0 - padPx);
  const y0 = Math.max(0, by0 - padPx);
  const x1 = Math.min(canvas.width, bx1 + 1 + padPx);
  const y1 = Math.min(canvas.height, by1 + 1 + padPx);
  const out = document.getElementById('portrait') as HTMLCanvasElement;
  out.width = x1 - x0;
  out.height = y1 - y0;
  const octx = out.getContext('2d');
  if (!octx) throw new Error('no 2d');
  octx.drawImage(canvas, x0, y0, out.width, out.height, 0, 0, out.width, out.height);
  puppet.dispose();
  const png = out.toDataURL('image/png');
  // the line it stands on, in the cropped image's pixels (sheets put a card's top edge there)
  const groundY = y * dpr - y0;
  return mouthAt
    ? { png, width: out.width, height: out.height, groundY, mouth: { x: mouthAt.x * dpr - x0, y: mouthAt.y * dpr - y0 } }
    : { png, width: out.width, height: out.height, groundY };
}

function start(): void {
  window.__pawgePortrait = render();
}

start();
