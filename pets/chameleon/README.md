# @pawge/pet-chameleon

<img alt="" src="https://github.com/muquew/pawge/raw/next/.github/assets/pet-chameleon.png" height="110" align="right">

> Pixel chameleon, an official Pawge pet: a curious, slightly shy pixel lizard.

A curious, slightly shy pixel lizard. It peeks out from behind cards, and when you spot it, it turns the colour of whatever it is standing on.

Use it directly with `createPawgeWith`, or study it as a reference pet. Sites get it through [`@pawge/sdk`](https://github.com/muquew/pawge/tree/next/packages/sdk).

## Install

```sh
npm install @pawge/pet-chameleon
```

## Usage

```ts
import { createPawge } from '@pawge/sdk';
import { OFFICIAL_PETS } from '@pawge/sdk/pets';

await createPawge({ pets: [OFFICIAL_PETS.chameleon] }).mount();
```

| | |
| --- | --- |
| Skills | Camouflage · Tongue Tug · Letter Snatch · Badge Heist · Card Hop · Shed |
| Art | Pixel Frog's chameleon from Pixel Adventure 2, CC0 ([credits](art/CREDITS.md)), scaled by whole numbers only. [Design sheets](design/) |
| Height | 64 px |

## Learn more

- [Pawge](https://github.com/muquew/pawge#readme)
- [Pet creation guide](https://github.com/muquew/pawge/blob/next/apps/site/src/content/en/create.md)

## License

[Apache-2.0](https://github.com/muquew/pawge/blob/next/LICENSE)
