/**
 * Pawge 集中式多语言校验与构建辅助模块（tools/build 与 pawge-bundle 共用）
 *
 * 唯一权威源头：locales/manifest.json + locales/<lang>/<namespace>.json
 * 按“集中校验、编译期按需注入、各取所需”原则：
 * - 不往各包 src/ 生成冗余副本
 * - 为不同构建目标（engine / core / cdn / npm / site / studio / wordpress）按需装配最小字典切片
 */
import fs from 'node:fs';
import path from 'node:path';

export const I18N_RUNTIME_ENTRY = 'packages/i18n/src/index.js';

function readJson(rootDir, absPath) {
  try {
    return JSON.parse(fs.readFileSync(absPath, 'utf8'));
  } catch (err) {
    throw new Error(`无法解析 i18n JSON ${path.relative(rootDir, absPath)}: ${err.message}`);
  }
}

function extractPlaceholders(str) {
  const vars = new Set();
  const re = /\{(\w+)\}/g;
  let m;
  while ((m = re.exec(str)) !== null) {
    vars.add(m[1]);
  }
  return Array.from(vars).sort();
}

function validateNamespaceDicts(ns, locales, dictByLocale, errors) {
  const baseCode = locales[0].code;
  const baseKeys = Object.keys(dictByLocale[baseCode]);

  for (const { code } of locales) {
    const dict = dictByLocale[code];
    for (const [k, v] of Object.entries(dict)) {
      if (typeof v !== 'string' || !v.trim()) {
        errors.push(`[locales/${code}/${ns}.json] 键 "${k}" 必须为非空字符串`);
      }
    }
    for (const k of baseKeys) {
      if (!(k in dict)) {
        errors.push(`[locales/${code}/${ns}.json] 缺失键 "${k}"（${baseCode} 中存在）`);
      }
    }
    for (const k of Object.keys(dict)) {
      if (!(k in dictByLocale[baseCode])) {
        errors.push(`[locales/${code}/${ns}.json] 存在多余键 "${k}"（${baseCode} 中不存在）`);
      }
    }
  }

  for (const k of baseKeys) {
    const baseVars = extractPlaceholders(String(dictByLocale[baseCode][k] ?? ''));
    for (const { code } of locales.slice(1)) {
      const val = dictByLocale[code][k];
      if (typeof val !== 'string') continue;
      const curVars = extractPlaceholders(val);
      if (baseVars.join(',') !== curVars.join(',')) {
        errors.push(
          `[locales/${code}/${ns}.json] 键 "${k}" 占位符不一致：${baseCode}=[${baseVars.join(',')}] vs ${code}=[${curVars.join(',')}]`
        );
      }
    }
  }
}

function validateHtmlTarget(rootDir, ns, htmlRel, baseDict, errors) {
  const htmlAbs = path.join(rootDir, htmlRel);
  if (!fs.existsSync(htmlAbs)) {
    errors.push(`[${ns}] 缺少关联 HTML 文件: ${htmlRel}`);
    return;
  }
  const raw = fs.readFileSync(htmlAbs, 'utf8');

  const keyAttrs = [
    'data-i18n',
    'data-i18n-placeholder',
    'data-i18n-title',
    'data-i18n-alt',
    'data-i18n-aria-label',
    'data-title-i18n',
    'data-desc-i18n',
  ];
  const attrRe = new RegExp(`\\b(?:${keyAttrs.join('|')})="([^"]+)"`, 'g');
  let m;
  while ((m = attrRe.exec(raw)) !== null) {
    const key = m[1];
    if (!(key in baseDict)) {
      errors.push(`[${htmlRel}] 引用了未在 locales/*/${ns}.json 定义的键 "${key}"`);
    }
  }

  const stripped = raw
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<button\b[^>]*\bdata-lang-choice="zh-CN"[^>]*>[\s\S]*?<\/button>/g, '');
  const cjk = stripped.match(/[\u4e00-\u9fff]+/g);
  if (cjk && cjk.length > 0) {
    errors.push(`[${htmlRel}] 检测到未纳入 i18n 的硬编码中文片段: ${cjk.slice(0, 5).join(', ')}`);
  }
}

