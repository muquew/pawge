import type { ExtStorageArea } from '../src/shared/ext-api.js';

/** storage.local 替身：结构化克隆存取，异步返回 */
export function fakeStorageArea(): ExtStorageArea & { readonly data: Map<string, unknown> } {
  const data = new Map<string, unknown>();
  const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
  return {
    data,
    async get(keys) {
      await tick();
      const out: Record<string, unknown> = {};
      const list = keys === null ? [...data.keys()] : typeof keys === 'string' ? [keys] : keys;
      for (const k of list) if (data.has(k)) out[k] = structuredClone(data.get(k));
      return out;
    },
    async set(items) {
      await tick();
      for (const [k, v] of Object.entries(items)) data.set(k, structuredClone(v));
    },
    async remove(keys) {
      await tick();
      for (const k of typeof keys === 'string' ? [keys] : keys) data.delete(k);
    },
  };
}
