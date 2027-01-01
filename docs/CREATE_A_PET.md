# Make your own pet

Start from the scaffold, write the character spec, assemble a body and skills from the kits, polish it in Studio, then publish to npm. [简体中文](CREATE_A_PET.zh-CN.md)

## Start from the scaffold

```sh
pnpm create @pawge/pet my-pet
cd my-pet
pnpm install
pnpm studio
```

The scaffold generates a new pet based on the grey box: a character spec, a grey-box body, default motion and brain, one example skill and a Studio preview setup. The generated pet passes every conformance suite out of the box; from there you replace the grey box with your own design, one layer at a time.

## Character spec and the standard vocabulary

Every pet has a `CharacterSpec`: height, foot anchor, palette, the poses, expressions and contact markers it supports, fallback chains for private vocabulary, and its list of art styles.

- **Poses**: every pet has the core poses (`idle`, `walk`, `sit`, `sleep`, `jump`, `fall` and so on); action poses (`stomp`, `grab`, `lick` …) are implemented as skills need them.
- **Private vocabulary** starts with `x-`, such as the Bookmark Sprite’s `x-curlSleep` (falling asleep sitting on the ground). Every private word names a fallback, and every chain ends in a core pose, so third-party body backends can always perform it.
- **Contact markers** (`footDown`, `handHit` …) keep skills and bodies in sync: a button sinks on exactly the frame the foot lands.

## Assemble with the kits

A pet has four orthogonal dimensions — body (`PuppetAdapter`), motion (`LocomotionAdapter`), brain (`MindAdapter`) and render pipeline (`RenderPipeline`) — plus skills. `createModularPet` puts them together:

```ts
import { createLifeMind } from '@pawge/kit-brain';
import { createMotionLocomotion } from '@pawge/kit-motion';
import { createCanvas2DPipeline, createRigPuppet } from '@pawge/kit-render-2d';
import { createModularPet } from '@pawge/kit-skills';

export const createMyPet = () =>
  createModularPet({
    meta: MY_META,
    character: MY_CHARACTER,
    createPuppet: () => createRigPuppet({ pack: MY_RIG_PACK, character: MY_CHARACTER }),
    createLocomotion: () => createMotionLocomotion({ heightPx: MY_CHARACTER.heightPx }),
    createMind: () =>
      createLifeMind({
        personality: MY_PERSONALITY,
        schedule: 'balanced',
        heightPx: MY_CHARACTER.heightPx,
      }),
    createRenderPipeline: () => createCanvas2DPipeline(),
    skills: [myFirstSkill()],
  });
```

The kits are independent: use a few and write the rest yourself. The four 2D body backends (procedural vector, 2D rig, bit-packed pixels, atlas) and the flat-shaded 3D backend all implement the same `PuppetAdapter` contract, so switching backends does not affect motion, brain or skills.

Not every pet climbs or does tricks. `pets/sheepdog` is a 3D pet on four legs that just keeps you company. The options it uses are there for any pet; leave them out and nothing changes:

| Where | Option | What it does |
| --- | --- | --- |
| `params` of `createMotionLocomotion` | `climbCards: false` | Doesn’t climb cards. Where it can’t jump, it walks off the side of the screen and drops in from above |
| | `strideRatio`, `runStrideRatio` | How far one walking or running stride goes, as a share of its height. Match it to how far the paws travel in your animation, or the feet slide |
| | `accelPx` | How gently it sets off and stops (px/s²); 0 means full speed at once |
| `createModularPet` | `riseSec` | Sitting or lying down, it gets up for this many seconds before it walks |
| | `watchesPointer: false` | Doesn’t turn after the mouse; it still looks when you click or call it |
| | no `skills` | No tricks, and no “Skills” in its menu |
| `createLifeMind` | `disableIntents` | Turns off ideas that don’t suit it, such as `'peekOccluder'` (hiding behind a card) or `'followPointer'` (trotting after the mouse) |
| your own `PuppetAdapter` | `inPassage()` | Return `true` while it is sitting down or getting up, and it is drawn at the full frame rate |
| `describeBehaviourConformance` | `hides: false` | For a pet that never hides: instead of waiting for it to hide, the suite checks that it doesn’t |

A pet with only 3D art doesn’t appear in a browser without WebGL2. If it should, give it a 2D variant too.

## Write a skill

A skill is a `SkillDefinition`: metadata (name, cooldown, highest effect tier, trigger), the interaction verbs it uses, a scoring function for targets, and an `execute` that can be interrupted at any moment. Every effect on the page goes through a DOM sandbox lease:

- **T0 overlay**: draws only on the pet’s own canvas; always available.
- **T1 composite**: borrows an element’s compositor animation (translate, rotate, scale) and restores it when done.
- **T2 proxy**: temporarily stands in a canvas proxy for a letter or a region.

When the site lowers `domEffects`, the skill must still play out completely one tier down — and even at `off` it must give a full performance.

## Polish it in Studio

```sh
pnpm studio
```

Studio gives you the same complex-topology playground as the official pets (nested scrolling, sticky bars, cross-origin iframes, custom dialogs), a backend comparison bench (the same character side by side on different body backends), a skill inspector (cast tier by tier and check for zero residue) and a chaos injector. Its interface is in Chinese for now.

## Conformance tests

`@pawge/testkit` provides a conformance suite for each plug-in point, runnable in your own repository:

```ts
import { describeBehaviourConformance, describeMotionConformance, describePetModuleConformance, describeSkillConformance } from '@pawge/testkit';

describePetModuleConformance('my-pet', { create: createMyPet });
describeBehaviourConformance('my-pet', { create: createMyPet });
describeMotionConformance('my-pet', { create: createMyPet, heightPx: MY_CHARACTER.heightPx });
describeSkillConformance('my-first-skill', { create: myFirstSkill });
```

They cover lifecycle order, no NaN at low frame rates, hit testing that includes props, zero residue when interrupted at any moment, a performance at every step of the downgrade ladder, and more. The behaviour suite puts the pet on a simulated page and lets something happen (a scroll, a card that folds away, a resize, a tap, a peer walking up…) while it is asleep, standing, walking or performing. It fails when the pet does something no animal would: change beds in its sleep, walk with its eyes shut, slide while sitting, perform off screen. When you find another senseless move, `createSimStage` and `behaviourFaults` let you record it and add it to your tests.

The motion suite plays a dozen or so everyday scenes (picked up, thrown, clicked halfway across a card…) and measures every frame that was drawn: no part of the body may jump, flicker, or go from a run to a dead stop. It reads what a 2D pet draws. A 3D pet draws on a WebGL canvas that can't be read back, so its test draws the joints on a 2D canvas instead: see `pets/sheepdog/test/motion.test.ts`.

## Publish to npm

A pet is an ordinary ESM package: art assets are inlined at build time and `PetMeta.apiVersion` records the contract major version it targets. Site owners `import` your package and pass it to `pets`. The pet id `pawge` and the storage key prefix `pawge:` are reserved for the kernel.
