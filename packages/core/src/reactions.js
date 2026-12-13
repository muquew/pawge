/**
 * Pawge Core 属性×材质反应规则表（物理定律层：10 系 × 14 材质全覆盖，带链式传导意图）
 */

export const ELEMENT_THEMES = {
  fire: { color: '#f97316', shape: 'ember' },
  water: { color: '#38bdf8', shape: 'drop' },
  electric: { color: '#facc15', shape: 'bolt' },
  ice: { color: '#a5f3fc', shape: 'shard' },
  wind: { color: '#94f3b8', shape: 'leaf' },
  shadow: { color: '#6366f1', shape: 'wisp' },
  light: { color: '#fde047', shape: 'star' },
  gravity: { color: '#a78bfa', shape: 'orb' },
  sound: { color: '#fb7185', shape: 'ring' },
  data: { color: '#34d399', shape: 'bit' },
};

export const EFFECT_LAYER_MAP = {
  shake: 'body', grow: 'body', attract: 'body', glow: 'body', freeze: 'body', pixelate: 'body',
  burst: 'overlay', ripple: 'overlay', bloom: 'overlay', burn: 'overlay', shock: 'overlay', 'shadow-stretch': 'overlay', sparkle: 'overlay',
};

export function getEffectLayer(kind) {
  return EFFECT_LAYER_MAP[kind] || 'overlay';
}

export function normalizeEffectList(list, scale = 1) {
  const s = Math.max(0.08, Math.min(1.5, Number(scale) || 1));
  return (list || []).filter((e) => e && e.kind in EFFECT_LAYER_MAP).map((e) => ({
    kind: e.kind,
    power: Number(Math.max(0.08, Math.min(1.4, (e.power ?? 0.7) * s)).toFixed(2)),
    durationMs: Math.max(220, Math.min(2600, Math.round(e.durationMs ?? 760))),
    delayMs: Math.max(0, Math.round(e.delayMs ?? 0)),
    layer: EFFECT_LAYER_MAP[e.kind],
  }));
}

const fx = (k, p = 0.75, d = 760, dl = 0) => [k, p, d, dl];

// [element, materialPattern, whenFn, fxTuplesFn, chainFn]
const RULES = [
  ['fire', 'ice', null, () => [fx('burn', 0.7, 720), fx('ripple', 0.8, 860, 140), fx('glow', 0.65, 700)], () => ({ element: 'water' })],
  ['light', 'shadow', null, () => [fx('glow', 0.95, 860), fx('burst', 0.82, 740), fx('sparkle', 0.8, 840)], null],
  ['fire', '*', (g) => /^(paper|cloth|wood)$/.test(g.material) || (g.props?.flammable ?? 0) >= 0.55,
    (g) => [fx('burn', 0.95, 920), fx('glow', 0.85, 780), fx('shake', 0.65, 560), ...(g.material === 'paper' ? [fx('burst', 0.6, 680, 120)] : [])],
    (g, d) => (d < 2 && (g.props?.flammable ?? 0) >= 0.7 ? { element: 'fire' } : null)],
  ['electric', '*', (g) => /^(metal|data|water)$/.test(g.material) || (g.props?.conductive ?? 0) >= 0.55,
    () => [fx('shock', 0.95, 780), fx('shake', 0.72, 480), fx('sparkle', 0.65, 740)],
    (_, d) => (d < 3 ? { element: 'electric' } : null)],
  ['water', '*', (g) => g.material === 'plant' || (g.props?.living ?? 0) >= 0.6,
    () => [fx('bloom', 0.95, 1050), fx('grow', 0.78, 880), fx('ripple', 0.72, 820)],
    (_, d) => (d < 2 ? { element: 'water' } : null)],
  ['water', '*', (g) => (g.props?.buoyant ?? 0) >= 0.65,
    () => [fx('ripple', 0.88, 880), fx('shake', 0.48, 640), fx('sparkle', 0.45, 700)], null],
  ['light', '*', (g) => /^(glass|ice|water)$/.test(g.material) || (g.props?.fragile ?? 0) >= 0.75,
    () => [fx('sparkle', 0.95, 920), fx('glow', 0.88, 860), fx('ripple', 0.68, 780)],
    (_, d) => (d < 2 ? { element: 'light' } : null)],
  ['gravity', '*', (g) => g.material === 'metal' || (g.props?.magnetic ?? 0) >= 0.3,
    () => [fx('attract', 0.92, 820), fx('shake', 0.52, 520), fx('ripple', 0.65, 760)],
    (_, d) => (d < 2 ? { element: 'gravity' } : null)],
  ['data', '*', (g) => /^(data|light)$/.test(g.material) || (g.props?.conductive ?? 0) >= 0.75,
    () => [fx('pixelate', 0.9, 860), fx('shock', 0.72, 720), fx('sparkle', 0.68, 760)],
    (_, d) => (d < 2 ? { element: 'data' } : null)],
  ['ice', '*', (g) => /^(water|ice|glass|plant)$/.test(g.material),
    () => [fx('freeze', 0.95, 980), fx('sparkle', 0.82, 900), fx('shake', 0.38, 420)],
    (_, d) => (d < 2 ? { element: 'ice' } : null)],
  ['wind', '*', (g) => /^(paper|cloth|plant)$/.test(g.material) || (g.props?.buoyant ?? 0) >= 0.6,
    () => [fx('shake', 0.85, 760), fx('burst', 0.85, 840), fx('sparkle', 0.5, 700)],
    (_, d) => (d < 2 ? { element: 'wind' } : null)],
  ['shadow', '*', (g) => g.material === 'shadow' || g.material === 'light',
    () => [fx('shadow-stretch', 0.95, 940), fx('freeze', 0.55, 760), fx('ripple', 0.52, 780)],
    (g, d) => (d < 2 && g.material === 'shadow' ? { element: 'shadow' } : null)],
  ['sound', '*', (g) => /^(glass|metal|ice)$/.test(g.material) || (g.props?.fragile ?? 0) >= 0.7,
    () => [fx('ripple', 0.95, 880), fx('shake', 0.82, 640), fx('sparkle', 0.72, 760)],
    (_, d) => (d < 2 ? { element: 'sound' } : null)],
];

