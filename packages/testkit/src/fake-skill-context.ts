import type {
  ContactMarker,
  EffectTier,
  EntityId,
  LocomotionAdapter,
  LocomotionSnapshot,
  MaterialResponse,
  PuppetAdapter,
  PuppetCapabilities,
  SkillExecutionContext,
  SkillRenderLayer,
  WorldDecalSpec,
} from '@pawge/contracts';
import { CONTACT_MARKERS, CORE_EXPRESSIONS, CORE_POSES } from '@pawge/vocab';
import type { FakeWorld } from './fake-world.js';

/**
 * 技能执行上下文替身：时间只在 pump() 时前进，便于在任意模拟时刻中止技能并断言零残留。
 * 运动与躯体替身“到位即到达”“一请求标记就发出”，让技能协程不依赖真实物理即可走完全程。
 */
export interface FakeSkillContext {
  readonly ctx: SkillExecutionContext;
  readonly controller: AbortController;
  readonly stages: string[];
  readonly poses: Array<{ readonly pose: string; readonly expression?: string | undefined }>;
  readonly liveLayers: Set<SkillRenderLayer>;
  readonly decals: WorldDecalSpec[];
  readonly palette: Array<readonly [number, number, number] | null>;
  /** 推进模拟时间并让到期的等待恢复 */
  pump(dtSec: number): Promise<void>;
}

export interface FakeSkillContextOptions {
  readonly allowedTier?: EffectTier | undefined;
  readonly targetPlatformId?: EntityId | null | undefined;
  readonly origin?: 'auto' | 'user' | undefined;
  readonly response?: MaterialResponse | null | undefined;
}

export function createFakeLocomotion(fw: FakeWorld): LocomotionAdapter & { readonly log: string[] } {
  const log: string[] = [];
  let state: LocomotionSnapshot = {
    x: 200,
    y: fw.snapshot.viewport.height,
    vx: 0,
    vy: 0,
    facing: 1,
    gaitPhase: 0,
    stance: 'grounded',
    groundDistancePx: 0,
    anchorPlatformId: null,
    scrollParentId: null,
    peekOccluderId: null,
    inTransit: false,
    offscreenDurationSec: 0,
    squashStretch: { sx: 1, sy: 1, tiltRad: 0 },
  };
  return {
    log,
    spawn() {
      log.push('spawn');
    },
    getState: () => state,
    moveToPoint(x) {
      log.push(`moveToPoint:${String(x)}`);
      state = { ...state, x };
      return true;
    },
    navigateToPlatform(id) {
      log.push(`navigate:${id}`);
      const p = fw.snapshot.platforms.find((q) => q.id === id);
      if (!p) return false;
      state = { ...state, x: p.rect.x + p.rect.width / 2, y: p.rect.y, anchorPlatformId: id };
      return true;
    },
    enterPeek(id) {
      log.push(`peek:${id}`);
      state = { ...state, peekOccluderId: id };
      return true;
    },
    exitPeek() {
      state = { ...state, peekOccluderId: null };
    },
    hop() {
      log.push('hop');
    },
    beginDrag() {
      state = { ...state, stance: 'dragged' };
    },
    moveDrag(x, y) {
      state = { ...state, x, y };
    },
    releaseDrag() {
      state = { ...state, stance: 'grounded' };
    },
    abortTransit() {
      log.push('abortTransit');
    },
    step: () => state,
  };
}

export function createFakePuppet(): PuppetAdapter & { readonly impulses: string[]; emit(m: ContactMarker): void } {
  const listeners = new Set<(m: ContactMarker) => void>();
  const impulses: string[] = [];
  const capabilities: PuppetCapabilities = { poses: CORE_POSES, expressions: CORE_EXPRESSIONS, markers: CONTACT_MARKERS, turn: 'flip', paletteOverride: true };
  return {
    capabilities,
    impulses,
    emit(m) {
      for (const l of listeners) l(m);
    },
    mount: () => undefined,
    resize: () => undefined,
    triggerImpulse(kind) {
      impulses.push(kind);
    },
    step: () => undefined,
    render2D: () => undefined,
    hitTest: () => false,
    getBounds: () => ({ x: 180, y: 720, width: 40, height: 72 }),
    getPaintBounds: () => ({ x: 170, y: 710, width: 60, height: 92 }),
    onMarker(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    dispose: () => listeners.clear(),
  };
}

export function createFakeSkillContext(fw: FakeWorld, opts: FakeSkillContextOptions = {}): FakeSkillContext {
  const controller = new AbortController();
  const stages: string[] = [];
  const poses: FakeSkillContext['poses'] = [];
  const liveLayers = new Set<SkillRenderLayer>();
  const decals: WorldDecalSpec[] = [];
  const palette: FakeSkillContext['palette'] = [];
  const locomotion = createFakeLocomotion(fw);
  const puppet = createFakePuppet();
  let simMs = 0;
  const waiters: Array<{ at: number; resolve: () => void }> = [];
  const markerWaiters: Array<{ marker: ContactMarker; at: number; resolve: (ok: boolean) => void }> = [];

  const settleOnAbort = (): void => {
    for (const w of waiters.splice(0)) w.resolve();
    for (const w of markerWaiters.splice(0)) w.resolve(false);
  };
  controller.signal.addEventListener('abort', settleOnAbort, { once: true });

  const ctx: SkillExecutionContext = {
    signal: controller.signal,
    world: fw.world,
    locomotion,
    puppet,
    targetPlatformId: opts.targetPlatformId ?? null,
    origin: opts.origin ?? 'auto',
    response: opts.response ?? null,
    allowedTier: opts.allowedTier ?? 'proxy',
    setStage(stage) {
      stages.push(stage);
    },
    setPoseAndExpr(pose, expression) {
      poses.push({ pose, expression });
    },
    setPaletteOverride(rgb) {
      palette.push(rgb);
    },
    registerRenderLayer(layer) {
      liveLayers.add(layer);
      return () => liveLayers.delete(layer);
    },
    spawnDecal(decal) {
      decals.push(decal);
      return () => {
        const i = decals.indexOf(decal);
        if (i >= 0) decals.splice(i, 1);
      };
    },
    waitSeconds(sec) {
      if (controller.signal.aborted) return Promise.resolve();
      return new Promise<void>((resolve) => waiters.push({ at: simMs + sec * 1000, resolve }));
    },
    waitUntilArrived() {
      return Promise.resolve(!controller.signal.aborted);
    },
    waitForMarker(marker) {
      if (controller.signal.aborted) return Promise.resolve(false);
      // 替身躯体在下一次 pump 时发出被等待的标记（模拟“动作播放到接触帧”）
      return new Promise<boolean>((resolve) => markerWaiters.push({ marker, at: simMs + 100, resolve }));
    },
  };

  return {
    ctx,
    controller,
    stages,
    poses,
    liveLayers,
    decals,
    palette,
    async pump(dtSec) {
      simMs += dtSec * 1000;
      fw.advance(dtSec);
      for (const w of waiters.filter((x) => x.at <= simMs)) {
        waiters.splice(waiters.indexOf(w), 1);
        w.resolve();
      }
      for (const w of markerWaiters.filter((x) => x.at <= simMs)) {
        markerWaiters.splice(markerWaiters.indexOf(w), 1);
        puppet.emit(w.marker);
        w.resolve(true);
      }
      for (let i = 0; i < 5; i++) await Promise.resolve();
    },
  };
}