export function loadValidatedI18n(rootDir, requestedNamespaces = null) {
  const localesDir = path.join(rootDir, 'locales');
  const manifest = readJson(rootDir, path.join(localesDir, 'manifest.json'));
  const locales = manifest.locales || [];
  const targets = manifest.targets || {};

  if (!Array.isArray(locales) || locales.length === 0) {
    throw new Error('locales/manifest.json 未定义任何语言');
  }

  const nsList = requestedNamespaces ? Array.from(new Set(requestedNamespaces)) : Object.keys(targets);
  const errors = [];
  const dicts = {};
  let totalKeys = 0;

  for (const ns of nsList) {
    const spec = targets[ns];
    if (!spec) {
      errors.push(`locales/manifest.json 未定义命名空间 "${ns}"`);
      continue;
    }
    const dictByLocale = {};
    for (const { code } of locales) {
      const fileAbs = path.join(localesDir, code, `${ns}.json`);
      if (!fs.existsSync(fileAbs)) {
        errors.push(`缺少词库源文件: ${path.relative(rootDir, fileAbs)}`);
        dictByLocale[code] = {};
      } else {
        dictByLocale[code] = readJson(rootDir, fileAbs);
      }
    }
    if (Object.values(dictByLocale).some((d) => Object.keys(d).length === 0)) continue;

    validateNamespaceDicts(ns, locales, dictByLocale, errors);
    totalKeys += Object.keys(dictByLocale[locales[0].code]).length;
    if (spec.html) {
      validateHtmlTarget(rootDir, ns, spec.html, dictByLocale[locales[0].code], errors);
    }
    dicts[ns] = dictByLocale;
  }

  if (errors.length > 0) {
    const detail = errors.map((e) => `  - ${e}`).join('\n');
    throw new Error(`发现 ${errors.length} 处 i18n 源词库校验失败：\n${detail}`);
  }

  return {
    manifest,
    locales,
    codes: locales.map((l) => l.code),
    defaultLocale: manifest.defaultLocale || 'en',
    nodeFallback: manifest.nodeFallbackLocale || manifest.defaultLocale || 'en',
    dicts,
    totalKeys,
  };
}

export function compileI18nInitStatements(rootDir, namespaces) {
  const { codes, defaultLocale, nodeFallback, dicts } = loadValidatedI18n(rootDir, namespaces);
  const lines = [
    `pawgeI18n.configure({ locales: ${JSON.stringify(codes)}, defaultLocale: ${JSON.stringify(defaultLocale)}, nodeFallback: ${JSON.stringify(nodeFallback)} });`,
  ];
  for (const ns of namespaces) {
    lines.push(`pawgeI18n.register(${JSON.stringify(ns)}, ${JSON.stringify(dicts[ns])});`);
  }
  return lines.join('\n');
}

function escapePhpSingle(str) {
  return String(str).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

export function renderWordPressPhpCatalog(rootDir) {
  const { defaultLocale, dicts } = loadValidatedI18n(rootDir, ['wordpress']);
  const dictByLocale = dicts.wordpress;
  const localeBlocks = Object.entries(dictByLocale)
    .map(([code, entries]) => {
      const lines = Object.entries(entries)
        .map(([k, v]) => `\t\t\t\t'${escapePhpSingle(k)}' => '${escapePhpSingle(v)}',`)
        .join('\n');
      return `\t\t\t'${escapePhpSingle(code)}' => array(\n${lines}\n\t\t\t),`;
    })
    .join('\n');

  return `<?php
/**
 * AUTO-GENERATED during build from locales/<lang>/wordpress.json — DO NOT EDIT DIRECTLY.
 */
if ( ! defined( 'ABSPATH' ) ) {
\texit;
}

function pawge_i18n_catalog() {
\tstatic $catalog = null;
\tif ( null === $catalog ) {
\t\t$catalog = array(
${localeBlocks}
\t\t);
\t}
\treturn $catalog;
}

function pawge_t( $key ) {
\t$catalog = pawge_i18n_catalog();
\t$raw_loc = function_exists( 'get_user_locale' ) ? strtolower( str_replace( '_', '-', (string) get_user_locale() ) ) : '${escapePhpSingle(defaultLocale)}';
\t$matched = '';

\tforeach ( array_keys( $catalog ) as $code ) {
\t\tif ( strtolower( $code ) === $raw_loc ) {
\t\t\t$matched = $code;
\t\t\tbreak;
\t\t}
\t}
\tif ( '' === $matched && '' !== $raw_loc ) {
\t\t$primary = explode( '-', $raw_loc )[0];
\t\tforeach ( array_keys( $catalog ) as $code ) {
\t\t\tif ( explode( '-', strtolower( $code ) )[0] === $primary ) {
\t\t\t\t$matched = $code;
\t\t\t\tbreak;
\t\t\t}
\t\t}
\t}

\tif ( '' !== $matched && 'en' !== $matched && isset( $catalog[ $matched ][ $key ] ) ) {
\t\treturn $catalog[ $matched ][ $key ];
\t}

\t$fallback_text = isset( $catalog['${escapePhpSingle(defaultLocale)}'][ $key ] )
\t\t? $catalog['${escapePhpSingle(defaultLocale)}'][ $key ]
\t\t: $key;
\treturn function_exists( '__' ) ? __( $fallback_text, 'pawge' ) : $fallback_text;
}
`;
}
