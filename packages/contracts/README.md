# @pawge/contracts

> Types for every Pawge contract: the platform and pets meet here. Zero runtime code.

Pure TypeScript types for every boundary in Pawge: the SDK options and instance, runtime modules, the pet module and its four orthogonal dimensions (body, motion, brain, render pipeline) and skills. Zero runtime code.

Pet authors use this package directly. Sites get it through [`@pawge/sdk`](https://github.com/muquew/pawge/tree/next/packages/sdk).

## Install

```sh
npm install @pawge/contracts
```

## Usage

```ts
import type { PetModule, PuppetAdapter, LocomotionAdapter, MindAdapter, RenderPipeline, SkillDefinition } from '@pawge/contracts';
```

## Learn more

- [Pawge](https://github.com/muquew/pawge#readme)
- [Specification](https://github.com/muquew/pawge/blob/next/docs/BLUEPRINT_0_TO_1.md)

## License

[Apache-2.0](https://github.com/muquew/pawge/blob/next/LICENSE)
