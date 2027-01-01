// @ts-check
/**
 * 三目标清单（蓝图 7.7）：同一份代码，Chromium 后台为 Service Worker，Firefox 为事件页（background.scripts），
 * Safari 走 Web Extension 包装。权限只有 storage、scripting（注入引导脚本）与 activeTab；主机权限一律按需
 * （optional_host_permissions），不申请 tabs、history、cookies、webRequest、clipboardRead，不含任何远程代码。
 */

/** @typedef {'chromium' | 'firefox' | 'safari'} Target */

export const TARGETS = /** @type {const} */ (['chromium', 'firefox', 'safari']);
export const PERMISSIONS = /** @type {const} */ (['storage', 'scripting', 'activeTab']);
export const FORBIDDEN_PERMISSIONS = /** @type {const} */ (['tabs', 'history', 'cookies', 'webRequest', 'webRequestBlocking', 'clipboardRead', '<all_urls>']);
export const GECKO_ID = 'pawge-companion@pawge';
export const RUNTIME_FILE = 'runtime/runtime.js';
/** 牧羊犬的三维模型：页面上真有牧羊犬时，运行时才取它 */
export const SHEEPDOG_FILE = 'runtime/sheepdog.js';
export const BACKGROUND_FILE = 'background/main.js';
export const POPUP_FILE = 'popup/popup.html';
export const ICON_SIZES = /** @type {const} */ ([16, 32, 48, 128]);

/**
 * @param {Target} target
 * @param {{ version: string; e2eHosts?: readonly string[] | undefined }} opts e2eHosts 仅供端到端测试构建预授予主机权限
 */
export function manifestFor(target, opts) {
  const icons = Object.fromEntries(ICON_SIZES.map((s) => [String(s), `icons/icon-${s}.png`]));
  /** @type {Record<string, unknown>} */
  const war = { resources: [RUNTIME_FILE, SHEEPDOG_FILE], matches: ['<all_urls>'] };
  // 动态地址让网页无法用固定地址探测扩展；Firefox 每次安装本就随机 UUID，Safari 不支持该字段
  if (target === 'chromium') war['use_dynamic_url'] = true;
  /** @type {Record<string, unknown>} */
  const m = {
    manifest_version: 3,
    name: '__MSG_extName__',
    short_name: 'Pawge',
    description: '__MSG_extDescription__',
    version: opts.version,
    default_locale: 'en',
    icons,
    action: { default_popup: POPUP_FILE, default_title: '__MSG_extName__', default_icon: icons },
    permissions: [...PERMISSIONS],
    optional_host_permissions: ['<all_urls>'],
    web_accessible_resources: [war],
    content_security_policy: { extension_pages: "script-src 'self'; object-src 'none'; base-uri 'none'" },
  };
  if (opts.e2eHosts && opts.e2eHosts.length > 0) m['host_permissions'] = [...opts.e2eHosts];
  if (target === 'chromium') {
    m['background'] = { service_worker: BACKGROUND_FILE };
    m['minimum_chrome_version'] = '121';
  } else if (target === 'firefox') {
    m['background'] = { scripts: [BACKGROUND_FILE] };
    m['browser_specific_settings'] = { gecko: { id: GECKO_ID, strict_min_version: '142.0', data_collection_permissions: { required: ['none'] } } };
  } else {
    m['background'] = { service_worker: BACKGROUND_FILE };
    m['browser_specific_settings'] = { safari: { strict_min_version: '16.4' } };
  }
  return m;
}

/** 扩展名与描述（中英两套），写入 _locales */
export const LOCALE_MESSAGES = {
  en: {
    extName: { message: 'Pawge — your pet on every page' },
    extDescription: { message: 'A small companion that lives on the web pages you read and follows you across tabs. No network, no tracking.' },
  },
  zh_CN: {
    extName: { message: 'Pawge 网页宠物' },
    extDescription: { message: '住在你浏览的网页上的小伙伴，跟着你在标签页之间走动。不联网、不追踪。' },
  },
};
