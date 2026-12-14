/**
 * Pawge Reactions — 属性×材质反应表（引擎层物理，作者不可改）
 * 专属规则优先，其次属性向量条件规则，最后按系兜底：10×14 永不返回空 effects。
 * 强度语义：产出 EffectDef.power = 规则 power × ctx.power（技能总强度，链式已含 0.7^depth）
 *           × ctx.confidence（材质置信度）。作者编排效果不经此表、不乘 confidence。
 */

export const FX_LAYER = {
  shake: 'body', grow: 'body', attract: 'body', glow: 'body', freeze: 'body', pixelate: 'body',
  burst: 'overlay', ripple: 'overlay', bloom: 'overlay', burn: 'overlay', shock: 'overlay',
  'shadow-stretch': 'overlay', sparkle: 'overlay',
};
const FX_KINDS = Object.keys(FX_LAYER);

// 元素物质身份（呈现层）：每系是一种有形物质，色为低饱和墨色，与珊瑚/炭灰/纸白同调
// fire=纸边余烬 water=墨滴 electric=静电裂纹 ice=霜晶 wind=纸屑
// shadow=折纸飞镖 light=墨迹晕开 gravity=回形针 sound=纸环 data=字形碎片
export const ELEMENT_STYLE = {
  fire:     { color: '#C46A50', shape: 'ember-scrap' },
  water:    { color: '#6E8B99', shape: 'ink-drop' },
  electric: { color: '#7A5E28', shape: 'static-scrap' },
  ice:      { color: '#8FA9AE', shape: 'frost' },
  wind:     { color: '#93A98B', shape: 'paper-scrap' },
  shadow:   { color: '#5C565E', shape: 'dart' },
  light:    { color: '#B08D57', shape: 'ink-bloom' },
  gravity:  { color: '#857791', shape: 'clip' },
  sound:    { color: '#B98D7C', shape: 'paper-ring' },
  data:     { color: '#6E8A7A', shape: 'glyph' },
};
export const SKILL_ELEMENTS = Object.keys(ELEMENT_STYLE);

function fxDef(kind, power, durationMs, delayMs = 0) {
  return { kind, power, durationMs, delayMs, layer: FX_LAYER[kind] || 'overlay' };
}

// 规则表：[element, material|'*'|prop条件, effects规格, chain?]
// prop 条件写成 'prop:flammable>=0.6'；chain: [element, prop条件?]（邻居须满足才扩散）
const REACTION_RULES = [
  // 火
  ['fire', 'prop:flammable>=0.6', [['burn', 0.9, 1100], ['glow', 0.55, 900]], ['fire', 'flammable>=0.6']],
  ['fire', 'water', [['ripple', 0.8, 900], ['burst', 0.5, 700]]],
  ['fire', 'ice', [['ripple', 0.85, 950], ['glow', 0.4, 800]], ['water', 'buoyant>=0.7']],
  ['fire', 'metal', [['glow', 0.8, 1000], ['shake', 0.25, 500]]],
  ['fire', 'glass', [['glow', 0.6, 900], ['sparkle', 0.5, 800]]],
  ['fire', 'data', [['pixelate', 0.6, 800], ['burn', 0.35, 700]]],
  ['fire', 'shadow', [['burn', 0.55, 900], ['shadow-stretch', 0.5, 900]]],
  // 水
  ['water', 'prop:living>=0.5', [['bloom', 0.9, 1200], ['grow', 0.5, 1000]], ['water', 'living>=0.5']],
  ['water', 'paper', [['ripple', 0.7, 900], ['grow', 0.35, 900]]],
  ['water', 'prop:conductive>=0.5', [['shock', 0.55, 700], ['ripple', 0.6, 850]], ['electric', 'conductive>=0.5']],
  ['water', 'ice', [['ripple', 0.65, 900], ['sparkle', 0.35, 700]]],
  ['water', 'fire', [['ripple', 0.8, 900]]],
  // 电
  ['electric', 'prop:conductive>=0.5', [['shock', 0.9, 800], ['glow', 0.5, 700]], ['electric', 'conductive>=0.5']],
  ['electric', 'glass', [['sparkle', 0.7, 800], ['shake', 0.3, 450]]],
  ['electric', 'paper', [['sparkle', 0.6, 750], ['burn', 0.3, 600]]],
  ['electric', 'plant', [['shock', 0.45, 650], ['shake', 0.35, 500]]],
  // 冰
  ['ice', 'water', [['freeze', 0.9, 1300], ['ripple', 0.5, 900]], ['ice', 'buoyant>=0.7']],
  ['ice', 'prop:living>=0.5', [['freeze', 0.7, 1200], ['sparkle', 0.4, 800]]],
  ['ice', 'glass', [['freeze', 0.65, 1100], ['sparkle', 0.55, 850]]],
  ['ice', 'metal', [['freeze', 0.6, 1100], ['shake', 0.2, 400]]],
  // 风
  ['wind', 'prop:buoyant>=0.5', [['shake', 0.55, 800], ['burst', 0.6, 850]], ['wind', 'buoyant>=0.62']],
  ['wind', 'water', [['ripple', 0.85, 1000], ['burst', 0.35, 700]], ['wind', 'buoyant>=0.6']],
  ['wind', 'shadow', [['shadow-stretch', 0.8, 1000], ['burst', 0.3, 650]]],
  ['wind', 'stone', [['burst', 0.4, 700], ['shake', 0.15, 400]]],
  // 影
  ['shadow', 'light', [['shadow-stretch', 0.9, 1100], ['freeze', 0.45, 1000]], ['shadow', 'material:shadow']],
  ['shadow', 'paper', [['shadow-stretch', 0.75, 1050], ['pixelate', 0.3, 700]]],
  ['shadow', 'glass', [['shadow-stretch', 0.7, 1000], ['sparkle', 0.3, 700]]],
  ['shadow', 'data', [['pixelate', 0.65, 850], ['shadow-stretch', 0.5, 900]]],
  // 光
  ['light', 'glass', [['sparkle', 0.9, 1000], ['glow', 0.6, 900]], ['light', 'material:glass']],
  ['light', 'prop:living>=0.5', [['bloom', 0.85, 1200], ['grow', 0.45, 1000]], ['light', 'living>=0.5']],
  ['light', 'shadow', [['burst', 0.7, 850], ['glow', 0.65, 900]], ['light', 'material:shadow']],
  ['light', 'data', [['sparkle', 0.65, 850], ['pixelate', 0.4, 750]]],
  ['light', 'ice', [['sparkle', 0.8, 950], ['glow', 0.45, 850]]],
  // 重力
  ['gravity', 'prop:magnetic>=0.5', [['attract', 0.9, 950], ['shake', 0.3, 550]], ['gravity', 'magnetic>=0.5']],
  ['gravity', 'stone', [['shake', 0.5, 650], ['attract', 0.4, 800]]],
  ['gravity', 'prop:buoyant>=0.5', [['attract', 0.65, 900], ['shake', 0.3, 550]]],
  ['gravity', 'water', [['ripple', 0.75, 950], ['attract', 0.35, 800]]],
  // 声
  ['sound', 'prop:fragile>=0.7', [['shake', 0.6, 700], ['sparkle', 0.5, 750]], ['sound', 'fragile>=0.7']],
  ['sound', 'metal', [['ripple', 0.65, 950], ['shake', 0.35, 600]], ['sound', 'conductive>=0.5']],
  ['sound', 'water', [['ripple', 0.9, 1100]], ['sound', 'buoyant>=0.7']],
  ['sound', 'stone', [['shake', 0.3, 550], ['burst', 0.3, 600]]],
  // 数据
  ['data', 'data', [['pixelate', 0.9, 1000], ['sparkle', 0.5, 800]], ['data', 'material:data']],
  ['data', 'paper', [['pixelate', 0.65, 900], ['glow', 0.35, 750]]],
  ['data', 'metal', [['pixelate', 0.6, 850], ['shock', 0.35, 600]]],
  ['data', 'glass', [['pixelate', 0.6, 850], ['sparkle', 0.5, 800]]],
  ['data', 'shadow', [['pixelate', 0.7, 900], ['shadow-stretch', 0.4, 850]]],
];

