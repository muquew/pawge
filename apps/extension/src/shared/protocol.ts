/**
 * 扩展内部消息（蓝图 6.2 第 2 条、7.7）。
 *
 * - 内容脚本 ⇄ 后台：每个标签页一条 `runtime.Port`（名为 PORT_NAME），承载主权调度与 Popup 指令转发。
 * - Popup → 后台：`runtime.sendMessage({ t: 'popup', ... })`，后台代为转给目标标签页并回传结果。
 *
 * 跨上下文收到的一切都按不可信数据逐字段校验；交接包另经 @pawge/storage 的 sanitizeSlot 重建。
 */
import type { RoamingHandoffBundle } from '@pawge/contracts';

export const PORT_NAME = 'pawge';

export type Edge = 'left' | 'right';

/** 内容脚本 → 后台 */
export type ContentMessage =
  | { readonly t: 'hello'; readonly visible: boolean; readonly focused: boolean; readonly claim: boolean }
  | { readonly t: 'visibility'; readonly visible: boolean; readonly focused: boolean }
  /** 菜单“叫它过来” */
  | { readonly t: 'request' }
  | { readonly t: 'out-done'; readonly id: number; readonly bundle: RoamingHandoffBundle | null }
  /** 本页不再参与（站点规则关闭、让位给站长舞台） */
  | { readonly t: 'leave' }
  | { readonly t: 'reply'; readonly id: number; readonly ok: boolean; readonly data: unknown };

/** 后台 → 内容脚本 */
export type BackgroundMessage =
  | { readonly t: 'welcome'; readonly sessionOff: ReadonlyArray<string> }
  | { readonly t: 'grant'; readonly bundle: RoamingHandoffBundle | null }
  | { readonly t: 'transfer-out'; readonly id: number; readonly edge: Edge }
  | { readonly t: 'revoke' }
  | { readonly t: 'cmd'; readonly id: number; readonly cmd: TabCommand };

/** Popup 经后台发给某个标签页的指令 */
export type TabCommand =
  | { readonly c: 'status' }
  | { readonly c: 'diagnostics' }
  | { readonly c: 'export'; readonly petId: string }
  | { readonly c: 'import'; readonly petId: string; readonly json: string }
  | { readonly c: 'clear'; readonly petId: string | null }
  /** 把菜单里“暂时隐藏”的宠物叫出来 */
  | { readonly c: 'show' }
  /** 宠物不在本页的话，停放着的那份卸掉：它记得的是旧的，记忆导入、清零以后不能再用。只由后台自己发 */
  | { readonly c: 'unload' };

/** Popup → 后台 */
export type PopupRequest =
  /** 本页（tabId）状态 */
  | { readonly t: 'popup'; readonly op: 'tab-status'; readonly tabId: number }
  /** 交给本页执行；本页没有运行时时回落到主权页 */
  | { readonly t: 'popup'; readonly op: 'command'; readonly tabId: number; readonly cmd: TabCommand }
  /** 把宠物叫到本页 */
  | { readonly t: 'popup'; readonly op: 'summon'; readonly tabId: number }
  /** 仅本次会话在该主机名上关闭 / 恢复 */
  | { readonly t: 'popup'; readonly op: 'session-off'; readonly host: string; readonly off: boolean };

export interface PageStatus {
  readonly host: string;
  /**
   * 本页运行时状态：running 主权在本页、看得见；offscreen 主权在本页、没藏，但是身子还在画面外面；hidden 主权在本页、但是藏着（reason：visitor 是访客点了“暂时隐藏”，
   * app-page 是应用型页面）；elsewhere 已加载但宠物在别处；idle 未加载；off 被规则关闭；yielded 让位给站长宠物
   */
  readonly state: 'running' | 'offscreen' | 'hidden' | 'elsewhere' | 'idle' | 'off' | 'yielded';
  readonly reason: string;
  readonly muted: boolean | null;
  readonly domEffects: string | null;
  readonly slots: ReadonlyArray<{ readonly slotId: string; readonly petId: string; readonly variant: string; readonly variants: ReadonlyArray<string> }>;
}

