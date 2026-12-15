import type {
  BrainDecision,
  LocomotionSnapshot,
  PetDirectorCommand,
  PetInspectState,
  PetMeta,
  PetModule,
  PetStance,
  PetWorld,
  Rect2D,
  StageInteractionEvent,
} from '@pawge/contracts';
import { DUMMY_CHARACTER, DUMMY_META } from './character.js';
import { BoxLocomotion } from './locomotion.js';
import { BoxMind } from './mind.js';
import { BoxPipeline } from './pipeline.js';
import { BoxPuppet } from './puppet.js';

type MindOut = ReturnType<BoxMind['step']>;

/** 安全模式对应的强制姿态（蓝图 7.2）：灰盒是完全自治宠物，靠 safetyAck 证明已进入该模式 */
const SAFETY_POSE: Readonly<Partial<Record<PetWorld['safety']['mode'], { readonly pose: string; readonly expression: string }>>> = {
  avertGaze: { pose: 'coverEyes', expression: 'shy' },
  yieldModal: { pose: 'turnAway', expression: 'neutral' },
  quiet: { pose: 'sit', expression: 'sleepy' },
};

function overlaps(a: Rect2D, b: Rect2D): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/**
 * 灰盒宠物（蓝图 2.3 第 3 条、2.5.1、10 阶段 0）：用四个纯代码插拔件手工粘合成 PetModule。
 * 它只依赖契约，用来证明 Puppet ⊥ Locomotion ⊥ Mind ⊥ RenderPipeline 的接口可以独立实现、独立替换；
 * 没有技能（getSkills 返回空表），技能组装由 kit-skills 的 createModularPet 负责。
 */
export class DummyBoxPet implements PetModule {
  readonly meta: PetMeta = DUMMY_META;
  readonly variants: PetModule['variants'] = DUMMY_CHARACTER.variants;
  readonly activeVariant: string = DUMMY_CHARACTER.defaultVariant;

  readonly #puppet = new BoxPuppet({ character: DUMMY_CHARACTER });
  readonly #loco = new BoxLocomotion({ heightPx: DUMMY_CHARACTER.heightPx });
  readonly #mind = new BoxMind();
  readonly #pipeline = new BoxPipeline();
  #unsubscribeFlush: (() => void) | null = null;
  #ls: LocomotionSnapshot | null = null;
  #wasAirborne = false;
  #landTimer = 0;
  #pose: { pose: string; expression: string | null; remaining: number } | null = null;
  #peekTimer = 0;
  #sleeping = false;
  #mindOut: MindOut | null = null;
  #intent = 'settle';
  #lastFrameRate: 'active' | 'idle' | 'sleep' | null = null;

  async mount(world: PetWorld): Promise<void> {
    this.#pipeline.mount(world.surfaces, world.viewport); // 2D 管线，gl 恒为 null
    this.#puppet.mount(world.viewport);
    this.#mind.restoreMemory(await world.storage.readState<unknown>(), world.clock.now());
    this.#loco.spawn(world.getSnapshot(), world.getPeers(), world.viewport);
    this.#ls = this.#loco.getState();
    this.#unsubscribeFlush = world.onFlush(() => world.storage.writeState(this.#mind.serializeMemory(world.clock.now())));
  }

