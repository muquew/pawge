import type { EntityId, PageSnapshot, PlatformMaterial, PlatformSemantic, Rect2D } from '@pawge/contracts';
import { entityId } from './ids.js';

type Platform = PageSnapshot['platforms'][number];

/** 构造一个平台；默认是可站立、可施加全部效果的纸面卡片 */
export function platform(id: string | number, rect: Rect2D, over: Partial<Platform> = {}): Platform {
  const semantic: PlatformSemantic = over.semantic ?? 'text';
  const material: PlatformMaterial = over.material ?? 'paper';
  return {
    id: entityId(id),
    scrollParentId: null,
    rect,
    walkableSegments: [[rect.x, rect.x + rect.width]],
    semantic,
    material,
    materialSource: 'inferred',
    surfaceColor: [255, 255, 255, 255],
    borderRadius: 0,
    climbLeft: true,
    climbRight: true,
    isFixed: false,
    perch: 'normal',
    effectOffset: null,
    hostCue: null,
    domCapabilities: { canComposite: true, canClip: true, canLiftGlyph: semantic === 'text' || semantic === 'heading', liftRegion: 'paint' },
    ...over,
  };
}

export interface SnapshotInit {
  readonly width?: number;
  readonly height?: number;
  readonly dpr?: number;
  readonly platforms?: ReadonlyArray<Platform>;
  readonly ledges?: ReadonlyArray<Platform>;
  readonly avoidZones?: PageSnapshot['avoidZones'];
  readonly bareText?: PageSnapshot['bareText'];
  readonly backdrops?: PageSnapshot['backdrops'];
  readonly occluders?: PageSnapshot['occluders'];
  readonly walls?: PageSnapshot['walls'];
  readonly scrollContainers?: PageSnapshot['scrollContainers'];
  readonly signals?: Partial<PageSnapshot['signals']>;
  readonly viewport?: Partial<PageSnapshot['viewport']>;
  readonly routeEpoch?: number;
  readonly scrollY?: number;
  readonly frameId?: number;
  readonly timestamp?: number;
}

/**
 * 构造一份合法的 PageSnapshot。未给平台时生成一个“文章页”：
 * 视口底边地面 + 三张卡片 + 一个按钮 + 一个标题，覆盖常见材质与语义。
 */
export function createSnapshot(init: SnapshotInit = {}): PageSnapshot {
  const width = init.width ?? 1280;
  const height = init.height ?? 800;
  const platforms = init.platforms ?? defaultPlatforms(width, height);
  return {
    frameId: init.frameId ?? 0,
    timestamp: init.timestamp ?? 0,
    routeEpoch: init.routeEpoch ?? 0,
    ...(init.scrollY === undefined ? {} : { scrollY: init.scrollY }),
    viewport: { width, height, dpr: init.dpr ?? 1, theme: 'light', modalActive: false, modalMinZIndex: null, ...init.viewport },
    scrollContainers: init.scrollContainers ?? [],
    platforms,
    ...(init.ledges ? { ledges: init.ledges } : {}),
    walls: init.walls ?? [
      { side: 'left', x: 0, top: 0, bottom: height },
      { side: 'right', x: width, top: 0, bottom: height },
    ],
    occluders: init.occluders ?? [],
    avoidZones: init.avoidZones ?? [],
    ...(init.bareText ? { bareText: init.bareText } : {}),
    ...(init.backdrops ? { backdrops: init.backdrops } : {}),
    signals: {
      pointer: { x: -1, y: -1, speed: 0, insideViewport: false },
      scrollVelocityY: 0,
      isTyping: false,
      activeMediaPlaying: false,
      idleMs: 0,
      pageVisible: true,
      routeJustChanged: false,
      hasSelection: false,
      focusedAvoidZoneId: null,
      appLike: false,
      msSinceScroll: 10_000,
      ...init.signals,
    },
  };
}

export function defaultPlatforms(width: number, height: number): Platform[] {
  return [
    platform('ground', { x: 0, y: height, width, height: 0 }, { semantic: 'edge', material: 'ground', climbLeft: false, climbRight: false, domCapabilities: { canComposite: false, canClip: false, canLiftGlyph: false, liftRegion: null } }),
    platform('heading', { x: 120, y: 120, width: 520, height: 48 }, { semantic: 'heading' }),
    platform('card-a', { x: 120, y: 260, width: 360, height: 180 }),
    platform('card-b', { x: 560, y: 320, width: 360, height: 200 }),
    platform('code', { x: 120, y: 520, width: 400, height: 120 }, { semantic: 'code', material: 'code', domCapabilities: { canComposite: true, canClip: true, canLiftGlyph: false, liftRegion: null } }),
    platform('button', { x: 980, y: 600, width: 120, height: 40 }, { semantic: 'control', material: 'control', domCapabilities: { canComposite: true, canClip: true, canLiftGlyph: false, liftRegion: 'paint' } }),
  ];
}

/** 以不可变方式修改快照中的某个平台 */
export function withPlatform(snap: PageSnapshot, id: EntityId, patch: Partial<Platform>): PageSnapshot {
  return { ...snap, platforms: snap.platforms.map((p) => (p.id === id ? { ...p, ...patch } : p)) };
}
