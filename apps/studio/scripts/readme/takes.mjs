/** 每条镜头：在哪张网页上，谁站在哪儿，什么时候做什么。marks 记下做到了哪一步，cuts.mjs 按它剪 */
import * as pages from './pages.mjs';
import { linear } from './rig.mjs';

/** 点名演一个把戏，从真的演起来那一刻算起 */
const trick = (skill, sel) => ({ script: [[0.1, (c) => c.cast(0, skill, sel)]], marks: [['go', async (c) => (await c.pet(0))?.skill !== null]] });
/** 从 from 那一步算起，光标滑到它身上，来回摸几下 */
const stroke = (i, from) => [
  [[from, 0.8], async (c) => { const b = await c.pet(i); c.move({ x: b.x + 12, y: b.y + 2 }, 0.5); }],
  [[from, 1.35], async (c) => { const b = await c.pet(i); c.move((q) => ({ x: b.x + 12 + Math.sin(q * 8 * Math.PI) * 20, y: b.y + 2 }), 1.6); }],
];

/**
 * 一页小故事，一镜到底：访客把变色龙甩出窗口，书签精灵跑到那句话的末尾，坐下读完，站起来盖了个“已读”；
 * 变色龙气得发紫，从出去的那条边探头瞪人，跳回来还在生气，摸一摸才变回绿色。标语一直在画面里。
 */
const story = (lang, edge) => ({
  w: 560, h: 400, ...pages.home(lang), seed: 3, pets: ['bookmark', 'chameleon'], spots: [['#lead', 0.5], ['#pet', 0.5]], settle: 5, dur: 17,
  marks: [
    ['gone', async (c) => c.now() > 1.7 && (await c.pet(1)).left > edge + 2],
    ['peek', async (c) => (await c.pet(1)).left < edge - 12],
    ['back', async (c) => { const p = await c.pet(1); return p.stance === 'grounded' && p.right < edge - 15; }],
  ],
  script: [
    [0, async (c) => { const b = await c.pet(1); c.mouse = { x: 470, y: 270 }; c.move({ x: b.x, y: b.y - 4 }, 0.62); }],
    [0.8, (c) => c.press()], [0.86, (c) => c.move({ x: edge - 260, y: 70 }, 0.42)], [1.3, (c) => c.move({ x: edge - 360, y: 84 }, 0.28)],
    [1.6, (c) => c.move({ x: edge - 30, y: 50 }, 0.14, linear)], [1.73, (c) => c.release()], [2.2, (c) => c.move({ x: 470, y: 270 }, 0.9)],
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
/** 把自己折成纸飞机，飞到右边那张上。画面一宽它就要多绕两圈，所以宽银幕也按这么宽拍，两边补底色（narrow）。只放大到 1.35 倍：到了 1.5 倍，折纸那一下回形针的圆头会被切平 */
const plane = (lang) => ({
  ...TILE, scale: 1.35, narrow: true, ...pages.hop(lang), pets: ['bookmark'], spots: [['#from', 0.5]], dur: 9, script: trick('paper-plane', '#to').script,
  marks: [...trick('').marks, ['lands', async (c) => { const p = await c.pet(0); return p?.stance === 'grounded' && p.x > 264; }]],
});
/** 有人要输密码了，谁都不看 */
const typing = [...'raincoat42'].map((key, i) => [1 + i * 0.16, (c) => { void c.page.keyboard.press(key); }]);
const password = (lang) => ({
  w: 560, h: 200, ...pages.password(lang), pets: ['bookmark', 'sheepdog', 'chameleon'], spots: [['#sign', 0.14], ['#sign', 0.5], ['#sign', 0.86]], dur: 9,
  marks: [['hides', async (c) => c.now() > 0.7 && (await c.pet(0)).action !== 'idle']],
  script: [[0.1, (c) => { c.mouse = { x: 590, y: 190 }; c.move({ x: 330, y: 156 }, 0.55); }], [0.72, (c) => c.press()], [0.8, (c) => c.release()], ...typing, [1.5, (c) => c.move({ x: 590, y: 196 }, 0.7)]],
});

/** 分享图：书签精灵坐在名字上，变色龙用舌头去拽它坐着的那块牌子 */
const share = (lang) => ({
  w: 640, h: 320, above: 120, scale: 1.55, ...pages.share(lang), pets: ['bookmark', 'chameleon'], spots: [['#name', 0.5, true], ['#pet', 0.5, true]], dur: 8,
  marks: [['go', async (c) => (await c.pet(1))?.skill !== null]], script: [[0.1, (c) => c.cast(1, 'tongue-pull', '#name')]],
});

const SHOTS = {
  story, tongue, password, share,
  plane,
  browser: (lang) => ({ ...TILE, h: 250, ...pages.browser(lang), pets: ['chameleon'], spots: [['#win', 0.6]], dur: 1, script: [] }),
  code: (lang) => ({ ...TILE, h: 250, ...pages.code(lang), pets: ['bookmark'], spots: [['#code', 0.3]], dur: 1, script: [] }),
  night: (lang) => ({
    w: 560, h: 166, below: 400, ...pages.night(lang), hour: 2, pets: ['bookmark', 'sheepdog', 'chameleon'], spots: [['#url', 0.14], ['#url', 0.5], ['#url', 0.86]], dur: 8, script: [],
    until: async (c) => (await Promise.all([0, 1, 2].map((i) => c.pet(i)))).every((p) => p.action === 'sleep'),
  }),
};

/** wide：左右（或上下）加边，铺满 16:9 */
export function take(lang, name, wide = false) {
  const { w, h, narrow } = SHOTS[name](lang, 0);
  wide &&= !narrow;
  const dx = wide ? Math.max(0, Math.round((h * 16 / 9 - w) / 2)) : 0, dy = wide ? Math.max(0, Math.round((w * 9 / 16 - h) / 2)) : 0;
  return { ...SHOTS[name](lang, w + dx), dx, dy };
}
