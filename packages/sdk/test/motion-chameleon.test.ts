// @vitest-environment node
import { createChameleon as create } from '@pawge/pet-chameleon';
import { describeMotionConformance } from '@pawge/testkit';

describeMotionConformance('chameleon', {
  create,
  heightPx: 64,
  // 它走路本来就快一步、慢一步（pet.ts 的 chameleonWalkPulse），不算急
  jolt: 1.5,
  known: [
    { rule: 'jolt', part: 'whole', upTo: 5.8, why: '走和跑没有快慢：一帧就到全速，一帧就站住、掉头（kit-motion 的匀速行走）' },
    { rule: 'flash', part: 'prop', pose: /look|x-tongueShot/, upTo: 0.56, rare: true, why: '舌头弹出去、收回来太快，有的样子只画得到一帧' },
  ],
});
