export type BuiltinPoseName =
  | 'stand' | 'sit' | 'sleep_enter' | 'sleep' | 'sleep_wake' | 'drag'
  | 'climb' | 'jump' | 'fall' | 'land' | 'toss' | 'peek'
  | 'read' | 'yawn_stretch' | 'look_around' | 'flutter' | 'happy_hop' | 'startle' | 'wave'
  | 'groom_enter' | 'groom' | 'groom_exit'
  | 'eat_enter' | 'eat' | 'eat_exit'
  | 'bounce_enter' | 'bounce' | 'bounce_exit'
  | 'pounce_enter' | 'pounce' | 'pounce_exit'
  | 'climb_edge' | 'climb_hold' | 'climb_crest' | 'cover_eyes'
  | 'cast_enter' | 'cast' | 'cast_exit';

export type BuiltinExpressionName =
  | 'neutral' | 'happy' | 'sad' | 'angry' | 'surprised'
  | 'sleepy' | 'shy' | 'dizzy' | 'smug' | 'thinking' | 'content';

export type GazeSource = 'suppressed' | 'forward' | 'pose' | 'manual' | 'mouse';

export type SkillElement =
  | 'fire' | 'water' | 'electric' | 'ice' | 'wind'
  | 'shadow' | 'light' | 'gravity' | 'sound' | 'data';
export type MaterialName =
  | 'paper' | 'wood' | 'stone' | 'metal' | 'glass' | 'water' | 'ice' | 'plant'
  | 'cloth' | 'plastic' | 'rubber' | 'data' | 'light' | 'shadow';
export type EffectKind =
  | 'shake' | 'grow' | 'attract' | 'glow' | 'freeze' | 'pixelate'
  | 'burst' | 'ripple' | 'bloom' | 'burn' | 'shock' | 'shadow-stretch' | 'sparkle';
export type SkillEffectsMode = 'real' | 'visual' | 'off';
/** Page-interaction skills: the pet does a visible, reversible thing to page content. */
export type PageInteraction =
  | 'highlight' | 'dog-ear' | 'stamp' | 'pluck-glyph' | 'magnify' | 'bookmark-tie'
  | 'tap-ripple' | 'underline' | 'corner-fold';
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
  material: MaterialName | (string & {});
  confidence: number;
  props: MaterialProps;
}
export interface SkillEffectDef {
  kind: EffectKind;
  power?: number;
  durationMs?: number;
  delayMs?: number;
}
export type CastPoseVariant =
  | 'spin' | 'reach' | 'sweep' | 'fling' | 'magnet' | 'hop' | 'tap' | 'orbit' | 'breeze';
