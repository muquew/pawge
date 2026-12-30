import { describe, expect, it } from 'vitest';
import { behaviourFaults, entityId, type SimFrame } from '../src/index.js';

const FPS = 30;
const CARD = entityId('card');

/** 一段记录：默认醒着站在一张卡片上不动，每帧按 at(t) 改几样 */
function record(seconds: number, at: (t: number, i: number) => Partial<SimFrame>): SimFrame[] {
  return Array.from({ length: Math.round(seconds * FPS) }, (_, i) => {
    const t = i / FPS;
    const over = at(t, i);
    const y = over.y ?? 400;
    return {
      t, pose: 'idle', expression: 'neutral', stance: 'grounded', x: 500, y, docY: over.docY ?? y, anchor: CARD, skill: null, skillStage: null, intent: undefined,
      ground: { x: 300, y, width: 600, height: 120 }, inView: true, whole: true, relaid: false, said: null, toldToSleep: false, swept: false, ...over,
    };
  });
}

const rules = (frames: SimFrame[]): string[] => [...new Set(behaviourFaults(frames).map((f) => f.rule))];
const ASLEEP = { stance: 'sleeping', pose: 'sleep', expression: 'sleepy' } as const;
const FLYING = { stance: 'airborne', anchor: null, ground: null } as const;

describe('behaviourFaults：说得通的不报', () => {
  it.each<[string, SimFrame[]]>([
    ['站着不动', record(2, () => ({}))],
    ['迈着步子走', record(2, (t) => ({ x: 400 + t * 60, pose: 'walk' }))],
    ['睡着，跟着页面滚出画面', record(3, (t) => ({ ...ASLEEP, y: 400 - t * 300, docY: 400, inView: t < 1.3 }))],
    ['睡着，床横着挪了，它跟着', record(2, (t) => ({ ...ASLEEP, x: 500 + t * 80, ground: { x: 300 + t * 80, y: 400, width: 600, height: 120 } }))],
    ['睡着，节点原地重建', record(2, (t) => ({ ...ASLEEP, anchor: t < 1 ? CARD : entityId('card-again') }))],
    ['张着眼往下掉', record(1, (t) => ({ ...FLYING, pose: 'fall', y: 300 + t * 500 }))],
    ['睡着的那一下说了句“我眯一会儿”', record(2, (_, i) => ({ ...(i >= 10 ? ASLEEP : {}), said: i === 11 ? 'line.sleep' : null }))],
    ['页面自己重排，跟着换了位置', record(2, (t, i) => ({ y: t < 1 ? 400 : 700, relaid: i === FPS }))],
    ['醒了又被哄去睡', record(6, (t) => (t < 2 || t > 4 ? { ...ASLEEP, toldToSleep: t > 3 } : { toldToSleep: t > 3 }))],
    ['页面一下往回翻，脚下的卡片沉下去，站到了窗口下沿上', record(2, (t) => (t < 1 ? { y: 340, docY: 3000 } : { y: 760, docY: 2880, anchor: entityId('ground'), ground: null }))],
    ['扒着内层滚动区里的卡片，跟着它滚', record(1, (t) => ({ stance: 'climbing', pose: 'climb', anchor: null, ground: null, y: 860 - t * 1200, docY: 860 - t * 1200, inView: t < 0.6 }))],
    ['从窗口下沿爬上来', record(2, (t) => ({ stance: 'climbing', pose: 'climb', anchor: null, ground: null, y: 1000 - t * 200, inView: t > 0.5 }))],
    ['演着把戏走出画面，不到一秒半就收了', record(3, (t) => ({ inView: t < 1, skill: t < 2 ? 'stomp' : null, skillStage: t < 2 ? 'perform' : null }))],
    ['走到同伴跟前停下', record(3, (t) => ({ x: 400 + Math.min(t, 2) * 60, pose: t < 2 ? 'walk' : 'idle', beside: 2.2 - Math.min(t, 2) * 0.55 }))],
    ['和同伴叠着，自己走开', record(2, (t) => ({ x: 400 + t * 60, pose: 'walk', beside: t * 0.6 }))],
    ['走自己的路，同伴从后面赶上来、从它身上过去', record(3, (t) => ({ x: 400 + t * 60, pose: 'walk', beside: Math.abs(110 - 80 * t) / 60, besideX: 290 + t * 140 }))],
  ])('%s', (_name, frames) => {
    expect(behaviourFaults(frames)).toEqual([]);
  });
});

