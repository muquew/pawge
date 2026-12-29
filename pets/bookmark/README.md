# @pawge/pet-bookmark

<img alt="" src="https://github.com/muquew/pawge/raw/main/.github/assets/pet-bookmark.png" height="110" align="right">

> Bookmark Sprite, an official Pawge pet: a paper tag that grew up between the pages.

A paper sprite that grew up between the pages. It loves reading and tidying, is quiet and earnest, and is occasionally pleased with itself.

It comes with [`@pawge/sdk`](https://github.com/muquew/pawge/tree/main/packages/sdk), so there is nothing else to install. You can also study it as a reference pet.

## Install

```sh
npm install @pawge/sdk
```

## Usage

```ts
import { createPawge } from '@pawge/sdk';
import { OFFICIAL_PETS } from '@pawge/sdk/pets';

await createPawge({ pets: [OFFICIAL_PETS.bookmark] }).mount();
```

| | |
| --- | --- |
| Skills | Read Stamp · Dog-ear · Highlighter · Magnifier · Paper Plane · Page Turn |
| Art | A bending sheet of paper with jointed limbs, drawn as outlines traced from its original design sheets ([`src/art/`](src/art/)). [Design sheets](design/) |
| Height | 72 px |

## Learn more

- [Pawge](https://github.com/muquew/pawge#readme)
- [Pet creation guide](https://github.com/muquew/pawge/blob/main/docs/CREATE_A_PET.md)

## License

[Apache-2.0](https://github.com/muquew/pawge/blob/main/LICENSE)
