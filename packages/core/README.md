# @pawge/core

> The Pawge micro-kernel: slots, frame pipeline, hot swap, safety, circuit breakers and diagnostics.

The micro-kernel that hosts pets. It orchestrates slots and the frame pipeline, runs hot swaps as transactions, rules on safety (sensitive fields, dialogs, reduced motion), trips per-slot circuit breakers and keeps a ring of diagnostics. It depends only on the contracts; every implementation is injected.

Most sites only need [`@pawge/sdk`](https://github.com/muquew/pawge/tree/next/packages/sdk), which bundles this package for you. Install this one directly when you assemble your own runtime or write a pet.

## Install

```sh
npm install @pawge/core
```

## Usage

The SDK builds the kernel for you. To swap a runtime module, pass your own set to `createPawgeWith`:

```ts
import { createDefaultModules, createPawgeWith } from '@pawge/sdk';

const modules = { ...createDefaultModules(), createAudio: () => mySilentAudio() };
const pawge = createPawgeWith(modules, { pets: [myPet] });
await pawge.mount();
```

## Learn more

- [Pawge](https://github.com/muquew/pawge#readme)

## License

[Apache-2.0](https://github.com/muquew/pawge/blob/next/LICENSE)
