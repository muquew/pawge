import { EN, type BaseMessageKey } from './locales/en.js';
import { ZH } from './locales/zh.js';

export type { BaseMessageKey };
export type Dictionaries = Readonly<Record<string, Readonly<Record<string, string>>>>;

/** 所有键都缺失时的最后一环（蓝图 7.5）：情绪图标，保证界面上永远不出现裸键 */
export const MISSING_TEXT_ICON = '💭';

/** 底座词典（实施计划 G8）；站长经 PawgeOptions.messages 覆盖任意键 */
export const BASE_MESSAGES: Dictionaries = Object.freeze({ en: EN, zh: ZH });

/** 回退链：选定语言 -> 语言主前缀 -> 宠物默认语言 -> en（蓝图 7.5） */
export function localeChain(selected: string, petDefault: string | null): string[] {
  const out: string[] = [];
  const add = (l: string | null | undefined): void => {
    if (l === null || l === undefined || l === '') return;
    if (!out.some((x) => x.toLowerCase() === l.toLowerCase())) out.push(l);
  };
  add(selected);
  add(selected.split('-')[0]);
  add(petDefault);
  add(petDefault?.split('-')[0]);
  add('en');
  return out;
}

/** 台词变体后缀（蓝图 2.5 台词约定）：`k` 为第一条，`k#2`、`k#3`… 为其余变体，各语言键集合仍须一致 */
export const LINE_VARIANT_SEPARATOR = '#';

function lookupDict(dicts: Dictionaries, locale: string): Readonly<Record<string, string>> | undefined {
  const exact = dicts[locale];
  if (exact) return exact;
  const lower = locale.toLowerCase();
  for (const [k, v] of Object.entries(dicts)) if (k.toLowerCase() === lower) return v;
  return undefined;
}

export function interpolate(text: string, params?: Readonly<Record<string, string | number>>): string {
  if (!params) return text;
  return text.replace(/\{(\w+)\}/g, (m, name: string) => (Object.hasOwn(params, name) ? String(params[name]) : m));
}

/** 沿回退链查找；全部缺失时返回 null（由调用方决定回退到图标还是原文） */
export function lookup(dicts: ReadonlyArray<Dictionaries>, chain: ReadonlyArray<string>, key: string): string | null {
  for (const locale of chain) {
    for (const d of dicts) {
      const text = lookupDict(d, locale)?.[key];
      if (text !== undefined) return text;
    }
  }
  return null;
}

/** 底座文案翻译器：站长覆盖优先于内置词典 */
export class BaseI18n {
  #locale: string;
  readonly #dicts: ReadonlyArray<Dictionaries>;

  constructor(locale: string, overrides: Dictionaries) {
    this.#locale = locale;
    this.#dicts = [overrides, BASE_MESSAGES];
  }

  get locale(): string {
    return this.#locale;
  }

  set locale(l: string) {
    this.#locale = l;
  }

  t(key: BaseMessageKey, params?: Readonly<Record<string, string | number>>): string {
    const text = lookup(this.#dicts, localeChain(this.#locale, null), key);
    return text === null ? MISSING_TEXT_ICON : interpolate(text, params);
  }
}

/** 宠物文案翻译器：只查宠物自己的 meta.locales（与底座词典严格分域） */
export function petTranslate(
  locales: Dictionaries | undefined,
  selected: string,
  petDefault: string,
  key: string,
  params?: Readonly<Record<string, string | number>>,
): string | null {
  if (!locales) return null;
  const text = lookup([locales], localeChain(selected, petDefault), key);
  return text === null ? null : interpolate(text, params);
}

/**
 * 气泡台词：沿回退链找到含 `key` 的第一个语言，再在该语言内收集 `key`、`key#2`、`key#3`… 全部变体，
 * 用 `pick(n)` 选一条（默认均匀随机）。变体只在同一语言内挑选，避免一句话中英混杂。
 */
export function petLine(
  locales: Dictionaries | undefined,
  selected: string,
  petDefault: string,
  key: string,
  pick: (count: number) => number = (n) => Math.floor(Math.random() * n),
  params?: Readonly<Record<string, string | number>>,
): string | null {
  if (!locales) return null;
  for (const locale of localeChain(selected, petDefault)) {
    const dict = lookupDict(locales, locale);
    const first = dict?.[key];
    if (dict === undefined || first === undefined) continue;
    const variants = [first];
    for (let i = 2; ; i++) {
      const v = dict[`${key}${LINE_VARIANT_SEPARATOR}${String(i)}`];
      if (v === undefined) break;
      variants.push(v);
    }
    const idx = Math.min(variants.length - 1, Math.max(0, Math.floor(pick(variants.length))));
    return interpolate(variants[idx] ?? first, params);
  }
  return null;
}
