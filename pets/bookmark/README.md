# @pawge/pet-bookmark

<img alt="" src="https://github.com/muquew/pawge/raw/next/.github/assets/pet-bookmark.png" height="110" align="right">

> Bookmark Sprite, an official Pawge pet: a paper tag that grew up between the pages.

A paper sprite that grew up between the pages. It loves reading and tidying, is quiet and earnest, and is occasionally pleased with itself.

Use it directly with `createPawgeWith`, or study it as a reference pet. Sites get it through [`@pawge/sdk`](https://github.com/muquew/pawge/tree/next/packages/sdk).

## Install

```sh
npm install @pawge/pet-bookmark
```

## Usage

```ts
import { createPawge } from '@pawge/sdk';
import { OFFICIAL_PETS } from '@pawge/sdk/pets';

await createPawge({ pets: [OFFICIAL_PETS.bookmark] }).mount();
```

| | |
| --- | --- |
| Skills | Key Stomp · Dog-ear · Letter Juggle · Highlighter · Read Stamp · Magnifier |
| Art | A bending sheet of paper with jointed limbs, drawn as outlines traced from its original design sheets ([`src/art/`](src/art/)). [Design sheets](design/) |
| Height | 72 px |

## Learn more

- [Pawge](https://github.com/muquew/pawge#readme)
- [Pet creation guide](https://github.com/muquew/pawge/blob/next/docs/CREATE_A_PET.md)

## License

[Apache-2.0](https://github.com/muquew/pawge/blob/next/LICENSE)
