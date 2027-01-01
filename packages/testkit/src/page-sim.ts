import type { EntityId, PageSnapshot, PetDirectorCommand, PetInspectState, PetModule, PetPeerInfo, PetStance, Rect2D, StageInteractionEvent } from '@pawge/contracts';
import { createFakeWorld, type FakeWorld } from './fake-world.js';
import { readDrawn, type DrawnPart } from './drawn.js';
import { macrotasks } from './frame-driver.js';
import { entityId } from './ids.js';
import { createSnapshot, platform } from './snapshot.js';

type Platform = PageSnapshot['platforms'][number];

/** 感知只报离可见区这么近的台面（以视口高度计，与 @pawge/perception 的 NEAR_VIEWPORT_RATIO 一致） */
const NEAR_VIEWPORTS = 0.5;

/** 歪着的上沿离最高处这么近的那一截，自己去的时候也认得出 */
const LEVEL_PX = 3;

/** 身高的大概（像素）：只用来判断身子还露不露在底边上面 */
const BODY_PX = 64;

export interface SimBlock {
  /** 文档坐标；fixed 的是视口坐标 */
  readonly rect: Rect2D;
  /** over.lines（一行行的字）和 rect 用同一种坐标，跟着一起滚 */
  readonly over?: Partial<Platform>;
  readonly fixed?: boolean;
  /** 歪着放的：上沿右头比左头低多少像素（负的是左头低）。rect 是它的外框，和真实感知一样，自己去只认得出最高的那一头，访客放上去整条都站得住 */
  readonly lean?: number;
  /** 在哪个内层滚动区里：rect 仍是文档坐标，按那个滚动区还没滚动时的位置算 */
  readonly inside?: string;
}

/** 内层滚动区（聊天窗口、应用外壳的主内容区）：里面的东西滚出它的框就看不见、感知也不再报 */
export interface SimScroller {
  /** 文档坐标 */
  readonly rect: Rect2D;
  readonly scrollTop: number;
}

export interface SimPageOptions {
  readonly width?: number;
  readonly height?: number;
  /** 吸顶页头的高度（总在最前，宠物从它后面过）；0 表示没有 */
  readonly header?: number;
  /** 贴在窗口底部、总在最前的条（标签栏、Cookie 条）的高度；0 表示没有 */
  readonly footer?: number;
  readonly blocks: Readonly<Record<string, SimBlock>>;
  readonly bareText?: ReadonlyArray<Rect2D>;
  /** 滚不走的整张画面（单屏应用的画布）：视口坐标，不随页面滚 */
  readonly backdrops?: ReadonlyArray<Rect2D>;
  readonly scrollers?: Readonly<Record<string, SimScroller>>;
}

/**
 * 一张会滚动、会变的假网页：内容块记的是文档坐标，滚动、改尺寸、收起一块都照真实感知的样子反映到快照里
 * （离可见区太远的台面不报，吸顶页头盖着的那一截不能站）。用来检查宠物在各种外界变化下的反应。
 */
export class SimPage {
  width: number;
  height: number;
  header: number;
  footer: number;
  scrollY = 0;
  routeEpoch = 0;
  readonly blocks: Map<string, SimBlock>;
  readonly scrollers: Map<string, SimScroller>;
  bareText: ReadonlyArray<Rect2D>;
  backdrops: ReadonlyArray<Rect2D>;
  signals: Partial<PageSnapshot['signals']> = {};
  #scrolledAt = -1e6;
  /** 上一帧的样子，和它是照着什么搭出来的 */
  #laid: { readonly from: ReadonlyArray<unknown>; readonly made: PageSnapshot } | null = null;

  constructor(opts: SimPageOptions) {
    this.width = opts.width ?? 1280;
    this.height = opts.height ?? 800;
    this.header = opts.header ?? 0;
    this.footer = opts.footer ?? 0;
    this.blocks = new Map(Object.entries(opts.blocks));
    this.bareText = opts.bareText ?? [];
    this.backdrops = opts.backdrops ?? [];
    this.scrollers = new Map(Object.entries(opts.scrollers ?? {}));
  }

  scrollTo(y: number, nowMs: number): void {
    if (y === this.scrollY) return;
    this.scrollY = y;
    this.#scrolledAt = nowMs;
  }

  /** 滚动一个内层滚动区 */
  scrollInner(id: string, scrollTop: number, nowMs: number): void {
    const s = this.scrollers.get(id);
    if (!s || s.scrollTop === scrollTop) return;
    this.scrollers.set(id, { ...s, scrollTop });
    this.#scrolledAt = nowMs;
  }

