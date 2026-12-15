/**
 * 宿主 DOM 的“字节级”快照（实施计划 0.5，蓝图 5.5 第 8 条、9.3）：
 * 节点树、属性（含内联 style）、文本、document 与各 Open Shadow Root 的 adoptedStyleSheets、
 * CSS.highlights 注册表与每个元素上的 getAnimations()。签发租约前后各取一次，释放后必须完全相等。
 */
export interface DomSnapshot {
  readonly tree: string;
  readonly adoptedSheets: ReadonlyArray<string>;
  readonly highlights: ReadonlyArray<string>;
  readonly animations: ReadonlyArray<string>;
}

function describeNode(node: Node, depth: number, out: string[], shadowRoots: ShadowRoot[], skip: (el: Element) => boolean): void {
  const pad = '  '.repeat(depth);
  if (node.nodeType === 3 || node.nodeType === 8) {
    // 测试设施需要逐字比较宿主文本，这是隐私规则唯一不适用的场景（testkit 不进入任何运行时产物）
     
    out.push(`${pad}${node.nodeType === 3 ? '#text' : '#comment'} ${JSON.stringify(node.nodeValue)}`);
    return;
  }
  if (node.nodeType !== 1) return;
  const el = node as Element;
  if (skip(el)) return;
  const attrs = [...el.attributes].map((a) => `${a.name}=${JSON.stringify(a.value)}`).join(' ');
  out.push(`${pad}<${el.tagName.toLowerCase()}${attrs ? ' ' + attrs : ''}>`);
  const sr = (el as Element & { shadowRoot: ShadowRoot | null }).shadowRoot;
  if (sr) {
    shadowRoots.push(sr);
    out.push(`${pad}  #shadow-root`);
    for (const c of sr.childNodes) describeNode(c, depth + 2, out, shadowRoots, skip);
  }
  for (const c of el.childNodes) describeNode(c, depth + 1, out, shadowRoots, skip);
}

function sheetIds(sheets: ReadonlyArray<CSSStyleSheet> | undefined, ids: WeakMap<CSSStyleSheet, number>, next: { n: number }): string {
  return (sheets ?? [])
    .map((s) => {
      let id = ids.get(s);
      if (id === undefined) ids.set(s, (id = ++next.n));
      return `sheet#${String(id)}`;
    })
    .join(',');
}

const sheetIdMap = new WeakMap<CSSStyleSheet, number>();
const sheetCounter = { n: 0 };

/**
 * @param root 默认 document
 * @param skip 跳过的子树（默认跳过 Pawge 自己的舞台宿主）
 */
export function takeDomSnapshot(root: Document = document, skip: (el: Element) => boolean = (el) => el.tagName.toLowerCase() === 'pawge-stage-host'): DomSnapshot {
  const out: string[] = [];
  const shadowRoots: ShadowRoot[] = [];
  describeNode(root.documentElement, 0, out, shadowRoots, skip);
  const adoptedSheets = [`document: ${sheetIds(root.adoptedStyleSheets, sheetIdMap, sheetCounter)}`, ...shadowRoots.map((sr, i) => `shadow#${String(i)}: ${sheetIds(sr.adoptedStyleSheets, sheetIdMap, sheetCounter)}`)];
  const cssNs = (globalThis as { CSS?: { highlights?: Map<string, unknown> } }).CSS;
  const highlights = cssNs?.highlights ? [...cssNs.highlights.keys()].sort() : [];
  const animations: string[] = [];
  if (typeof root.getAnimations === 'function') {
    for (const a of root.getAnimations()) {
      const target = (a.effect as KeyframeEffect | null)?.target;
      animations.push(`${target?.tagName.toLowerCase() ?? '?'}:${a.id || '(anon)'}:${a.playState}`);
    }
  }
  return { tree: out.join('\n'), adoptedSheets, highlights, animations };
}

/** 返回两份快照的差异描述，空数组表示完全相同 */
export function diffDomSnapshots(before: DomSnapshot, after: DomSnapshot): string[] {
  const diffs: string[] = [];
  if (before.tree !== after.tree) {
    const a = before.tree.split('\n');
    const b = after.tree.split('\n');
    const n = Math.max(a.length, b.length);
    for (let i = 0; i < n && diffs.length < 20; i++) if (a[i] !== b[i]) diffs.push(`tree L${String(i + 1)}: ${a[i] ?? '∅'} → ${b[i] ?? '∅'}`);
  }
  if (before.adoptedSheets.join('|') !== after.adoptedSheets.join('|')) diffs.push(`adoptedStyleSheets: ${before.adoptedSheets.join('; ')} → ${after.adoptedSheets.join('; ')}`);
  if (before.highlights.join('|') !== after.highlights.join('|')) diffs.push(`CSS.highlights: ${before.highlights.join(',')} → ${after.highlights.join(',')}`);
  if (before.animations.join('|') !== after.animations.join('|')) diffs.push(`animations: ${before.animations.join(',')} → ${after.animations.join(',')}`);
  return diffs;
}
