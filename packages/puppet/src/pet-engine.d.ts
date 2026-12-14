export type BuiltinPoseName =
  | 'stand' | 'sit' | 'sleep_enter' | 'sleep' | 'sleep_wake' | 'drag'
  | 'climb' | 'jump' | 'fall' | 'land' | 'toss' | 'peek'
  | 'read' | 'yawn_stretch' | 'look_around' | 'flutter' | 'happy_hop' | 'startle' | 'wave'
  | 'groom_enter' | 'groom' | 'groom_exit'
  | 'eat_enter' | 'eat' | 'eat_exit'
  | 'bounce_enter' | 'bounce' | 'bounce_exit'
  | 'pounce_enter' | 'pounce' | 'pounce_exit'
  | 'climb_edge' | 'climb_hold' | 'climb_crest';

export type BuiltinExpressionName =
  | 'neutral' | 'happy' | 'sad' | 'angry' | 'surprised'
  | 'sleepy' | 'shy' | 'dizzy' | 'smug' | 'thinking' | 'content';

export type GazeSource = 'suppressed' | 'forward' | 'pose' | 'manual' | 'mouse';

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

export type CastPoseVariant =
  | 'spin' | 'reach' | 'sweep' | 'fling' | 'magnet' | 'hop' | 'tap' | 'orbit' | 'breeze';
export interface CastPoseDef {
  variant: CastPoseVariant;
  amplitude?: number;
  wind?: number;
}

export interface PetPuppetEngine {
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
    castPose: CastPoseVariant | null;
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

export declare function createPetPuppet(container: HTMLElement, petPack: PetPack): PetPuppetEngine;
