import { describeMindConformance } from '@pawge/testkit';
import { createLifeMind } from '../src/index.js';

describeMindConformance('kit-brain LifeMind（均衡）', { create: () => createLifeMind() });
describeMindConformance('kit-brain LifeMind（书签精灵性格）', { create: () => createLifeMind({ personality: { curious: 0.55, playful: 0.45, studious: 0.95, social: 0.6, shy: 0.35 }, schedule: 'day' }) });
describeMindConformance('kit-brain LifeMind（变色龙性格）', { create: () => createLifeMind({ personality: { curious: 0.95, playful: 0.75, studious: 0.3, social: 0.4, shy: 0.65 } }) });
