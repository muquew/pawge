import type { PageSnapshot, PetMeta, PetPeerInfo, PetWorld, SafetyVerdict } from '@pawge/contracts';
import { MISSING_TEXT_ICON, petLine, petTranslate } from './i18n.js';
import type { FrameTier, Slot } from './slot.js';

type EmitStatePatch = Parameters<PetWorld['emitState']>[0];

/** 内核为 PetWorld 提供的全部能力；世界对象本身只做转发与“过期世界”拦截 */
export interface WorldHost {
  viewport(): PetWorld['viewport'];
  prefs(): PetWorld['prefs'];
  menuOpened(): boolean;
  choosing(slot: Slot): boolean;
  now(): number;
  wallNow(): number;
  localHour(): number;
  snapshot(): PageSnapshot;
  peersOf(slot: Slot): ReadonlyArray<PetPeerInfo>;
  locale(): string;
  /** optional：宠物自己的话，放哪儿都压着正文时可以不显示（见 BubbleRenderPayload.optional）；key：说的是词典里哪一句 */
  showBubble(slot: Slot, x: number, y: number, text: string, icon: string | undefined, durationMs: number, optional?: boolean, prompted?: boolean, counts?: boolean, key?: string): void;
  hideBubble(slot: Slot): void;
  requestFrameRate(slot: Slot, tier: FrameTier): void;
  emitState(slot: Slot, patch: EmitStatePatch): void;
}

const NORMAL_VERDICT: SafetyVerdict = Object.freeze({ mode: 'normal', avoidRects: Object.freeze([]), allowSkills: true, allowDomEffects: true });
export const DEFAULT_BUBBLE_MS = 3200;

/**
 * 为一次装入构造专属 PetWorld（蓝图 2.1）。generation 在装入时固定：宠物卸载后仍持有的旧世界引用，
 * 其写操作一律静默失效，不会影响同槽位的新宠物。
 */
export function createWorld(host: WorldHost, slot: Slot, meta: PetMeta): PetWorld {
  const gen = slot.generation;
  const current = (): boolean => slot.generation === gen;
  const surfaces = slot.surfaces;
  const sandbox = slot.sandbox;
  const storage = slot.storage;
  const audio = slot.audio;
  if (!surfaces || !sandbox || !storage || !audio) throw new Error('slot resources not ready');
  const t = (key: string, params?: Readonly<Record<string, string | number>>): string =>
    petTranslate(meta.locales, host.locale(), meta.defaultLocale, key, params) ?? MISSING_TEXT_ICON;
  // 同一键连续两次不重复同一条变体（变体 ≥ 2 时）
  const lastPick = new Map<string, number>();
  const line = (key: string, params?: Readonly<Record<string, string | number>>): string =>
    petLine(meta.locales, host.locale(), meta.defaultLocale, key, (n) => {
      const prev = lastPick.get(key);
      let i = Math.floor(Math.random() * n);
      if (n > 1 && i === prev) i = (i + 1 + Math.floor(Math.random() * (n - 1))) % n;
      lastPick.set(key, i);
      return i;
    }, params) ?? MISSING_TEXT_ICON;
  return {
    slotId: slot.id,
    variant: slot.mountVariant ?? undefined,
    get surfaces() {
      return slot.surfaces ?? surfaces;
    },
    get viewport() {
      return host.viewport();
    },
    clock: { now: () => host.now(), localHour: () => host.localHour(), wallNow: () => host.wallNow() },
    get prefs() {
      return host.prefs();
    },
    get menuOpened() {
      return host.menuOpened();
    },
    get choosing() {
      return host.choosing(slot);
    },
    get safety() {
      return slot.verdict ?? NORMAL_VERDICT;
    },
    getSnapshot: () => host.snapshot(),
    getPeers: () => host.peersOf(slot),
    domSandbox: sandbox,
    storage,
    audio,
    bubble: {
      show(anchorX, anchorY, opts) {
        if (!current()) return;
        const text = opts.key !== undefined ? line(opts.key, opts.params) : opts.text ?? '';
        if (text === '' && opts.icon === undefined) return;
        host.showBubble(slot, anchorX, anchorY, text, opts.icon, opts.durationMs ?? DEFAULT_BUBBLE_MS, opts.optional === true, opts.asked === true, opts.asked !== true, opts.key);
      },
      hide() {
        if (current()) host.hideBubble(slot);
      },
    },
    i18n: { t, getLocale: () => host.locale() },
    onFlush(handler) {
      if (!current()) return () => undefined;
      slot.flushHandlers.add(handler);
      return () => {
        slot.flushHandlers.delete(handler);
      };
    },
    requestFrameRate(mode) {
      if (current()) host.requestFrameRate(slot, mode);
    },
    emitState(patch) {
      if (current()) host.emitState(slot, patch);
    },
  };
}
