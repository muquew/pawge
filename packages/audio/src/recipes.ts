/**
 * 九个合成配方（蓝图 6.3 表）：全部由振荡器与噪声源实时合成，无采样文件。
 * 每个配方在 volume = 1 时峰值约为 1（满幅），总线负责音量、复音与 -18 dBFS 天花板。
 * pitch 缩放所有振荡频率与噪声滤波中心，brightness 只缩放滤波截止频率（音色更亮或更软）。
 */
import type { SynthSoundPreset } from '@pawge/contracts';

/** 渲染配方所需的最小上下文（AudioContext 与 OfflineAudioContext 都满足） */
export type SynthContext = BaseAudioContext;

export interface RecipeOptions {
  /** 起始时刻（上下文时间，秒） */
  readonly when: number;
  /** 已含 ±4% 抖动的音高倍率 */
  readonly pitch: number;
  readonly brightness: number;
  /** 0..1 */
  readonly volume: number;
  /** 颗粒位置等随机量 */
  readonly random: () => number;
  /** purr 的持续时长（秒），其余配方忽略 */
  readonly holdSec?: number | undefined;
  /** tongue：true 为收舌（反向下滑） */
  readonly reverse?: boolean | undefined;
}

export interface Voice {
  /** 声音自然结束的上下文时刻（秒） */
  readonly endsAt: number;
  /** 立即淡出（15ms）并停止全部节点 */
  stop(): void;
  /** 仅 purr：把结束时刻推后到 until（上下文时间） */
  extend?(until: number): void;
}

/** 每个配方的标称时长（秒），purr 为单次默认段长 */
export const PRESET_DURATION_SEC: Readonly<Record<SynthSoundPreset, number>> = Object.freeze({
  step: 0.035,
  hop: 0.09,
  land: 0.08,
  pop: 0.06,
  chirp: 0.14,
  purr: 0.8,
  rustle: 0.18,
  tongue: 0.12,
  stamp: 0.11,
});

/** 表中的默认音量 */
export const PRESET_VOLUME: Readonly<Record<SynthSoundPreset, number>> = Object.freeze({
  step: 0.15,
  hop: 0.25,
  land: 0.3,
  pop: 0.25,
  chirp: 0.2,
  purr: 0.18,
  rustle: 0.2,
  tongue: 0.25,
  stamp: 0.3,
});

/** 单次呼噜至多 2s */
export const PURR_MAX_SEC = 2;
const FADE_OUT_SEC = 0.015;
const SILENT = 0.0001;

const noiseCache = new WeakMap<SynthContext, { white: AudioBuffer; pink: AudioBuffer }>();

/** 每个上下文生成一次 1s 的白噪声与粉噪声缓冲（峰值归一到 1） */
function noise(ctx: SynthContext): { white: AudioBuffer; pink: AudioBuffer } {
  const cached = noiseCache.get(ctx);
  if (cached) return cached;
  const len = Math.max(1, Math.floor(ctx.sampleRate));
  const white = ctx.createBuffer(1, len, ctx.sampleRate);
  const pink = ctx.createBuffer(1, len, ctx.sampleRate);
  const w = white.getChannelData(0);
  const p = pink.getChannelData(0);
  // 固定种子的线性同余：同一上下文的噪声可复现（测试与听感一致）
  let seed = 0x2f6b1a3d;
  const rnd = (): number => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0x100000000;
  };
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  let b3 = 0;
  let b4 = 0;
  let b5 = 0;
  let b6 = 0;
  let peak = 0;
  for (let i = 0; i < len; i++) {
    const x = rnd() * 2 - 1;
    w[i] = x;
    // Paul Kellet 粉噪声滤波
    b0 = 0.99886 * b0 + x * 0.0555179;
    b1 = 0.99332 * b1 + x * 0.0750759;
    b2 = 0.969 * b2 + x * 0.153852;
    b3 = 0.8665 * b3 + x * 0.3104856;
    b4 = 0.55 * b4 + x * 0.5329522;
    b5 = -0.7616 * b5 - x * 0.016898;
    const y = b0 + b1 + b2 + b3 + b4 + b5 + b6 + x * 0.5362;
    b6 = x * 0.115926;
    p[i] = y;
    peak = Math.max(peak, Math.abs(y));
  }
  if (peak > 0) for (let i = 0; i < len; i++) p[i] = (p[i] ?? 0) / peak;
  const out = { white, pink };
  noiseCache.set(ctx, out);
  return out;
}

