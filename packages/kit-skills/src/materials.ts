/**
 * 材质反应表与动词过滤（蓝图 5.7）：引擎层，宠物不可改。
 * 同一种互动在所有宠物身上遵守同一套“物理”：踩纸卡是软的、按按钮会回弹、玻璃只会被轻敲出高光。
 */
import type { EntityId, InteractionVerb, MaterialResponse, PageSnapshot, PlatformMaterial } from '@pawge/contracts';

type Platform = PageSnapshot['platforms'][number];

const DEG = Math.PI / 180;

export const MATERIAL_RESPONSES: Readonly<Record<PlatformMaterial, MaterialResponse>> = Object.freeze({
  paper: { material: 'paper', verbs: ['press', 'tilt', 'bump', 'fold', 'pluck', 'lift', 'lens', 'mark'], spring: { stiffness: 140, damping: 12, maxDisplacePx: 6, maxTiltRad: 8 * DEG }, sound: 'rustle', decal: 'ink' },
  control: { material: 'control', verbs: ['press', 'tilt', 'bump', 'lift', 'mark'], spring: { stiffness: 420, damping: 20, maxDisplacePx: 4, maxTiltRad: 5 * DEG }, sound: 'pop', decal: 'footprint' },
  code: { material: 'code', verbs: ['bump', 'lens', 'mark'], spring: { stiffness: 700, damping: 28, maxDisplacePx: 2, maxTiltRad: 0 }, sound: 'step', decal: 'scuff' },
  glass: { material: 'glass', verbs: ['bump', 'mark'], spring: { stiffness: 0, damping: 0, maxDisplacePx: 0, maxTiltRad: 0 }, sound: 'chirp', decal: 'shine' },
  media: { material: 'media', verbs: ['tilt', 'bump', 'lift', 'lens', 'mark'], spring: { stiffness: 260, damping: 18, maxDisplacePx: 3, maxTiltRad: 4 * DEG }, sound: 'pop', decal: 'scuff' },
  ground: { material: 'ground', verbs: ['mark'], spring: { stiffness: 0, damping: 0, maxDisplacePx: 0, maxTiltRad: 0 }, sound: 'step', decal: 'footprint' },
});

/** 推断不出材质（materialSource: 'fallback'）时只开放的动词（5.7 规则 2） */
export const FALLBACK_VERBS: ReadonlyArray<InteractionVerb> = ['bump', 'mark'];
/**
 * 宠物站在、攀爬或正要跳往的平台上，作用于宿主元素的动词只允许这些（5.7 规则 4；mark、lens 只画覆盖层，不受限：
 * 放大镜不再缩放元素，镜片画在覆盖层上。站在代码块上时访客点“放大镜”，原来会被一句“我正站在它上面”挡回去）
 */
export const ANCHORED_VERBS: ReadonlyArray<InteractionVerb> = ['press', 'bump', 'mark', 'lens'];
/** media 上 lift 只限面积小于视口该比例的小图标与徽章 */
export const MEDIA_LIFT_MAX_AREA = 0.04;

/** 平台的材质反应（含 fallback 规则收窄后的动词表） */
export function responseFor(platform: Platform): MaterialResponse {
  const base = MATERIAL_RESPONSES[platform.material];
  if (platform.materialSource !== 'fallback') return base;
  return { ...base, verbs: base.verbs.filter((v) => FALLBACK_VERBS.includes(v)) };
}

export interface VerbContext {
  readonly viewportArea: number;
  /** 宠物所站、攀爬或正要前往的平台（5.7 规则 4） */
  readonly anchoredIds: ReadonlySet<EntityId>;
}

export type VerbRejection = 'kit.target.material' | 'kit.target.semantic' | 'kit.target.anchored' | 'kit.target.size' | 'kit.target.capability';

/**
 * 某个动词能否作用于该平台（5.7 四条规则 + 感知层能力预检）。
 * 只判断“物理上允许”，不看策略、安全裁决与配额（那些决定的是降级等级，而不是能不能选它）。
 */
export function verbAllowed(verb: InteractionVerb, platform: Platform, ctx: VerbContext): true | VerbRejection {
  const resp = responseFor(platform);
  if (!resp.verbs.includes(verb)) return 'kit.target.material';
  // 规则 1：语义决定能抠什么
  if (verb === 'pluck' && (platform.material !== 'paper' || (platform.semantic !== 'heading' && platform.semantic !== 'text'))) return 'kit.target.semantic';
  if (verb === 'lift' && platform.material === 'media' && platform.rect.width * platform.rect.height >= ctx.viewportArea * MEDIA_LIFT_MAX_AREA) return 'kit.target.size';
  // 规则 4：锚定平台只许 press / bump（mark 不动元素）
  if (ctx.anchoredIds.has(platform.id) && !ANCHORED_VERBS.includes(verb)) return 'kit.target.anchored';
  return true;
}

/** 技能的动词集合里至少一个可作用于该平台；返回第一个拒绝原因 */
export function skillCanTarget(verbs: ReadonlyArray<InteractionVerb>, platform: Platform, ctx: VerbContext): true | VerbRejection {
  if (verbs.length === 0) return true;
  let first: VerbRejection | null = null;
  for (const v of verbs) {
    const r = verbAllowed(v, platform, ctx);
    if (r === true) return true;
    first ??= r;
  }
  return first ?? 'kit.target.material';
}

/** 平台是否正承受 T1 效果（5.7 规则 4 末句：此时不得被选为新的跳跃或攀爬目标） */
export function platformBusy(platform: Platform): boolean {
  return platform.effectOffset !== null;
}
