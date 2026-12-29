# __PET_NAME__

A [Pawge](https://github.com/muquew/pawge) pet, started with `@pawge/create-pet`.

```sh
npm install
npm test          # the conformance suites from @pawge/testkit
npm run studio    # see it in Pet Studio: test page, skill inspector, chaos injector
npm run build     # writes dist/
```

## From grey box to character

| File | What it is | What to do with it |
| --- | --- | --- |
| `src/character.ts` | Height, palette, poses, expressions and personality | Decide who your character is |
| `src/gray/` | The grey box: a rounded box that strikes poses, and what draws it | Replace it with a body from `@pawge/kit-render-2d` or `@pawge/kit-render-3d` |
| `src/pet.ts` | Puts the pet together: body, motion, brain and skills | Swap any part you like |
| `src/skills.ts` | One example skill, a stomp | Write the skills it will be known for |
| `src/locales.ts` | Everything it says, with the same keys in every language | Write its lines |

Run `npm test` after each change: it tells you what isn't connected yet. For more, read the [pet creation guide](https://github.com/muquew/pawge/blob/main/docs/CREATE_A_PET.md) ([中文](https://github.com/muquew/pawge/blob/main/docs/CREATE_A_PET.zh-CN.md)).

## Put it on a page

```ts
import { createPawge } from '@pawge/sdk';
import { __PET_FACTORY__ } from '__PACKAGE_NAME__';

const pawge = createPawge({ pet: __PET_FACTORY__() });
await pawge.mount();
```