  #clipOf(b: SimBlock): Rect2D | null {
    const s = b.inside === undefined ? undefined : this.scrollers.get(b.inside);
    return s ? { ...s.rect, y: s.rect.y - this.scrollY } : null;
  }

  /** 一块内容此刻在视口里的位置；没有这块了是 null */
  rectOf(id: string): Rect2D | null {
    const b = this.blocks.get(id);
    if (!b) return null;
    const inner = b.inside === undefined ? 0 : (this.scrollers.get(b.inside)?.scrollTop ?? 0);
    return b.fixed === true ? b.rect : { ...b.rect, y: b.rect.y - this.scrollY - inner };
  }

  /** 页面没动，一块块台面就还是原来那几个对象，和真实感知一样：宠物按它们记着算过的结果，不必每帧重算 */
  snapshot(base: PageSnapshot, nowMs: number): PageSnapshot {
    const from = [this.width, this.height, this.header, this.footer, this.scrollY, this.bareText, this.backdrops, ...[...this.blocks].flat(), ...[...this.scrollers].flat()];
    const was = this.#laid;
    const still = was !== null && was.from.length === from.length && was.from.every((v, i) => v === from[i]);
    const { made } = (this.#laid = still ? was : { from, made: this.#lay() });
    return {
      ...made,
      routeEpoch: this.routeEpoch,
      frameId: base.frameId,
      timestamp: nowMs,
      signals: { ...made.signals, msSinceScroll: nowMs - this.#scrolledAt, ...this.signals },
    };
  }

  #lay(): PageSnapshot {
    const near = this.height * NEAR_VIEWPORTS;
    const shown = (r: Rect2D): boolean => r.y < this.height + near && r.y + r.height > -near;
    const cards: Array<PageSnapshot['occluders'][number]> = [];
    const ledges: Platform[] = [];
    const platforms: Platform[] = [
      platform('ground', { x: 0, y: this.height, width: this.width, height: 0 }, { semantic: 'edge', material: 'ground', climbLeft: false, climbRight: false, isFixed: true, domCapabilities: { canComposite: false, canClip: false, canLiftGlyph: false, liftRegion: null } }),
    ];
    for (const [id, b] of this.blocks) {
      const full = this.rectOf(id);
      const clip = this.#clipOf(b);
      const rect = full && clip ? cut(full, clip) : full;
      if (!full || !rect || !shown(rect)) continue;
      // 吸顶页头、底部条盖着的，顶边滚出了滚动区的：那一截不能站
      const hidden = (b.fixed !== true && ((this.header > 0 && rect.y < this.header) || (this.footer > 0 && rect.y > this.height - this.footer))) || rect.y > full.y + 0.5;
      const lines = b.over?.lines?.map((l) => ({ ...l, x: l.x + full.x - b.rect.x, y: l.y + full.y - b.rect.y }));
      const made = platform(id, rect, { ...b.over, ...(lines ? { lines } : {}), isFixed: b.fixed === true, scrollParentId: b.inside === undefined ? null : entityId(b.inside), ...(hidden ? { walkableSegments: [] } : {}) });
      const lean = b.lean ?? 0;
      const [left, right] = [rect.x, rect.x + rect.width];
      const level = Math.min(rect.width, (rect.width * LEVEL_PX) / Math.max(LEVEL_PX, Math.abs(lean)));
      platforms.push(lean === 0 || hidden ? made : { ...made, walkableSegments: [lean > 0 ? [left, left + level] : [right - level, right]] });
      if (lean !== 0) ledges.push({ ...made, topLine: { x0: left, y0: rect.y + Math.max(0, -lean), x1: right, y1: rect.y + Math.max(0, lean) } });
      // 有底色的卡片能躲到后面去探头；标题、按钮、插图不能
      if (b.over?.semantic === undefined && b.fixed !== true) cards.push({ id: entityId(id), scrollParentId: b.inside === undefined ? null : entityId(b.inside), rect, borderRadius: 8, zOrder: 0, alwaysFront: false });
    }
    const bars = [
      ...(this.header > 0 ? [{ id: 'header', rect: { x: 0, y: 0, width: this.width, height: this.header } }] : []),
      ...(this.footer > 0 ? [{ id: 'footer', rect: { x: 0, y: this.height - this.footer, width: this.width, height: this.footer } }] : []),
    ];
    const bareText = [...this.bareText.map((r) => ({ ...r, y: r.y - this.scrollY })).filter(shown), ...this.backdrops];
    return createSnapshot({
      width: this.width,
      height: this.height,
      platforms,
      ...(ledges.length > 0 ? { ledges } : {}),
      bareText,
      ...(this.backdrops.length > 0 ? { backdrops: this.backdrops } : {}),
      scrollY: this.scrollY,
      scrollContainers: [...this.scrollers].map(([id, q]) => ({ id: entityId(id), parentId: null, clipRect: { ...q.rect, y: q.rect.y - this.scrollY }, scrollLeft: 0, scrollTop: q.scrollTop })),
      occluders: [...cards, ...bars.map(({ id, rect }) => ({ id: entityId(id), scrollParentId: null, rect, borderRadius: 0, zOrder: 10, alwaysFront: true }))],
    });
  }
}

