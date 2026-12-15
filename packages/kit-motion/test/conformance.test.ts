import { describeLocomotionConformance } from '@pawge/testkit';
import { createMotionLocomotion } from '../src/index.js';

describeLocomotionConformance('kit-motion MotionLocomotion', { create: () => createMotionLocomotion({ heightPx: 72 }) });
