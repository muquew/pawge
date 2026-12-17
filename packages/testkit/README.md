# @pawge/testkit

> Conformance suites and test doubles for every Pawge plug-in point.

The same conformance suites the official pets and runtime modules pass, plus fakes for worlds, surfaces, locomotion and skill contexts. If your pet passes them, the kernel can host it.

Pet authors use this package directly. Sites get it through [`@pawge/sdk`](https://github.com/muquew/pawge/tree/next/packages/sdk).

## Install

```sh
npm install --save-dev @pawge/testkit
```

## Usage

```ts
import { describePetModuleConformance } from '@pawge/testkit';
import { createMyPet } from '../src/index.js';

describePetModuleConformance({ create: createMyPet });
```

| Suite | Checks |
| --- | --- |
| `describePetModuleConformance` | A whole pet: mount, update, hot swap, fallback variants, unmount |
| `describePuppetConformance` | A body backend |
| `describeLocomotionConformance` | Motion |
| `describeMindConformance` | A brain |
| `describeSkillConformance` | A skill, at every effect tier |
| `describeRenderPipelineConformance` | A render pipeline |
| `describeStorageBackendConformance` · `describePresenceConformance` · `describeChromeProviderConformance` · `describeRuntimeModulesConformance` | Runtime modules |

## Learn more

- [Pawge](https://github.com/muquew/pawge#readme)
- [Pet creation guide](https://github.com/muquew/pawge/blob/next/apps/site/src/content/en/create.md)

## License

[Apache-2.0](https://github.com/muquew/pawge/blob/next/LICENSE)