function cut(r: Rect2D, clip: Rect2D): Rect2D | null {
  const x = Math.max(r.x, clip.x);
  const y = Math.max(r.y, clip.y);
  const width = Math.min(r.x + r.width, clip.x + clip.width) - x;
  const height = Math.min(r.y + r.height, clip.y + clip.height) - y;
  return width > 0 && height > 0 ? { x, y, width, height } : null;
}

/** 某只宠物在某一刻的样子 */
export interface SimFrame {
  /** 秒 */
  readonly t: number;
  readonly pose: string;
  readonly expression: string;
  readonly stance: PetStance;
  readonly x: number;
  /** 视口坐标 */
  readonly y: number;
  /** 文档坐标：跟着页面走的时候不变 */
  readonly docY: number;
  readonly anchor: EntityId | null;
  readonly skill: string | null;
  /** 把戏演到哪一步（'approach' 是正走过去） */
  readonly skillStage: string | null;
  readonly intent: string | undefined;
  /** 脚下、身下那块内容此刻在视口里的位置（不裁剪；离得再远也算得出来）。半空、窗口下沿上、内容没了时为 null */
  readonly ground: Rect2D | null;
  /** 身子露在画面里（没整个滚出窗口、滚出它所在的滚动区，也没整个藏在吸顶页头后面） */
  readonly inView: boolean;
  /** 整个身子都在画面里，离哪条边都不沾 */
  readonly whole: boolean;
  /** 有人哄它去睡（rest 指令），到睡着的那一刻为止 */
  readonly toldToSleep: boolean;
  /** 这一刻开口说了什么（气泡的词条键或原文）；没说是 null */
  readonly said: string | null;
  /** 光是页面这一下滚动，就足够把它带出画面 */
  readonly swept: boolean;
  /** 这一刻页面重排了：有内容块挪了位置、改了大小、多了或少了（滚动不算） */
  readonly relaid: boolean;
  /** 另一只也站在这么高的地方时，两只身子中心隔多远：1 是正好肩挨肩，0 是整个叠着；身边没有是 null（手写的记录可以不给） */
  readonly beside?: number | null;
  /** 上面说的那只同伴站在哪儿（横坐标）：分得清是自己往它身上走，还是它从后面赶上来。手写的记录可以不给 */
  readonly besideX?: number | null;
  /** 这一帧画出来的身子（SimStageOptions.drawn 打开时才有），视口坐标 */
  readonly drawn?: ReadonlyArray<DrawnPart>;
  /** 这一帧画在身子前面的：手里的工具、舌头、冒出来的小东西（同上） */
  readonly front?: ReadonlyArray<DrawnPart>;
}

export interface SimPet {
  readonly pet: PetModule;
  readonly fw: FakeWorld;
  readonly frames: SimFrame[];
  now(): SimFrame;
  touch(event: StageInteractionEvent): void;
  command(cmd: PetDirectorCommand): boolean;
}

export interface SimStage {
  readonly page: SimPage;
  readonly pets: ReadonlyArray<SimPet>;
  /** 走这么多秒；each 每帧先调用一次（滚动、改页面） */
  run(seconds: number, each?: (t: number, dt: number) => void): Promise<void>;
  /** 用 seconds 秒匀速滚到 y */
  scrollTo(y: number, seconds: number): Promise<void>;
  timeSec(): number;
  dispose(): void;
}

export interface SimStageOptions {
  readonly page: SimPage;
  readonly pets: ReadonlyArray<() => PetModule>;
  readonly localHour?: number;
  readonly fps?: number;
  /** 站长把宠物放大了几倍（SDK 的 scale），默认 1 */
  readonly scale?: number;
  /** 每一帧画出来的身子也记下来（很占内存，只在量动作顺不顺时打开） */
  readonly drawn?: boolean;
}