  update(dt: number, world: PetWorld): void {
    const snapshot = world.getSnapshot();
    const peers = world.getPeers();
    const viewport = world.viewport;
    const safety = world.safety;
    const prev = this.#ls ?? this.#loco.getState();
    const forced = SAFETY_POSE[safety.mode];

    // 1. 大脑：安全裁决先于大脑（蓝图 7.2）；被拎起或被强制姿态时不做新决定
    const mind = this.#mind.step(dt, { snapshot, loco: prev, peers, localHour: world.clock.localHour(), reducedMotion: viewport.reducedMotion, availableSkills: [] });
    this.#mindOut = mind;
    if (mind.decision && !forced && prev.stance !== 'dragged') this.#apply(mind.decision, snapshot);
    if (safety.avoidRects.length > 0) this.#avoid(safety.avoidRects, viewport.width);

    // 2. 运动
    const ls = this.#loco.step(dt, snapshot, peers, viewport);
    this.#ls = ls;
    if (this.#wasAirborne && ls.stance === 'grounded') {
      this.#landTimer = 0.18;
      this.#puppet.triggerImpulse('land', Math.min(1, Math.abs(prev.vy) / 900));
    }
    this.#wasAirborne = ls.stance === 'airborne';
    this.#landTimer = Math.max(0, this.#landTimer - dt);
    if (this.#peekTimer > 0) {
      this.#peekTimer -= dt;
      if (this.#peekTimer <= 0) this.#loco.exitPeek();
    }
    if (this.#pose) {
      this.#pose.remaining -= dt;
      if (this.#pose.remaining <= 0) this.#pose = null;
    }

    // 3. 姿态解析
    const resolved = this.#resolvePose(ls, forced);
    const expression = forced?.expression ?? this.#pose?.expression ?? mind.expression;

    // 4. 躯体与合成
    this.#puppet.step(dt, {
      x: ls.x,
      y: ls.y,
      vx: ls.vx,
      vy: ls.vy,
      facing: ls.facing,
      pose: resolved,
      gaitPhase: ls.gaitPhase,
      expression,
      gazeTarget: safety.mode === 'avertGaze' ? null : snapshot.signals.pointer.insideViewport ? { x: snapshot.signals.pointer.x, y: snapshot.signals.pointer.y } : null,
      blinkMode: mind.blinkMode,
      chainMoodScale: mind.chainMoodScale,
      paletteOverride: null,
      squashStretch: ls.squashStretch,
      groundDistancePx: ls.groundDistancePx,
    });
    this.#pipeline.render({ puppet: this.#puppet, loco: ls, snapshot, decals: [], props: [], viewport });

    // 5. 帧率档与状态上报
    const rate = this.#sleeping ? 'sleep' : ls.stance === 'grounded' && Math.abs(ls.vx) < 1 && !ls.inTransit ? 'idle' : 'active';
    if (rate !== this.#lastFrameRate) {
      this.#lastFrameRate = rate;
      world.requestFrameRate(rate);
    }
    const stance: PetStance = this.#sleeping && ls.stance === 'grounded' ? 'sleeping' : ls.stance;
    world.emitState({
      action: resolved,
      expression,
      stance,
      anchorPlatformId: ls.anchorPlatformId,
      intent: this.#intent,
      x: ls.x,
      y: ls.y,
      facing: ls.facing,
      safetyAck: safety.mode,
    });
  }

  onResize(viewport: PetWorld['viewport']): void {
    this.#puppet.resize(viewport);
  }

  onInteraction(event: StageInteractionEvent, world: PetWorld): void {
    const ls = this.#ls ?? this.#loco.getState();
    this.#mind.onInteraction(event, ls);
    this.#sleeping = false;
    switch (event.type) {
      case 'tap':
        this.#puppet.triggerImpulse('poke', 0.7);
        break;
      case 'doubleTap':
        this.#puppet.triggerImpulse('startle', 1);
        if (ls.stance === 'grounded') this.#loco.hop();
        break;
      case 'pet':
        this.#puppet.triggerImpulse('pet', event.intensity);
        break;
      case 'grabStart':
        this.#pose = null;
        this.#loco.beginDrag(event.x, event.y);
        break;
      case 'dragMove':
        this.#loco.moveDrag(event.x, event.y);
        break;
      case 'throwRelease':
        this.#loco.releaseDrag(event.vx, event.vy);
        if (Math.hypot(event.vx, event.vy) > 1200) this.#say(world, 'line.thrown.dizzy', 1800);
        break;
      default:
        break;
    }
  }

  onDirectorCommand(cmd: PetDirectorCommand, world: PetWorld): boolean {
    switch (cmd.type) {
      case 'goToPoint':
        this.#intent = 'director';
        return this.#loco.moveToPoint(cmd.x);
      case 'goToPlatform':
        this.#intent = 'director';
        return this.#loco.navigateToPlatform(cmd.targetId);
      case 'say':
        this.#say(world, cmd.textOrKey, cmd.durationMs);
        if (cmd.expression !== undefined) this.#pose = { pose: 'idle', expression: cmd.expression, remaining: (cmd.durationMs ?? 2500) / 1000 };
        return true;
      case 'hostCue':
        this.#mind.onHostCue(cmd.cueId, cmd.targetId);
        return true;
      case 'rest':
        return this.#rest(cmd.asleep);
      case 'castSkill':
      case 'roamExit':
      case 'roamEnter':
        return false;
    }
  }

  getSkills(): [] {
    return [];
  }

  getSkillStates(): [] {
    return [];
  }

  onResetMemory(): void {
    this.#mind.resetMemory();
  }

