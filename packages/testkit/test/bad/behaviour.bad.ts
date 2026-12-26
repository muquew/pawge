import type { PetDirectorCommand, PetModule, PetWorld } from '@pawge/contracts';
import { describeBehaviourConformance } from '../../src/index.js';

/** 违规：睡着了也追着最靠近窗口中间的那块内容跑，页面一滚就换个地方接着睡，还边睡边走 */
const create = (): PetModule => {
  let asleep = false;
  let x = 400;
  return {
    meta: { id: 'bad-sleeper', version: '0.0.0', apiVersion: 1, schemaVersion: 1, renderMode: 'canvas2d', defaultLocale: 'en' },
    mount: () => undefined,
    update(_dt: number, world: PetWorld) {
      const middle = world.viewport.height / 2;
      const [near] = [...world.getSnapshot().platforms].sort((a, b) => Math.abs(a.rect.y - middle) - Math.abs(b.rect.y - middle));
      if (!near) return;
      x += Math.sign(near.rect.x + near.rect.width / 2 - x) * 2;
      world.emitState({ x, y: near.rect.y, anchorPlatformId: near.id, stance: asleep ? 'sleeping' : 'grounded', action: asleep ? 'sleep' : 'idle', expression: asleep ? 'sleepy' : 'neutral' });
    },
    onInteraction: () => undefined,
    onDirectorCommand(c: PetDirectorCommand) {
      if (c.type === 'rest') asleep = c.asleep;
      return true;
    },
    hitTest: () => false,
    getPaintBounds: () => null,
    unmount: () => undefined,
  };
};
describeBehaviourConformance('bad', { create });
