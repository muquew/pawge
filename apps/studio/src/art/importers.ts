/**
 * 美术导入（蓝图 9.2 第 3 条）：
 * - SVG 部件（Figma / Illustrator 导出）→ RigPack 附件；
 * - Aseprite JSON（hash 或 array 两种导出）+ PNG → AtlasPack；
 * - glTF（.glb）→ 结构检查（kit-render-3d 的 inspectGlb）。
 * 全部只产出数据，不改原资产；结果交给各自的完整校验器。
 */
import type { CharacterSpec } from '@pawge/contracts';
import type { AtlasFrame, AtlasPackV1, FrameClip, PaletteToken, RigAttachment, RigPackV1, RigSlot } from '@pawge/kit-render-2d';
import { parseColor } from '@pawge/kit-render-2d';
import { IDENTITY, ellipsePath, invert, multiply, normalizePath, type Affine } from './svg-path.js';

export interface ImportReport<T> {
  readonly result: T;
  readonly warnings: ReadonlyArray<string>;
}

// ———————————————————— SVG 部件 → RigPack ————————————————————

/** 静止姿态下每根骨骼的世界矩阵（与 RigPuppet 同一套规则：子 = 父 · TRS） */
export function restWorld(pack: RigPackV1): Map<string, Affine> {
  const out = new Map<string, Affine>();
  for (const b of pack.bones) {
    const c = Math.cos(b.rotation);
    const s = Math.sin(b.rotation);
    const sx = b.scaleX ?? 1;
    const sy = b.scaleY ?? 1;
    const local: Affine = [c * sx, s * sx, -s * sy, c * sy, b.x, b.y];
    const parent = b.parent === null ? undefined : out.get(b.parent);
    out.set(b.id, parent ? multiply(parent, local) : local);
  }
  return out;
}

/** 把颜色映射到最接近的色板令牌（RigPack 只认令牌，拟态与换肤都靠它） */
function tryColor(css: string): readonly [number, number, number] | null {
  try {
    return parseColor(css);
  } catch {
    return null;
  }
}

export function nearestToken(color: string, character: CharacterSpec): { token: PaletteToken; exact: boolean } | null {
  const c = tryColor(color);
  if (!c) return null;
  let best: PaletteToken | null = null;
  let bestD = Infinity;
  for (const [token, value] of Object.entries(character.palette) as Array<[PaletteToken, string]>) {
    const p = tryColor(value);
    if (!p) continue;
    const d = (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2;
    if (d < bestD) {
      bestD = d;
      best = token;
    }
  }
  return best === null ? null : { token: best, exact: bestD < 9 };
}

function parsePart(id: string): { name: string; bone: string | null } {
  const at = id.lastIndexOf('@');
  const dunder = id.lastIndexOf('__');
  if (at > 0) return { name: id.slice(0, at), bone: id.slice(at + 1) };
  if (dunder > 0) return { name: id.slice(0, dunder), bone: id.slice(dunder + 2) };
  return { name: id, bone: null };
}

function matrixOf(el: SVGGraphicsElement, root: SVGSVGElement): Affine {
  const ctm = el.getCTM();
  const rootCtm = root.getCTM();
  if (!ctm || !rootCtm) return IDENTITY;
  const r = rootCtm.inverse().multiply(ctm);
  return [r.a, r.b, r.c, r.d, r.e, r.f];
}

function geometryOf(el: SVGGraphicsElement, m: Affine): string | null {
  const num = (name: string): number => Number(el.getAttribute(name) ?? 0);
  switch (el.tagName.toLowerCase()) {
    case 'path':
      return normalizePath(el.getAttribute('d') ?? '', m);
    case 'ellipse':
      return ellipsePath(num('cx'), num('cy'), num('rx'), num('ry'), m);
    case 'circle':
      return ellipsePath(num('cx'), num('cy'), num('r'), num('r'), m);
    case 'rect': {
      const x = num('x');
      const y = num('y');
      const w = num('width');
      const h = num('height');
      return normalizePath(`M ${String(x)} ${String(y)} H ${String(x + w)} V ${String(y + h)} H ${String(x)} Z`, m);
    }
    case 'line':
      return normalizePath(`M ${String(num('x1'))} ${String(num('y1'))} L ${String(num('x2'))} ${String(num('y2'))}`, m);
    case 'polygon':
    case 'polyline': {
      const pts = (el.getAttribute('points') ?? '').trim().split(/[\s,]+/).map(Number);
      if (pts.length < 4) return null;
      const d = pts.reduce((acc, v, i) => (i % 2 === 0 ? `${acc}${i === 0 ? 'M' : ' L'} ${String(v)}` : `${acc} ${String(v)}`), '');
      return normalizePath(el.tagName.toLowerCase() === 'polygon' ? `${d} Z` : d, m);
    }
    default:
      return null;
  }
}

const STYLE_PROPS = new Set(['fill', 'stroke', 'stroke-width', 'opacity', 'fill-opacity', 'stroke-opacity', 'display', 'visibility']);

function parseDecls(text: string): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  for (const decl of text.split(';')) {
    const i = decl.indexOf(':');
    if (i < 0) continue;
    const name = decl.slice(0, i).trim().toLowerCase();
    const value = decl.slice(i + 1).replace(/!important/i, '').trim();
    if (STYLE_PROPS.has(name) && value !== '') out.push([name, value]);
  }
  return out;
}