// 按系兜底：[overlayKind, 相关属性]，强度随属性向量缩放，再叠一层轻本体反馈
const ELEMENT_FALLBACK = {
  fire: ['burn', 'flammable'], water: ['ripple', 'buoyant'], electric: ['shock', 'conductive'],
  ice: ['sparkle', 'fragile'], wind: ['burst', 'buoyant'], shadow: ['shadow-stretch', null],
  light: ['sparkle', null], gravity: ['ripple', 'magnetic'], sound: ['ripple', 'fragile'],
  data: ['pixelate', 'conductive'],
};

function fxPropTest(cond, guess) {
  if (!cond) return true;
  if (cond.startsWith('material:')) return guess.material === cond.slice(9);
  const m = cond.match(/^(\w+)>=([\d.]+)$/);
  if (!m) return true;
  return (guess.props[m[1]] || 0) >= parseFloat(m[2]);
}

/**
 * 查反应表。ctx: { power, confidence, target, depth }
 * 返回 { effects: EffectDef[], chain: { element, onNeighbor } | null }，effects 永不为空。
 */
export function resolveReaction(element, guess, ctx = {}) {
  const el = SKILL_ELEMENTS.includes(element) ? element : 'wind';
  const g = guess && guess.material ? guess : { material: 'paper', confidence: 0.3, props: matProps('paper') };
  if (!g.props) g.props = matProps(g.material);
  const scale = Math.max(0, Math.min(1.5, Number(ctx.power ?? 0.6)))
    * Math.max(0.05, Math.min(1, Number(ctx.confidence ?? g.confidence ?? 0.5)));

  for (const [rEl, rMat, specs, chainSpec] of REACTION_RULES) {
    if (rEl !== el) continue;
    const hit = rMat.startsWith('prop:')
      ? fxPropTest(rMat.slice(5), g)
      : rMat === '*' || rMat === g.material;
    if (!hit) continue;
    const effects = specs.map(([kind, p, dur], i) => fxDef(kind, p * scale, dur, i * 90));
    let chain = null;
    if (chainSpec && (ctx.depth || 0) < 3) {
      const cond = chainSpec[1] || null;
      chain = {
        element: chainSpec[0],
        onNeighbor: cond ? (ng) => fxPropTest(cond, ng && ng.props ? ng : { material: ng?.material, props: matProps(ng?.material) }) : null,
      };
    }
    return { effects, chain };
  }

  const [kind, prop] = ELEMENT_FALLBACK[el];
  const affinity = prop ? 0.45 + 0.55 * (g.props[prop] || 0) : 0.75;
  const effects = [fxDef(kind, 0.7 * affinity * scale, 900)];
  if (el === 'ice') effects.unshift(fxDef('freeze', 0.55 * scale, 1100));
  else if (el === 'gravity') effects.unshift(fxDef('attract', 0.5 * scale, 850));
  else effects.push(fxDef('shake', 0.22 * scale, 500, 60));
  return { effects, chain: null };
}