class Graph {
  readonly ctx: SynthContext;
  readonly out: GainNode;
  readonly sources: AudioScheduledSourceNode[] = [];
  readonly t0: number;

  constructor(ctx: SynthContext, dest: AudioNode, when: number, volume: number) {
    this.ctx = ctx;
    this.t0 = when;
    this.out = ctx.createGain();
    this.out.gain.value = volume;
    this.out.connect(dest);
  }

  osc(type: OscillatorType, freq: number): OscillatorNode {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, this.t0);
    this.sources.push(o);
    return o;
  }

  noise(kind: 'white' | 'pink', offsetSec = 0): AudioBufferSourceNode {
    const s = this.ctx.createBufferSource();
    s.buffer = noise(this.ctx)[kind];
    s.loop = true;
    s.loopStart = 0;
    s.loopEnd = s.buffer.duration;
    (s as AudioBufferSourceNode & { __offset?: number }).__offset = offsetSec;
    this.sources.push(s);
    return s;
  }

  filter(type: BiquadFilterType, freq: number, q = 0.7071): BiquadFilterNode {
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = Math.min(freq, this.ctx.sampleRate * 0.45);
    f.Q.value = q;
    return f;
  }

  /** 冲击包络：attack 秒内升到 peak，随后指数衰减到 decay 时刻归零 */
  env(peak: number, attack: number, decay: number, start = 0): GainNode {
    const g = this.ctx.createGain();
    const t = this.t0 + start;
    g.gain.setValueAtTime(0, this.t0);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(Math.max(SILENT, peak * 0.001), t + decay - 0.003);
    g.gain.linearRampToValueAtTime(0, t + decay);
    return g;
  }

  chain(...nodes: AudioNode[]): void {
    for (let i = 0; i < nodes.length - 1; i++) {
      const a = nodes[i];
      const b = nodes[i + 1];
      if (a && b) a.connect(b);
    }
    nodes.at(-1)?.connect(this.out);
  }

  start(end: number): Voice {
    let stopAt = end + 0.01;
    for (const s of this.sources) {
      const off = (s as AudioBufferSourceNode & { __offset?: number }).__offset;
      if (off !== undefined) (s as AudioBufferSourceNode).start(this.t0, off);
      else s.start(this.t0);
      s.stop(stopAt);
    }
    let stopped = false;
    const { ctx, out, sources, t0 } = this;
    const voice: Voice = {
      get endsAt() {
        return stopAt - 0.01;
      },
      stop() {
        if (stopped) return;
        stopped = true;
        const now = Math.max(ctx.currentTime, t0);
        const g = out.gain;
        g.cancelScheduledValues(now);
        g.setValueAtTime(g.value, now);
        g.linearRampToValueAtTime(0, now + FADE_OUT_SEC);
        stopAt = now + FADE_OUT_SEC + 0.005;
        for (const s of sources) {
          try {
            s.stop(stopAt);
          } catch {
            // 已停止
          }
        }
      },
    };
    return voice;
  }
}

function step(g: Graph, o: RecipeOptions): Voice {
  const d = PRESET_DURATION_SEC.step;
  const n = g.noise('white', o.random());
  g.chain(n, g.filter('bandpass', 1800 * o.pitch * o.brightness, 1.2), g.env(1, 0.002, d));
  return g.start(g.t0 + d);
}

function hop(g: Graph, o: RecipeOptions): Voice {
  const d = PRESET_DURATION_SEC.hop;
  const s = g.osc('sine', 320 * o.pitch);
  s.frequency.exponentialRampToValueAtTime(560 * o.pitch, g.t0 + d * 0.8);
  g.chain(s, g.env(0.85, 0.005, d));
  const n = g.noise('white', o.random());
  g.chain(n, g.filter('highpass', 3000 * o.brightness), g.env(0.15, 0.003, d * 0.6));
  return g.start(g.t0 + d);
}