export interface TabStatusReply {
  /** 本页有没有内容脚本连着 */
  readonly connected: boolean;
  /** 主权是否在本页 */
  readonly primary: boolean;
  /** 别的标签页持有主权 */
  readonly elsewhere: boolean;
  readonly page: PageStatus | null;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const isEdge = (v: unknown): v is Edge => v === 'left' || v === 'right';
const isId = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const isPetId = (v: unknown): v is string => typeof v === 'string' && /^[a-z][a-z0-9-]{0,31}$/.test(v);
/** 记忆包大小上限与 @pawge/storage 的导入上限一致的量级；这里只挡明显异常 */
const MAX_JSON = 2 * 1024 * 1024;

/** 交接包只做形状检查，字段由接收方 sanitizeSlot 逐个重建 */
function isBundleShape(v: unknown): v is RoamingHandoffBundle | null {
  return v === null || (isObj(v) && typeof v['emittedAt'] === 'number' && Array.isArray(v['slots']) && v['slots'].length <= 16);
}

export function parseTabCommand(v: unknown): TabCommand | null {
  if (!isObj(v)) return null;
  switch (v['c']) {
    case 'status':
      return { c: 'status' };
    case 'diagnostics':
      return { c: 'diagnostics' };
    case 'show':
      return { c: 'show' };
    case 'unload':
      return { c: 'unload' };
    case 'export':
      return isPetId(v['petId']) ? { c: 'export', petId: v['petId'] } : null;
    case 'import':
      return isPetId(v['petId']) && typeof v['json'] === 'string' && v['json'].length <= MAX_JSON ? { c: 'import', petId: v['petId'], json: v['json'] } : null;
    case 'clear':
      return v['petId'] === null || isPetId(v['petId']) ? { c: 'clear', petId: v['petId'] } : null;
    default:
      return null;
  }
}

export function parseContentMessage(v: unknown): ContentMessage | null {
  if (!isObj(v)) return null;
  switch (v['t']) {
    case 'hello':
      return typeof v['visible'] === 'boolean' && typeof v['focused'] === 'boolean' && typeof v['claim'] === 'boolean' ? { t: 'hello', visible: v['visible'], focused: v['focused'], claim: v['claim'] } : null;
    case 'visibility':
      return typeof v['visible'] === 'boolean' && typeof v['focused'] === 'boolean' ? { t: 'visibility', visible: v['visible'], focused: v['focused'] } : null;
    case 'request':
      return { t: 'request' };
    case 'leave':
      return { t: 'leave' };
    case 'out-done':
      return isId(v['id']) && isBundleShape(v['bundle']) ? { t: 'out-done', id: v['id'], bundle: v['bundle'] } : null;
    case 'reply':
      return isId(v['id']) && typeof v['ok'] === 'boolean' ? { t: 'reply', id: v['id'], ok: v['ok'], data: v['data'] } : null;
    default:
      return null;
  }
}

export function parseBackgroundMessage(v: unknown): BackgroundMessage | null {
  if (!isObj(v)) return null;
  switch (v['t']) {
    case 'welcome':
      return Array.isArray(v['sessionOff']) && v['sessionOff'].every((h) => typeof h === 'string') ? { t: 'welcome', sessionOff: v['sessionOff'] } : null;
    case 'grant':
      return isBundleShape(v['bundle']) ? { t: 'grant', bundle: v['bundle'] } : null;
    case 'transfer-out':
      return isId(v['id']) && isEdge(v['edge']) ? { t: 'transfer-out', id: v['id'], edge: v['edge'] } : null;
    case 'revoke':
      return { t: 'revoke' };
    case 'cmd': {
      const cmd = parseTabCommand(v['cmd']);
      return isId(v['id']) && cmd ? { t: 'cmd', id: v['id'], cmd } : null;
    }
    default:
      return null;
  }
}

export function parsePopupRequest(v: unknown): PopupRequest | null {
  if (!isObj(v) || v['t'] !== 'popup') return null;
  const tabId = v['tabId'];
  switch (v['op']) {
    case 'tab-status':
      return isId(tabId) ? { t: 'popup', op: 'tab-status', tabId } : null;
    case 'summon':
      return isId(tabId) ? { t: 'popup', op: 'summon', tabId } : null;
    case 'command': {
      const cmd = parseTabCommand(v['cmd']);
      return isId(tabId) && cmd ? { t: 'popup', op: 'command', tabId, cmd } : null;
    }
    case 'session-off':
      return typeof v['host'] === 'string' && v['host'].length <= 253 && typeof v['off'] === 'boolean' ? { t: 'popup', op: 'session-off', host: v['host'], off: v['off'] } : null;
    default:
      return null;
  }
}
