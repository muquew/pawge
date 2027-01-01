import { describe, expect, it } from 'vitest';
import { createRecordingContext2D, motionFaults, readDrawn, type DrawnPart, type MotionFrame } from '@pawge/testkit';

const H = 72;
const DT = 1 / 60;

/** 一块方的：中心在 (x, y)，往四面伸 r */
const box = (key: string, x: number, y: number, r = 10): DrawnPart => {
  const rec = createRecordingContext2D();
  rec.ctx.beginPath();
  rec.ctx.rect(x - r, y - r, 2 * r, 2 * r);
  rec.ctx.fill();
  const [part] = readDrawn(rec.calls);
  if (!part) throw new Error('没画出来');
  return { ...part, key };
};

interface At {
  readonly x?: number;
  /** 手相对脚在哪儿；null 是没画 */
  readonly hand?: number | null;
  readonly pose?: string;
  readonly air?: boolean;
  readonly held?: boolean;
}
/** 一段 60 帧的动作：at 给出第 i 帧脚在哪儿、手相对脚在哪儿、什么姿势 */
const play = (at: (i: number) => At): MotionFrame[] =>
  Array.from({ length: 60 }, (_, i) => {
    const { x = 0, hand = 0, pose = 'idle', air, held } = at(i);
    return { t: i * DT, x, y: 0, pose, air, held, parts: [box('body b', x, -40, 20), ...(hand === null ? [] : [box('hand h', x + hand, -40)])] };
  });
const faults = (f: MotionFrame[]) => motionFaults(f, { heightPx: H }).map((x) => [x.rule, x.part, Math.round(x.t / DT)]);

describe('动得顺不顺（motionFaults）', () => {
  it('匀速走、手慢慢摆，都没有毛病', () => {
    expect(faults(play((i) => ({ x: i * 3, hand: 20 * Math.sin(i / 8) })))).toEqual([]);
  });
  it('手一帧之内挪到另一边，是闪了一下', () => {
    expect(faults(play((i) => ({ hand: i < 30 ? -20 : 20 })))).toEqual([['pop', 'hand h', 30]]);
  });
  it('只有一帧挪开、下一帧又回来，是闪了一下：挪得少一些也看得出来', () => {
    expect(faults(play((i) => ({ hand: i === 30 ? 15 : 0 })))).toEqual([['flash', 'hand h', 30]]);
    expect(faults(play((i) => ({ hand: i < 30 ? 0 : 15 })))).toEqual([]);
  });
  it('分两三帧挪过去一大截，一样是跳', () => {
    for (const n of [2, 3]) expect(faults(play((i) => ({ hand: 40 * Math.min(1, Math.max(0, (i - 30) / n)) }))).map(([rule]) => rule)).toContain('pop');
  });
  it('手少画了几帧又回来，是闪没了；整只没画，每一帧都算', () => {
    expect(faults(play((i) => ({ hand: i >= 30 && i < 34 ? null : 0 })))).toEqual([['gone', 'hand h', 33]]);
    const f = play(() => ({})).map((o, i) => (i >= 30 && i < 32 ? { ...o, parts: [] } : o));
    expect(faults(f).filter(([, part]) => part === 'whole')).toEqual([['gone', 'whole', 30], ['gone', 'whole', 31]]);
  });
  it('拎着的时候挪到哪儿都不归它管，松手那一下跳开就归它了', () => {
    const drop = (jump: number): MotionFrame[] => play((i) => ({ x: i < 30 ? i * 2 : 58 + jump, held: i < 30, air: i < 40 }));
    expect(faults(drop(0))).toEqual([]);
    expect(faults(drop(40))).toEqual([['pop', 'whole', 30]]);
  });
  it('换了姿势停住、愣一会儿才接着动：停得急和愣着各记一笔', () => {
    const f = play((i) => ({ hand: i <= 20 ? i * 5 : i < 40 ? 100 : 100 + (i - 40) * 2, pose: i <= 20 ? 'walk' : 'idle' }));
    expect(faults(f).map(([rule]) => rule)).toEqual(['freeze', 'stall']);
  });
  it('同样一段路用几帧挪过去，就不算', () => {
    expect(faults(play((i) => ({ hand: -20 + 40 * Math.min(1, Math.max(0, (i - 25) / 10)) })))).toEqual([]);
  });
  it('一帧之内从站着到全速、又一帧站住，都记下来；慢慢快起来、慢下去就没有', () => {
    const SPEED = 3.7;
    const run = (ramp: number): MotionFrame[] => {
      let x = 0;
      return play((i) => {
        x += SPEED * Math.max(0, Math.min(1, (i - 10) / ramp, (50 - i) / ramp));
        return { x };
      });
    };
    expect(faults(run(1)).map(([rule, part]) => [rule, part])).toEqual([['jolt', 'whole'], ['jolt', 'whole']]);
    expect(faults(run(15))).toEqual([]);
  });
  it('半空里掉得越来越快是应该的', () => {
    expect(faults(play((i) => ({ x: 0.3 * i * i, air: true })))).toEqual([]);
  });
  it('换姿势的那一帧手忽然停住，是定住了；姿势没换，打拍子一样停下来不算', () => {
    const stop = (pose: string): MotionFrame[] => play((i) => ({ hand: Math.min(i, 30) * 5, pose: i <= 30 ? 'walk' : pose }));
    expect(faults(stop('idle'))).toEqual([['freeze', 'body', 31]]);
    expect(faults(stop('walk'))).toEqual([]);
  });
  it('两只手一样的笔画，交叉过去、先画哪只换了，都不算闪', () => {
    const f = Array.from({ length: 60 }, (_, i): MotionFrame => {
      const [l, r] = [box('hand h', -30 + i, -40), box('hand h', 30 - i, -38)];
      return { t: i * DT, x: 0, y: 0, pose: 'idle', parts: i % 2 === 0 ? [l, r] : [r, l] };
    });
    expect(motionFaults(f, { heightPx: H })).toEqual([]);
  });
  it('窗口外面挪到哪儿都看不见', () => {
    expect(motionFaults(play((i) => ({ x: i < 30 ? 0 : 900 })).map((f, i) => ({ ...f, unseen: i > 20 && i < 40 })), { heightPx: H })).toEqual([]);
  });
});

