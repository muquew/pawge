import { describe, expect, it } from 'vitest';
import { sanitizeSlot, SESSION_RELAY_KEY, SESSION_RELAY_TTL_MS, takeSessionRelay, writeSessionRelay } from '../src/index.js';

function memStore(): Storage {
  const m = new Map<string, string>();
  return {
    get length() {
      return m.size;
    },
    clear: () => m.clear(),
    getItem: (k) => m.get(k) ?? null,
    key: (i) => [...m.keys()][i] ?? null,
    removeItem: (k) => m.delete(k),
    setItem: (k, v) => m.set(k, v),
  };
}

const SLOT = { petId: 'dummy-box', enterEdge: 'right', yRatio: 0.4, vxSign: -1, liveDrives: { energy: 10, mood: 20, affinity: 30, curiosity: 40 }, expression: 'sleepy' } as const;

describe('同标签页整页跳转接力（sessionStorage）', () => {
  it('写入后 10s 内可读回一次，读后即删', () => {
    const s = memStore();
    expect(writeSessionRelay({ emittedAt: 0, slots: [SLOT] }, s, 1000)).toBe(true);
    expect(takeSessionRelay(s, 1000 + SESSION_RELAY_TTL_MS)).toEqual({ emittedAt: 1000, slots: [SLOT] });
    expect(s.getItem(SESSION_RELAY_KEY)).toBeNull();
    expect(takeSessionRelay(s, 1000)).toBeNull();
  });

  it('过期、来自未来、畸形或超长的记录一律丢弃（且被删除）', () => {
    const s = memStore();
    writeSessionRelay({ emittedAt: 0, slots: [SLOT] }, s, 1000);
    expect(takeSessionRelay(s, 1001 + SESSION_RELAY_TTL_MS)).toBeNull();
    writeSessionRelay({ emittedAt: 0, slots: [SLOT] }, s, 5000);
    expect(takeSessionRelay(s, 3000)).toBeNull();
    for (const raw of ['{', '[]', 'null', JSON.stringify({ savedAt: 1, slots: 'x' }), 'x'.repeat(20_000)]) {
      s.setItem(SESSION_RELAY_KEY, raw);
      expect(takeSessionRelay(s, 1)).toBeNull();
      expect(s.getItem(SESSION_RELAY_KEY)).toBeNull();
    }
  });

  it('逐字段重建：数值钳制到合法区间，未知字段丢弃，任何必填字段不合规就丢弃这一只', () => {
    expect(sanitizeSlot({ ...SLOT, yRatio: 3, extra: 'x', liveDrives: { energy: 500, mood: -1, affinity: 1, curiosity: 2 } })).toEqual({
      ...SLOT,
      yRatio: 0.95,
      liveDrives: { energy: 100, mood: 0, affinity: 1, curiosity: 2 },
    });
    expect(sanitizeSlot({ ...SLOT, liveDrives: { energy: 'a' } })?.liveDrives).toBeUndefined();
    // 还在生气：带着走；写坏了的当没有
    expect(sanitizeSlot({ ...SLOT, annoyance: 340 })?.annoyance).toBe(100);
    expect(sanitizeSlot({ ...SLOT, annoyance: 'very' })).toEqual(SLOT);
    for (const bad of [null, 1, { ...SLOT, petId: '' }, { ...SLOT, enterEdge: 'up' }, { ...SLOT, vxSign: 0 }, { ...SLOT, yRatio: Number.NaN }]) {
      expect(sanitizeSlot(bad)).toBeNull();
    }
    const s = memStore();
    expect(writeSessionRelay({ emittedAt: 0, slots: [{ ...SLOT, vxSign: 2 as 1 }] }, s, 0)).toBe(false);
    expect(writeSessionRelay({ emittedAt: 0, slots: [SLOT] }, null, 0)).toBe(false);
  });
});
