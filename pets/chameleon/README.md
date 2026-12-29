# @pawge/pet-chameleon

<img alt="" src="https://github.com/muquew/pawge/raw/main/.github/assets/pet-chameleon.png" height="110" align="right">

> Pixel chameleon, an official Pawge pet: a curious, slightly shy pixel lizard.

A curious, slightly shy pixel lizard. It peeks out from behind cards, and when you spot it, it turns the colour of whatever it is standing on.

It comes with [`@pawge/sdk`](https://github.com/muquew/pawge/tree/main/packages/sdk), so there is nothing else to install. You can also study it as a reference pet.

## Install

```sh
npm install @pawge/sdk
```

## Usage

```ts
import { createPawge } from '@pawge/sdk';
import { OFFICIAL_PETS } from '@pawge/sdk/pets';

await createPawge({ pets: [OFFICIAL_PETS.chameleon] }).mount();
```

| | |
| --- | --- |
| Skills | Camouflage · Tongue Tug · Letter Snatch · Badge Heist · Cursor Catch · Tail Hang |
| Art | Pixel Frog's chameleon from Pixel Adventure 2, CC0 ([credits](art/CREDITS.md)), scaled by whole numbers only. [Design sheets](design/) |
| Height | 64 px |

## Learn more

- [Pawge](https://github.com/muquew/pawge#readme)
- [Pet creation guide](https://github.com/muquew/pawge/blob/main/docs/CREATE_A_PET.md)

## License

[Apache-2.0](https://github.com/muquew/pawge/blob/main/LICENSE)
