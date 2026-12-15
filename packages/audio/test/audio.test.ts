import type { SynthSoundPreset } from '@pawge/contracts';
import { describe, expect, it, vi } from 'vitest';
import { createSynthAudio, isEffectivelySilent, MAX_POLYPHONY, MAX_SOUND_MS, PEAK_CEILING, PRESET_DURATION_SEC, PURR_MAX_SEC, type ManagedContext, type SynthAudio } from '../src/index.js';

const RATE = 48_000;
const PRESETS: readonly SynthSoundPreset[] = ['step', 'hop', 'land', 'pop', 'chirp', 'purr', 'rustle', 'tongue', 'stamp'];
const AUDIBLE = { muted: false, pageVisible: true, reducedMotion: false, mediaPlaying: false } as const;

interface Rig {
  readonly audio: SynthAudio;
  readonly ctx: OfflineAudioContext & ManagedContext;
  readonly spies: { close: ReturnType<typeof vi.fn>; suspend: ReturnType<typeof vi.fn>; resume: ReturnType<typeof vi.fn> };
  clock: number;
}

/** 用离线上下文顶替唯一的 AudioContext：时钟不走，渲染后逐样本断言 */
function rig(opts: { seconds?: number; random?: (() => number) | undefined; activated?: () => boolean } = {}): Rig {
  const ctx = new OfflineAudioContext(1, Math.ceil(RATE * (opts.seconds ?? 2.5)), RATE) as OfflineAudioContext & ManagedContext;
  const spies = { close: vi.fn(() => Promise.resolve()), suspend: vi.fn(() => Promise.resolve()), resume: vi.fn(() => Promise.resolve()) };
  for (const [k, v] of Object.entries(spies)) Object.defineProperty(ctx, k, { value: v });
  const r: Rig = {
    ctx,
    spies,
    clock: 0,
    audio: createSynthAudio({
      createContext: () => ctx,
      hasUserActivation: opts.activated ?? (() => true),
      now: () => r.clock,
      random: opts.random ?? (() => 0.5),
    }),
  };
  return r;
}

function stats(buf: AudioBuffer): { peak: number; lastAudibleSec: number; zeroCrossingsPerSec: number } {
  const d = buf.getChannelData(0);
  let peak = 0;
  let last = 0;
  let zc = 0;
  for (let i = 0; i < d.length; i++) {
    const v = d[i] ?? 0;
    const a = Math.abs(v);
    if (a > peak) peak = a;
    if (a > 1e-4) last = i;
    if (i > 0 && ((d[i - 1] ?? 0) < 0) !== (v < 0)) zc++;
  }
  return { peak, lastAudibleSec: last / buf.sampleRate, zeroCrossingsPerSec: zc / Math.max(1e-9, last / buf.sampleRate) };
}

async function renderOne(preset: SynthSoundPreset, opts: { volume?: number; pitch?: number; brightness?: number; random?: () => number } = {}): Promise<ReturnType<typeof stats>> {
  const r = rig({ random: opts.random });
  r.audio.setSignals(AUDIBLE);
  r.audio.busFor('a').playPreset(preset, { volume: opts.volume, pitch: opts.pitch, brightness: opts.brightness });
  expect(r.audio.activeVoices).toBe(1);
  return stats(await r.ctx.startRendering());
}

