/**
 * 内容脚本注入（蓝图 7.7 第 1、2 条）：清单里不声明 content_scripts（否则安装时就会索要全部主机权限），
 * 而是按“当前已授予的主机权限”动态注册引导脚本。默认只有 activeTab：用户在 Popup 中点“叫它到这一页”时单次注入；
 * 打开“在所有网站出现”并授予 <all_urls> 后，注册覆盖全部网站的引导脚本，并补注入已经打开的标签页。
 */
import type { ExtApi, RegisteredContentScript } from '../shared/ext-api.js';

export const BOOT_SCRIPT_ID = 'pawge-boot';
export const BOOT_SCRIPT_FILE = 'content/bootstrap.js';
export const ALL_SITES = ['<all_urls>'] as const;

/** 只把网页来源交给内容脚本匹配（不含扩展自身与特殊协议） */
export function webOrigins(origins: ReadonlyArray<string> | undefined): string[] {
  return (origins ?? []).filter((o) => o === '<all_urls>' || /^(\*|https?):\/\//.test(o)).sort();
}

function scriptFor(matches: ReadonlyArray<string>, persist: boolean): RegisteredContentScript {
  return { id: BOOT_SCRIPT_ID, js: [BOOT_SCRIPT_FILE], matches, runAt: 'document_idle', allFrames: false, persistAcrossSessions: persist };
}

/** 让已注册的引导脚本与已授予的主机权限一致；返回注册后的匹配列表 */
export async function syncBootRegistration(api: Pick<ExtApi, 'permissions' | 'scripting'>): Promise<string[]> {
  const matches = webOrigins((await api.permissions.getAll()).origins);
  const existing = await api.scripting.getRegisteredContentScripts({ ids: [BOOT_SCRIPT_ID] });
  if (matches.length === 0) {
    if (existing.length > 0) await api.scripting.unregisterContentScripts({ ids: [BOOT_SCRIPT_ID] });
    return matches;
  }
  const current = existing[0]?.matches ? [...existing[0].matches].sort() : null;
  if (current && current.join('\n') === matches.join('\n')) return matches;
  if (existing.length > 0) await api.scripting.unregisterContentScripts({ ids: [BOOT_SCRIPT_ID] });
  try {
    await api.scripting.registerContentScripts([scriptFor(matches, true)]);
  } catch {
    // 个别浏览器不支持跨会话保留：每次后台启动时重新注册
    await api.scripting.registerContentScripts([scriptFor(matches, false)]);
  }
  return matches;
}

/** 向一个标签页注入引导脚本（重复注入由引导脚本自身去重） */
export async function injectBoot(api: Pick<ExtApi, 'scripting'>, tabId: number): Promise<boolean> {
  try {
    await api.scripting.executeScript({ target: { tabId }, files: [BOOT_SCRIPT_FILE] });
    return true;
  } catch {
    return false; // 浏览器内部页面、扩展商店等不允许注入
  }
}
