export type BuiltinPoseName =
  | 'stand' | 'sit' | 'sleep_enter' | 'sleep' | 'sleep_wake' | 'drag'
  | 'climb' | 'jump' | 'fall' | 'land' | 'toss' | 'peek'
  | 'read' | 'yawn_stretch' | 'look_around' | 'flutter' | 'happy_hop' | 'startle' | 'wave'
  | 'groom_enter' | 'groom' | 'groom_exit'
  | 'eat_enter' | 'eat' | 'eat_exit'
  | 'bounce_enter' | 'bounce' | 'bounce_exit'
  | 'pounce_enter' | 'pounce' | 'pounce_exit'
  | 'cast_enter' | 'cast' | 'cast_exit'
  | 'climb_edge' | 'climb_hold' | 'climb_crest' | 'cover_eyes';

export type BuiltinExpressionName =
  | 'neutral' | 'happy' | 'sad' | 'angry' | 'surprised'
  | 'sleepy' | 'shy' | 'dizzy' | 'smug' | 'thinking' | 'content';

export type GazeSource = 'suppressed' | 'forward' | 'pose' | 'manual' | 'mouse';

export type SkillElement =
  | 'fire' | 'water' | 'electric' | 'ice' | 'wind'
  | 'shadow' | 'light' | 'gravity' | 'sound' | 'data';

export type MaterialName =
  | 'paper' | 'wood' | 'stone' | 'metal' | 'glass' | 'water' | 'ice'
  | 'plant' | 'cloth' | 'plastic' | 'rubber' | 'data' | 'light' | 'shadow';

export type EffectPrimitiveKind =
  | 'shake' | 'grow' | 'attract' | 'glow' | 'freeze' | 'pixelate'
  | 'burst' | 'ripple' | 'bloom' | 'burn' | 'shock' | 'shadow-stretch' | 'sparkle';

export type SkillEffectsMode = 'real' | 'visual' | 'off';
export type SkillFrequency = 'low' | 'normal' | 'high';

export interface MaterialProps {
  flammable: number;
  conductive: number;
  fragile: number;
  buoyant: number;
  magnetic: number;
  edible: number;
  living: number;
}

export interface MaterialGuess {
  material: MaterialName | string;
  confidence: number;
  props: MaterialProps;
}

export interface EffectDef {
  kind: EffectPrimitiveKind;
  power: number;
  durationMs: number;
  delayMs?: number;
  layer: 'body' | 'overlay';
}

export interface SkillDef {
  id: string;
  name: { en: string; 'zh-CN': string };
  element: SkillElement;
  power: number;
  cooldownMs: number;
  pose: string;
  weight?: number;
  line: { en: string; 'zh-CN': string };
  particle: { color: string; shape?: string; count?: number };
  effects: Array<{ kind: EffectPrimitiveKind; power?: number; durationMs?: number; delayMs?: number }>;
  targetPreference?: { materials?: string[]; platformKinds?: PlatformKind[] };
}

export interface OnSkillPayload {
  skillId: string;
  element: SkillElement;
  targetMaterial: string;
  confidence: number;
  chained: boolean;
}

export interface PetPack {
  id: string;
  name: string;
  description?: string;
  referenceImage?: string;
  viewBox: { width: number; height: number; originX: number; originY: number };
  palette: {
    body: string;
    bodyShade?: string;
    stroke: string;
    strokeWidth: number;
    accent?: string;
    accentDark?: string;
    blush?: string;
  };
  rig: Record<string, any>;
  chains?: Record<string, any>;
  parts: Record<string, any[]>;
  expressions: Array<Record<string, any>>;
  supportedPoses?: string[];
  materialBias?: Record<string, number>;
  skills?: SkillDef[];
}

export interface PetTelemetry {
  pose: string;
  speed: number;
  facing: -1 | 1;
  expression: string;
  turn: number;
  eyesSuppressed: boolean;
  gazeSource: GazeSource;
  fps: number;
}

export interface PetEvent {
  ts: Date;
  layer: string;
  action: string;
  detail: string;
}

export declare class SpringValue {
  value: number;
  target: number;
  velocity: number;
  stiffness: number;
  damping: number;
  constructor(initial?: number, stiffness?: number, damping?: number);
  step(dt: number): number;
  impulse(dv: number): void;
  snap(val: number): void;
}

export interface PhysicsChainConfig {
  segments?: number;
  segmentLength?: number;
  gravity?: number;
  damping?: number;
  windScale?: number;
  waveAmp?: number;
  waveFreq?: number;
  restAngle?: number;
  restOffsets?: Array<{ x: number; y: number }> | null;
  restStiffness?: number;
}

