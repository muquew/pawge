import type { EffectTier, PageSnapshot, Rect2D } from '@pawge/contracts';
import { createFakeSkillContext, createFakeWorld, createSnapshot, defaultPlatforms, entityId, platform, type FakeSkillContext, type FakeWorld } from '@pawge/testkit';
import { createSkillEffects, type EffectOutcome, type VerbEffects } from '../src/index.js';

export const W = 1280;
export const H = 800;

/** 默认文章页 + 一块玻璃面板 + 一枚小徽章（media） */
export function richSnapshot(): PageSnapshot {
  return createSnapshot({
    platforms: [
      ...defaultPlatforms(W, H),
      platform('glass', { x: 700, y: 100, width: 300, height: 120 }, { semantic: 'text', material: 'glass', domCapabilities: { canComposite: true, canClip: true, canLiftGlyph: false, liftRegion: null } }),
      platform('badge', { x: 1040, y: 140, width: 48, height: 48 }, { semantic: 'media', material: 'media', domCapabilities: { canComposite: true, canClip: true, canLiftGlyph: false, liftRegion: 'paint' } }),
    ],
  });
}

export interface EffectRun {
  readonly fw: FakeWorld;
  readonly fc: FakeSkillContext;
  readonly fx: VerbEffects;
  /** 覆盖层（道具层 + 印记）在真实画布上画出的最多不透明像素数（逐帧采样，取最大） */
  maxInk: number;
  /** 某一帧之后的最大墨量（用于中途让位后的断言） */
  inkAfter: (fromSec: number) => number;
  /** 以 30fps 推进直到表演结束；途中可在 at 秒注入 hook */
  play(start: (fx: VerbEffects) => Promise<EffectOutcome>, hooks?: ReadonlyArray<{ readonly at: number; readonly run: () => void }>): Promise<EffectOutcome>;
}

const STEP = 1 / 30;
/** 每演这么多帧歇一口气：一帧读回一整张画布（4 MB），一口气演完，Firefox 一直没空回收，内存能涨到 10 GB，机器跟着卡死 */
const REST_EVERY = 4;

export function effectRig(tier: EffectTier, target: string | null, snapshot: PageSnapshot = richSnapshot()): EffectRun {
  const fw = createFakeWorld({ snapshot });
  const fc = createFakeSkillContext(fw, { allowedTier: tier, targetPlatformId: target === null ? null : entityId(target), origin: 'user' });
  const fx = createSkillEffects(fc.ctx);
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('no 2d context');
  const inkLog: Array<{ t: number; ink: number }> = [];
  const rectOf = (id: string): Rect2D | null => fw.snapshot.platforms.find((p) => p.id === id)?.rect ?? null;
  const sample = (t: number): void => {
    ctx.clearRect(0, 0, W, H);
    for (const d of fc.decals) {
      const r = rectOf(d.platformId);
      if (!r) continue;
      ctx.save();
      ctx.beginPath();
      ctx.rect(r.x, r.y, r.width, r.height);
      ctx.clip();
      d.render(ctx, r, 10, 1);
      ctx.restore();
    }
    for (const l of fc.liveLayers) l.renderForegroundProps?.(ctx, fw.snapshot, fw.world.viewport);
    const data = ctx.getImageData(0, 0, W, H).data;
    let ink = 0;
    for (let i = 3; i < data.length; i += 16) if ((data[i] ?? 0) > 8) ink++;
    inkLog.push({ t, ink });
  };
  const run: EffectRun = {
    fw,
    fc,
    fx,
    maxInk: 0,
    inkAfter: (from) => Math.max(0, ...inkLog.filter((x) => x.t >= from).map((x) => x.ink)),
    async play(start, hooks = []) {
      const st = { done: false };
      const p = start(fx).finally(() => {
        st.done = true;
      });
      const pending = [...hooks];
      let t = 0;
      for (let frame = 1; t < 15 && !st.done; t += STEP, frame++) {
        if (frame % REST_EVERY === 0) await new Promise((rested) => setTimeout(rested));
        for (const h of pending.filter((x) => x.at <= t)) {
          pending.splice(pending.indexOf(h), 1);
          h.run();
        }
        await fc.pump(STEP);
        sample(t);
      }
      const out = await p;
      sample(t);
      run.maxInk = Math.max(0, ...inkLog.map((x) => x.ink));
      fx.dispose();
      return out;
    },
  };
  return run;
}

export function transformsOf(r: EffectRun): ReadonlyArray<Record<string, unknown>> {
  return r.fw.sandbox.leases.flatMap((l) => l.styles as unknown as ReadonlyArray<Record<string, unknown>>);
}

export function num(v: unknown, re: RegExp, group = 1): number {
  const m = typeof v === 'string' ? re.exec(v) : null;
  return m ? Number(m[group]) : Number.NaN;
}
