# @pawge/kit-skills

> Interruptible skills and pet assembly for Pawge: SkillRunner, createModularPet and the material response table.

`createModularPet` assembles body, motion, brain, render pipeline and skills into a pet. `SkillRunner` plays interruptible skills through the DOM sandbox, with the material response table, skill frequency and the fallback ladder between effect tiers.

Pet authors use this package directly. Sites get it through [`@pawge/sdk`](https://github.com/muquew/pawge/tree/main/packages/sdk).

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

`skills` is optional: a pet without any keeps you company and has no “Skills” in its menu. Two more options for pets that move like animals:

- `riseSec`: how long it takes to get up from a pose, for example `{ sit: 0.8, sleep: 1.25 }`. Sent somewhere while it sits or lies, it gets up first and then walks.
- `watchesPointer: false`: it doesn’t turn its head after the mouse. It still looks when it is clicked or called.

## Learn more

- [Pawge](https://github.com/muquew/pawge#readme)
- [Pet creation guide](https://github.com/muquew/pawge/blob/main/docs/CREATE_A_PET.md)

## License

[Apache-2.0](https://github.com/muquew/pawge/blob/main/LICENSE)