export interface CastPoseDef {
  variant: CastPoseVariant;
  /** Pose strength multiplier, 0–1.5 (default 1). */
  amplitude?: number;
  /** Ribbon wind multiplier, -2–2 (default 1). */
  wind?: number;
}
export interface SkillDef {
  id: string;
  name: { en: string; 'zh-CN': string };
  description?: { en: string; 'zh-CN': string };
  /**
   * Page interaction the skill performs on its target (highlight a line,
   * fold a corner, stamp, pluck a glyph, magnify, tie a bookmark ribbon…).
   * Legacy skills without it are mapped from `element`.
   */
  interaction?: PageInteraction;
  /** Ink/material affinity for target picking; required only for legacy skills. */
  element?: SkillElement;
  /** Legacy effect primitives; not needed when `interaction` is declared. */
  effects?: SkillEffectDef[];
  power: number;
  cooldownMs: number;
  pose: string;
  castPose?: CastPoseDef;
  weight?: number;
  line: { en: string; 'zh-CN': string };
  /** Pixel packs only: renderer skill verb (e.g. 'grab', 'camo') */
  verb?: string;
  /** Stamp seal text for `interaction: 'stamp'` (default 已阅 / READ). */
  mark?: { en: string; 'zh-CN': string };
  particle?: { color: string; shape: string; count: number };
  targetPreference?: { materials?: MaterialName[]; platformKinds?: PlatformKind[] };
}
export interface PageSkillHandle {
  interaction: PageInteraction;
  /** Total consequence duration; marks may outlast the cast pose. */
  durationMs: number;
  /** How long the pet holds its cast pose. */
  castMs: number;
  cancel(): void;
}
export interface PlayPageSkillOptions {
  skillEffects?: SkillEffectsMode;
  reducedMotion?: boolean;
  fromPt?: { x: number; y: number };
  facing?: -1 | 1;
  locale?: string;
  bodyExempt?: Iterable<Element | DetectedPlatform>;
  stampText?: string;
}
export interface SkillCastEvent {
  skillId: string;
  element?: SkillElement;
  interaction: PageInteraction;
  targetMaterial: string;
  confidence: number;
  chained: number;
}
export interface EffectDef {
  kind: EffectKind;
  power: number;
  durationMs: number;
  delayMs?: number;
  layer: 'body' | 'overlay';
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
  /** 'svg' (default puppet) or 'pixel' (procedurally drawn, e.g. chameleon) */
  renderer?: 'svg' | 'pixel';
  /** Pixel packs only: species the pixel renderer draws */
  species?: string;
  /** Pixel packs only: standable-element selector override */
  platformSelector?: string;
  rig?: Record<string, any>;
  chains?: Record<string, any>;
  parts?: Record<string, any[]>;
  expressions: Array<Record<string, any>>;
  supportedPoses?: string[];
  skills?: SkillDef[];
  materialBias?: Partial<Record<MaterialName, number>>;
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
  setCastPose(castPose: CastPoseDef | null): this;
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
  materialGuess: MaterialGuess;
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
  | 'casting';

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
      material: string | null;
      materialConfidence: number | null;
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
  skills: Array<{ id: string; element?: SkillElement; interaction: PageInteraction; cooldownReady: boolean }>;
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
  | { type: 'cast_skill'; skillId?: string; platformId?: string; reason?: string };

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
    skills?: boolean;
    speech?: boolean;
    skillFrequency?: SkillFrequency;
    skillEffects?: SkillEffectsMode;
    onSkill?: ((event: SkillCastEvent) => void) | null;
    onCastChange?: ((skillId: string | null) => void) | null;
  });
  castSkill(id?: string | null, target?: DetectedPlatform | Element | null): boolean;
  getSkills(): Array<SkillDef & { cooldownReady: boolean }>;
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
  notifyUserInteract(phase: 'start' | 'end', type?: 'drag' | 'click' | string): void;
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

export interface PetDrives {
  energy: number;
  curiosity: number;
  mood: number;
  affinity: number;
}

export type RendererMode = 'svg' | 'pixel';
export type BehaviorStrategyName = 'page-world' | 'pixel-native';

export interface WorldBase {
  kind: 'page-world' | 'pixel-world';
  rendererMode: RendererMode;
  behaviorStrategy: BehaviorStrategyName;
  perception: PagePerception;
  walker: PageWalker | PixelWalker | null;
  brain: BehaviourBrain | null;
  overlay: PerceptionOverlay;
  bubble?: SpeechBubble;
  getState(): PawgeStateSnapshot | null;
  getDrives?(): PetDrives | null;
  castSkill(id?: string | null, target?: DetectedPlatform | Element | null): boolean;
  goToElement(target: PlatformKind | DetectedPlatform | Element | string, opts?: Record<string, any>): boolean;
  setDayNight(mode: 'day' | 'night' | null): void;
  destroy(): void;
}

export interface PageWorld extends WorldBase {
  kind: 'page-world';
  rendererMode: 'svg';
  behaviorStrategy: 'page-world';
  walker: PageWalker;
  brain: BehaviourBrain;
}

export interface PixelWorld extends WorldBase {
  kind: 'pixel-world';
  rendererMode: 'pixel';
  behaviorStrategy: 'pixel-native';
  walker: PixelWalker;
  brain: BehaviourBrain;
  pet: PixelPuppetActor;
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
  onStateChange?: ((snapshot: PawgeStateSnapshot) => void) | null;
  skills?: boolean;
  speech?: boolean;
  skillFrequency?: SkillFrequency;
  skillEffects?: SkillEffectsMode;
  onSkill?: ((event: SkillCastEvent) => void) | null;
  onCastChange?: ((skillId: string | null) => void) | null;
}

