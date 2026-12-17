// @ts-check
/**
 * 多语言词典对账的纯逻辑（蓝图 7.5“多语言零裸键保证”）。只读数据、不碰文件系统，便于单测。
 *
 * 规则：
 * 1. 同一份词典（底座或某只宠物）的每种语言键集合完全一致；
 * 2. 同一个键在各语言里的占位符 `{name}` 集合一致（漏一个占位符就会在某种语言里露出 `{verb}`）；
 * 3. 台词变体连续：`k#3` 存在则 `k#2` 与 `k` 都存在（core 只从 `k` 起顺序收集变体）；
 * 4. 宠物词典与底座词典严格分域：宠物不得定义底座已有的键（站长覆盖底座要走 PawgeOptions.messages）；
 * 5. 宠物的 `defaultLocale` 必须有词典；技能的 `nameKey` 必须能在宠物或底座词典里解析到。
 */

export const VARIANT_SEPARATOR = '#';

/** @param {string} text */
export function placeholders(text) {
  return [...new Set([...text.matchAll(/\{(\w+)\}/g)].map((m) => /** @type {string} */ (m[1])))].sort();
}

/**
 * @typedef {Readonly<Record<string, Readonly<Record<string, string>>>>} Dictionaries
 * @typedef {{ readonly id: string; readonly defaultLocale: string; readonly locales?: Dictionaries | undefined; readonly skillNameKeys?: ReadonlyArray<string> | undefined }} PetLocales
 */

/**
 * @param {string} where
 * @param {Dictionaries} dicts
 * @param {string} reference
 * @returns {string[]}
 */
function reconcileDictionaries(where, dicts, reference) {
  /** @type {string[]} */
  const issues = [];
  const ref = dicts[reference];
  if (!ref) return [`${where}：缺少参照语言 ${reference} 的词典`];
  const refKeys = new Set(Object.keys(ref));
  for (const [lang, dict] of Object.entries(dicts)) {
    const keys = new Set(Object.keys(dict));
    for (const k of refKeys) if (!keys.has(k)) issues.push(`${where}：语言 ${lang} 缺少键 ${k}`);
    for (const k of keys) if (!refKeys.has(k)) issues.push(`${where}：语言 ${lang} 多出键 ${k}（${reference} 中没有）`);
    for (const k of keys) {
      const a = ref[k];
      const b = dict[k];
      if (a === undefined || b === undefined || lang === reference) continue;
      const pa = placeholders(a).join(',');
      const pb = placeholders(b).join(',');
      if (pa !== pb) issues.push(`${where}：键 ${k} 的占位符不一致（${reference}: {${pa}}，${lang}: {${pb}}）`);
    }
    for (const k of keys) {
      const at = k.lastIndexOf(VARIANT_SEPARATOR);
      if (at < 0) continue;
      const base = k.slice(0, at);
      const n = Number(k.slice(at + 1));
      if (!Number.isInteger(n) || n < 2) {
        issues.push(`${where}：语言 ${lang} 的键 ${k} 变体编号须为 ≥ 2 的整数`);
        continue;
      }
      const prev = n === 2 ? base : `${base}${VARIANT_SEPARATOR}${String(n - 1)}`;
      if (!keys.has(prev)) issues.push(`${where}：语言 ${lang} 的变体 ${k} 不连续，缺少 ${prev}`);
    }
    for (const [k, v] of Object.entries(dict)) if (typeof v !== 'string' || v.trim() === '') issues.push(`${where}：语言 ${lang} 的键 ${k} 为空`);
  }
  return issues;
}

/**
 * @param {Dictionaries} base 底座词典（core 的 BASE_MESSAGES）
 * @param {ReadonlyArray<PetLocales>} pets
 * @returns {string[]} 问题列表，空数组表示对账通过
 */
export function reconcile(base, pets) {
  const issues = reconcileDictionaries('底座词典', base, 'en');
  const baseKeys = new Set(Object.values(base).flatMap((d) => Object.keys(d)));
  for (const pet of pets) {
    const where = `宠物 ${pet.id}`;
    if (!pet.locales) {
      issues.push(`${where}：没有 meta.locales`);
      continue;
    }
    if (!pet.locales[pet.defaultLocale]) {
      issues.push(`${where}：defaultLocale ${pet.defaultLocale} 没有词典`);
      continue;
    }
    issues.push(...reconcileDictionaries(where, pet.locales, pet.defaultLocale));
    for (const k of Object.keys(pet.locales[pet.defaultLocale] ?? {})) if (baseKeys.has(k)) issues.push(`${where}：键 ${k} 与底座词典重名（宠物与底座须分域）`);
    const own = new Set(Object.keys(pet.locales[pet.defaultLocale] ?? {}));
    for (const k of pet.skillNameKeys ?? []) if (!own.has(k) && !baseKeys.has(k)) issues.push(`${where}：技能名 ${k} 在宠物与底座词典中都找不到`);
  }
  return issues;
}
