import type { EntityId, PageSnapshot, PetPeerInfo, PetStance, PetWorld, Rect2D, SafetyMode, SafetyVerdict } from '@pawge/contracts';
import { FakeDomSandbox } from './doubles/fake-dom-sandbox.js';
import { MemoryScopedStorage } from './doubles/memory-storage.js';
import { createSilentAudioBus, type SilentAudioBus } from './doubles/silent-audio.js';
import { createFakeSurfaces, type FakeSlotSurfaces } from './fake-surfaces.js';
import { createSnapshot } from './snapshot.js';

type EmitStatePatch = Parameters<PetWorld['emitState']>[0];

export interface FakeWorldOptions {
  readonly slotId?: string | undefined;
  readonly snapshot?: PageSnapshot | undefined;
  readonly renderMode?: 'canvas2d' | 'webgl2' | undefined;
  /** PetWorld.variant：内核改选的起始美术方案（第 11.5 节） */
  readonly variant?: string | undefined;
  readonly scale?: number | undefined;
  readonly localHour?: number | undefined;
  /** 打开这一页是什么时候（Unix 毫秒）；缺省是一个固定的日子 */
  readonly openedAtMs?: number | undefined;
  readonly reducedMotion?: boolean | undefined;
  /** 主要靠手指点（手机、平板） */
  readonly touch?: boolean | undefined;
  /** 访客打开过菜单 */
  readonly menuOpened?: boolean | undefined;
  readonly locale?: string | undefined;
  readonly messages?: Readonly<Record<string, string>> | undefined;
  readonly peers?: ReadonlyArray<PetPeerInfo> | undefined;
}

/** 可控的 PetWorld：时钟、快照、安全裁决与同伴都由测试设定，宠物的一切输出都被记录 */
export interface FakeWorld {
  readonly world: PetWorld;
  readonly surfaces: FakeSlotSurfaces;
  readonly sandbox: FakeDomSandbox;
  readonly storage: MemoryScopedStorage;
  readonly audio: SilentAudioBus;
  readonly states: EmitStatePatch[];
  readonly bubbles: Array<{ readonly x: number; readonly y: number; readonly key?: string | undefined; readonly text?: string | undefined; readonly params?: Readonly<Record<string, string | number>> | undefined; readonly asked?: boolean | undefined } | 'hide'>;
  readonly frameRateRequests: Array<'active' | 'idle' | 'sleep'>;
  readonly flushHandlers: Set<() => Promise<void> | void>;
  snapshot: PageSnapshot;
  peers: ReadonlyArray<PetPeerInfo>;
  /** 推进模拟时钟（秒） */
  advance(dtSec: number): void;
  nowMs(): number;
  setSafety(mode: SafetyMode, avoidRects?: ReadonlyArray<Rect2D>): void;
  setViewport(patch: Partial<PetWorld['viewport']>): void;
  setPrefs(patch: Partial<PetWorld['prefs']>): void;
  /** 最近一次 emitState 的累积状态 */
  lastState(): { action: string; expression: string; stance?: PetStance | undefined; x?: number | undefined; y?: number | undefined; anchorPlatformId?: EntityId | null | undefined };
  flush(): Promise<void>;
}

/** 缺省的打开时刻：2027-01-15 08:00 UTC */
const OPENED_AT_MS = 1_800_000_000_000;

const VERDICTS: Readonly<Record<SafetyMode, Omit<SafetyVerdict, 'avoidRects' | 'mode'>>> = {
  normal: { allowSkills: true, allowDomEffects: true },
  avertGaze: { allowSkills: false, allowDomEffects: false },
  yieldModal: { allowSkills: false, allowDomEffects: false },
  dragged: { allowSkills: false, allowDomEffects: false },
  yieldInput: { allowSkills: true, allowDomEffects: false },
  quiet: { allowSkills: true, allowDomEffects: false },
};