const DEFAULTS = {
  fire: [fx('burn', 0.72, 820), fx('glow', 0.65, 720)],
  water: [fx('ripple', 0.78, 820), fx('freeze', 0.35, 680)],
  electric: [fx('shock', 0.75, 720), fx('sparkle', 0.62, 680)],
  ice: [fx('freeze', 0.78, 880), fx('sparkle', 0.68, 800)],
  wind: [fx('burst', 0.72, 740), fx('shake', 0.55, 580)],
  shadow: [fx('shadow-stretch', 0.78, 860), fx('ripple', 0.48, 700)],
  light: [fx('glow', 0.76, 820), fx('sparkle', 0.72, 820)],
  gravity: [fx('attract', 0.7, 760), fx('ripple', 0.64, 760)],
  sound: [fx('ripple', 0.8, 820), fx('shake', 0.52, 560)],
  data: [fx('pixelate', 0.72, 780), fx('sparkle', 0.68, 760)],
};

export function resolveReaction(element, guess, ctx = {}) {
  const elKey = element in DEFAULTS ? element : 'light';
  const g = guess && typeof guess === 'object' ? guess : { material: 'paper', confidence: 0.5, props: {} };
  const scale = Math.max(0.1, Math.min(1.5, Number(ctx.power ?? 0.8) || 0.8))
    * Math.max(0.15, Math.min(1, Number(ctx.confidence ?? g.confidence ?? 0.5) || 0.5))
    * Math.pow(0.7, Math.max(0, Number(ctx.depth ?? 0) || 0));
  const depth = Math.max(0, Number(ctx.depth ?? 0) || 0);

  let matched = RULES.find(([el, mat, when]) => el === elKey && mat === g.material && (!when || when(g, depth)))
    || RULES.find(([el, mat, when]) => el === elKey && mat === '*' && (!when || when(g, depth)));

  let tuples;
  let chain = null;
  if (matched) {
    tuples = matched[3](g, depth);
    chain = typeof matched[4] === 'function' ? matched[4](g, depth) : null;
  } else {
    tuples = DEFAULTS[elKey].slice();
    const p = g.props || {};
    if ((p.living ?? 0) >= 0.65) tuples.push(fx('bloom', 0.62, 840));
    else if ((p.fragile ?? 0) >= 0.65) tuples.push(fx('shake', 0.55, 520));
    else if ((p.magnetic ?? 0) >= 0.55) tuples.push(fx('attract', 0.55, 680));
  }

  const effects = normalizeEffectList(tuples.map(([kind, power, durationMs, delayMs]) => ({ kind, power, durationMs, delayMs })), scale);
  return {
    effects: effects.length ? effects : normalizeEffectList([{ kind: 'sparkle', power: 0.6, durationMs: 720 }], scale),
    chain,
  };
}