export declare class PixelPuppetRenderer {
  constructor(pack?: PetPack | null);
  naturalColor: number[];
  canvas: HTMLCanvasElement | null;
  setLayer(zIndex?: number, opacity?: number): void;
  spawnParticles(x: number, y: number, kind: string, n: number, power: number, colors: string[], up?: number): void;
  addStain(x: number, y: number, r: number, color: string, alpha: number): void;
  destroy(): void;
}

export declare class PixelPuppetActor {
  constructor(pack?: PetPack | null, options?: Record<string, any>);
  pack: PetPack | null;
  color: number[];
  colorTarget: number[];
  start(): this;
  stop(): this;
  destroy(): void;
  step(dtSec?: number, now?: number): void;
  setPose(poseName: string): this;
  setExpression(expr: BuiltinExpressionName | (string & {})): this;
  setFacing(dir: -1 | 1): this;
  setSpeed(speed: number): this;
  setGazeMode(mode: 'auto' | 'manual'): this;
  setLook(x: number, y: number): this;
  setBackdropMode(mode: 'light' | 'dark'): this;
  setBlushOverride(val: number | null): this;
  setPosition(x: number, y: number, groundY?: number | null): this;
  setColorTarget(rgb: number[]): this;
  resetColor(): this;
  sleep(): this;
  wake(): this;
  triggerInteract(type?: 'poke' | 'pet' | (string & {})): this;
  hitTest(vpX: number, vpY: number): boolean;
  getRegisteredPoses(): Array<{ index: number; name: string; label: string }>;
  getRegisteredExpressions(): Array<{ index: number; name: string }>;
  getState(): Record<string, any>;
  getTelemetry(): PetTelemetry;
  onEvent(cb: (evt: PetEvent) => void): () => void;
}

export declare class PixelWalker {
  mode: WalkerMode;
  feetX: number;
  feetY: number;
  facing: -1 | 1;
  anchorPlatform: DetectedPlatform | null;
  constructor(options: {
    pet: PixelPuppetActor;
    petPack: PetPack;
    perception: PagePerception;
    onStateChange?: ((snapshot: Record<string, any>) => void) | null;
    onUserInteract?: ((evt: { phase: string; type: string; annoyed?: boolean }) => void) | null;
    spawnSelector?: string | null;
  });
  getMetrics(): Record<string, number>;
  getSnapshot(): Record<string, any>;
  goToPlatform(target: PlatformKind | DetectedPlatform | Element | string, opts?: Record<string, any>): boolean;
  isBusy(): boolean;
  start(): this;
  destroy(): void;
}

export declare class SpeechBubble {
  show(text: string, anchor?: HTMLElement | { x: number; y: number; topLift?: number } | null, durationMs?: number): void;
  hide(): void;
  destroy(): void;
}

export declare class PixelSkillPerformer {
  constructor(options: { actor: PixelPuppetActor; walker: PixelWalker; perception: PagePerception; bubble?: SpeechBubble | null });
  cancel(): void;
}

export type PixelPetHandle = PixelPuppetActor;

export interface CreatePixelWorldOptions {
  pet?: PixelPetHandle | null;
  createPixelPet?: ((petPack: PetPack, options?: Record<string, any>) => PixelPetHandle) | null;
  petPack: PetPack;
  root?: HTMLElement;
  overlayHost?: HTMLElement;
  autonomous?: boolean;
  spawnSelector?: string | null;
  platformSelector?: string | null;
  locale?: string | null;
  skills?: boolean;
  speech?: boolean;
  skillFrequency?: SkillFrequency;
  skillEffects?: SkillEffectsMode;
  onSkill?: ((event: SkillCastEvent) => void) | null;
  onStateChange?: ((snapshot: PawgeStateSnapshot) => void) | null;
  onCastChange?: ((skillVerb: string | null) => void) | null;
  reducedMotion?: boolean | null;
}