describe('九个合成配方（OfflineAudioContext 渲染）', () => {
  for (const preset of PRESETS) {
    it(`${preset}：峰值不超过 -18 dBFS、确实发声、时长符合配方`, async () => {
      const s = await renderOne(preset, { volume: 1 });
      expect(s.peak).toBeLessThanOrEqual(PEAK_CEILING);
      expect(s.peak).toBeGreaterThan(PEAK_CEILING * 0.08);
      // 主输出链的压缩器有约 6ms 前瞻延迟
      const tail = 0.03;
      expect(s.lastAudibleSec).toBeLessThanOrEqual(PRESET_DURATION_SEC[preset] + tail);
      if (preset !== 'purr') expect(s.lastAudibleSec).toBeLessThanOrEqual(MAX_SOUND_MS / 1000);
    });
  }

  it('四个最响的声音同时满音量叠加，主输出峰值仍不超过 -18 dBFS', async () => {
    const r = rig();
    r.audio.setSignals(AUDIBLE);
    for (const p of ['stamp', 'land', 'hop', 'tongue'] as const) r.audio.busFor('a').playPreset(p, { volume: 1 });
    expect(r.audio.activeVoices).toBe(4);
    const s = stats(await r.ctx.startRendering());
    expect(s.peak).toBeLessThanOrEqual(PEAK_CEILING);
  });

  it('每次触发 ±4% 随机音高抖动；宠物音色 pitch 抬高音高、brightness 提亮音色', async () => {
    const tone = async (random: () => number): Promise<number> => {
      const r = rig({ random });
      r.audio.setSignals(AUDIBLE);
      r.audio.busFor('a').playTone(500, 300);
      return stats(await r.ctx.startRendering()).zeroCrossingsPerSec;
    };
    const low = await tone(() => 0);
    const high = await tone(() => 0.999_999);
    expect(high / low).toBeGreaterThan(1.07);
    expect(high / low).toBeLessThan(1.1);

    const chirp1 = await renderOne('chirp', { pitch: 1 });
    const chirp125 = await renderOne('chirp', { pitch: 1.25 });
    expect(chirp125.zeroCrossingsPerSec / chirp1.zeroCrossingsPerSec).toBeGreaterThan(1.15);

    const dull = await renderOne('rustle', { brightness: 0.5 });
    const bright = await renderOne('rustle', { brightness: 1.6 });
    expect(bright.zeroCrossingsPerSec).toBeGreaterThan(dull.zeroCrossingsPerSec * 1.2);
  });

  it('呼噜在抚摸期间续长，单次至多 2s', async () => {
    const r = rig({ seconds: 3 });
    r.audio.setSignals(AUDIBLE);
    const bus = r.audio.busFor('a');
    bus.playPreset('purr');
    // 渲染途中每 0.4s 再抚摸一次，持续到 1.6s（离线上下文用 suspend(t) 让时钟走到该时刻）；续长被封顶在 2s
    const offlineSuspend = OfflineAudioContext.prototype.suspend.bind(r.ctx);
    for (let t = 0.4; t < 1.9; t += 0.4) {
      void offlineSuspend(Math.round(t * 1000) / 1000).then(() => {
        r.clock += 400;
        bus.playPreset('purr');
        void OfflineAudioContext.prototype.resume.call(r.ctx);
      });
    }
    const s = stats(await r.ctx.startRendering());
    expect(s.lastAudibleSec).toBeGreaterThan(PURR_MAX_SEC - 0.15);
    expect(s.lastAudibleSec).toBeLessThanOrEqual(PURR_MAX_SEC + 0.03);
  });
});

describe('全局约束', () => {
  it('同时发声至多 4 个，多出的直接丢弃', () => {
    const r = rig();
    r.audio.setSignals(AUDIBLE);
    const bus = r.audio.busFor('a');
    for (const p of PRESETS.slice(0, 6)) bus.playPreset(p);
    expect(r.audio.activeVoices).toBe(MAX_POLYPHONY);
  });

  it('同一音效两次触发至少间隔 60ms（跨槽位共享）', () => {
    const r = rig();
    r.audio.setSignals(AUDIBLE);
    expect(r.audio.play('a', 'pop')).toBe(true);
    r.clock += 59;
    expect(r.audio.play('b', 'pop')).toBe(false);
    r.clock += 1;
    expect(r.audio.play('b', 'pop')).toBe(true);
    expect(r.audio.play('b', 'chirp')).toBe(true);
  });

  it('畸形参数被钳制而不是抛错', () => {
    const r = rig();
    r.audio.setSignals(AUDIBLE);
    const bus = r.audio.busFor('a');
    expect(() => {
      bus.playPreset('hop', { volume: Number.NaN, pitch: Number.POSITIVE_INFINITY, brightness: -3 });
      bus.playTone(Number.NaN, 100);
      bus.playTone(99_999, 99_999, { type: 'square', volume: 5 });
    }).not.toThrow();
  });
});

