import type { PuppetAdapter } from '@pawge/contracts';
import { CORE_EXPRESSIONS, CORE_POSES } from '@pawge/vocab';
import { describePuppetConformance } from '../../src/index.js';

/** 违规：缺少必备姿态 dizzy，绘制盒小于碰撞盒 */
const create = (): PuppetAdapter => ({
  capabilities: { poses: CORE_POSES.filter((p) => p !== 'dizzy'), expressions: CORE_EXPRESSIONS, markers: [], turn: 'flip', paletteOverride: false },
  mount: () => undefined,
  resize: () => undefined,
  triggerImpulse: () => undefined,
  step: () => undefined,
  render2D: (ctx) => ctx.fillRect(0, 0, 1, 1),
  hitTest: () => false,
  getBounds: () => ({ x: 0, y: 0, width: 40, height: 72 }),
  getPaintBounds: () => ({ x: 0, y: 0, width: 10, height: 10 }),
  dispose: () => undefined,
});
describePuppetConformance('bad', {
  create,
  character: { id: 'bad', heightPx: 72, footAnchor: 'bottomCenter', palette: { base: '#888', accent: '#888', outline: '#777777', shade: '#555' }, poses: CORE_POSES, expressions: CORE_EXPRESSIONS, markers: [], fallback: {}, variants: [{ id: 'v', nameKey: 'v', renderMode: 'canvas2d' }], defaultVariant: 'v' },
});
