/**
 * 记忆载荷规则（蓝图 6.1 信封注释与第 4 条）：只允许脱敏数值、布尔、短枚举字符串与它们组成的数组 / 对象。
 * 写入与导入走同一套检查，因此任何宠物都无法把 URL、域名或页面文本落进记忆。
 */

export const IMPORT_MAX_BYTES: number = 256 * 1024;
export const MAX_DEPTH = 8;
export const MAX_STRING = 64;
/** 单个对象的键与数组长度上限（防止导入包用宽度撑爆） */
export const MAX_WIDTH = 4096;

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/** 返回第一个违规的路径与原因；合规返回 null */
export function payloadProblem(value: unknown, path = '$', depth = 0): string | null {
  if (value === null) return null;
  switch (typeof value) {
    case 'number':
      return Number.isFinite(value) ? null : `${path}: 非有限数值`;
    case 'boolean':
      return null;
    case 'string':
      return value.length <= MAX_STRING ? null : `${path}: 字符串超过 ${String(MAX_STRING)} 字符（记忆只存枚举，不存文本）`;
    case 'object': {
      if (depth >= MAX_DEPTH) return `${path}: 嵌套超过 ${String(MAX_DEPTH)} 层`;
      if (Array.isArray(value)) {
        if (value.length > MAX_WIDTH) return `${path}: 数组过长`;
        for (let i = 0; i < value.length; i++) {
          const p = payloadProblem(value[i], `${path}[${String(i)}]`, depth + 1);
          if (p) return p;
        }
        return null;
      }
      const proto: unknown = Object.getPrototypeOf(value);
      if (proto !== Object.prototype && proto !== null) return `${path}: 只允许普通对象`;
      const keys = Object.keys(value);
      if (keys.length > MAX_WIDTH) return `${path}: 键过多`;
      for (const k of keys) {
        if (FORBIDDEN_KEYS.has(k)) return `${path}: 非法键 ${k}`;
        if ((value as Record<string, unknown>)[k] === undefined) continue; // 可选字段：落盘时省略
        if (k.length > MAX_STRING) return `${path}: 键名过长`;
        const p = payloadProblem((value as Record<string, unknown>)[k], `${path}.${k}`, depth + 1);
        if (p) return p;
      }
      return null;
    }
    default:
      return `${path}: 不允许的类型 ${typeof value}`;
  }
}

/** UTF-8 字节数 */
export function byteLength(s: string): number {
  return new TextEncoder().encode(s).byteLength;
}
