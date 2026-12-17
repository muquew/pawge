# @pawge/kit-skills

> Interruptible skills and pet assembly for Pawge: SkillRunner, createModularPet and the material response table.

`createModularPet` assembles body, motion, brain, render pipeline and skills into a pet. `SkillRunner` plays interruptible skills through the DOM sandbox, with the material response table, skill frequency and the fallback ladder between effect tiers.

Pet authors use this package directly. Sites get it through [`@pawge/sdk`](https://github.com/muquew/pawge/tree/next/packages/sdk).

## Install

```sh
npm install @pawge/kit-skills
```

## Usage

```ts
import { createModularPet } from '@pawge/kit-skills';

export const createMyPet = () =>
  createModularPet({
    meta, character,
    createPuppet, createLocomotion, createMind, createRenderPipeline,
    skills: [myFirstSkill()],
  });
```

## Learn more

- [Pawge](https://github.com/muquew/pawge#readme)
- [Pet creation guide](https://github.com/muquew/pawge/blob/next/apps/site/src/content/en/create.md)

## License

[Apache-2.0](https://github.com/muquew/pawge/blob/next/LICENSE)