export declare class PhysicsChain {
  segments: number;
  segmentLength: number;
  gravity: number;
  damping: number;
  windScale: number;
  waveAmp: number;
  waveFreq: number;
  restAngle: number;
  restOffsets: Array<{ x: number; y: number }> | null;
  restStiffness: number;
  points: Array<{ x: number; y: number; prevX: number; prevY: number }>;
  constructor(config?: PhysicsChainConfig);
  reset(anchorX: number, anchorY: number): void;
  update(dt: number, anchorX: number, anchorY: number, forces?: Record<string, any>): void;
}

export declare class SvgPuppetRenderer {
  constructor();
  mount(container: HTMLElement, petPack: PetPack): void;
  render(frame: Record<string, any>): void;
  destroy(): void;
}

export declare class PetPuppetEngine {
  constructor(container: HTMLElement | Record<string, any>, renderer: SvgPuppetRenderer | Record<string, any>, petPack: PetPack);
  start(): this;
  stop(): this;
  destroy(): void;
  step(dt: number): void;

  setPose(pose: BuiltinPoseName | (string & {}) | number, opts?: { immediate?: boolean }): this;
  sleep(): this;
  wake(): this;
  getState(): {
    petId: string | null;
    pose: string;
    speed: number;
    facing: -1 | 1;
    expression: string;
    lookX: number;
    lookY: number;
    gazeMode: 'auto' | 'manual';
    backdropMode: 'light' | 'dark';
    paused: boolean;
    timeScale: number;
  };
  setSpeed(speed: number): this;
  setFacing(facing: -1 | 1): this;
  setManualTurn(turn: number | null): this;
  setLandingImpact(impact: number): this;
  triggerLand(impact?: number): this;
  setVelocity(vx: number, vy: number): this;

  setExpression(expr: BuiltinExpressionName | (string & {}) | number): this;
  setBlushOverride(blush: number | null): this;

  setGazeMode(mode: 'auto' | 'manual'): this;
  setLook(x: number, y: number): this;
  setBlinkSpeed(mode: 'fast' | 'normal' | 'slow' | number): this;
  triggerBlink(): this;
  triggerDoubleBlink(): this;

  triggerInteract(type?: 'poke' | 'pet' | (string & {})): this;
  setAmbientWind(wind: number): this;
  setPhysicsConfig(chainId: string, patch: { restStiffness?: number; damping?: number; gravity?: number; waveAmp?: number }): this;

  setTimeScale(scale: number): this;
  setPaused(paused: boolean): this;
  setDebugOverlay(enabled: boolean): this;
  setBackdropMode(mode: 'light' | 'dark'): this;
  onEvent(cb: (evt: PetEvent) => void): () => void;
  getTelemetry(): PetTelemetry;

  loadPet(petPack: PetPack): this;
  registerPose(name: string, updaterFn: (ctx: any, out: any) => void, index?: number, label?: string): this;
  registerExpression(name: string, config: Record<string, any>, index?: number): this;
  registerInteract(name: string, updaterFn: (progress: number, out: any) => void, duration?: number): this;
  getRegisteredPoses(): Array<{ index: number; name: string; label: string }>;
  getRegisteredExpressions(): Array<{ index: number; name: string; label: string }>;
  getChainIds(): string[];
}

export type PlatformKind = 'heading' | 'image' | 'button' | 'code' | 'quote' | 'card' | 'table' | 'nav';
export type RestrictedZoneKind = 'password' | 'payment' | 'captcha';

export interface DetectedPlatform {
  id: string;
  kind: PlatformKind;
  kindLabel: string;
  el: HTMLElement;
  docLeft: number;
  docTop: number;
  width: number;
  height: number;
  standMinOffset: number;
  standMaxOffset: number;
  tightDeltaX: number;
  tightDeltaY: number;
  isDark: boolean;
  materialGuess?: MaterialGuess;
}

export interface RestrictedZone {
  id: string;
  kind: RestrictedZoneKind;
  label: string;
  el: HTMLElement;
  docLeft: number;
  docTop: number;
  width: number;
  height: number;
}

export interface ViewportRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export interface PagePerceptionOptions {
  root?: HTMLElement | null;
  minPlatformWidth?: number;
  minHeadroomY?: number;
}

