import { createSnapshot, entityId, platform } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';
import { MOTION_PARAMS, planPath, solveJump } from '../src/index.js';

const base = { halfWidth: 27, heightPx: 72, scale: 1, params: MOTION_PARAMS, preferClimb: false } as const;

describe('solveJump', () => {
  it('弹道正好落在目标点，弧顶高度 = 上升高度 + 净空', () => {
    const g = 1800;
    const sol = solveJump(100, 500, 260, 400, g, 25, 158);
    expect(sol).not.toBeNull();
    if (!sol) return;
    // 解析积分验证落点
    const x = 100 + sol.vx * sol.time;
    const y = 500 + sol.vy * sol.time + 0.5 * g * sol.time * sol.time;
    expect(x).toBeCloseTo(260, 6);
    expect(y).toBeCloseTo(400, 6);
    expect((sol.vy * sol.vy) / (2 * g)).toBeCloseTo(125, 6);
  });

  it('超过单次起跳高度上限（2.2 × 身高）返回 null', () => {
    expect(solveJump(0, 800, 50, 600, 1800, 25, 158)).toBeNull();
  });
});

describe('planPath：嵌套滚动感知 A*', () => {
  it('卡片底边贴着地面时走过去爬侧壁（四段攀爬）', () => {
    const snap = createSnapshot({
      platforms: [
        platform('ground', { x: 0, y: 800, width: 1280, height: 0 }, { semantic: 'edge', climbLeft: false, climbRight: false }),
        platform('box', { x: 600, y: 500, width: 300, height: 300 }),
      ],
    });
    const path = planPath({ ...base, snapshot: snap, startPlatformId: entityId('ground'), startX: 100, goalPlatformId: entityId('box'), goalX: 750 });
    expect(path?.map((s) => s.kind)).toEqual(['walk', 'climb', 'walk']);
    const climb = path?.[1];
    expect(climb?.kind === 'climb' && climb.side).toBe(-1);
    // 不会爬的宠物（climbCards: false）：一段也不爬，改从屏幕侧边走出去、再从上面落到卡片上
    const off = planPath({ ...base, params: { ...MOTION_PARAMS, climbCards: false, climbViewportWalls: false }, snapshot: snap, startPlatformId: entityId('ground'), startX: 100, goalPlatformId: entityId('box'), goalX: 750, viaOffscreen: true });
    expect(off).not.toBeNull();
    expect(off?.map((s) => s.kind)).not.toContain('climb');
  });

  it('卡片侧边外头隔着一道窄缝就是旁边卡片里的字：走另一侧爬上去；两侧都贴着字，闲逛的不去，点了名的照样去', () => {
    const at = (...text: Array<readonly [number, number]>): ReturnType<typeof createSnapshot> => ({
      ...createSnapshot({ platforms: [platform('ground', { x: 0, y: 800, width: 1280, height: 0 }, { semantic: 'edge', climbLeft: false, climbRight: false }), platform('box', { x: 600, y: 500, width: 300, height: 300 })] }),
      bareText: text.map(([x, y]) => ({ x, y, width: 120, height: 20 })),
    });
    const req = { ...base, params: { ...MOTION_PARAMS, climbViewportWalls: false }, startPlatformId: entityId('ground'), startX: 100, goalPlatformId: entityId('box'), goalX: 750 };
    const side = (snapshot: ReturnType<typeof createSnapshot>, viaOffscreen: boolean): number | null => {
      const climb = planPath({ ...req, snapshot, viaOffscreen })?.find((s) => s.kind === 'climb');
      return climb?.kind === 'climb' ? climb.side : null;
    };
    expect(side(at(), false)).toBe(-1);
    // 左边 16px 外就是字
    expect(side(at([464, 600]), false)).toBe(1);
    // 离得够远、在它爬的那一截上面，都不碍事
    expect(side(at([430, 600]), false)).toBe(-1);
    expect(side(at([464, 440]), false)).toBe(-1);
    expect(planPath({ ...req, snapshot: at([464, 600], [916, 600]), viaOffscreen: false })).toBeNull();
    expect(side(at([464, 600], [916, 600]), true)).not.toBeNull();
  });

  it('点了名要站在哪一点（exact）：台面断成几截时去离它最近的那一截，已经在同一块台面的另一截上也跳过去；那一截到不了才停在到得了的', () => {
    const at = (segs: Array<[number, number]>, card: { y: number; h: number } = { y: 700, h: 20 }): ReturnType<typeof createSnapshot> =>
      createSnapshot({ platforms: [platform('from', { x: 100, y: 780, width: 300, height: 20 }, { climbLeft: false, climbRight: false }), platform('wide', { x: 0, y: card.y, width: 1200, height: card.h }, { climbLeft: false, climbRight: false, walkableSegments: segs })] });
    const end = (snapshot: ReturnType<typeof createSnapshot>, startPlatformId: string, startX: number, exact: boolean): number | undefined => {
      const last = planPath({ ...base, snapshot, startPlatformId: entityId(startPlatformId), startX, goalPlatformId: entityId('wide'), goalX: 700, viaOffscreen: false, exact })?.at(-1);
      return last?.kind === 'walk' ? Math.round(last.dx) : undefined;
    };
    const near = at([[100, 420], [560, 1100]]);
    expect(end(near, 'from', 250, true)).toBe(700);
    expect(end(near, 'wide', 250, true)).toBe(700);
    // 光说去哪块台面的：先够得着哪截就哪截
    expect(end(near, 'wide', 250, false)).toBe(420);
    // 中间的沟太宽，跳不过去
    const far = at([[100, 420], [1050, 1100]]);
    expect(end(far, 'from', 250, true)).toBe(420);
  });

  it('够得着的矮台阶直接跳上去，宽沟跳过去，低处走下台沿', () => {
    const snap = createSnapshot({
      platforms: [
        platform('ground', { x: 0, y: 800, width: 1280, height: 0 }, { semantic: 'edge', climbLeft: false, climbRight: false }),
        platform('step', { x: 300, y: 700, width: 200, height: 20 }, { climbLeft: false, climbRight: false }),
        platform('far', { x: 640, y: 690, width: 200, height: 20 }, { climbLeft: false, climbRight: false }),
      ],
    });
    const up = planPath({ ...base, snapshot: snap, startPlatformId: entityId('ground'), startX: 100, goalPlatformId: entityId('step'), goalX: 400 });
    expect(up?.map((s) => s.kind)).toEqual(['walk', 'jump', 'walk']);
    const across = planPath({ ...base, snapshot: snap, startPlatformId: entityId('step'), startX: 400, goalPlatformId: entityId('far'), goalX: 700 });
    expect(across?.some((s) => s.kind === 'jump' && !s.drop)).toBe(true);
    const down = planPath({ ...base, snapshot: snap, startPlatformId: entityId('step'), startX: 400, goalPlatformId: entityId('ground'), goalX: 100 });
    expect(down?.some((s) => s.kind === 'jump' && s.drop)).toBe(true);
  });

  it('悬在半空、侧壁够不着的卡片：爬视口侧壁再侧跃上去；climbViewportWalls 关掉时别无他路就从屏幕边出画、从顶上落回', () => {
    const snap = createSnapshot();
    const req = { ...base, snapshot: snap, startPlatformId: entityId('ground'), startX: 600, goalPlatformId: entityId('heading'), goalX: 300 };
    const path = planPath(req);
    expect(path).not.toBeNull();
    expect(path?.some((s) => s.kind === 'wallClimb')).toBe(true);
    // 页面内容够不着地面（短页面、落在视口底边）：不爬视口边（那儿什么也没画），也不困在底边
    const off = { ...MOTION_PARAMS, climbViewportWalls: false };
    const out = planPath({ ...req, params: off });
    expect(out?.some((s) => s.kind === 'wallClimb')).toBe(false);
    expect(out?.some((s) => s.kind === 'reenter' && s.toId === entityId('heading'))).toBe(true);
    // 闲逛（viaOffscreen: false）不这么走：到不了就是到不了
    expect(planPath({ ...req, params: off, viaOffscreen: false })).toBeNull();
    // 有一座立在地上的塔（看得见的侧边）能爬：关掉时走塔，不爬视口边
    const tower = createSnapshot({ platforms: [...snap.platforms, platform('tower', { x: 940, y: 380, width: 160, height: 420 })] });
    const viaTower = planPath({ ...req, snapshot: tower, goalPlatformId: entityId('card-b'), goalX: 740, params: off });
    expect(viaTower).not.toBeNull();
    expect(viaTower?.some((s) => s.kind === 'wallClimb')).toBe(false);
    expect(viaTower?.some((s) => s.kind === 'climb' && s.toId === entityId('tower'))).toBe(true);
  });

  it('不爬视口边上的竖边、不经过画外的台面；中途尽量不落到视口底边的地面上', () => {
    const ground = platform('ground', { x: 0, y: 800, width: 1280, height: 0 }, { semantic: 'edge', climbLeft: false, climbRight: false });
    const noWalls = { ...MOTION_PARAMS, climbViewportWalls: false };
    // 通栏区块：左边就是视口左边，爬上去像挂在屏幕边上
    const bleed = createSnapshot({ platforms: [ground, platform('band', { x: 0, y: 500, width: 1000, height: 300 }, { climbRight: false })], walls: [] });
    expect(planPath({ ...base, params: noWalls, snapshot: bleed, startPlatformId: entityId('ground'), startX: 1200, goalPlatformId: entityId('band'), goalX: 200 })?.some((s) => s.kind === 'climb' && s.side < 0) ?? false).toBe(false);
    // 区块左边离视口左边只有 23px（圆角深色区块）：外侧挤不下身子，也不爬
    const inset = createSnapshot({ platforms: [ground, platform('band', { x: 23, y: 500, width: 1000, height: 300 }, { climbRight: false })], walls: [] });
    expect(planPath({ ...base, params: noWalls, snapshot: inset, startPlatformId: entityId('ground'), startX: 1200, goalPlatformId: entityId('band'), goalX: 200 })?.some((s) => s.kind === 'climb' && s.side < 0) ?? false).toBe(false);
    // 高墙顶在视口上沿外：不爬上去再从画外下来，到旁边的卡片去只能走别的路
    const tall = createSnapshot({
      platforms: [ground, platform('tower', { x: 400, y: -300, width: 200, height: 1100 }), platform('shelf', { x: 700, y: 300, width: 200, height: 20 }, { climbLeft: false, climbRight: false })],
      walls: [],
    });
    const viaTop = planPath({ ...base, params: noWalls, snapshot: tall, startPlatformId: entityId('ground'), startX: 100, goalPlatformId: entityId('shelf'), goalX: 800 });
    expect(viaTop?.some((s) => (s.kind === 'climb' || s.kind === 'jump') && 'toId' in s && s.toId === entityId('tower')) ?? false).toBe(false);
    // 两张卡片之间能跳过去就不先落到地面上再走
    const hop = createSnapshot({ platforms: [ground, platform('a', { x: 100, y: 600, width: 300, height: 200 }), platform('b', { x: 520, y: 600, width: 300, height: 200 })], walls: [] });
    const p = planPath({ ...base, params: noWalls, snapshot: hop, startPlatformId: entityId('a'), startX: 200, goalPlatformId: entityId('b'), goalX: 700 });
    expect(p?.some((s) => 'toId' in s && s.toId === entityId('ground')) ?? true).toBe(false);
    // 两张卡片隔得太远、跳不过去：不从卡片上跳到窗口下沿、沿屏幕底边走过去再爬上去（没有路线，大脑换个去处）
    const far = createSnapshot({ platforms: [ground, platform('a', { x: 40, y: 300, width: 200, height: 400 }), platform('b', { x: 900, y: 600, width: 300, height: 200 })], walls: [] });
    expect(planPath({ ...base, params: noWalls, snapshot: far, startPlatformId: entityId('a'), startX: 140, goalPlatformId: entityId('b'), goalX: 1000, viaOffscreen: false })).toBeNull();
    // 本来就站在窗口下沿上：从那儿出发照常（走过去、爬上去）
    expect(planPath({ ...base, params: noWalls, snapshot: far, startPlatformId: entityId('ground'), startX: 700, goalPlatformId: entityId('b'), goalX: 1000 })).not.toBeNull();
  });

  it('走下台沿往下落时不从字前面掉过去：右边那一竖条有小字，就从左边下', () => {
    const ground = platform('ground', { x: 0, y: 800, width: 1280, height: 0 }, { semantic: 'edge', climbLeft: false, climbRight: false });
    const card = platform('card', { x: 400, y: 300, width: 200, height: 120 });
    const plan = (bareText: ReadonlyArray<{ x: number; y: number; width: number; height: number }>): ReturnType<typeof planPath> =>
      planPath({ ...base, snapshot: createSnapshot({ platforms: [ground, card], walls: [], bareText }), startPlatformId: entityId('card'), startX: 560, goalPlatformId: entityId('ground'), goalX: 1000 });
    // 卡片左边 400、右边 600：起跳点 = 400 + takeoffDx
    const takeoffX = (path: ReturnType<typeof planPath>): number | null => {
      const j = path?.find((s) => s.kind === 'jump');
      return j?.kind === 'jump' ? 400 + j.takeoffDx : null;
    };
    // 什么都没有时从离目标近的右边下
    expect(takeoffX(plan([]))).toBeGreaterThan(500);
    // 右边台沿下面有一行小字：改从左边下
    expect(takeoffX(plan([{ x: 590, y: 560, width: 90, height: 18 }]))).toBeLessThan(500);
  });

  it('正下方要去的那一点上头有个按钮（卡片角上）：往里挪到按钮旁边再直落下去，剩下几步在下面走，不绕到卡片另一头', () => {
    const ground = platform('ground', { x: 0, y: 900, width: 1080, height: 0 }, { semantic: 'edge', climbLeft: false, climbRight: false });
    const wide = (name: string, y: number, height: number): ReturnType<typeof platform> => platform(name, { x: 90, y, width: 900, height }, { climbLeft: false, climbRight: false });
    const button = (x: number): ReturnType<typeof platform> => platform(`button${x}`, { x, y: 320, width: 80, height: 40 }, { semantic: 'control', climbLeft: false, climbRight: false, walkableSegments: [] });
    const plan = (goalX: number, ...buttons: ReadonlyArray<ReturnType<typeof platform>>): ReturnType<typeof planPath> =>
      planPath({ ...base, params: { ...MOTION_PARAMS, climbViewportWalls: false }, snapshot: createSnapshot({ platforms: [ground, wide('top', 300, 80), wide('middle', 480, 80), wide('low', 660, 80), ...buttons], walls: [] }), startPlatformId: entityId('top'), startX: 830, goalPlatformId: entityId('low'), goalX, exact: true });
    const drops = (path: ReturnType<typeof planPath>): number[] => (path ?? []).flatMap((s) => (s.kind === 'jump' ? [90 + s.takeoffDx] : []));
    const end = (path: ReturnType<typeof planPath>): number => (path?.at(-1)?.kind === 'walk' ? 90 + (path.at(-1) as { dx: number }).dx : NaN);
    expect(drops(plan(950))).toEqual([950, 950]);
    // 按钮占着 890–970：身子（半宽 27）让开它，从 863 落下去
    const past = plan(950, button(890));
    expect(drops(past)[0]).toBeCloseTo(863, 0);
    expect(end(past)).toBeCloseTo(950, 0);
    // 挨着的两个按钮一起让开
    expect(drops(plan(950, button(890), button(800)))[0]).toBeCloseTo(773, 0);
    // 去另一头也一样
    expect(drops(plan(130, button(110)))[0]).toBeCloseTo(217, 0);
  });

  it('perch: never 的平台不可作为落脚点；不存在的目标返回 null', () => {
    const snap = createSnapshot({
      platforms: [
        platform('ground', { x: 0, y: 800, width: 1280, height: 0 }, { semantic: 'edge' }),
        platform('no', { x: 300, y: 740, width: 200, height: 60 }, { perch: 'never' }),
      ],
    });
    expect(planPath({ ...base, snapshot: snap, startPlatformId: entityId('ground'), startX: 100, goalPlatformId: entityId('no'), goalX: 400 })).toBeNull();
    expect(planPath({ ...base, snapshot: snap, startPlatformId: entityId('ground'), startX: 100, goalPlatformId: entityId('nope'), goalX: 400 })).toBeNull();
  });

  it('目标被外框罩住、或压在一张更宽的卡片正下方：普通路线不通时才穿台直上直下', () => {
    const snap = createSnapshot({
      platforms: [
        platform('ground', { x: 0, y: 800, width: 1280, height: 0 }, { semantic: 'edge', climbLeft: false, climbRight: false }),
        platform('frame', { x: 200, y: 300, width: 800, height: 400 }, { climbLeft: false, climbRight: false }),
        platform('card', { x: 600, y: 420, width: 300, height: 120 }, { climbLeft: false, climbRight: false }),
        platform('note', { x: 620, y: 520, width: 200, height: 40 }, { climbLeft: false, climbRight: false }),
      ],
      walls: [],
    });
    const plan = (from: string, x: number, to: string, gx: number): ReturnType<typeof planPath> =>
      planPath({ ...base, snapshot: snap, startPlatformId: entityId(from), startX: x, goalPlatformId: entityId(to), goalX: gx });
    const through = (path: ReturnType<typeof planPath>, drop: boolean): boolean => path?.some((s) => s.kind === 'jump' && s.through === true && s.drop === drop) ?? false;
    // 外框顶上 → 框里的卡片：先跳一下，穿过框顶落下去
    expect(through(plan('frame', 300, 'card', 750), true)).toBe(true);
    // 卡片 → 它正下方的便签
    expect(through(plan('card', 700, 'note', 700), true)).toBe(true);
    // 便签 → 头顶的卡片：直着跳上去
    expect(through(plan('note', 700, 'card', 700), false)).toBe(true);
    // 有普通路线时不穿台：卡片走下台沿落到地面
    expect(plan('card', 700, 'ground', 100)?.some((s) => s.kind === 'jump' && s.through === true)).toBe(false);
  });

  it('卡片里的标题和正文只能从卡片顶边穿台落进去：不从侧边跳进去，也不规划会先踩上卡片顶边的跳跃', () => {
    // 首页示范页：左边一段正文，右边一张卡片（顶边 225），卡片里的标题比顶边低 22px、正文再低一些
    const snap = createSnapshot({
      platforms: [
        platform('para', { x: 618, y: 291, width: 306, height: 107 }, { climbLeft: false, climbRight: false }),
        platform('card', { x: 974, y: 225, width: 212, height: 125 }),
        platform('card-title', { x: 996, y: 247, width: 126, height: 22 }, { semantic: 'heading', climbLeft: false, climbRight: false }),
        platform('card-text', { x: 996, y: 280, width: 155, height: 44 }, { climbLeft: false, climbRight: false }),
      ],
      walls: [],
    });
    for (const goal of ['card-title', 'card-text']) {
      const path = planPath({ ...base, halfWidth: 18, snapshot: snap, startPlatformId: entityId('para'), startX: 900, goalPlatformId: entityId(goal), goalX: 1060 });
      const jumps = (path ?? []).flatMap((s) => (s.kind === 'jump' ? [s] : []));
      // 第一跳上卡片顶边，再从顶边穿台落进去
      expect(jumps[0]?.toId).toBe(entityId('card'));
      expect(jumps.some((s) => s.fromId === entityId('card') && s.through === true && s.drop)).toBe(true);
      expect(jumps.some((s) => s.fromId === entityId('para') && s.toId !== entityId('card'))).toBe(false);
    }
    // 从卡片里出来也走顶边：先直着跳上卡片顶，再跳回正文
    const out = planPath({ ...base, halfWidth: 18, snapshot: snap, startPlatformId: entityId('card-text'), startX: 1080, goalPlatformId: entityId('para'), goalX: 770 });
    const first = out?.find((s) => s.kind === 'jump');
    expect(first?.kind === 'jump' && first.toId).toBe(entityId('card'));
  });

  it('跨滚动容器的路径代价更高：几何上稍近的容器内台阶让位于同一文档流的台阶', () => {
    const scroller = entityId('scroller');
    const snap = createSnapshot({
      platforms: [
        platform('ground', { x: 0, y: 800, width: 1280, height: 0 }, { semantic: 'edge', climbLeft: false, climbRight: false }),
        platform('in', { x: 250, y: 700, width: 200, height: 100 }, { scrollParentId: scroller, climbLeft: false, climbRight: false }),
        platform('out', { x: 470, y: 700, width: 200, height: 100 }, { climbLeft: false, climbRight: false }),
        platform('top', { x: 300, y: 600, width: 300, height: 20 }, { climbLeft: false, climbRight: false }),
      ],
    });
    const path = planPath({ ...base, snapshot: snap, startPlatformId: entityId('ground'), startX: 440, goalPlatformId: entityId('top'), goalX: 450 });
    const via = path?.flatMap((s) => (s.kind === 'walk' ? [s.platformId] : []));
    expect(via).toContain(entityId('out'));
    expect(via).not.toContain(entityId('in'));
  });
});