export function createFakeWorld(opts: FakeWorldOptions = {}): FakeWorld {
  const slotId = opts.slotId ?? 'slot-0';
  let now = 0;
  const snapshot0 = opts.snapshot ?? createSnapshot();
  const surfaces = createFakeSurfaces(opts.renderMode ?? 'canvas2d');
  const sandbox = new FakeDomSandbox({ now: () => now, rectOf: (id) => fw.snapshot.platforms.find((p) => p.id === id)?.rect ?? null });
  const slotSandbox = sandbox.createSlotView(slotId);
  const storage = new MemoryScopedStorage();
  const audio = createSilentAudioBus();
  const states: EmitStatePatch[] = [];
  const last: Record<string, unknown> = {};
  const bubbles: FakeWorld['bubbles'] = [];
  const frameRateRequests: Array<'active' | 'idle' | 'sleep'> = [];
  const flushHandlers = new Set<() => Promise<void> | void>();
  let safety: SafetyVerdict = { mode: 'normal', avoidRects: [], allowSkills: true, allowDomEffects: true };
  let viewport: PetWorld['viewport'] = {
    width: snapshot0.viewport.width,
    height: snapshot0.viewport.height,
    dpr: snapshot0.viewport.dpr,
    scale: opts.scale ?? 1,
    visible: { x: 0, y: 0, width: snapshot0.viewport.width, height: snapshot0.viewport.height },
    pinchScale: 1,
    reducedMotion: opts.reducedMotion ?? false,
    touch: opts.touch,
    theme: 'light',
    modalActive: false,
  };
  let prefs: PetWorld['prefs'] = { skillFrequency: 'normal', skillNameBubble: false, edgeOnly: false };
  const messages = opts.messages ?? {};
  const world: PetWorld = {
    slotId,
    variant: opts.variant,
    surfaces,
    get viewport() {
      return viewport;
    },
    clock: { now: () => now, localHour: () => opts.localHour ?? 14, wallNow: () => (opts.openedAtMs ?? OPENED_AT_MS) + now },
    get prefs() {
      return prefs;
    },
    menuOpened: opts.menuOpened,
    get safety() {
      return safety;
    },
    getSnapshot: () => fw.snapshot,
    getPeers: () => fw.peers,
    domSandbox: slotSandbox,
    storage,
    audio,
    bubble: {
      show(x, y, o) {
        bubbles.push({ x, y, key: o.key, text: o.text, params: o.params, ...(o.asked === undefined ? {} : { asked: o.asked }) });
      },
      hide() {
        bubbles.push('hide');
      },
    },
    i18n: {
      t(key, params) {
        let s = messages[key] ?? key;
        for (const [k, v] of Object.entries(params ?? {})) s = s.replaceAll(`{${k}}`, String(v));
        return s;
      },
      getLocale: () => opts.locale ?? 'en',
    },
    onFlush(handler) {
      flushHandlers.add(handler);
      return () => flushHandlers.delete(handler);
    },
    requestFrameRate(mode) {
      frameRateRequests.push(mode);
    },
    emitState(patch) {
      states.push(patch);
      for (const [k, v] of Object.entries(patch)) if (v !== undefined) last[k] = v;
    },
  };
  const fw: FakeWorld = {
    world,
    surfaces,
    sandbox,
    storage,
    audio,
    states,
    bubbles,
    frameRateRequests,
    flushHandlers,
    snapshot: snapshot0,
    peers: opts.peers ?? [],
    advance(dtSec) {
      now += dtSec * 1000;
      fw.snapshot = { ...fw.snapshot, frameId: fw.snapshot.frameId + 1, timestamp: now };
    },
    nowMs: () => now,
    setSafety(mode, avoidRects = []) {
      safety = { mode, avoidRects, ...VERDICTS[mode] };
    },
    setViewport(patch) {
      viewport = { ...viewport, ...patch };
    },
    setPrefs(patch) {
      prefs = { ...prefs, ...patch };
    },
    lastState() {
      return { action: '', expression: '', ...last };
    },
    async flush() {
      for (const h of flushHandlers) await h();
    },
  };
  return fw;
}
