# @pawge/testkit

> Conformance suites and test doubles for every Pawge plug-in point.

The same conformance suites the official pets and runtime modules pass, plus fakes for worlds, surfaces, locomotion and skill contexts. If your pet passes them, the kernel can host it.

Pet authors use this package directly.

## Install

```sh
npm install --save-dev @pawge/testkit
```

## Usage

```ts
import { describePetModuleConformance } from '@pawge/testkit';
import { createMyPet } from '../src/index.js';

describePetModuleConformance('my-pet', { create: createMyPet });
```

| Suite | Checks |
| --- | --- |
| `describePetModuleConformance` | A whole pet: metadata, mount, update, gestures and commands, fallback variants, memory privacy, unmount |
| `describeBehaviourConformance` | A whole pet on a page that scrolls and changes: whatever it is doing (asleep, standing, walking, performing) and whatever happens around it, it never does anything senseless. A sleeper keeps its bed, wakes before it moves, and stays awake for a while. Private poses that walk by themselves go in `movingPoses`. A pet that loves to hide behind cards sets `hides: true`; one that never does sets `hides: false`, and the suite checks that it doesn’t |
| `describeMotionConformance` | How a whole pet moves, frame by frame, through everyday scenes: no part of the body jumps, flickers or stops dead from a run. It reads what a 2D pet draws; for a 3D pet, draw its joints on a 2D canvas, as in `pets/sheepdog/test/motion.test.ts` |
| `describePuppetConformance` | A body backend |
| `describeLocomotionConformance` | Motion |
| `describeMindConformance` | A brain |
| `describeSkillConformance` | A skill, at every effect tier |
| `describeRenderPipelineConformance` | A render pipeline |
| `describeStorageBackendConformance` · `describePresenceConformance` · `describeChromeProviderConformance` · `describeRuntimeModulesConformance` | Runtime modules |

## Learn more

- [Pawge](https://github.com/muquew/pawge#readme)
- [Pet creation guide](https://github.com/muquew/pawge/blob/main/docs/CREATE_A_PET.md)

## License

[Apache-2.0](https://github.com/muquew/pawge/blob/main/LICENSE)
