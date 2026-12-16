/**
 * 微音效总线（蓝图 6.3）：PawgeRuntimeModules.createAudio 的正式实现。
 *
 * - 唯一共享 AudioContext 惰性创建：只有在“页面已获用户手势激活”且“此刻确实要发声（未静音）”时才创建；
 *   全量卸载时 await close() 归还系统音频线程。
 * - 四重静音：muted、页面不可见、prefers-reduced-motion、宿主正在播放音视频，任一成立即 effectiveSilent；
 *   转入静音时当帧淡出所有在响的声音并挂起上下文。
 * - 全局约束：主输出经压缩器与软削波天花板，峰值不超过 -18 dBFS；同时至多 4 个声音；同一音效两次触发至少间隔 60ms；
 *   除呼噜外单个音效不超过 400ms；每次触发 ±4% 随机音高抖动。
 */
import type { AudioBus, PawgeRuntimeModules, SynthSoundPreset } from '@pawge/contracts';
import { PRESET_DURATION_SEC, PRESET_VOLUME, renderPreset, renderTone, type SynthContext, type Voice } from './recipes.js';

export type AudioModule = ReturnType<PawgeRuntimeModules['createAudio']>;
export type AudioSignals = Parameters<AudioModule['setSignals']>[0];

/** -18 dBFS 的线性幅度 */
export const PEAK_CEILING: number = 10 ** (-18 / 20);
export const MAX_POLYPHONY = 4;
export const MIN_RETRIGGER_MS = 60;
export const PITCH_JITTER = 0.04;
export const MAX_SOUND_MS = 400;
/** 单个声音 volume = 1 时进入天花板前的主增益：默认音量最大的 0.3 约落在 -18 dBFS 附近 */
const MASTER_GAIN = 0.4;

/** 可注入的上下文：真实 AudioContext，或测试里的 OfflineAudioContext */
export type ManagedContext = SynthContext & {
  readonly state: AudioContextState | 'interrupted';
  close?(): Promise<void>;
  suspend?(): Promise<void>;
  resume?(): Promise<void>;
};

export interface SynthAudioOptions {
  /** 创建唯一的上下文；返回 null 表示环境不支持（静默降级） */
  readonly createContext?: (() => ManagedContext | null) | undefined;
  /** 页面是否已获用户手势激活（缺省读 navigator.userActivation.hasBeenActive，旧浏览器用一次性被动监听补足） */
  readonly hasUserActivation?: (() => boolean) | undefined;
  /** 毫秒时钟（复音与重触发间隔） */
  readonly now?: (() => number) | undefined;
  readonly random?: (() => number) | undefined;
}

export interface PlayOptions {
  readonly volume?: number | undefined;
  readonly pitch?: number | undefined;
  readonly brightness?: number | undefined;
}

interface LiveVoice {
  readonly preset: SynthSoundPreset | 'tone';
  readonly voice: Voice;
  readonly slotId: string;
}

const SILENT_SIGNALS: AudioSignals = Object.freeze({ muted: true, pageVisible: true, reducedMotion: false, mediaPlaying: false });

/** 四重静音真值：任一成立即静默 */
export function isEffectivelySilent(s: AudioSignals): boolean {
  return s.muted || !s.pageVisible || s.reducedMotion || s.mediaPlaying;
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const finiteOr = (v: number | undefined, d: number): number => (v !== undefined && Number.isFinite(v) ? v : d);

function defaultContext(): ManagedContext | null {
  const Ctor = (globalThis as { AudioContext?: typeof AudioContext }).AudioContext;
  if (!Ctor) return null;
  try {
    return new Ctor({ latencyHint: 'interactive' });
  } catch {
    return null;
  }
}

/** 软削波曲线：y = C·tanh(x / C)，任何输入都不会越过天花板 C */
function ceilingCurve(c: number): Float32Array<ArrayBuffer> {
  const n = 2049;
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    curve[i] = c * Math.tanh(x / c) * 0.999;
  }
  return curve;
}

export class SynthAudio implements AudioModule {
  readonly #createContext: () => ManagedContext | null;
  readonly #activated: () => boolean;
  readonly #now: () => number;
  readonly #random: () => number;
  readonly #buses = new Map<string, SlotAudioBus>();
  #signals: AudioSignals = SILENT_SIGNALS;
  #ctx: ManagedContext | null = null;
  #master: AudioNode | null = null;
  #contextFailed = false;
  #contextsCreated = 0;
  #voices: LiveVoice[] = [];
  readonly #lastAt = new Map<string, number>();
  #disposed = false;
  #unlocked = false;
  #offGesture: (() => void) | null = null;