export declare class PagePerception {
  root: HTMLElement | null;
  minPlatformWidth: number;
  minHeadroomY: number;
  platforms: DetectedPlatform[];
  restrictedZones: RestrictedZone[];
  constructor(options?: PagePerceptionOptions);
  onUpdate(cb: (perception: PagePerception) => void): () => void;
  scan(): this;
  observe(): this;
  scheduleScan(): void;
  getPlatformByEl(el: Element): DetectedPlatform | undefined;
  getViewportRect(item: { docLeft: number; docTop: number; width: number; height: number; el?: Element; tightDeltaX?: number; tightDeltaY?: number }, liveRead?: boolean): ViewportRect | null;
  isPointBlocked(vpX: number, vpY: number, padX?: number, padY?: number): boolean;
  isVerticalSegmentBlocked(vpX: number, vpY1: number, vpY2: number, padX?: number, padY?: number): boolean;
  isHorizontalSegmentBlocked(vpX1: number, vpX2: number, vpY: number, padX?: number, padY?: number): boolean;
  isClimbablePlatform(platOrEl: DetectedPlatform | Element | null): boolean;
  destroy(): void;
}

export type WalkerMode = 'ground' | 'platform' | 'climb' | 'drag' | 'air' | 'jump';
export type BrainStateName =
  | 'paused'
  | 'ground_idle'
  | 'ground_walk'
  | 'visiting_jump'
  | 'visiting_climb'
  | 'platform_stay'
  | 'leaving_plat'
  | 'going_to_sleep'
  | 'sleeping'
  | 'yielding_form'
  | 'yielding_modal'
  | 'casting_skill';

export interface WalkerSnapshot {
  mode: WalkerMode;
  feetX: number;
  feetY: number;
  platformId: string | null;
  platformKind: PlatformKind | null;
  platformLabel: string | null;
  walkingOffEdge: boolean;
  climbPhase: string | null;
  climbDir: number;
  climbSide: 'left' | 'right' | null;
}

export interface PawgeStateSnapshot extends WalkerSnapshot {
  brainState: BrainStateName | null;
  brainDetail: string | null;
}

export type PawgeSpawnOption =
  | 'bottom-right'
  | 'bottom-left'
  | 'bottom-center'
  | 'left'
  | 'center'
  | {
      side?: 'left' | 'center' | 'right';
      x?: number;
      y?: number;
      facing?: -1 | 1;
    };

export declare class PageWalker {
  mode: WalkerMode;
  feetX: number;
  feetY: number;
  facing: -1 | 1;
  anchorPlatform: DetectedPlatform | null;
  walkingOffEdge: boolean;
  constructor(options: {
    slotEl: HTMLElement;
    pet: PetPuppetEngine;
    petPack: PetPack;
    perception: PagePerception;
    autoPatrol?: boolean;
    spawn?: PawgeSpawnOption;
    onUserInteract?: ((evt: { phase: 'start' | 'end'; type: 'drag' | 'click' }) => void) | null;
    onStateChange?: ((snap: WalkerSnapshot) => void) | null;
  });
  getSnapshot(): WalkerSnapshot;
  isBusy(): boolean;
  setAutoPatrol(enabled: boolean): void;
  cancelWalk(): void;
  walkToGroundX(targetX: number, speed?: number): boolean;
  walkOnPlatformTo(offsetX: number, speed?: number): boolean;
  goToPlatform(target: PlatformKind | DetectedPlatform | Element | string, opts?: Record<string, any>): boolean;
  hopNearestLowPlatform(): boolean;
  walkOffEdge(preferredDir?: -1 | 1 | null): boolean;
  returnToGround(): boolean;
  climbToPlatform(target: PlatformKind | DetectedPlatform | Element | string, opts?: Record<string, any>): boolean;
  climbDownFromPlatform(preferredSide?: 'left' | 'right' | null, opts?: { allowScroll?: boolean }): boolean;
  canClimbToPlatform(target: PlatformKind | DetectedPlatform | Element | string, preferredSide?: 'left' | 'right' | null): boolean;
  canClimbDownFromPlatform(preferredSide?: 'left' | 'right' | null): boolean;
  pauseClimb(durationSec?: number): boolean;
  resumeClimb(dir?: -1 | 1 | null): boolean;
  reverseClimb(): boolean;
  abortClimbApproach(): void;
  start(): void;
  destroy(): void;
}

