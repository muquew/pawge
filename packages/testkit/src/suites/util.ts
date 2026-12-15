import type { Rect2D } from '@pawge/contracts';

export function isFiniteRect(r: Rect2D | null): boolean {
  return r !== null && [r.x, r.y, r.width, r.height].every(Number.isFinite) && r.width >= 0 && r.height >= 0;
}

/** outer 是否包含 inner（允许 tolerance 像素误差） */
export function containsRect(outer: Rect2D, inner: Rect2D, tolerance = 0.5): boolean {
  return (
    inner.x >= outer.x - tolerance &&
    inner.y >= outer.y - tolerance &&
    inner.x + inner.width <= outer.x + outer.width + tolerance &&
    inner.y + inner.height <= outer.y + outer.height + tolerance
  );
}

export function rectsIntersect(a: Rect2D, b: Rect2D): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/** 可复现的伪随机（mulberry32），一致性套件用它替换 Math.random，保证不同帧率的运行输入相同 */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export async function withSeededRandom<T>(seed: number, fn: () => T | Promise<T>): Promise<T> {
  const orig = Math.random;
  Math.random = seededRandom(seed);
  try {
    return await fn();
  } finally {
    Math.random = orig;
  }
}

/** 隐私：持久化载荷只允许数值、布尔、短枚举字符串（蓝图 6.1 第 4 条、11.3） */
export function privacyViolations(value: unknown, path = '$', depth = 0): string[] {
  if (depth > 8) return [`${path}: 嵌套超过 8 层`];
  if (value === null || typeof value === 'boolean') return [];
  if (typeof value === 'number') return Number.isFinite(value) ? [] : [`${path}: 非有限数值`];
  if (typeof value === 'string') {
    if (value.length > 64) return [`${path}: 字符串超过 64 字符`];
    if (/:\/\/|^\/[\w-]+\/|www\.|\.(com|org|net|io|cn)\b/i.test(value)) return [`${path}: 疑似 URL 或路径`];
    return [];
  }
  if (Array.isArray(value)) return value.flatMap((v: unknown, i) => privacyViolations(v, `${path}[${String(i)}]`, depth + 1));
  if (typeof value === 'object') return Object.entries(value).flatMap(([k, v]: [string, unknown]) => privacyViolations(v, `${path}.${k}`, depth + 1));
  return [`${path}: 不支持的类型 ${typeof value}`];
}
