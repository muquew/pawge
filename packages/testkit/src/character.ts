import type { CharacterSpec, PetMeta, PuppetCapabilities } from '@pawge/contracts';
import { ACTION_POSES, CONTACT_MARKERS, CORE_EXPRESSIONS, CORE_POSES, PRIVATE_VOCAB_PREFIX } from '@pawge/vocab';

/** 宠物 id 规则（蓝图 2.1） */
export const PET_ID_PATTERN: RegExp = /^[a-z0-9]+(-[a-z0-9]+)*$/;

const corePoses = new Set<string>(CORE_POSES);
const knownPoses = new Set<string>([...CORE_POSES, ...ACTION_POSES]);
const knownExpressions = new Set<string>(CORE_EXPRESSIONS);
const knownMarkers = new Set<string>(CONTACT_MARKERS);

function parseColor(c: string): [number, number, number] | null {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(c.trim());
  if (hex?.[1]) {
    const h = hex[1].length === 3 ? hex[1].replace(/./g, '$&$&') : hex[1];
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }
  const rgb = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/i.exec(c.trim());
  if (rgb?.[1] && rgb[2] && rgb[3]) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])];
  return null;
}

function luminance([r, g, b]: [number, number, number]): number {
  const lin = (v: number): number => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** WCAG 对比度 */
export function contrastRatio(a: string, b: string): number | null {
  const ca = parseColor(a);
  const cb = parseColor(b);
  if (!ca || !cb) return null;
  const la = luminance(ca);
  const lb = luminance(cb);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** 沿 fallback 链解析，直到遇到 accept 接受的姿态；遇环或断链返回 null */
export function resolveFallback(pose: string, fallback: Readonly<Record<string, string>>, accept: (p: string) => boolean): string | null {
  const seen = new Set<string>();
  let cur: string | undefined = pose;
  while (cur !== undefined) {
    if (accept(cur)) return cur;
    if (seen.has(cur)) return null;
    seen.add(cur);
    cur = fallback[cur];
  }
  return null;
}

/**
 * 校验角色规格（蓝图 2.4 与美术底座八条），返回问题列表；空数组表示合规。
 */
export function validateCharacterSpec(spec: CharacterSpec, meta?: PetMeta): string[] {
  const problems: string[] = [];
  if (!PET_ID_PATTERN.test(spec.id)) problems.push(`id "${spec.id}" 不符合 ${String(PET_ID_PATTERN)}`);
  if (meta && meta.id !== spec.id) problems.push(`CharacterSpec.id "${spec.id}" 与 PetMeta.id "${meta.id}" 不一致`);
  if (!(spec.heightPx >= 56 && spec.heightPx <= 96)) problems.push(`heightPx ${String(spec.heightPx)} 不在 56 - 96 之间`);
  // 双主题可读（2.4 第 3 条）：原设定描边对白底 >= 3:1；暗色主题由运行时 PaletteRemapper 自适应提亮到对 #111111 >= 3:1，
  // 那一半由 kit-render-2d 的 darkThemeOutline 测试保证，这里不要求原色直接对黑底达标
  const ratio = contrastRatio(spec.palette.outline, '#ffffff');
  if (ratio === null) problems.push(`palette.outline "${spec.palette.outline}" 无法解析，无法验证双主题对比度`);
  else if (ratio < 3) problems.push(`palette.outline 与 #ffffff 的对比度 ${ratio.toFixed(2)} < 3:1`);
  const poses = new Set<string>(spec.poses);
  for (const p of CORE_POSES) if (!poses.has(p)) problems.push(`缺少必备姿态 "${p}"`);
  for (const p of spec.poses) if (!knownPoses.has(p) && !p.startsWith(PRIVATE_VOCAB_PREFIX)) problems.push(`未知姿态 "${p}"（私有姿态须以 x- 开头）`);
  for (const e of spec.expressions) if (!knownExpressions.has(e) && !e.startsWith(PRIVATE_VOCAB_PREFIX)) problems.push(`未知表情 "${e}"（私有表情须以 x- 开头）`);
  for (const m of spec.markers) if (!knownMarkers.has(m)) problems.push(`未知接触标记 "${m}"`);
  for (const key of Object.keys(spec.fallback)) {
    if (resolveFallback(key, spec.fallback, (p) => corePoses.has(p) || knownExpressions.has(p)) === null) problems.push(`fallback 链 "${key}" 未终止于必备姿态（或存在环）`);
  }
  for (const p of [...spec.poses, ...spec.expressions]) {
    if (p.startsWith(PRIVATE_VOCAB_PREFIX) && spec.fallback[p] === undefined) problems.push(`私有词 "${p}" 缺少 fallback（蓝图 2.5.2）`);
  }
  if (spec.variants.length === 0) problems.push('variants 不能为空');
  const ids = spec.variants.map((v) => v.id);
  if (new Set(ids).size !== ids.length) problems.push('variants 的 id 重复');
  const def = spec.variants.find((v) => v.id === spec.defaultVariant);
  if (!def) problems.push(`defaultVariant "${spec.defaultVariant}" 不在 variants 中`);
  else if (meta && def.renderMode !== meta.renderMode) problems.push(`默认方案的 renderMode "${def.renderMode}" 与 PetMeta.renderMode "${meta.renderMode}" 不一致`);
  return problems;
}

/** 校验躯体后端声明的能力与角色规格的一致性（蓝图 2.4 第 6 条） */
export function validateCapabilities(cap: PuppetCapabilities, spec: CharacterSpec): string[] {
  const problems: string[] = [];
  const supported = new Set(cap.poses);
  for (const p of CORE_POSES) if (!supported.has(p)) problems.push(`躯体后端未实现必备姿态 "${p}"`);
  const specPoses = new Set<string>(spec.poses);
  for (const p of cap.poses) if (!specPoses.has(p)) problems.push(`躯体后端声明了角色规格之外的姿态 "${p}"`);
  for (const p of spec.poses) {
    if (!supported.has(p) && resolveFallback(p, spec.fallback, (x) => supported.has(x)) === null) problems.push(`姿态 "${p}" 既未实现也无法沿 fallback 回退到已实现姿态`);
  }
  const specMarkers = new Set<string>(spec.markers);
  for (const m of cap.markers) if (!specMarkers.has(m)) problems.push(`躯体后端声明了角色规格之外的接触标记 "${m}"`);
  return problems;
}
