import { describe, expect, it } from 'vitest';
import { parseBackgroundMessage, parseContentMessage, parsePopupRequest, parseTabCommand } from '../src/shared/protocol.js';

describe('扩展内部消息校验', () => {
  it('合法消息原样通过，畸形消息一律丢弃', () => {
    expect(parseContentMessage({ t: 'hello', visible: true, focused: false, claim: false })).toEqual({ t: 'hello', visible: true, focused: false, claim: false });
    expect(parseContentMessage({ t: 'hello', visible: 'yes', focused: false, claim: false })).toBeNull();
    expect(parseContentMessage({ t: 'out-done', id: -1, bundle: null })).toBeNull();
    expect(parseContentMessage({ t: 'out-done', id: 3, bundle: { emittedAt: 1, slots: new Array(17).fill({}) } })).toBeNull();
    expect(parseContentMessage({ t: 'eval', code: 'x' })).toBeNull();
    expect(parseContentMessage('hello')).toBeNull();
    expect(parseBackgroundMessage({ t: 'transfer-out', id: 2, edge: 'up' })).toBeNull();
    expect(parseBackgroundMessage({ t: 'transfer-out', id: 2, edge: 'left' })).toEqual({ t: 'transfer-out', id: 2, edge: 'left' });
    expect(parseBackgroundMessage({ t: 'welcome', sessionOff: ['a.com', 3] })).toBeNull();
    expect(parseBackgroundMessage({ t: 'cmd', id: 1, cmd: { c: 'export', petId: '../etc' } })).toBeNull();
  });

  it('指令与 Popup 请求：宠物 id、主机名与记忆包大小受限', () => {
    expect(parseTabCommand({ c: 'clear', petId: null })).toEqual({ c: 'clear', petId: null });
    expect(parseTabCommand({ c: 'show', extra: 1 })).toEqual({ c: 'show' });
    expect(parseTabCommand({ c: 'unload' })).toEqual({ c: 'unload' });
    expect(parseTabCommand({ c: 'import', petId: 'bookmark', json: 'x'.repeat(3 * 1024 * 1024) })).toBeNull();
    expect(parsePopupRequest({ t: 'popup', op: 'summon', tabId: 4 })).toEqual({ t: 'popup', op: 'summon', tabId: 4 });
    expect(parsePopupRequest({ t: 'popup', op: 'summon', tabId: 1.5 })).toBeNull();
    expect(parsePopupRequest({ t: 'popup', op: 'session-off', host: 'x'.repeat(300), off: true })).toBeNull();
    expect(parsePopupRequest({ t: 'other' })).toBeNull();
  });
});