  constructor(opts: SynthAudioOptions = {}) {
    this.#createContext = opts.createContext ?? defaultContext;
    this.#now = opts.now ?? ((): number => performance.now());
    this.#random = opts.random ?? Math.random;
    if (opts.hasUserActivation) {
      this.#activated = opts.hasUserActivation;
    } else {
      const ua = (globalThis.navigator as { readonly userActivation?: { readonly hasBeenActive: boolean } } | undefined)?.userActivation;
      if (ua) {
        this.#activated = (): boolean => ua.hasBeenActive;
      } else {
        this.#activated = (): boolean => this.#unlocked;
        this.#listenForGesture();
      }
    }
  }

  // —— AudioModule ——

  busFor(slotId: string): AudioBus {
    let bus = this.#buses.get(slotId);
    if (!bus) {
      bus = new SlotAudioBus(this, slotId);
      this.#buses.set(slotId, bus);
    }
    return bus;
  }

  setSignals(s: AudioSignals): void {
    if (this.#disposed) return;
    const wasSilent = isEffectivelySilent(this.#signals);
    this.#signals = { muted: s.muted, pageVisible: s.pageVisible, reducedMotion: s.reducedMotion, mediaPlaying: s.mediaPlaying };
    const silent = isEffectivelySilent(this.#signals);
    if (silent && !wasSilent) {
      this.#stopAll();
      void this.#ctx?.suspend?.().catch(() => undefined);
    } else if (!silent && wasSilent && this.#ctx?.state === 'suspended') {
      void this.#ctx.resume?.().catch(() => undefined);
    }
  }

  async dispose(): Promise<void> {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#offGesture?.();
    this.#offGesture = null;
    this.#stopAll();
    this.#buses.clear();
    const ctx = this.#ctx;
    this.#ctx = null;
    this.#master = null;
    if (ctx?.close && ctx.state !== 'closed') await ctx.close();
  }

  // —— 观测（测试与 Studio 诊断用） ——

  get muted(): boolean {
    return this.#signals.muted;
  }

  get effectiveSilent(): boolean {
    return this.#disposed || isEffectivelySilent(this.#signals);
  }

  /** 已创建过的上下文个数（应恒为 0 或 1） */
  get contextsCreated(): number {
    return this.#contextsCreated;
  }

  get context(): ManagedContext | null {
    return this.#ctx;
  }

  get activeVoices(): number {
    this.#prune();
    return this.#voices.length;
  }

  // —— 发声 ——

  play(slotId: string, preset: SynthSoundPreset, opts: PlayOptions = {}): boolean {
    if (preset === 'purr' && this.#extendPurr(slotId)) return true;
    const out = this.#admit(preset);
    if (!out) return false;
    const { ctx, dest } = out;
    const pitch = clamp(finiteOr(opts.pitch, 1), 0.5, 2) * this.#jitter();
    const brightness = clamp(finiteOr(opts.brightness, 1), 0.25, 4);
    const volume = clamp(finiteOr(opts.volume, PRESET_VOLUME[preset]), 0, 1);
    const bus = this.#buses.get(slotId);
    const reverse = preset === 'tongue' && bus !== undefined ? bus.flipTongue() : false;
    const voice = renderPreset(ctx, dest, preset, { when: ctx.currentTime, pitch, brightness, volume, random: this.#random, reverse });
    this.#voices.push({ preset, voice, slotId });
    return true;
  }

  tone(slotId: string, freqHz: number, durationMs: number, type: OscillatorType, volume: number | undefined): boolean {
    if (!Number.isFinite(freqHz) || !Number.isFinite(durationMs)) return false;
    const out = this.#admit('tone');
    if (!out) return false;
    const { ctx, dest } = out;
    const voice = renderTone(ctx, dest, clamp(freqHz, 40, 6000), clamp(durationMs, 10, MAX_SOUND_MS) / 1000, type, {
      when: ctx.currentTime,
      volume: clamp(finiteOr(volume, 0.2), 0, 1),
      pitch: this.#jitter(),
    });
    this.#voices.push({ preset: 'tone', voice, slotId });
    return true;
  }

  #jitter(): number {
    return 1 + (this.#random() * 2 - 1) * PITCH_JITTER;
  }

  /** 静音、复音与重触发间隔的统一闸门；放行时确保上下文就绪 */
  #admit(key: SynthSoundPreset | 'tone'): { ctx: ManagedContext; dest: AudioNode } | null {
    if (this.effectiveSilent) return null;
    const now = this.#now();
    const last = this.#lastAt.get(key);
    if (last !== undefined && now - last < MIN_RETRIGGER_MS) return null;
    if (this.activeVoices >= MAX_POLYPHONY) return null;
    const out = this.#ensureContext();
    if (!out) return null;
    this.#lastAt.set(key, now);
    return out;
  }

  #extendPurr(slotId: string): boolean {
    this.#prune();
    const live = this.#voices.find((v) => v.preset === 'purr' && v.slotId === slotId);
    const ctx = this.#ctx;
    if (!live?.voice.extend || !ctx || this.effectiveSilent) return false;
    live.voice.extend(ctx.currentTime + PRESET_DURATION_SEC.purr);
    return true;
  }

  #ensureContext(): { ctx: ManagedContext; dest: AudioNode } | null {
    if (this.#ctx && this.#master) {
      if (this.#ctx.state === 'suspended') void this.#ctx.resume?.().catch(() => undefined);
      return { ctx: this.#ctx, dest: this.#master };
    }
    if (this.#contextFailed || !this.#activated()) return null;
    const ctx = this.#createContext();
    if (!ctx) {
      this.#contextFailed = true;
      return null;
    }
    this.#contextsCreated++;
    this.#ctx = ctx;
    this.#master = buildMaster(ctx);
    this.#offGesture?.();
    this.#offGesture = null;
    if (ctx.state === 'suspended') void ctx.resume?.().catch(() => undefined);
    return { ctx, dest: this.#master };
  }

  #prune(): void {
    const ctx = this.#ctx;
    if (!ctx) {
      this.#voices = [];
      return;
    }
    const t = ctx.currentTime;
    this.#voices = this.#voices.filter((v) => v.voice.endsAt > t);
  }

  #stopAll(): void {
    for (const v of this.#voices.splice(0)) v.voice.stop();
  }

  #listenForGesture(): void {
    const w = globalThis as unknown as Partial<Window>;
    if (typeof w.addEventListener !== 'function' || typeof w.removeEventListener !== 'function') return;
    const add = w.addEventListener.bind(w);
    const remove = w.removeEventListener.bind(w);
    const types = ['pointerdown', 'keydown', 'touchend'] as const;
    const on = (): void => {
      this.#unlocked = true;
      off();
    };
    const off = (): void => {
      for (const t of types) remove(t, on, true);
    };
    for (const t of types) add(t, on, { capture: true, passive: true });
    this.#offGesture = off;
  }
}

/** 主输出链：主增益 → 压缩器 → 软削波天花板（-18 dBFS） → 扬声器 */
function buildMaster(ctx: ManagedContext): AudioNode {
  const gain = ctx.createGain();
  gain.gain.value = MASTER_GAIN;
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -24;
  comp.knee.value = 6;
  comp.ratio.value = 12;
  comp.attack.value = 0.002;
  comp.release.value = 0.08;
  const shaper = ctx.createWaveShaper();
  shaper.curve = ceilingCurve(PEAK_CEILING);
  shaper.oversample = 'none';
  gain.connect(comp);
  comp.connect(shaper);
  shaper.connect(ctx.destination);
  return gain;
}

/** 每个槽位一条总线：共享全局约束，只记各自的 tongue 伸收方向 */
class SlotAudioBus implements AudioBus {
  readonly #engine: SynthAudio;
  readonly #slotId: string;
  #tongueOut = false;

  constructor(engine: SynthAudio, slotId: string) {
    this.#engine = engine;
    this.#slotId = slotId;
  }

  get muted(): boolean {
    return this.#engine.muted;
  }

  get effectiveSilent(): boolean {
    return this.#engine.effectiveSilent;
  }

  playPreset(preset: SynthSoundPreset, opts?: PlayOptions): void {
    this.#engine.play(this.#slotId, preset, opts);
  }

  playTone(freqHz: number, durationMs: number, opts?: { readonly type?: OscillatorType | undefined; readonly volume?: number | undefined }): void {
    this.#engine.tone(this.#slotId, freqHz, durationMs, opts?.type ?? 'sine', opts?.volume);
  }

  /** tongue 交替伸出与收回：返回 true 表示这次是收舌 */
  flipTongue(): boolean {
    const reverse = this.#tongueOut;
    this.#tongueOut = !this.#tongueOut;
    return reverse;
  }
}

/** PawgeRuntimeModules.createAudio 的网页实现 */
export function createSynthAudio(opts: SynthAudioOptions = {}): SynthAudio {
  return new SynthAudio(opts);
}