/**
 * 解析前在源文本上去掉一切会被页面 CSP 检查的内联内容：解析出的文档继承页面策略，
 * `<style>` 元素、`style` 属性与事件处理属性在解析时就会触发违规。
 * `<style>` 的内容取出来交给 inlineSvgStyles，`style` 属性改名为 data-pawge-style 留给它改写。
 */
export function neutralizeSvgText(text: string): { readonly text: string; readonly css: ReadonlyArray<string> } {
  const css: string[] = [];
  const out = text
    .replace(/<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi, (_m, body: string) => {
      css.push(body.replace(/<!\[CDATA\[|\]\]>/g, ''));
      return '';
    })
    .replace(/<style\b[^>]*\/>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/\sstyle\s*=\s*(["'])/gi, ' data-pawge-style=$1');
  return { text: out, css };
}

/**
 * 把 `<style>` 里的类规则（Illustrator 的 .cls-1 { fill: … }）与 style 属性（Figma 常见）改写成演示属性。
 * 页面跑在 `style-src 'self'` 下，内联样式会被 CSP 拦截；演示属性不受限，且导入只关心颜色、线宽与不透明度。
 * 只支持单个类选择器（含逗号并列）；更复杂的选择器提示美术改用“演示属性”导出。
 */
export function inlineSvgStyles(root: Element, sheets: ReadonlyArray<string>, warnings: string[]): void {
  const rules: Array<[string, Array<[string, string]>]> = [];
  let complex = false;
  for (const sheet of sheets) {
    const css = sheet.replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const decls = parseDecls(m[2] ?? '');
      for (const sel of (m[1] ?? '').split(',').map((x) => x.trim())) {
        if (/^\.[A-Za-z0-9_-]+$/.test(sel)) rules.push([sel.slice(1), decls]);
        else if (sel !== '') complex = true;
      }
    }
  }
  if (complex) warnings.push('SVG 的 <style> 里有类选择器以外的规则，已忽略：导出时样式请选“演示属性”（Presentation Attributes）');
  for (const [cls, decls] of rules) {
    for (const el of root.getElementsByClassName(cls)) for (const [k, v] of decls) el.setAttribute(k, v);
  }
  // style 属性优先于类规则，最后写
  for (const el of root.querySelectorAll('[data-pawge-style]')) {
    for (const [k, v] of parseDecls(el.getAttribute('data-pawge-style') ?? '')) el.setAttribute(k, v);
    el.removeAttribute('data-pawge-style');
  }
}

/**
 * SVG 部件导入。约定：
 * - 画板即角色框：viewBox 底边中点是脚底，viewBox 高度对应 RigPack 的 heightUnits；
 * - 每个要导入的图形带 id：`附件名@骨骼`（Figma 图层名里的 @ 会原样保留；也接受 `附件名__骨骼`）；
 *   省略骨骼时，若已有同名插槽就用那个插槽的骨骼并替换它的附件；
 * - 填充与描边颜色映射到最接近的色板令牌，描边宽度换算到资产单位。
 * 坐标按骨骼的静止世界矩阵逆变换到骨骼局部空间（刚性路径附件）。需要 DOM（Studio 中运行）。
 */
export function importSvgParts(svgText: string, pack: RigPackV1, character: CharacterSpec): ImportReport<RigPackV1> {
  const warnings: string[] = [];
  // 内联样式与事件处理属性在解析时就会受 CSP 检查（解析出的文档继承页面策略）：先在源文本里处理，DOM 遍历再兜底一次
  const cleaned = neutralizeSvgText(svgText);
  const doc = new DOMParser().parseFromString(cleaned.text, 'image/svg+xml');
  const parsed = doc.documentElement;
  if (parsed.tagName.toLowerCase() !== 'svg' || doc.querySelector('parsererror')) return { result: pack, warnings: ['不是有效的 SVG 文档'] };
  // 只有挂进文档的 SVG 才能算 CTM；放进一个不可见、不占位的容器里，用完即删
  const host = document.createElement('div');
  host.setAttribute('aria-hidden', 'true');
  host.style.position = 'fixed';
  host.style.left = '-10000px';
  host.style.top = '0';
  host.style.width = '0';
  host.style.height = '0';
  host.style.overflow = 'hidden';
  // 脚本与外链在导入中没有意义，挂载前在惰性文档里就去掉（导入文件来自美术，不执行任何内容）；内联样式同理先改写
  for (const bad of parsed.querySelectorAll('script, foreignObject, image, use')) bad.remove();
  for (const el of [parsed, ...parsed.querySelectorAll('*')]) {
    for (const attr of [...el.attributes]) if (/^on/i.test(attr.name) || /href$/i.test(attr.name)) el.removeAttribute(attr.name);
  }
  inlineSvgStyles(parsed, cleaned.css, warnings);
  const root = document.importNode(parsed, true) as unknown as SVGSVGElement;
  host.append(root);
  document.body.append(host);
  try {
    const vb = root.viewBox.baseVal;
    const vbW = vb.width > 0 ? vb.width : Number(root.getAttribute('width') ?? 0) || 100;
    const vbH = vb.height > 0 ? vb.height : Number(root.getAttribute('height') ?? 0) || 100;
    const k = pack.heightUnits / vbH;
    // 画板空间 → 角色空间：脚底中心为原点
    const toChar: Affine = [k, 0, 0, k, -(vb.x + vbW / 2) * k, -(vb.y + vbH) * k];
    const world = restWorld(pack);
    const attachments: Record<string, RigAttachment> = { ...pack.attachments };
    const slots: RigSlot[] = [...pack.slots];
    let imported = 0;
    for (const el of root.querySelectorAll<SVGGraphicsElement>('[id]')) {
      const tag = el.tagName.toLowerCase();
      if (!['path', 'ellipse', 'circle', 'rect', 'line', 'polygon', 'polyline'].includes(tag)) continue;
      const { name, bone: boneIn } = parsePart(el.id);
      const existing = slots.find((s) => s.id === name);
      const bone = boneIn ?? existing?.bone ?? null;
      if (bone === null) {
        warnings.push(`“${el.id}”没有指定骨骼，也没有同名插槽，已跳过（命名为 附件名@骨骼）`);
        continue;
      }
      const bm = world.get(bone);
      if (!bm) {
        warnings.push(`“${el.id}”指定的骨骼 ${bone} 不存在，已跳过`);
        continue;
      }
      const m = multiply(invert(bm), multiply(toChar, matrixOf(el, root)));
      const d = geometryOf(el, m);
      if (!d) {
        warnings.push(`“${el.id}”的几何为空，已跳过`);
        continue;
      }
      const style = getComputedStyle(el);
      const fill = style.fill === 'none' ? null : nearestToken(style.fill, character);
      const stroke = style.stroke === 'none' ? null : nearestToken(style.stroke, character);
      for (const [what, c, raw] of [['填充', fill, style.fill], ['描边', stroke, style.stroke]] as const) {
        if (c && !c.exact) warnings.push(`“${el.id}”的${what} ${raw} 不在色板中，映射为最接近的令牌 ${c.token}`);
      }
      const scale = Math.hypot(m[0], m[1]);
      const lineWidth = stroke ? Math.round(parseFloat(style.strokeWidth || '1') * k * 100) / 100 : undefined;
      attachments[name] = {
        type: 'path',
        d,
        ...(fill ? { fill: fill.token } : { fill: null }),
        ...(stroke ? { stroke: stroke.token, lineWidth: lineWidth ?? 1 } : {}),
        ...(style.opacity !== '' && Number(style.opacity) < 1 ? { opacity: Number(style.opacity) } : {}),
      };
      if (scale > 0 && Math.abs(scale - 1) > 0.01) {
        // 骨骼带缩放时线宽同样要换算，这里只提示，避免改动美术给的宽度
        warnings.push(`“${el.id}”所在骨骼带缩放 ${scale.toFixed(2)}，描边宽度按画板单位保留`);
      }
      if (existing) {
        const i = slots.indexOf(existing);
        slots[i] = { ...existing, bone, attachment: name };
      } else {
        slots.push({ id: name, bone, attachment: name });
      }
      imported++;
    }
    if (imported === 0) warnings.push('没有找到带 id 的图形（path / ellipse / circle / rect / line / polygon / polyline）');
    return { result: { ...pack, attachments, slots }, warnings };
  } finally {
    host.remove();
  }
}

// ———————————————————— Aseprite JSON → AtlasPack ————————————————————

interface AseFrame {
  readonly frame: { readonly x: number; readonly y: number; readonly w: number; readonly h: number };
  readonly spriteSourceSize?: { readonly x: number; readonly y: number; readonly w: number; readonly h: number };
  readonly sourceSize?: { readonly w: number; readonly h: number };
  readonly duration?: number;
  readonly rotated?: boolean;
  readonly trimmed?: boolean;
}

interface AseTag {
  readonly name: string;
  readonly from: number;
  readonly to: number;
  readonly direction?: string;
  readonly data?: string;
}

const GAIT = new Set(['walk', 'run', 'climb']);
const ONESHOT = new Set(['land', 'interrupted']);
const MARKER_NAMES = new Set(['footDown', 'handHit', 'grabClose', 'release', 'tongueReach', 'tongueRetract', 'landImpact']);

/**
 * Aseprite 导出（File → Export Sprite Sheet，JSON Data 选 Hash 或 Array、勾选 Tags）导入为图集包：
 * - 每个标签（Tag）是一个片段，标签名即姿态名；方向 reverse / pingpong 展开成帧序；
 * - 锚点取原始画布的底边中点（裁边导出时按 spriteSourceSize 还原）；
 * - 接触标记写在标签的 User Data 里：`footDown:0,2 handHit:1`（片段内帧序号）；
 * - 名为 `blink`、`expr-<表情>` 的单帧标签作为眨眼与表情叠加层，叠加位置取该帧在原画布中的位置。
 */
export function importAseprite(jsonText: string, png: Uint8Array, character: CharacterSpec): ImportReport<AtlasPackV1 | null> {
  const warnings: string[] = [];
  let raw: unknown;
  try {
    raw = JSON.parse(jsonText);
  } catch {
    return { result: null, warnings: ['JSON 解析失败'] };
  }
  const obj = raw as { frames?: unknown; meta?: { size?: { w: number; h: number }; frameTags?: AseTag[]; scale?: string } };
  const list: AseFrame[] = Array.isArray(obj.frames) ? (obj.frames as AseFrame[]) : obj.frames && typeof obj.frames === 'object' ? Object.values(obj.frames as Record<string, AseFrame>) : [];
  const size = obj.meta?.size;
  if (list.length === 0 || !size) return { result: null, warnings: ['没有找到帧（frames）或图集尺寸（meta.size）'] };
  if (list.some((f) => f.rotated === true)) warnings.push('有帧被旋转打包：Aseprite 导出时请关闭旋转');
  const frames: AtlasFrame[] = list.map((f) => {
    const src = f.spriteSourceSize ?? { x: 0, y: 0, w: f.frame.w, h: f.frame.h };
    const full = f.sourceSize ?? { w: f.frame.w, h: f.frame.h };
    // 锚点：原画布底边中点，换算到裁边后这一帧的局部坐标
    return { x: f.frame.x, y: f.frame.y, w: f.frame.w, h: f.frame.h, ax: full.w / 2 - src.x, ay: full.h - src.y };
  });
  const tags = obj.meta?.frameTags ?? [];
  if (tags.length === 0) warnings.push('没有标签（Tags）：导出时勾选 Tags，标签名即姿态名');
  const clips: Record<string, FrameClip> = {};
  const expressions: Record<string, { frame: number; x: number; y: number }> = {};
  let blink: { frame: number; x: number; y: number } | undefined;
  const firstBody = list[0];
  // 每帧（含叠加帧）的锚点都是原画布底边中点，叠加层偏移因此为 0：画在原画布里的位置就是它在角色身上的位置
  const overlayAt = (i: number): { frame: number; x: number; y: number } => ({ frame: i, x: 0, y: 0 });
  for (const tag of tags) {
    if (tag.name === 'blink') {
      blink = overlayAt(tag.from);
      continue;
    }
    if (tag.name.startsWith('expr-')) {
      expressions[tag.name.slice(5)] = overlayAt(tag.from);
      continue;
    }
    let seq: number[] = [];
    for (let i = tag.from; i <= tag.to; i++) seq.push(i);
    if (tag.direction === 'reverse') seq.reverse();
    if (tag.direction === 'pingpong') seq = [...seq, ...seq.slice(1, -1).reverse()];
    const durs = seq.map((i) => list[i]?.duration ?? 100);
    const markers: Record<string, number[]> = {};
    for (const part of (tag.data ?? '').split(/\s+/).filter(Boolean)) {
      const [name, at] = part.split(':');
      if (!name || !MARKER_NAMES.has(name)) {
        warnings.push(`标签 ${tag.name} 的 User Data 里有未知标记 ${part}`);
        continue;
      }
      markers[name] = (at ?? '').split(',').map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n < seq.length);
    }
    clips[tag.name] = {
      frames: seq,
      durationMs: Math.round(durs.reduce((a, b) => a + b, 0) / durs.length),
      loop: !ONESHOT.has(tag.name),
      drive: GAIT.has(tag.name) ? 'gait' : 'time',
      markers,
    };
    if (!(character.poses as ReadonlyArray<string>).includes(tag.name)) warnings.push(`标签 ${tag.name} 不是角色规格里的姿态，会被忽略`);
  }
  for (const p of character.poses) if (!clips[p] && !character.fallback[p]) warnings.push(`缺少姿态 ${p}（没有对应标签，也没有 fallback）`);
  const pack: AtlasPackV1 = {
    format: 'pawge-atlas',
    version: 1,
    image: { type: 'image/png', data: png, width: size.w, height: size.h },
    // 按画布高度对应角色身高推算倍率；画布留了头顶空白时在对比台里能直接看出来
    scale: character.heightPx / (firstBody?.sourceSize?.h ?? firstBody?.frame.h ?? character.heightPx),
    frames,
    clips,
    ...(Object.keys(expressions).length > 0 ? { expressions } : {}),
    ...(blink ? { blink } : {}),
    tintable: false,
  };
  return { result: pack, warnings };
}
