/**
 * 小窗最上面说什么、给哪个按钮。一次只说一件事，也最多一个黑按钮：说的是访客这一刻看得见的样子
 * （宠物藏着就不说它在这一页），按钮就是这一刻能做的那件事。
 */
import type { PopupKey } from '../shared/i18n.js';
import type { TabStatusReply } from '../shared/protocol.js';

/** summon 叫到这一页；allow 在本站的应用型页面上也出来；show 从“暂时隐藏”里出来 */
export type PopupAction = 'summon' | 'allow' | 'show';

export interface PopupView {
  readonly headline: PopupKey;
  readonly hint: PopupKey | null;
  readonly action: PopupAction | null;
  /** 本站开关：网站自己不让进、有自己的宠物，或者不知道是哪个网站时，没有可开关的 */
  readonly siteSwitch: boolean;
}

export interface PopupFacts {
  readonly tab: TabStatusReply | null;
  readonly petCount: number;
  /** 刚叫过它，正在来 */
  readonly coming: boolean;
  /** 叫过了，浏览器不让进这一页 */
  readonly refused: boolean;
  /** 认得出是哪个网站，能给它单独设规则 */
  readonly siteKnown: boolean;
  /** 这个浏览器画不画得出三维的宠物（WebGL2）：画不出时，只选了牧羊犬就一只都来不了 */
  readonly draws3d: boolean;
}

export function popupView({ tab, petCount, coming, refused, siteKnown, draws3d }: PopupFacts): PopupView {
  const page = tab?.page ?? null;
  const siteSwitch = page !== null && siteKnown;
  const say = (headline: PopupKey, hint: PopupKey | null = null, action: PopupAction | null = null): PopupView => ({ headline, hint, action, siteSwitch });
  if (page?.state === 'yielded') return { ...say('state.yielded', 'hint.yielded'), siteSwitch: false };
  if (page?.state === 'off') {
    if (page.reason === 'site-rule' || page.reason === 'session-off') return say('state.off');
    return { ...say('state.metaOff'), siteSwitch: false };
  }
  if (petCount === 0) return say('state.noPets');
  // 页面忙得答不上话时，后台也知道宠物在不在这一页
  if (page?.state === 'running' || (page === null && tab?.primary)) return say('state.running');
  if (page?.state === 'offscreen' && page.slots.length === 0 && !draws3d) return say('state.cantDraw', 'hint.cantDraw');
  // 刚叫的，正走进来；不是刚叫的，说清楚它为什么可能一直不进来
  if (page?.state === 'offscreen') return say('state.offScreen', coming ? null : 'hint.offScreen');
  if (page?.state === 'hidden') return page.reason === 'visitor' ? say('state.hidden', null, 'show') : say('state.appPage', 'hint.appPage', siteKnown ? 'allow' : null);
  if (refused) return say('state.refused', 'hint.refused');
  return say(tab?.elsewhere ? 'state.elsewhere' : 'state.away', null, 'summon');
}
