/** 每条镜头：在哪张网页上，谁站在哪儿，什么时候做什么。marks 记下做到了哪一步，cuts.mjs 按它剪 */
import * as pages from './pages.mjs';
import { linear } from './rig.mjs';

/** 点名演一个把戏，从真的演起来那一刻算起 */
const trick = (skill, sel) => ({ script: [[0.1, (c) => c.cast(0, skill, sel)]], marks: [['go', async (c) => (await c.pet(0))?.skill !== null]] });
/** 从 p 滑到它身上，来回摸几下 */
const stroke = (i, from) => [
  [[from, 0.8], async (c) => { const b = await c.pet(i); c.move({ x: b.x + 12, y: b.y + 2 }, 0.5); }],
  [[from, 1.35], async (c) => { const b = await c.pet(i); c.move((q) => ({ x: b.x + 12 + Math.sin(q * 8 * Math.PI) * 20, y: b.y + 2 }), 1.6); }],
];

/**
 * 一页小故事，一镜到底：访客把变色龙甩出窗口，书签精灵朝它挥挥手，转头盖了个“已读”；
 * 变色龙气得发紫，从出去的那条边探头瞪人，跳回来还在生气，摸一摸才变回绿色。标语一直在画面里。
 */
const story = (lang, edge) => ({
  w: 560, h: 400, ...pages.home(lang), seed: 3, pets: ['bookmark', 'chameleon'], spots: [['#lead', 0.5], ['#pet', 0.5]], settle: 5, dur: 17,
  marks: [
    ['gone', async (c) => c.now() > 1.2 && (await c.pet(1)).left > edge + 2],
    ['peek', async (c) => (await c.pet(1)).left < edge - 12],
    ['back', async (c) => { const p = await c.pet(1); return p.stance === 'grounded' && p.right < edge - 15; }],
  ],
  script: [
    [0, async (c) => { const b = await c.pet(1); c.mouse = { x: b.x, y: b.y - 4 }; c.move({ x: b.x + 1, y: b.y - 6 }, 0.1); }],
    [0.3, (c) => c.press()], [0.36, (c) => c.move({ x: edge - 260, y: 70 }, 0.42)], [0.8, (c) => c.move({ x: edge - 360, y: 84 }, 0.28)],
    [1.1, (c) => c.move({ x: edge - 30, y: 50 }, 0.14, linear)], [1.23, (c) => c.release()], [1.7, (c) => c.move({ x: 470, y: 270 }, 0.9)],
    [1.2, (c) => c.cast(0, 'stamp', '#lead')],
    ...stroke(1, 'back'),
  ],
});

const TILE = { w: 415, h: 290, scale: 1.5 };
/** 它拽着按钮不放，光标一过来就松口，装作没事 */
const tongue = (lang) => ({
  ...TILE, ...pages.save(lang), pets: ['chameleon'], spots: [['#next', 0.3]], dur: 8, marks: trick('').marks,
  script: [...trick('tongue-pull', '#save').script, [['go', 2.4], (c) => { c.mouse = { x: 440, y: 262 }; c.move({ x: 306, y: 104 }, 0.75); }], [['go', 3.6], (c) => c.press()], [['go', 3.7], (c) => c.release()], [['go', 4.5], (c) => c.move({ x: 440, y: 240 }, 0.7)]],
});
/** 有人要输密码了，两只都把眼睛捂上 */
const typing = [...'raincoat42'].map((key, i) => [1 + i * 0.16, (c) => { void c.page.keyboard.press(key); }]);
const password = (lang) => ({
  w: 560, h: 200, ...pages.password(lang), pets: ['bookmark', 'chameleon'], spots: [['#sign', 0.25], ['#sign', 0.76]], dur: 9,
  marks: [['hides', async (c) => c.now() > 0.7 && (await c.pet(0)).action !== 'idle']],
  script: [[0.1, (c) => { c.mouse = { x: 590, y: 190 }; c.move({ x: 330, y: 166 }, 0.55); }], [0.72, (c) => c.press()], [0.8, (c) => c.release()], ...typing, [1.5, (c) => c.move({ x: 590, y: 196 }, 0.7)]],
});

/** 分享图：书签精灵坐在名字上，变色龙用舌头去拽它坐着的那块牌子 */
const share = (lang) => ({
  w: 640, h: 320, above: 120, scale: 1.55, ...pages.share(lang), pets: ['bookmark', 'chameleon'], spots: [['#name', 0.5, true], ['#pet', 0.5, true]], dur: 8,
  marks: [['go', async (c) => (await c.pet(1))?.skill !== null]], script: [[0.1, (c) => c.cast(1, 'tongue-pull', '#name')]],
});

const SHOTS = {
  story, tongue, password, share,
  plane: (lang) => ({ ...TILE, ...pages.hop(lang), pets: ['bookmark'], spots: [['#from', 0.4]], dur: 9, ...trick('paper-plane', '#to') }),
  browser: (lang) => ({ ...TILE, h: 250, ...pages.browser(lang), pets: ['chameleon'], spots: [['#win', 0.6]], dur: 1, script: [] }),
  code: (lang) => ({ ...TILE, h: 250, ...pages.code(lang), pets: ['bookmark'], spots: [['#code', 0.3]], dur: 1, script: [] }),
  night: (lang) => ({
    w: 560, h: 166, below: 400, ...pages.night(lang), hour: 2, pets: ['bookmark', 'chameleon'], spots: [['#url', 0.24], ['#url', 0.78]], dur: 8, script: [],
    until: async (c) => (await c.pet(0)).action === 'sleep' && (await c.pet(1)).action === 'sleep',
  }),
};

/** wide：左右（或上下）加边，铺满 16:9 */
export function take(lang, name, wide = false) {
  const { w, h } = SHOTS[name](lang, 0);
  const dx = wide ? Math.max(0, Math.round((h * 16 / 9 - w) / 2)) : 0, dy = wide ? Math.max(0, Math.round((w * 9 / 16 - h) / 2)) : 0;
  return { ...SHOTS[name](lang, w + dx), dx, dy };
}