describe('从画的记录里读出身子在哪儿（readDrawn）', () => {
  const draw = (paint: (ctx: CanvasRenderingContext2D) => void): DrawnPart[] => {
    const rec = createRecordingContext2D();
    // 槽位画布：视口 (100, 50) 是左上角，两倍像素
    rec.ctx.setTransform(2, 0, 0, 2, -200, -100);
    paint(rec.ctx);
    return readDrawn(rec.calls);
  };
  /** 左、上、右、下各到哪儿 */
  const sides = (parts: DrawnPart[]): number[][] => parts.map(({ reach }) => [-(reach[8] ?? 0), -(reach[12] ?? 0), reach[0] ?? 0, reach[4] ?? 0].map((v) => Math.round(v * 100) / 100));
  const square = (ctx: CanvasRenderingContext2D, x: number, y: number, s: number): void => {
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + s, y);
    ctx.lineTo(x + s, y + s);
    ctx.lineTo(x, y + s);
  };
  it('是视口坐标，填色和描边算同一块', () => {
    const parts = draw((ctx) => {
      ctx.translate(120, 80);
      ctx.fillStyle = '#F00';
      square(ctx, 0, 0, 10);
      ctx.fill();
      ctx.stroke();
      square(ctx, 0, 0, 10);
      ctx.stroke();
    });
    expect(parts.map((p) => p.key)).toEqual(['fill #F00 4']);
    expect(sides(parts)).toEqual([[120, 80, 130, 90]]);
  });
  it('左右翻过来画，位置一样就是一样', () => {
    const at = (flip: number) => draw((ctx) => {
      ctx.translate(120, 80);
      ctx.scale(flip, 1);
      square(ctx, -5, 0, 10);
      ctx.fill();
    });
    expect(sides(at(-1))).toEqual(sides(at(1)));
  });
  it('剪掉的那一截看不见，不算；整块剪掉的没有', () => {
    const parts = draw((ctx) => {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, 500, 86);
      ctx.clip();
      square(ctx, 120, 80, 10);
      ctx.fill();
      square(ctx, 120, 90, 10);
      ctx.fill();
      ctx.restore();
    });
    expect(sides(parts)).toEqual([[120, 80, 130, 86]]);
  });
  it('影子和淡没了的看不出是身子，不算；restore 以后透明度也回来', () => {
    const parts = draw((ctx) => {
      ctx.save();
      ctx.globalAlpha *= 0.1;
      square(ctx, 120, 80, 10);
      ctx.fill();
      ctx.restore();
      ctx.globalAlpha *= 0.9;
      square(ctx, 150, 80, 10);
      ctx.fill();
      ctx.fillStyle = 'rgba(0, 0, 0, 0.2)';
      ctx.fillRect(100, 100, 50, 4);
    });
    expect(sides(parts)).toEqual([[150, 80, 160, 90]]);
  });
  it('像素画整只算一块，记重心', () => {
    const parts = draw((ctx) => {
      ctx.fillRect(110, 60, 4, 4);
      ctx.fillRect(114, 60, 4, 4);
    });
    expect(parts.map((p) => p.key)).toEqual(['pixels']);
    expect(sides(parts)).toEqual([[114, 62, 114, 62]]);
    expect([...(parts[0]?.cells ?? [])]).toEqual([110, 60, 114, 64, 114, 60, 118, 64]);
  });
});
