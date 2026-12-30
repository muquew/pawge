/** 每条镜头：在哪张网页上，谁站在哪儿，什么时候做什么。marks 记下做到了哪一步，cuts.mjs 按它剪 */
import * as pages from './pages.mjs';
import { linear } from './rig.mjs';

/** 点名演一个把戏，从真的演起来那一刻算起 */
const trick = (skill, sel) => ({ script: [[0.1, (c) => c.cast(0, skill, sel)]], marks: [['go', async (c) => (await c.pet(0))?.skill !== null]] });

/**
 * 一页小故事：访客把变色龙甩出窗口，书签精灵看着它飞走，转头盖了个“已读”；
 * 变色龙气得发紫，从出去的那条边探头瞪人，跳回来还在生气，摸一摸才变回绿色。
 */
const story = (lang) => ({
  ...pages.article(lang), seed: 3, pets: ['bookmark', 'chameleon'], spots: [['#lead', 0.62], ['#next', 0.84]], settle: 5, dur: 17,
  marks: [
    ['gone', async (c) => c.now() > 1.2 && (await c.pet(1)).left > 832],
    // 盖章：走到段落末尾，趴下读，读完站起来，大约一秒以后章落下
    ['walks', async (c) => { const p = await c.pet(0); return p.skill === 'stamp' && p.bottom < 302; }],
    ['reads', async (c) => (await c.pet(0)).bottom > 305],
    ['rises', async (c) => (await c.pet(0)).bottom < 302],
    ['peek', async (c) => (await c.pet(1)).left < 818],
    ['back', async (c) => { const p = await c.pet(1); return p.stance === 'grounded' && p.right < 815; }],
  ],
  script: [
    [0, async (c) => { const b = await c.pet(1); c.mouse = { x: b.x, y: b.y - 4 }; c.move({ x: b.x + 1, y: b.y - 6 }, 0.1); }],
    [0.3, (c) => c.press()], [0.36, (c) => c.move({ x: 560, y: 250 }, 0.42)], [0.8, (c) => c.move({ x: 480, y: 262 }, 0.28)],
    [1.1, (c) => c.move({ x: 826, y: 150 }, 0.14, linear)], [1.23, (c) => c.release()], [1.7, (c) => c.move({ x: 640, y: 270 }, 0.9)],
    [['gone', 0.7], (c) => c.cast(0, 'stamp', '#lead')],
    [['back', 0.8], async (c) => { const b = await c.pet(1); c.move({ x: b.x + 12, y: b.y + 2 }, 0.5); }],
    [['back', 1.35], async (c) => { const b = await c.pet(1); c.move((q) => ({ x: b.x + 12 + Math.sin(q * 8 * Math.PI) * 20, y: b.y + 2 }), 1.6); }],
  ],
});

/** 短片多出来的几段：抢在访客前面拽住“收藏”，折成纸飞机飞过去，最后站到标语上 */
const extras = (lang) => ({
  tug: {
    ...pages.article(lang), pets: ['chameleon'], spots: [['#next', 0.3]], dur: 8, marks: trick('').marks,
    script: [...trick('tongue-pull', '#save').script, [['go', 1.9], (c) => { c.mouse = { x: 470, y: 300 }; c.move({ x: 752, y: 176 }, 0.8); }], [['go', 3], (c) => c.press()], [['go', 3.1], (c) => c.release()]],
  },
  plane: { ...pages.article(lang), pets: ['bookmark'], spots: [['#lead', 0.3]], dur: 8, ...trick('paper-plane', '#lead') },
  ending: { ...pages.ending(lang), scale: 1.5, near: 30, pets: ['chameleon', 'bookmark'], spots: [['#pet', 0.73], ['#pet', 0.25]], settle: 6, dur: 6, script: [[0.4, (c) => c.cast(0, 'camouflage', '#pet')]] },
});

const TILE = { w: 415, h: 290, vh: 520, scale: 1.5 };
export const takes = (lang) => ({
  story: story(lang),
  ...extras(lang),
  stamp: { ...TILE, ...pages.bread(lang), pets: ['bookmark'], spots: [['#para', 0.45]], dur: 8, ...trick('stamp', '#para') },
  // 它拽着按钮不放，光标一过来就松口，装作没事
  tongue: { ...TILE, ...pages.save(lang), pets: ['chameleon'], spots: [['#next', 0.3]], dur: 8, marks: trick('').marks,
    script: [...trick('tongue-pull', '#save').script, [['go', 2.4], (c) => { c.mouse = { x: 440, y: 262 }; c.move({ x: 306, y: 104 }, 0.75); }], [['go', 3.6], (c) => c.press()], [['go', 3.7], (c) => c.release()], [['go', 4.5], (c) => c.move({ x: 440, y: 240 }, 0.7)]] },
});
