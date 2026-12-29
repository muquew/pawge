# @pawge/sdk

> Put a tiny companion on any web page: one script tag, ESM, or React, Vue, Svelte and Web Component wrappers.

The entry point to Pawge. It assembles the kernel with the default runtime modules and the official pets, and offers every way to put a pet on a page.

## Install

```sh
npm install @pawge/sdk
```

## Usage

**One script tag** (both official pets inlined, no other requests):

```html
<script src="https://unpkg.com/@pawge/sdk@1/dist/pawge.iife.js"
        data-pets="bookmark,chameleon"
        defer></script>
```

**ESM:**

```ts
import { createPawge } from '@pawge/sdk';
import { OFFICIAL_PETS } from '@pawge/sdk/pets';

const pawge = createPawge({ pets: [OFFICIAL_PETS.bookmark, OFFICIAL_PETS.chameleon] });
await pawge.mount();

document.querySelector('#tour')?.addEventListener('click', () => {
  pawge.director.goToElement('#pricing');
  pawge.director.say('This way!');
});
```

**Framework wrappers** share one page-level instance and render no DOM of their own:

```tsx
import { PawgeCompanion } from '@pawge/sdk/react'; // also '@pawge/sdk/vue', '@pawge/sdk/svelte'
<PawgeCompanion pets="bookmark,chameleon" />
```

```ts
import { definePawgeCompanion } from '@pawge/sdk/element';
definePawgeCompanion(); // <pawge-companion pets="bookmark"></pawge-companion>
```

| Entry | Contents |
| --- | --- |
| `@pawge/sdk` | `createPawge`, `createPawgeWith`, option resolution |
| `@pawge/sdk/pets` | `OFFICIAL_PETS`, loaded on demand |
| `@pawge/sdk/react` · `/vue` · `/svelte` · `/element` | Framework wrappers |
| `@pawge/sdk/iife` | The single-file `pawge.iife.js` build |

## Learn more

- [Pawge](https://github.com/muquew/pawge#readme)
- [Every way to add a pet](https://github.com/muquew/pawge/blob/main/docs/OVERVIEW.md#every-way-to-add-a-pet)
- [Integration details](https://github.com/muquew/pawge/blob/main/apps/site/src/content/en/integration.md)
- [Integration examples](https://github.com/muquew/pawge/tree/main/apps/examples)

## License

[Apache-2.0](https://github.com/muquew/pawge/blob/main/LICENSE)
