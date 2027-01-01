import { describe, expect, it } from 'vitest';
import { popupView } from '../src/popup/view.js';
import type { PageStatus, TabStatusReply } from '../src/shared/protocol.js';

const at = (state: PageStatus['state'], reason = 'ok', elsewhere = false): TabStatusReply => ({
  connected: true,
  primary: state === 'running' || state === 'offscreen' || state === 'hidden',
  elsewhere,
  page: { host: 'example.com', state, reason, muted: true, domEffects: 'full', slots: [] },
});
const none = (elsewhere = false): TabStatusReply => ({ connected: false, primary: false, elsewhere, page: null });
const view = (tab: TabStatusReply | null, petCount = 1, refused = false, siteKnown = true, coming = false, draws3d = true): ReturnType<typeof popupView> => popupView({ tab, petCount, coming, refused, siteKnown, draws3d });

describe('小窗最上面说的是这一刻看得见的样子，最多给一个按钮', () => {
  it('在这一页就说在，不用按钮；藏着时不说在', () => {
    expect(view(at('running'))).toEqual({ headline: 'state.running', hint: null, action: null, siteSwitch: true });
    expect(view(at('hidden', 'app-page'))).toMatchObject({ headline: 'state.appPage', hint: 'hint.appPage', action: 'allow' });
    expect(view(at('hidden', 'visitor'))).toMatchObject({ headline: 'state.hidden', action: 'show' });
  });

  it('在这一页、但是身子还在画面外面：不说正在这一页；刚叫的不急着说它可能不来', () => {
    expect(view(at('offscreen'))).toEqual({ headline: 'state.offScreen', hint: 'hint.offScreen', action: null, siteSwitch: true });
    expect(view(at('offscreen'), 1, false, true, true)).toEqual({ headline: 'state.offScreen', hint: null, action: null, siteSwitch: true });
  });

  it('浏览器画不出三维的，选的又只有牧羊犬：直说它来不了，不怪这一页没地方站', () => {
    expect(view(at('offscreen'), 1, false, true, false, false)).toMatchObject({ headline: 'state.cantDraw', hint: 'hint.cantDraw', action: null });
  });

  it('一只都没选：不说它在这一页，也不让人去叫', () => {
    expect(view(at('running'), 0)).toMatchObject({ headline: 'state.noPets', action: null });
    expect(view(none(), 0)).toMatchObject({ headline: 'state.noPets', action: null });
  });

  it('没来、在别处：可以叫过来；浏览器不让进的，叫过一次就照实说', () => {
    expect(view(null)).toMatchObject({ headline: 'state.away', action: 'summon', siteSwitch: false });
    expect(view(none(true))).toMatchObject({ headline: 'state.elsewhere', action: 'summon' });
    expect(view(at('elsewhere', 'ok', true))).toMatchObject({ headline: 'state.elsewhere', action: 'summon', siteSwitch: true });
    expect(view(at('idle'))).toMatchObject({ headline: 'state.away', action: 'summon' });
    expect(view(none(), 1, true)).toMatchObject({ headline: 'state.refused', hint: 'hint.refused', action: null });
  });

  it('网页忙得答不上话：后台知道宠物在这一页，就不说它没来', () => {
    expect(view({ connected: true, primary: true, elsewhere: false, page: null })).toMatchObject({ headline: 'state.running', action: null, siteSwitch: false });
  });

  it('认不出是哪个网站（没有域名的网页）：没法给它单独设，就不给按了没用的按钮和开关', () => {
    expect(view(at('hidden', 'app-page'), 1, false, false)).toMatchObject({ headline: 'state.appPage', action: null, siteSwitch: false });
    expect(view(at('hidden', 'visitor'), 1, false, false)).toMatchObject({ action: 'show' });
  });

  it('自己关的，开关就在下面；网站不让进或有自己的宠物，没有可开关的', () => {
    expect(view(at('off', 'site-rule'))).toMatchObject({ headline: 'state.off', action: null, siteSwitch: true });
    expect(view(at('off', 'session-off'))).toMatchObject({ headline: 'state.off', siteSwitch: true });
    expect(view(at('off', 'meta-off'))).toMatchObject({ headline: 'state.metaOff', siteSwitch: false });
    expect(view(at('yielded', 'site-pet'))).toMatchObject({ headline: 'state.yielded', action: null, siteSwitch: false });
  });
});