export interface PawgeMountOptions {
  /** 宠物包对象、裸包 id（如 'bookmark' / 'chameleon'）或 `.petpack.json` URL；省略默认 'bookmark' */
  pet?: PetPack | string;
  /** Render mode override: 'svg' | 'pixel' */
  rendererMode?: RendererMode;
  /** Behavior strategy override: 'page-world' | 'pixel-native' */
  behaviorStrategy?: BehaviorStrategyName;
  /** Pixel pets: spawn platform selector / platform selector / locale */
  spawnSelector?: string;
  platformSelector?: string;
  locale?: string;
  onCastChange?: ((skillVerb: string | null) => void) | null;
  /** 是否开启自主探索/生活，默认 `true` */
  autonomy?: boolean;
  /** 出生位置，默认 `'bottom-right'` */
  spawn?: PawgeSpawnOption;
  /** 舞台宿主元素，默认 `document.body` */
  container?: HTMLElement | null;
  /** 宠物槽位宽高（像素，大于 20 时生效，默认 `116`） */
  size?: number;
  /** 状态变化回调 */
  onStateChange?: ((snapshot: PawgeStateSnapshot) => void) | null;
  /** 是否开启技能系统，默认 `true` */
  skills?: boolean;
  /** 是否显示喊名气泡，默认 `true` */
  speech?: boolean;
  /** 自主施法频率，默认 `'normal'` */
  skillFrequency?: SkillFrequency;
  /** 命中效果层级：`'real'` 本体+overlay（默认）/ `'visual'` 仅 overlay / `'off'` 只喊名 */
  skillEffects?: SkillEffectsMode;
  /** 技能命中回调 */
  onSkill?: ((event: SkillCastEvent) => void) | null;
}

export interface PawgeHandle {
  readonly pet: PetPuppetEngine | PixelPuppetActor | null;
  /** Unified World instance for both SVG and Pixel pets */
  readonly world: WorldBase | null;
  readonly slotEl: HTMLElement | null;
  readonly ready: Promise<PawgeHandle>;
  readonly destroyed: boolean;
  getState(): PawgeStateSnapshot | null;
  castSkill(id?: string | null, target?: DetectedPlatform | Element | null): boolean;
  destroy(): void;
}

export interface PawgeRuntime {
  mount(options?: PawgeMountOptions): PawgeHandle;
  getInstances(): PawgeHandle[];
  destroyAll(): void;
  createPetPuppet(container: HTMLElement | null, petPack: PetPack, options?: Record<string, any>): PetPuppetEngine | PixelPetHandle;
  createPixelPet(petPack: PetPack, options?: Record<string, any>): PixelPetHandle;
  createPageWorld(options: CreatePageWorldOptions): PageWorld;
  createPixelWorld(options: CreatePixelWorldOptions): PixelWorld;
  createWorld(options: (CreatePageWorldOptions | CreatePixelWorldOptions) & { rendererMode?: RendererMode; behaviorStrategy?: BehaviorStrategyName }): WorldBase;
  resolveWorldStrategy(petPack: PetPack | null | undefined, options?: { rendererMode?: RendererMode; behaviorStrategy?: BehaviorStrategyName }): { rendererMode: RendererMode; behaviorStrategy: BehaviorStrategyName };
  WORLD_STRATEGIES: Record<BehaviorStrategyName, { strategy: BehaviorStrategyName; renderer: RendererMode }>;
  PetPuppetEngine: typeof PetPuppetEngine;
  SvgPuppetRenderer: typeof SvgPuppetRenderer;
  PixelPuppetRenderer: typeof PixelPuppetRenderer;
  PixelPuppetActor: typeof PixelPuppetActor;
  SpringValue: typeof SpringValue;
  PhysicsChain: typeof PhysicsChain;
  PagePerception: typeof PagePerception;
  scanPage(options?: PagePerceptionOptions): PagePerception;
  PageWalker: typeof PageWalker;
  PixelWalker: typeof PixelWalker;
  BehaviourBrain: typeof BehaviourBrain;
  PerceptionOverlay: typeof PerceptionOverlay;
  SpeechBubble: typeof SpeechBubble;
  PixelSkillPerformer: typeof PixelSkillPerformer;
  inferMaterial(el: Element, opts?: { bias?: Partial<Record<MaterialName, number>>; kind?: string }): MaterialGuess;
  resolveReaction(
    element: SkillElement,
    guess: MaterialGuess,
    ctx?: { power?: number; confidence?: number; target?: Element; depth?: number },
  ): { effects: EffectDef[]; chain: { element: SkillElement; onNeighbor: ((guess: MaterialGuess) => boolean) | null } | null };
  applyEffects(
    el: Element,
    effects: EffectDef[],
    opts?: {
      skillEffects?: SkillEffectsMode;
      bodyExempt?: Iterable<Element | DetectedPlatform>;
      element?: SkillElement;
      color?: string;
      shape?: string;
      fromPt?: { x: number; y: number };
      ring?: boolean;
    },
  ): { cancel(): void };
  project(
    fromPt: { x: number; y: number },
    toEl: Element,
    particle?: { element?: SkillElement; color?: string; shape?: string; count?: number },
    callbacks?: { onArrive?: () => void; onAbort?: () => void },
  ): { cancel(): void };
  GENERIC_SKILLS: SkillDef[];
  PAGE_INTERACTIONS: PageInteraction[];
  playPageSkill(el: Element, skill: SkillDef, opts?: PlayPageSkillOptions): PageSkillHandle | null;
  pageSkillSuitability(interaction: PageInteraction, el: Element): number;
  skillTiming(skill: SkillDef): { durationMs: number; castMs: number };
}

