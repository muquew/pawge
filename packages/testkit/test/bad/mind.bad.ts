import type { MindAdapter } from '@pawge/contracts';
import { describeMindConformance } from '../../src/index.js';

/** 违规：无视就绪表，总是施放第一个技能 */
const create = (): MindAdapter => ({
  restoreMemory: () => undefined,
  serializeMemory: () => ({ n: 1 }),
  resetMemory: () => undefined,
  onInteraction: () => undefined,
  onHostCue: () => undefined,
  step: (_dt, ctx) => ({
    decision: ctx.availableSkills[0] ? { type: 'castSkill', skillId: ctx.availableSkills[0].meta.id, targetPlatformId: null } : { type: 'sleep' },
    interruptPriority: 3,
    expression: 'neutral',
    blinkMode: 'normal',
    chainMoodScale: { stiffness: 1, amplitude: 1 },
    inspect: { action: 'idle', expression: 'neutral' },
  }),
});
describeMindConformance('bad', { create });
