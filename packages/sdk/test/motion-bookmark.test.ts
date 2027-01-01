// @vitest-environment node
import { createBookmark as create } from '@pawge/pet-bookmark';
import { describeMotionConformance } from '@pawge/testkit';

describeMotionConformance('bookmark', {
  create,
  heightPx: 72,
  // 飘带：珊瑚色的正面、背面，和拧过去那一折的墨边
  loose: /^fill (#F26B61|#CE564F) |^fill #323130 8$/,
  known: [
    { rule: 'jolt', part: 'whole', upTo: 4.5, why: '走和跑没有快慢：一帧就到全速，一帧就站住、掉头（kit-motion 的匀速行走）' },
    { rule: 'freeze', part: 'body', pose: /^run >/, upTo: 5.6, why: '跑着停下来：换姿势是从定住的那一帧接过去的，手脚原来的速度一下子没了（body.ts 的 blendRig）' },
    { rule: 'freeze', part: 'body', upTo: 3.8, why: '别的姿势换过去也一样，从定住的那一帧接（body.ts 的 blendRig）' },
    { rule: 'pop', part: 'loose', pose: /x-plane/, upTo: 1.3, why: '纸飞机在空中掉头时，飘带一帧换到另一边' },
    { rule: 'pop', part: 'loose', pose: /land|thrown|jump|fall|x-flat/, upTo: 0.8, why: '起跳、落地、摔倒时，飘带一帧收回来' },
    { rule: 'pop', part: 'loose', upTo: 0.7, why: '跑起来飘带每一步抽一下，停下来再甩一下' },
    { rule: 'flash', part: 'loose', pose: /x-plane/, upTo: 0.52, why: '纸飞机在空中掉头时，飘带甩过去又弹回来' },
    { rule: 'flash', part: 'loose', upTo: 0.35, why: '跑步、落地、摔倒时，飘带一抽一抽' },
    { rule: 'pop', part: 'limb', pose: /x-plane/, upTo: 0.48, why: '纸飞机头朝下时，一帧就左右翻了个面' },
    { rule: 'pop', part: 'limb', pose: /x-flat/, upTo: 0.66, rare: true, why: '被甩倒时整只两三帧就躺平，头上的曲别针扫过去一大截' },
    { rule: 'pop', part: 'limb', pose: /x-adjustClip|x-tug|x-lead|x-poked/, upTo: 0.42, why: '手一两帧就从身后到了身前' },
  ],
});