/** 把几只宠物放到同一张假网页上，互相看得见，一帧一帧地走 */
export async function createSimStage(opts: SimStageOptions): Promise<SimStage> {
  const { page } = opts;
  const fps = opts.fps ?? 30;
  const made = opts.pets.map((create, i) => {
    const fw = createFakeWorld({ slotId: `slot-${String(i)}`, snapshot: page.snapshot(createSnapshot({ width: page.width, height: page.height }), 0), localHour: opts.localHour ?? 14, scale: opts.scale });
    // 网页写明了一行行字在哪儿的，把戏也量得到
    if ([...page.blocks.values()].some((b) => b.over?.lines)) Object.assign(fw.world.domSandbox, { textLines: (id: EntityId) => fw.snapshot.platforms.find((p) => p.id === id)?.lines ?? [] });
    return { pet: create(), fw, frames: [] as SimFrame[], bubblesSeen: 0, told: false };
  });
  let time = 0;
  let laidOut = [...page.blocks.values()];
  let relaid = false;
  let lastScroll = page.scrollY;
  const peerOf = (m: (typeof made)[number]): PetPeerInfo => {
    const s = m.fw.lastState();
    const performing = (m.pet.getInspectState?.().activeSkill ?? null) !== null;
    return { slotId: m.fw.world.slotId, petId: m.pet.meta.id, x: s.x ?? 0, y: s.y ?? 0, facing: m.fw.states.at(-1)?.facing ?? 1, stance: s.stance ?? 'grounded', anchorPlatformId: s.anchorPlatformId ?? null, action: s.action, expression: s.expression, bounds: m.pet.getBounds?.() ?? null, holding: m.fw.states.at(-1)?.holding ?? null, landing: m.fw.states.at(-1)?.landing ?? null, performing };
  };
  const refresh = (): void => {
    for (const m of made) {
      m.fw.setViewport({ width: page.width, height: page.height, visible: { x: 0, y: 0, width: page.width, height: page.height } });
      m.fw.snapshot = page.snapshot(m.fw.snapshot, m.fw.nowMs());
    }
  };
  for (const m of made) {
    refresh();
    m.fw.peers = made.filter((o) => o !== m && o.frames.length > 0).map(peerOf);
    await m.pet.mount(m.fw.world);
  }
  /** 歪着的，上边是 x 处那么高 */
  const groundOf = (anchor: EntityId | null, x: number): Rect2D | null => {
    for (const [id, { lean = 0 }] of page.blocks) {
      if (entityId(id) !== anchor) continue;
      const r = page.rectOf(id);
      const k = r && r.width > 0 ? Math.min(1, Math.max(0, (x - r.x) / r.width)) : 0;
      const down = lean > 0 ? lean * k : -lean * (1 - k);
      return r && { ...r, y: r.y + down, height: r.height - down };
    }
    return null;
  };
  const shows = (x: number, y: number, anchor: EntityId | null): boolean => {
    const frames: Rect2D[] = [{ x: 0, y: page.header, width: page.width, height: page.height - page.header }];
    for (const [id, b] of page.blocks) {
      const within = entityId(id) === anchor && b.inside !== undefined ? page.scrollers.get(b.inside)?.rect : undefined;
      if (within) frames.push({ ...within, y: within.y - page.scrollY });
    }
    return frames.every((r) => x > r.x - BODY_PX / 2 && x < r.x + r.width + BODY_PX / 2 && y > r.y && y < r.y + r.height + BODY_PX);
  };
  const saidNow = (m: (typeof made)[number]): string | null => {
    const fresh = m.fw.bubbles.slice(m.bubblesSeen).flatMap((b) => (b === 'hide' ? [] : [b]));
    m.bubblesSeen = m.fw.bubbles.length;
    const last = fresh.at(-1);
    return last === undefined ? null : (last.key ?? last.text ?? '');
  };
  const besideOf = (m: (typeof made)[number]): { readonly share: number; readonly x: number } | null => {
    const at = (o: (typeof made)[number]): { x: number; y: number; half: number } | null => {
      const s = o.fw.states.at(-1);
      return s && (s.stance === 'grounded' || s.stance === 'sleeping') ? { x: s.x ?? 0, y: s.y ?? 0, half: (o.pet.getBounds?.()?.width ?? BODY_PX) / 2 } : null;
    };
    const me = at(m);
    const near = made.flatMap((o) => {
      const p = o === m ? null : at(o);
      return me && p && Math.abs(p.y - me.y) < BODY_PX / 2 ? [{ share: Math.abs(p.x - me.x) / Math.max(1, p.half + me.half), x: p.x }] : [];
    });
    return near.sort((a, b) => a.share - b.share)[0] ?? null;
  };
  const record = (m: (typeof made)[number]): SimFrame => {
    const s = m.fw.states.at(-1);
    const near = besideOf(m);
    const inspect: PetInspectState | undefined = m.pet.getInspectState?.();
    const wasY = m.frames.at(-1)?.docY ?? null;
    const f: SimFrame = {
      t: time,
      pose: s?.action ?? 'idle',
      expression: s?.expression ?? 'neutral',
      stance: s?.stance ?? 'grounded',
      x: s?.x ?? 0,
      y: s?.y ?? 0,
      docY: (s?.y ?? 0) + page.scrollY,
      anchor: s?.anchorPlatformId ?? null,
      skill: inspect?.activeSkill?.id ?? null,
      skillStage: inspect?.activeSkill?.stage ?? null,
      intent: s?.intent,
      ground: groundOf(s?.anchorPlatformId ?? null, s?.x ?? 0),
      inView: shows(s?.x ?? 0, s?.y ?? 0, s?.anchorPlatformId ?? null),
      whole: (s?.y ?? 0) - BODY_PX > page.header && (s?.y ?? 0) < page.height && (s?.x ?? 0) > BODY_PX / 2 && (s?.x ?? 0) < page.width - BODY_PX / 2,
      toldToSleep: m.told,
      swept: wasY !== null && page.scrollY !== lastScroll && (wasY - page.scrollY <= page.header || wasY - page.scrollY - BODY_PX >= page.height),
      relaid,
      beside: near?.share ?? null,
      besideX: near?.x ?? null,
      said: saidNow(m),
      ...(opts.drawn === true ? { drawn: readDrawn(m.fw.surfaces.body.recorder.calls), front: readDrawn(m.fw.surfaces.live('fxOver')?.recorder.calls ?? []) } : {}),
    };
    if (f.stance === 'sleeping') m.told = false;
    m.frames.push(f);
    return f;
  };
  const yielder = macrotasks();
  const stage: SimStage = {
    page,
    pets: made.map((m) => ({
      pet: m.pet,
      fw: m.fw,
      frames: m.frames,
      now: () => m.frames.at(-1) ?? record(m),
      touch: (e) => {
        m.pet.onInteraction(e, m.fw.world);
      },
      command: (c) => {
        m.told = c.type === 'rest' && c.asleep;
        // 同伴此刻在哪儿，随问随答，和真实内核一样：前一只刚挪了地方，这一只就看得见
        m.fw.peers = made.filter((o) => o !== m && o.fw.states.length > 0).map(peerOf);
        return m.pet.onDirectorCommand?.(c, m.fw.world) ?? false;
      },
    })),
    async run(seconds, each) {
      const n = Math.round(seconds * fps);
      for (let i = 0; i < n; i++) {
        time += 1 / fps;
        each?.(time, 1 / fps);
        const now = [...page.blocks.values()];
        relaid = now.length !== laidOut.length || now.some((b, k) => b !== laidOut[k]);
        laidOut = now;
        refresh();
        for (const m of made) {
          m.fw.peers = made.filter((o) => o !== m).map(peerOf);
          m.fw.advance(1 / fps);
          m.pet.update(1 / fps, m.fw.world);
          m.fw.surfaces.releaseIdle();
          // 让技能的协程跑到下一次等待
          await yielder.next();
          record(m);
          // 长时间模拟：过去的状态已经记在 frames 里，这里只留最近一条
          m.fw.states.splice(0, m.fw.states.length - 1);
        }
        lastScroll = page.scrollY;
      }
    },
    async scrollTo(y, seconds) {
      const from = page.scrollY;
      const t0 = time;
      await stage.run(seconds, (t) => {
        page.scrollTo(from + (y - from) * Math.min(1, (t - t0) / seconds), made[0]?.fw.nowMs() ?? 0);
      });
      page.scrollTo(y, made[0]?.fw.nowMs() ?? 0);
    },
    timeSec: () => time,
    dispose() {
      yielder.close();
      for (const m of made) void m.pet.unmount();
    },
  };
  return stage;
}