export declare function mount(options?: PawgeMountOptions): PawgeHandle;
export declare function getInstances(): PawgeHandle[];
export declare function destroyAll(): void;
export declare function createPetPuppet(container: HTMLElement | null, petPack: PetPack, options?: Record<string, any>): PetPuppetEngine | PixelPetHandle;
export declare function createPixelPet(petPack: PetPack, options?: Record<string, any>): PixelPetHandle;
export declare function createPageWorld(options: CreatePageWorldOptions): PageWorld;
export declare function createPixelWorld(options: CreatePixelWorldOptions): PixelWorld;
export declare function createWorld(options: (CreatePageWorldOptions | CreatePixelWorldOptions) & { rendererMode?: RendererMode; behaviorStrategy?: BehaviorStrategyName }): WorldBase;
export declare function resolveWorldStrategy(petPack: PetPack | null | undefined, options?: { rendererMode?: RendererMode; behaviorStrategy?: BehaviorStrategyName }): { rendererMode: RendererMode; behaviorStrategy: BehaviorStrategyName };
export declare const WORLD_STRATEGIES: Record<BehaviorStrategyName, { strategy: BehaviorStrategyName; renderer: RendererMode }>;
export declare function scanPage(options?: PagePerceptionOptions): PagePerception;
export declare function inferMaterial(el: Element, opts?: { bias?: Partial<Record<MaterialName, number>>; kind?: string }): MaterialGuess;
export declare function resolveReaction(
  element: SkillElement,
  guess: MaterialGuess,
  ctx?: { power?: number; confidence?: number; target?: Element; depth?: number },
): { effects: EffectDef[]; chain: { element: SkillElement; onNeighbor: ((guess: MaterialGuess) => boolean) | null } | null };
export declare function applyEffects(
  el: Element,
  effects: EffectDef[],
  opts?: {
    skillEffects?: SkillEffectsMode;
    bodyExempt?: Iterable<Element | DetectedPlatform>;
    element?: SkillElement;
    color?: string;
    shape?: string;
    fromPt?: { x: number; y: number };
    ring?: boolean;
  },
): { cancel(): void };
export declare function project(
  fromPt: { x: number; y: number },
  toEl: Element,
  particle?: { element?: SkillElement; color?: string; shape?: string; count?: number },
  callbacks?: { onArrive?: () => void; onAbort?: () => void },
): { cancel(): void };
export declare const GENERIC_SKILLS: SkillDef[];
export declare const PAGE_INTERACTIONS: PageInteraction[];
export declare function playPageSkill(el: Element, skill: SkillDef, opts?: PlayPageSkillOptions): PageSkillHandle | null;
export declare function pageSkillSuitability(interaction: PageInteraction, el: Element): number;
export declare function skillTiming(skill: SkillDef): { durationMs: number; castMs: number };

declare const Pawge: PawgeRuntime;
export default Pawge;

declare global {
  interface Window {
    Pawge?: PawgeRuntime;
  }
}
