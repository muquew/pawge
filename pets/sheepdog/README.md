# @pawge/pet-sheepdog

<img alt="" src="https://github.com/muquew/pawge/raw/main/.github/assets/pet-sheepdog.png" height="110" align="right">

> Shaggy sheepdog, an official Pawge pet: quiet company, in 3D, without tricks.

A shaggy sheepdog that keeps you company and asks for nothing. It sits or lies near you, tilts its head at anything new, cuddles down when you pet it, and has a long stretch when it wakes up.

It comes with [`@pawge/sdk`](https://github.com/muquew/pawge/tree/main/packages/sdk), so there is nothing else to install. You can also study it as a reference for a 3D pet.

**Thank you, Blender Studio.** The dog is adapted from DOGWALK, a game they made and gave away: (CC) Blender Foundation | [studio.blender.org](https://studio.blender.org), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). [What we changed](art/CREDITS.md).

## Install

```sh
npm install @pawge/sdk
```

## Usage

```ts
import { createPawge } from '@pawge/sdk';
import { OFFICIAL_PETS } from '@pawge/sdk/pets';

await createPawge({ pets: [OFFICIAL_PETS.sheepdog] }).mount();
```

| | |
| --- | --- |
| Skills | None |
| Art | A 3D model drawn with [`@pawge/kit-render-3d`](https://github.com/muquew/pawge/tree/main/packages/kit-render-3d). It needs WebGL 2: in a browser without it the sheepdog doesn’t appear, and your other pets do. The model is about 490 KB, and is only downloaded on pages that have a sheepdog; with the script tag the whole pet comes from `pawge-sheepdog.js`, which has to sit next to `pawge.iife.js`. [Design sheets](design/) |
| Height | 60 px |

If you reuse the dog itself, keep the credit above: the model and its movements are CC BY 4.0, not Apache-2.0.

## Learn more

- [Pawge](https://github.com/muquew/pawge#readme)
- [Pet creation guide](https://github.com/muquew/pawge/blob/main/docs/CREATE_A_PET.md)

## License

Code: [Apache-2.0](https://github.com/muquew/pawge/blob/main/LICENSE). Model and animations: [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