  getInspectState(): PetInspectState {
    const ls = this.#ls ?? this.#loco.getState();
    const inspect = this.#mindOut?.inspect ?? { action: 'idle', expression: 'neutral' };
    return { ...inspect, stance: ls.stance, position: { x: ls.x, y: ls.y, facing: ls.facing }, activeSkill: null };
  }

  hitTest(x: number, y: number): boolean {
    return this.#puppet.hitTest(x, y);
  }

  getBounds(): Rect2D | null {
    return this.#puppet.getBounds();
  }

  getPaintBounds(): Rect2D | null {
    return this.#puppet.getPaintBounds();
  }

  unmount(): void {
    this.#unsubscribeFlush?.();
    this.#unsubscribeFlush = null;
    this.#pipeline.dispose();
    this.#puppet.dispose();
  }

  #apply(decision: BrainDecision, snapshot: ReturnType<PetWorld['getSnapshot']>): void {
    this.#intent = decision.type;
    this.#sleeping = false;
    switch (decision.type) {
      case 'pose':
        this.#pose = { pose: decision.pose, expression: decision.expression, remaining: decision.durationSec };
        break;
      case 'navigate':
        this.#pose = null;
        this.#loco.navigateToPlatform(decision.targetPlatformId);
        break;
      case 'wanderPlatform': {
        this.#pose = null;
        const anchor = this.#ls?.anchorPlatformId ?? null;
        const seg = anchor === null ? undefined : snapshot.platforms.find((p) => p.id === anchor)?.walkableSegments[0];
        if (seg) this.#loco.moveToPoint(seg[0] + (seg[1] - seg[0]) * decision.offsetRatio, { speed: decision.speed });
        break;
      }
      case 'peek':
        if (this.#loco.enterPeek(decision.occluderId)) this.#peekTimer = decision.durationSec;
        break;
      case 'castSkill':
        break; // 灰盒没有技能
      case 'sleep':
        this.#pose = { pose: 'sleep', expression: 'sleepy', remaining: 30 };
        this.#sleeping = true;
        break;
    }
  }

  /** 菜单“睡觉 / 叫醒”（蓝图 3.2）：睡下一直睡到被叫醒或大脑下一次决策 */
  #rest(asleep: boolean): boolean {
    if (asleep) {
      this.#intent = 'sleep';
      this.#pose = { pose: 'sleep', expression: 'sleepy', remaining: 600 };
      this.#sleeping = true;
    } else {
      this.#sleeping = false;
      this.#pose = { pose: 'stretch', expression: 'sleepy', remaining: 1.2 };
    }
    return true;
  }

  /** 若躯体压在必须远离的区域上，走向视口中离它更远的一侧 */
  #avoid(rects: ReadonlyArray<Rect2D>, width: number): void {
    const b = this.#puppet.getBounds();
    const ls = this.#ls;
    if (!b || !ls || ls.inTransit || ls.stance !== 'grounded') return;
    const hit = rects.find((r) => overlaps(r, b));
    if (!hit) return;
    const left = hit.x - b.width;
    const right = hit.x + hit.width + b.width;
    this.#loco.moveToPoint(left > 0 && (ls.x < hit.x + hit.width / 2 || right > width) ? left : right, { speed: 'run' });
  }

  #resolvePose(ls: LocomotionSnapshot, forced: { readonly pose: string } | undefined): string {
    if (ls.stance === 'dragged') return 'dragged';
    if (ls.stance === 'climbing') return 'climb';
    if (ls.stance === 'airborne') return Math.hypot(ls.vx, ls.vy) > 1200 ? 'thrown' : ls.vy < 0 ? 'jump' : 'fall';
    if (this.#landTimer > 0) return 'land';
    if (forced) return forced.pose;
    if (ls.peekOccluderId !== null) return 'peek';
    if (Math.abs(ls.vx) > 150) return 'run';
    if (Math.abs(ls.vx) > 5) return 'walk';
    return this.#pose?.pose ?? 'idle';
  }

  #say(world: PetWorld, textOrKey: string, durationMs?: number): void {
    const b = this.#puppet.getBounds();
    if (!b) return;
    const known = Object.hasOwn(DUMMY_META.locales?.[DUMMY_META.defaultLocale] ?? {}, textOrKey);
    world.bubble.show(b.x + b.width / 2, b.y, known ? { key: textOrKey, durationMs } : { text: textOrKey, durationMs });
  }
}

/** 工厂：每次返回全新实例（内核按槽位创建） */
export function createDummyBox(): DummyBoxPet {
  return new DummyBoxPet();
}
