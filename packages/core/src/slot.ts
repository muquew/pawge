import type { RoamOutRecord } from './roaming.js';
import type {
  AudioBus,
  EntityId,
  PetInput,
  PetMeta,
  PetModule,
  PetPeerInfo,
  PetStance,
  PetWorld,
  Rect2D,
  SafetyVerdict,
  ScopedStorage,
  SlotDomSandbox,
  SlotSurfaces,
  StageInteractionEvent,
} from '@pawge/contracts';
import { ComplianceTracker } from './safety.js';

export type FrameTier = 'active' | 'idle' | 'sleep';

/** 宠物经 emitState 上报的累积状态 */
export interface SlotPetState {
  action: string;
  expression: string;
  stance: PetStance;
  anchorPlatformId: EntityId | null;
  intent: string | undefined;
  x: number;
  y: number;
  facing: -1 | 1;
  holding: EntityId | null;
  landing: PetPeerInfo['landing'];
  /** 正在演一个技能：skill 事件从 start 到 complete / 中止 */
  performing: boolean;
}

/** 槽位：宠物、它的世界与内核对它的全部簿记。宠物每次装入换一个 generation，旧世界上的调用随之失效 */
export class Slot {
  readonly id: string;
  status: 'empty' | 'live' | 'tripped' = 'empty';
  input: PetInput | null = null;
  pet: PetModule | null = null;
  meta: PetMeta | null = null;
  world: PetWorld | null = null;
  generation = 0;
  surfaces: SlotSurfaces | null = null;
  renderMode: PetMeta['renderMode'] | null = null;
  /** 本次挂载由内核改选的美术方案（第 11.5 节 3D → 2D 降级）；只在挂载时经 PetWorld.variant 交给宠物 */
  mountVariant: string | null = null;
  storage: ScopedStorage | null = null;
  sandbox: SlotDomSandbox | null = null;
  audio: AudioBus | null = null;
  readonly flushHandlers: Set<() => Promise<void> | void> = new Set();
  /** 刚导入了记忆：换上新宠之前不落盘，免得旧的盖掉它 */
  holdFlush = false;
  readonly interactions: StageInteractionEvent[] = [];
  state: SlotPetState = { action: 'idle', expression: 'neutral', stance: 'grounded', anchorPlatformId: null, intent: undefined, x: 0, y: 0, facing: 1, holding: null, landing: null, performing: false };
  bounds: Rect2D | null = null;
  /** 刚才这一小会儿身子到过的地方（hitTestTrail） */
  readonly trail: Array<{ readonly t: number; readonly b: Rect2D }> = [];
  verdict: SafetyVerdict | null = null;
  compliance: ComplianceTracker = new ComplianceTracker();
  dragged = false;
  violating = false;
  requestedTier: FrameTier = 'active';
  appliedTier: FrameTier | null = null;
  appliedVeil = 1;
  /** 非主权标签页停放（第 6.2 节） */
  parked = false;
  /** 本槽位因移交走出了边缘；拿回主权却没有交接包时从这里原路走回 */
  roamedOut: RoamOutRecord | null = null;
  restricted = false;
  bubbleUntil = 0;
  /** 说了正说着的那句以后，访客又碰过它、点过它的菜单，或站长又叫过它 */
  bubbleStale = false;
  /** 访客最近一次碰它、点它的菜单，或站长最近一次叫它 */
  addressedAt: number = -Infinity;
  bubbleAnchor: { x: number; y: number } | null = null;
  /** 气泡锚点相对宠物脚下位置的偏移：宠物走动时气泡跟着走 */
  bubbleOffset: { x: number; y: number } = { x: 0, y: 0 };
  /** 宠物跳起、伸懒腰时头会顶进气泡：气泡临时往上让开的距离（≤ 0，视口像素） */
  bubbleLift = 0;
  /** 正说着的是可省的话 */
  bubbleOptional = false;
  /** 说着说着宠物被滚出窗口就收起：可省的话、给访客的回话。站长让它说的、内核的提示照旧说完 */
  bubbleLeaves = false;
  /** 上一次给气泡让位置时附近有哪些字（位置取整连起来）：网页滚过来、新画出来的字会钻到不动的气泡底下 */
  bubbleWords = '';
  /** 正说着的话离四周的字、按钮至少多远：操作提示要多让一圈，别的话是 0 */
  bubbleClear = 0;
  /** 首次引导（蓝图 5.8 第三部分）：hintPending 等宠物落地后提示一次；badge 为菜单“技能”小红点 */
  hintPending = false;
  /** 会自己打招呼、自己教“右键点我”的宠物：从什么时候起等它开口（帧时刻）；还没开始等时为 null */
  introSince: number | null = null;
  badge = false;
  /** 事务串行：同一槽位的装载 / 卸载依次执行 */
  queue: Promise<unknown> = Promise.resolve();

  constructor(id: string) {
    this.id = id;
  }

  get live(): boolean {
    return this.status === 'live' && this.pet !== null;
  }

  resetForPet(): void {
    this.flushHandlers.clear();
    this.holdFlush = false;
    this.interactions.length = 0;
    this.state = { action: 'idle', expression: 'neutral', stance: 'grounded', anchorPlatformId: null, intent: undefined, x: this.state.x, y: this.state.y, facing: this.state.facing, holding: null, landing: null, performing: false };
    this.bounds = null;
    this.trail.length = 0;
    this.verdict = null;
    this.compliance = new ComplianceTracker();
    this.dragged = false;
    this.violating = false;
    this.requestedTier = 'active';
    this.hintPending = false;
    this.introSince = null;
    this.badge = false;
  }
}

/** 串行执行同一槽位的事务；前一个失败不影响后一个 */
export function enqueue<T>(slot: Slot, task: () => Promise<T>): Promise<T> {
  const run = slot.queue.then(task, task);
  slot.queue = run.catch(() => undefined);
  return run;
}
