// @vitest-environment node
import { createCanvas2DPipeline } from '@pawge/kit-render-2d';
import { createToonGltfPuppet, type ToonModel } from '@pawge/kit-render-3d';
import { createModularPet, type ModularPet } from '@pawge/kit-skills';
import { describeMotionConformance } from '@pawge/testkit';
import { createSheepdogConfig, loadSheepdogModel, SHEEPDOG_CHARACTER } from '../src/index.js';
import { thinned } from './thinned.js';

/** The parts to watch, each from one joint to another. What is drawn on a 3D canvas can't be read back piece by piece */
const PARTS: ReadonlyArray<readonly [from: string, to: string]> = [
  ['hips', 'chest'],
  ['chest', 'head'],
  ['head', 'snout'],
  ['chest', 'fore_toes-L'],
  ['chest', 'fore_toes-R'],
  ['hips', 'hind_toes-L'],
  ['hips', 'hind_toes-R'],
  ['hips', 'tail-3'],
  ['head', 'ear-2-L'],
  ['head', 'ear-2-R'],
];
/** Half as thick as a leg, px */
const ROUND = 5;
/** The suite tells parts apart by how many points they have: each gets its own number */
const FEWEST = 6;

/** The real sheepdog on its real legs, with a drawing of its joints in place of its coat */
function joints(model: ToonModel): ModularPet {
  return createModularPet({
    ...createSheepdogConfig(model),
    createRenderPipeline: () => createCanvas2DPipeline(),
    createPuppet: () => {
      const puppet = createToonGltfPuppet({ character: SHEEPDOG_CHARACTER, model });
      return Object.assign(puppet, {
        render2D(ctx: CanvasRenderingContext2D): void {
          PARTS.forEach(([from, to], k) => {
            const [a, b] = [puppet.nodeScreenPosition(from), puppet.nodeScreenPosition(to)];
            if (!a || !b) throw new Error(`no joint ${from} or ${to}`);
            const points = FEWEST + k;
            ctx.fillStyle = '#000000';
            ctx.beginPath();
            for (let i = 0; i < points; i++) {
              const turn = (2 * Math.PI * i) / points;
              const end = i < points / 2 ? a : b;
              ctx.lineTo(end.x + ROUND * Math.cos(turn), end.y + ROUND * Math.sin(turn));
            }
            ctx.fill();
          });
        },
      });
    },
  });
}

const model = thinned(await loadSheepdogModel());

describeMotionConformance('sheepdog', {
  create: () => joints(model),
  heightPx: SHEEPDOG_CHARACTER.heightPx,
  known: [
    { rule: 'freeze', part: 'body', pose: /^run > walk$/, upTo: 3.1, rare: true, why: '它小跑时腿是一下换过去、再伸着停小半拍（DOGWALK 的动画就这样）：慢下来赶在停的那半拍，没人碰它时那半拍也一样停' },
  ],
});
