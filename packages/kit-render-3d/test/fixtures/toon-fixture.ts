import type { CharacterSpec } from '@pawge/contracts';
import { CONTACT_MARKERS, CORE_EXPRESSIONS, CORE_POSES } from '@pawge/vocab';
import { buildPlaceholderGlb, PLACEHOLDER_NODES, type PlaceholderOptions } from '../../src/index.js';

export const FIXTURE_ACTIONS = ['wave', 'stomp', 'press', 'grab', 'toss', 'lick'] as const;

export const TOON_CHARACTER: CharacterSpec = {
  id: 'fixture',
  heightPx: 72,
  footAnchor: 'bottomCenter',
  palette: { base: '#7fb0d8', accent: '#f2b84b', outline: '#2f3b48', shade: '#5f86a8' },
  poses: [...CORE_POSES, ...FIXTURE_ACTIONS, 'kick'],
  expressions: CORE_EXPRESSIONS,
  markers: CONTACT_MARKERS,
  fallback: { kick: 'stomp' },
  variants: [{ id: 'toon3d', nameKey: 'v.toon3d', renderMode: 'webgl2' }],
  defaultVariant: 'toon3d',
};

export const NODE: typeof PLACEHOLDER_NODES = PLACEHOLDER_NODES;

/** 测试角色不实现 kick（验证沿 fallback 回退到 stomp） */
export function buildToonFixture(opts: PlaceholderOptions = {}): Uint8Array {
  return buildPlaceholderGlb({ ...TOON_CHARACTER, poses: TOON_CHARACTER.poses.filter((p) => p !== 'kick') }, opts);
}

/** 生成一张 2×2 PNG（浏览器内用 OffscreenCanvas 编码） */
export async function tinyPng(): Promise<Uint8Array> {
  const c = new OffscreenCanvas(2, 2);
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('no 2d');
  ctx.fillStyle = '#ff0000';
  ctx.fillRect(0, 0, 2, 2);
  const blob = await c.convertToBlob({ type: 'image/png' });
  return new Uint8Array(await blob.arrayBuffer());
}