export interface BrainDecisionContext {
  perception: {
    viewport: {
      vw: number;
      vh: number;
      scrollX: number;
      scrollY: number;
      minGroundX: number;
      maxGroundX: number;
      groundY: number;
    };
    platforms: Array<{
      id: string;
      kind: PlatformKind | (string & {});
      kindLabel: string;
      docTop: number;
      rect: ViewportRect;
      inViewport: boolean;
      climbable: boolean;
      recentVisits: number;
    }>;
    restrictedZones: Array<{
      id: string;
      kind: RestrictedZoneKind;
      docLeft: number;
      docTop: number;
      width: number;
      height: number;
    }>;
    inputExclusions: Array<{
      docLeft: number;
      docTop: number;
      width: number;
      height: number;
    }>;
  };
  pet: {
    mode: WalkerMode;
    feetX: number;
    feetY: number;
    facing: -1 | 1;
    pose: string;
    expression: string;
    energy: number;
    recentPlatforms: string[];
    recentActions: string[];
  };
  userActivity: {
    idleSec: number;
    formActive: boolean;
    formSensitive: boolean;
    sensitiveKind: RestrictedZoneKind | 'input' | null;
    localHour: number;
  };
}

export type BrainDecisionIntent =
  | { type: 'walk_ground'; targetX: number; speed?: number; expression?: string; reason?: string }
  | { type: 'walk_platform'; offsetX: number; speed?: number; expression?: string }
  | { type: 'jump_platform'; platformId: string; preferClimb?: boolean; reason?: string }
  | { type: 'leave_platform'; reason?: string }
  | { type: 'idle_action'; pose: string; expression?: string; durationSec?: number; reason?: string }
  | { type: 'cast_skill'; skillId?: string; platformId?: string };

export declare class BehaviourBrain {
  state: BrainStateName;
  stateDetail: string;
  enabled: boolean;
  autonomy: boolean;
  localHourOverride: number | null;
  decisionProvider: ((context: BrainDecisionContext) => BrainDecisionIntent | null | undefined) | null;
  constructor(options: {
    perception: PagePerception;
    walker: PageWalker;
    pet: PetPuppetEngine;
    onStateChange?: ((state: { state: BrainStateName; detail: string; formFocused: boolean; elapsedSec: number }) => void) | null;
    autonomy?: boolean;
    getLocalHour?: (() => number) | null;
    decisionProvider?: ((context: BrainDecisionContext) => BrainDecisionIntent | null | undefined) | null;
  });
  setLocalHourOverride(hourOrNull: number | null): this;
  getState(): {
    state: BrainStateName;
    detail: string;
    formFocused: boolean;
    elapsedSec: number;
  };
  getLog(): Array<{ sec: number; state: BrainStateName; action: string; detail: string }>;
  getDecisionContext(): BrainDecisionContext;
  applyDecisionIntent(intent: BrainDecisionIntent | null | undefined): boolean;
  castSkill(skillId?: string | null, explicitTarget?: Element | DetectedPlatform | string | null): boolean;
  notifyUserInteract(phase: 'start' | 'end' | 'scroll_react', type?: 'drag' | 'click' | string): void;
  notifyManualCommand(label?: string, holdSec?: number): void;
  start(): void;
  step(dt: number): void;
  destroy(): void;
}

export declare class PerceptionOverlay {
  visible: boolean;
  activePlatformId: string | null;
  constructor(options: {
    perception: PagePerception;
    hostEl?: HTMLElement;
    onPlatformClick?: ((plat: DetectedPlatform) => void) | null;
  });
  setVisible(flag: boolean): boolean;
  toggle(): boolean;
  setActivePlatformId(id: string | null): void;
  rebuild(): void;
  syncTransforms(): void;
  destroy(): void;
}

export interface PageWorld {
  perception: PagePerception;
  walker: PageWalker;
  brain: BehaviourBrain;
  overlay: PerceptionOverlay;
  castSkill(skillId?: string | null, target?: Element | DetectedPlatform | string | null): boolean;
  destroy(): void;
}

export interface CreatePageWorldOptions {
  slotEl: HTMLElement;
  pet: PetPuppetEngine;
  petPack: PetPack;
  root?: HTMLElement;
  overlayHost?: HTMLElement;
  autonomous?: boolean;
  spawn?: PawgeSpawnOption;
  decisionProvider?: ((context: BrainDecisionContext) => BrainDecisionIntent | null | undefined) | null;
  materialBias?: Record<string, number> | null;
  skills?: boolean;
  speech?: boolean;
  skillFrequency?: SkillFrequency;
  skillEffects?: SkillEffectsMode;
  onSkill?: ((payload: OnSkillPayload) => void) | null;
  onStateChange?: ((snapshot: PawgeStateSnapshot) => void) | null;
}

