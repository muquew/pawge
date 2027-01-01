import { createModularPet } from '@pawge/kit-skills';
import { createSimStage, SimPage, withSeededRandom } from '@pawge/testkit';
import { expect, it } from 'vitest';
import { createSheepdogConfig, loadSheepdogModel } from '../src/index.js';

const model = await loadSheepdogModel();

it('the mouse moving about is somebody using the page: the dog does not turn after it or trot after it. Clicked, it looks up', async () => {
  const { watched, walks, looked } = await withSeededRandom(4, async () => {
    const gazes: Array<{ readonly x: number; readonly y: number } | null> = [];
    const config = createSheepdogConfig(model);
    const createPuppet: typeof config.createPuppet = (variant) => {
      const puppet = config.createPuppet(variant);
      const step = puppet.step.bind(puppet);
      puppet.step = (dt, input) => {
        gazes.push(input.gazeTarget);
        step(dt, input);
      };
      return puppet;
    };
    const page = new SimPage({ width: 1440, height: 800, blocks: { card: { rect: { x: 100, y: 500, width: 1240, height: 200 } } } });
    const st = await createSimStage({ page, pets: [() => createModularPet({ ...config, createPuppet })], localHour: 14, fps: 30 });
    try {
      const pet = st.pets[0] ?? expect.fail('no pet');
      // past its hello
      await st.run(20);
      gazes.length = 0;
      const from = pet.frames.length;
      await st.run(120, (t) => {
        page.signals = { pointer: { x: 720 + 600 * Math.sin(t * 2), y: 400 + 200 * Math.cos(t * 3), speed: 900, insideViewport: true } };
      });
      const followed = gazes.filter((g) => g !== null).length;
      const intents = new Set(pet.frames.slice(from).map((f) => f.intent));
      gazes.length = 0;
      const at = pet.now();
      pet.touch({ type: 'tap', x: at.x, y: at.y - 30 } as never);
      await st.run(1);
      return { watched: followed, walks: intents.has('followPointer'), looked: gazes.some((g) => g !== null) };
    } finally {
      st.dispose();
    }
  });
  expect(watched).toBe(0);
  expect(walks).toBe(false);
  expect(looked).toBe(true);
}, 60_000);
