# @pawge/vocab

> Runtime constants for the Pawge contract vocabulary: poses, expressions, verbs, materials and more.

The runtime twin of `@pawge/contracts`: every union type there has a constant list here (poses, expressions, contact markers, stances, platform semantics and materials, interaction verbs, effect tiers), so code can validate and iterate without duplicating strings.

Pet authors use this package directly. Sites get it through [`@pawge/sdk`](https://github.com/muquew/pawge/tree/next/packages/sdk).

## Install

```sh
npm install @pawge/vocab
```

## Usage

```ts
import { CORE_POSES, INTERACTION_VERBS } from '@pawge/vocab';
```

## Learn more

- [Pawge](https://github.com/muquew/pawge#readme)

## License

[Apache-2.0](https://github.com/muquew/pawge/blob/next/LICENSE)
