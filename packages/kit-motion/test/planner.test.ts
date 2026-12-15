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

  it('悬在半空、侧壁够不着的卡片：爬视口侧壁再侧跃上去', () => {
    const snap = createSnapshot();
    const path = planPath({ ...base, snapshot: snap, startPlatformId: entityId('ground'), startX: 600, goalPlatformId: entityId('heading'), goalX: 300 });
    expect(path).not.toBeNull();
    expect(path?.some((s) => s.kind === 'wallClimb')).toBe(true);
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