describe('四重静音与上下文生命周期', () => {
  it('静音真值表：muted、页面不可见、reducedMotion、宿主播放音视频任一成立即 effectiveSilent', () => {
    for (let m = 0; m < 16; m++) {
      const s = { muted: (m & 1) !== 0, pageVisible: (m & 2) === 0, reducedMotion: (m & 4) !== 0, mediaPlaying: (m & 8) !== 0 };
      const expected = m !== 0;
      expect(isEffectivelySilent(s)).toBe(expected);
      const r = rig();
      r.audio.setSignals(s);
      const bus = r.audio.busFor('a');
      expect(bus.effectiveSilent).toBe(expected);
      expect(bus.muted).toBe(s.muted);
      bus.playPreset('pop');
      // 静默时绝不创建上下文
      expect(r.audio.contextsCreated).toBe(expected ? 0 : 1);
    }
  });

  it('默认静音：未收到信号前不发声', () => {
    const r = rig();
    r.audio.busFor('a').playPreset('pop');
    expect(r.audio.effectiveSilent).toBe(true);
    expect(r.audio.contextsCreated).toBe(0);
  });

  it('惰性创建：未获用户手势激活前不创建；之后只创建唯一一个，多个槽位共享', () => {
    let active = false;
    const r = rig({ activated: () => active });
    r.audio.setSignals(AUDIBLE);
    r.audio.busFor('a').playPreset('pop');
    expect(r.audio.contextsCreated).toBe(0);
    active = true;
    r.audio.busFor('a').playPreset('pop');
    r.clock += 100;
    r.audio.busFor('b').playPreset('pop');
    r.audio.busFor('c').playPreset('chirp');
    expect(r.audio.contextsCreated).toBe(1);
    expect(r.audio.activeVoices).toBe(3);
  });

  it('转入静音时当帧停掉在响的声音并挂起上下文；恢复后继续可用', () => {
    const r = rig();
    r.audio.setSignals(AUDIBLE);
    r.audio.busFor('a').playPreset('purr');
    r.audio.busFor('a').playPreset('chirp');
    expect(r.audio.activeVoices).toBe(2);
    r.audio.setSignals({ ...AUDIBLE, mediaPlaying: true });
    expect(r.audio.activeVoices).toBe(0);
    expect(r.spies.suspend).toHaveBeenCalledTimes(1);
    r.audio.busFor('a').playPreset('pop');
    expect(r.audio.activeVoices).toBe(0);
    r.audio.setSignals(AUDIBLE);
    r.audio.busFor('a').playPreset('pop');
    expect(r.audio.activeVoices).toBe(1);
  });

  it('全量卸载 await close() 归还音频线程；之后一切调用静默', async () => {
    const r = rig();
    r.audio.setSignals(AUDIBLE);
    const bus = r.audio.busFor('a');
    bus.playPreset('pop');
    await r.audio.dispose();
    expect(r.spies.close).toHaveBeenCalledTimes(1);
    await r.audio.dispose();
    expect(r.spies.close).toHaveBeenCalledTimes(1);
    r.clock += 1000;
    bus.playPreset('chirp');
    expect(r.audio.effectiveSilent).toBe(true);
    expect(r.audio.contextsCreated).toBe(1);
  });

  it('从未发声就卸载：不创建也不关闭上下文', async () => {
    const r = rig();
    r.audio.setSignals(AUDIBLE);
    await r.audio.dispose();
    expect(r.audio.contextsCreated).toBe(0);
    expect(r.spies.close).not.toHaveBeenCalled();
  });

  it('环境不支持 Web Audio：静默降级，不抛错也不反复尝试', () => {
    const create = vi.fn(() => null);
    const audio = createSynthAudio({ createContext: create, hasUserActivation: () => true });
    audio.setSignals(AUDIBLE);
    audio.busFor('a').playPreset('pop');
    audio.busFor('a').playPreset('chirp');
    expect(create).toHaveBeenCalledTimes(1);
  });
});