function land(g: Graph, o: RecipeOptions): Voice {
  const d = PRESET_DURATION_SEC.land;
  g.chain(g.osc('sine', 140 * o.pitch), g.env(0.7, 0.003, d));
  g.chain(g.noise('white', o.random()), g.filter('lowpass', 600 * o.brightness), g.env(0.5, 0.002, d * 0.75));
  return g.start(g.t0 + d);
}

function pop(g: Graph, o: RecipeOptions): Voice {
  const d = PRESET_DURATION_SEC.pop;
  g.chain(g.osc('triangle', 880 * o.pitch), g.env(0.7, 0.003, d));
  g.chain(g.osc('sine', 1320 * o.pitch), g.filter('lowpass', 6000 * o.brightness), g.env(0.3 * Math.min(1.5, o.brightness), 0.002, d * 0.66));
  return g.start(g.t0 + d);
}

function chirp(g: Graph, o: RecipeOptions): Voice {
  const d = PRESET_DURATION_SEC.chirp;
  const s = g.osc('sine', 1200 * o.pitch);
  const f = s.frequency;
  f.exponentialRampToValueAtTime(2000 * o.pitch, g.t0 + 0.06);
  f.setValueAtTime(1200 * o.pitch, g.t0 + 0.08);
  f.exponentialRampToValueAtTime(2000 * o.pitch, g.t0 + d);
  const e = g.ctx.createGain();
  const t = g.t0;
  e.gain.setValueAtTime(0, t);
  e.gain.linearRampToValueAtTime(0.8, t + 0.008);
  e.gain.linearRampToValueAtTime(0.05, t + 0.06);
  e.gain.linearRampToValueAtTime(0.8, t + 0.088);
  e.gain.linearRampToValueAtTime(0.05, t + d - 0.004);
  e.gain.linearRampToValueAtTime(0, t + d);
  g.chain(s, g.filter('lowpass', 5000 * o.brightness), e);
  return g.start(t + d);
}

function purr(g: Graph, o: RecipeOptions): Voice {
  const hold = Math.min(PURR_MAX_SEC, Math.max(0.2, o.holdSec ?? PRESET_DURATION_SEC.purr));
  const saw = g.osc('sawtooth', 38 * o.pitch);
  const lp = g.filter('lowpass', 220 * o.brightness);
  // 22 Hz 振幅调制：增益在 0..1 之间摆动
  const am = g.ctx.createGain();
  am.gain.value = 0.5;
  const lfo = g.osc('sine', 22);
  const depth = g.ctx.createGain();
  depth.gain.value = 0.5;
  lfo.connect(depth);
  depth.connect(am.gain);
  const env = g.ctx.createGain();
  const t = g.t0;
  const attack = 0.06;
  const release = 0.12;
  env.gain.setValueAtTime(0, t);
  env.gain.linearRampToValueAtTime(1, t + attack);
  env.gain.setValueAtTime(1, t + hold - release);
  env.gain.linearRampToValueAtTime(0, t + hold);
  // 锯齿波经低通后的峰值约 0.6，补偿到满幅附近
  const makeup = g.ctx.createGain();
  makeup.gain.value = 1.4;
  g.chain(saw, lp, makeup, am, env);
  const voice = g.start(t + hold);
  let end = t + hold;
  let stopped = false;
  return {
    get endsAt() {
      return stopped ? voice.endsAt : end;
    },
    stop: () => {
      stopped = true;
      voice.stop();
    },
    extend(until: number) {
      if (stopped) return;
      const capped = Math.min(until, t + PURR_MAX_SEC);
      if (capped <= end) return;
      const now = g.ctx.currentTime;
      // 只在释放段开始之前延长，避免已经淡出的呼噜再突然变响
      if (now >= end - release) return;
      env.gain.cancelScheduledValues(Math.max(now, t + attack));
      env.gain.setValueAtTime(1, Math.max(now, t + attack));
      env.gain.setValueAtTime(1, capped - release);
      env.gain.linearRampToValueAtTime(0, capped);
      for (const s of g.sources) {
        try {
          s.stop(capped + 0.01);
        } catch {
          // 已停止
        }
      }
      end = capped;
    },
  };
}