export interface PawgeMountOptions {
  /** 标准宠物包对象或 `.petpack.json` URL */
  pet: PetPack | string;
  /** 是否开启自主探索/生活，默认 `true` */
  autonomy?: boolean;
  /** 出生位置，默认 `'bottom-right'` */
  spawn?: PawgeSpawnOption;
  /** 舞台宿主元素，默认 `document.body` */
  container?: HTMLElement | null;
  /** 宠物槽位宽高（像素，大于 20 时生效，默认 `116`） */
  size?: number;
  /** 是否启用技能系统，默认 `true` */
  skills?: boolean;
  /** 是否显示施法喊名气泡，默认 `true` */
  speech?: boolean;
  /** 自主施法频率，默认 `'normal'` */
  skillFrequency?: SkillFrequency;
  /** 技能效果模式，默认 `'real'` */
  skillEffects?: SkillEffectsMode;
  /** 技能命中回调 */
  onSkill?: ((payload: OnSkillPayload) => void) | null;
  /** 状态变化回调 */
  onStateChange?: ((snapshot: PawgeStateSnapshot) => void) | null;
}

export interface PawgeHandle {
  readonly pet: PetPuppetEngine | null;
  readonly world: PageWorld | null;
  readonly slotEl: HTMLElement | null;
  readonly ready: Promise<PawgeHandle>;
  readonly destroyed: boolean;
  getState(): WalkerSnapshot | null;
  castSkill(skillId?: string | null, target?: Element | DetectedPlatform | string | null): boolean;
  destroy(): void;
}

export interface PawgeRuntime {
  mount(options: PawgeMountOptions): PawgeHandle;
  getInstances(): PawgeHandle[];
  destroyAll(): void;
  createPetPuppet(container: HTMLElement, petPack: PetPack): PetPuppetEngine;
  createPageWorld(options: CreatePageWorldOptions): PageWorld;
  inferMaterial(el: Element, opts?: { bias?: Record<string, number>; kind?: string }): MaterialGuess;
  registerMaterial(def: { name?: string; id?: string; props?: Partial<MaterialProps> | number[] }): boolean;
  registerSignal(fn: (el: Element, scores: Record<string, number>, ctx: Record<string, any>) => void): boolean;
  resolveReaction(element: SkillElement | string, guess: MaterialGuess, ctx?: Record<string, any>): { effects: EffectDef[]; chain: { element: SkillElement } | null };
  project(fromPt: { x: number; y: number }, toEl: Element, particle?: { color?: string }, callbacks?: { onArrive?: () => void; onAbort?: () => void }): { cancel(): void };
  applyEffects(el: Element, effects: EffectDef[], opts?: Record<string, any>): { cancel(): void };
  PetPuppetEngine: typeof PetPuppetEngine;
  SvgPuppetRenderer: typeof SvgPuppetRenderer;
  SpringValue: typeof SpringValue;
  PhysicsChain: typeof PhysicsChain;
  PagePerception: typeof PagePerception;
  scanPage(options?: PagePerceptionOptions): PagePerception;
  PageWalker: typeof PageWalker;
  BehaviourBrain: typeof BehaviourBrain;
  PerceptionOverlay: typeof PerceptionOverlay;
}

export declare function mount(options: PawgeMountOptions): PawgeHandle;
export declare function getInstances(): PawgeHandle[];
export declare function destroyAll(): void;
export declare function createPetPuppet(container: HTMLElement, petPack: PetPack): PetPuppetEngine;
export declare function createPageWorld(options: CreatePageWorldOptions): PageWorld;
export declare function scanPage(options?: PagePerceptionOptions): PagePerception;
export declare function inferMaterial(el: Element, opts?: { bias?: Record<string, number>; kind?: string }): MaterialGuess;
export declare function registerMaterial(def: { name?: string; id?: string; props?: Partial<MaterialProps> | number[] }): boolean;
export declare function registerSignal(fn: (el: Element, scores: Record<string, number>, ctx: Record<string, any>) => void): boolean;
export declare function resolveReaction(element: SkillElement | string, guess: MaterialGuess, ctx?: Record<string, any>): { effects: EffectDef[]; chain: { element: SkillElement } | null };
export declare function project(fromPt: { x: number; y: number }, toEl: Element, particle?: { color?: string }, callbacks?: { onArrive?: () => void; onAbort?: () => void }): { cancel(): void };
export declare function applyEffects(el: Element, effects: EffectDef[], opts?: Record<string, any>): { cancel(): void };

declare const Pawge: PawgeRuntime;
export default Pawge;

declare global {
  interface Window {
    Pawge?: PawgeRuntime;
  }
}