describe('behaviourFaults：说不通的报出来', () => {
  it.each<[string, string, SimFrame[]]>([
    ['sleeper-moved', '睡着换到另一张卡片上', record(2, (t) => (t < 1 ? ASLEEP : { ...ASLEEP, anchor: entityId('other'), y: 520 }))],
    ['sleeper-moved', '睡着沿着床平移', record(2, (t) => ({ ...ASLEEP, x: 500 + t * 30 }))],
    ['eyes-shut-moving', '闭着眼走', record(2, (t) => ({ x: 400 + t * 60, pose: 'walk', expression: 'sleepy' }))],
    ['eyes-shut-moving', '闭着眼在半空', record(1, (t) => ({ ...FLYING, pose: 'fall', expression: 'sleepy', y: 300 + t * 300 }))],
    ['sliding', '坐着平移', record(2, (t) => ({ x: 400 + t * 60, pose: 'sit' }))],
    ['calm-in-mid-air', '在半空坐着', record(1, (t) => ({ ...FLYING, pose: 'sit', y: 300 + t * 300 }))],
    ['calm-in-mid-air', '挂在卡片边上坐着', record(2, () => ({ stance: 'climbing', anchor: null, ground: null, pose: 'sit' }))],
    ['performing-unseen', '在画外演个没完', record(4, (t) => ({ inView: t < 1, skill: 'stomp', skillStage: 'perform' }))],
    ['teleported', '一眨眼到了屏幕另一头', record(2, (t) => ({ x: t < 1 ? 400 : 800 }))],
    ['teleported', '凭空出现在屏幕中间', record(2, (t) => (t < 1 ? { y: -400, inView: false, anchor: null, ground: null } : {}))],
    ['teleported', '被点了一下就不见了', record(2, (t) => (t < 1 ? {} : { y: 1000, inView: false, anchor: null, ground: null }))],
    ['asleep-again', '醒来几步路又睡着', record(8, (t) => (t < 2 || t > 6 ? { ...ASLEEP, x: t < 2 ? 400 : 640 } : { x: 400 + (t - 2) * 60, pose: 'walk' }))],
    ['stuck', '挂在卡片底下不动', record(5, () => ({ stance: 'climbing', pose: 'climb', anchor: null, ground: null }))],
    ['sliding', '比划着平移（宠物自己的姿势）', record(2, (t) => ({ x: 400 + t * 60, pose: 'x-adjustClip' }))],
    ['off-ground', '台面滚走了，它还停在原处', record(3, (t) => ({ ground: { x: 300, y: 400 - t * 40, width: 600, height: 120 } }))],
    ['twitching', '走一步停一步', record(2, (_, i) => ({ pose: i % 6 < 3 ? 'walk' : 'idle' }))],
    ['through-peer', '从同伴身上走过去', record(4, (t) => ({ x: 400 + t * 60, pose: 'walk', beside: Math.abs(1.6 - t) * 0.8 }))],
    ['through-peer', '从后面赶上走得慢的同伴，从它身上过去', record(3, (t) => ({ x: 290 + t * 140, pose: 'walk', beside: Math.abs(110 - 80 * t) / 60, besideX: 400 + t * 60 }))],
    ['talking-asleep', '睡着了还说话', record(3, (_, i) => ({ ...ASLEEP, said: i === 60 ? 'line.hint' : null }))],
  ])('%s：%s', (rule, _name, frames) => {
    expect(rules(frames)).toContain(rule);
  });

  it('宠物说明了是边走边摆的姿势就不算打滑', () => {
    const frames = record(2, (t) => ({ x: 400 + t * 60, pose: 'x-sneak' }));
    expect(rules(frames)).toEqual(['sliding']);
    expect(behaviourFaults(frames, { movingPoses: ['x-sneak'] })).toEqual([]);
  });

  it('同一回只记一次，过去了再犯另记一次', () => {
    const frames = record(6, (t) => ({ x: 400 + t * 60, pose: t < 2 || t >= 4 ? 'sit' : 'walk' }));
    expect(behaviourFaults(frames).filter((f) => f.rule === 'sliding')).toHaveLength(2);
  });
});