function rustle(g: Graph, o: RecipeOptions): Voice {
  const d = PRESET_DURATION_SEC.rustle;
  const hp = g.filter('highpass', 2500 * o.brightness);
  const env = g.ctx.createGain();
  env.gain.setValueAtTime(0, g.t0);
  // 三段随机颗粒：各 30–50ms，落在 180ms 内且不重叠
  let cursor = 0.004;
  for (let i = 0; i < 3; i++) {
    const len = 0.03 + o.random() * 0.02;
    const room = (d - 0.006 - cursor - (2 - i) * 0.05) * 0.5;
    const start = cursor + Math.max(0, room) * o.random();
    const peak = 0.6 + o.random() * 0.4;
    env.gain.setValueAtTime(0, g.t0 + start);
    env.gain.linearRampToValueAtTime(peak, g.t0 + start + 0.004);
    env.gain.exponentialRampToValueAtTime(SILENT, g.t0 + start + len - 0.002);
    env.gain.linearRampToValueAtTime(0, g.t0 + start + len);
    cursor = start + len;
  }
  const makeup = g.ctx.createGain();
  makeup.gain.value = 1.6;
  g.chain(g.noise('pink', o.random()), hp, makeup, env);
  return g.start(g.t0 + Math.min(d, cursor + 0.002));
}

function tongue(g: Graph, o: RecipeOptions): Voice {
  const d = PRESET_DURATION_SEC.tongue;
  const lo = 200 * o.pitch;
  const hi = 900 * o.pitch;
  const s = g.osc('sine', o.reverse === true ? hi : lo);
  // 弹性：先冲过目标约 8% 再回落
  const target = o.reverse === true ? lo : hi;
  const over = o.reverse === true ? lo * 0.92 : hi * 1.08;
  s.frequency.exponentialRampToValueAtTime(over, g.t0 + d * 0.55);
  s.frequency.exponentialRampToValueAtTime(target, g.t0 + d * 0.85);
  g.chain(s, g.env(0.75, 0.004, d));
  g.chain(g.noise('white', o.random()), g.filter('bandpass', 1200 * o.pitch * o.brightness, 0.9), g.env(0.3, 0.002, 0.03));
  return g.start(g.t0 + d);
}

function stamp(g: Graph, o: RecipeOptions): Voice {
  const d = PRESET_DURATION_SEC.stamp;
  const s = g.osc('sine', 95 * o.pitch);
  s.frequency.exponentialRampToValueAtTime(70 * o.pitch, g.t0 + d);
  g.chain(s, g.env(0.7, 0.002, d));
  g.chain(g.noise('white', o.random()), g.filter('bandpass', 1000 * o.pitch * o.brightness, 1), g.env(0.6, 0.001, 0.04));
  return g.start(g.t0 + d);
}

const RECIPES: Readonly<Record<SynthSoundPreset, (g: Graph, o: RecipeOptions) => Voice>> = { step, hop, land, pop, chirp, purr, rustle, tongue, stamp };

/** 在 dest 上按配方排程一次发声 */
export function renderPreset(ctx: SynthContext, dest: AudioNode, preset: SynthSoundPreset, o: RecipeOptions): Voice {
  return RECIPES[preset](new Graph(ctx, dest, o.when, o.volume), o);
}

/** 自由音调（playTone）：单振荡器 + 冲击包络，至多 400ms */
export function renderTone(ctx: SynthContext, dest: AudioNode, freqHz: number, durationSec: number, type: OscillatorType, o: Pick<RecipeOptions, 'when' | 'volume' | 'pitch'>): Voice {
  const g = new Graph(ctx, dest, o.when, o.volume);
  g.chain(g.osc(type, freqHz * o.pitch), g.env(type === 'sine' || type === 'triangle' ? 0.9 : 0.5, 0.004, durationSec));
  return g.start(g.t0 + durationSec);
}
