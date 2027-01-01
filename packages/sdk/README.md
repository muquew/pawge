# @pawge/sdk

> Put a tiny companion on any web page: one script tag, ESM, or React, Vue, Svelte and Web Component wrappers.

The entry point to Pawge. It assembles the kernel with the default runtime modules and the official pets, and offers every way to put a pet on a page.

## Install

```sh
npm install @pawge/sdk
```

## Usage

Every official pet has an id. The samples below have just `bookmark` in them; for more than one pet, list their ids with commas in between.

| Pet | id |
| --- | --- |
| Bookmark sprite | `bookmark` |
| Pixel chameleon | `chameleon` |
| Sheepdog | `sheepdog` |

**One script tag** (the bookmark and the chameleon are inlined; the sheepdog's 3D model is fetched from `pawge-sheepdog.js` next to it, only on pages with a sheepdog):

```html
<script src="https://unpkg.com/@pawge/sdk@1/dist/pawge.iife.js"
        data-pets="bookmark"
        defer></script>
```

**ESM:**

```ts
import { createPawge } from '@pawge/sdk';
import { OFFICIAL_PETS } from '@pawge/sdk/pets';

const pawge = createPawge({ pets: [OFFICIAL_PETS.bookmark] });
await pawge.mount();

document.querySelector('#tour')?.addEventListener('click', () => {
  pawge.director.goToElement('#pricing');
  pawge.director.say('This way!');
});
```

**Framework wrappers** share one page-level instance and render no DOM of their own:

```tsx
import { PawgeCompanion } from '@pawge/sdk/react'; // or '@pawge/sdk/vue'
<PawgeCompanion pets="bookmark" />
```

```svelte
<script>
  import { pawge } from '@pawge/sdk/svelte';
</script>

<div use:pawge={{ pets: 'bookmark' }}></div>
```

```ts
import { definePawgeCompanion } from '@pawge/sdk/element';
definePawgeCompanion(); // <pawge-companion pets="bookmark"></pawge-companion>
```

| Entry | Contents |
| --- | --- |
| `@pawge/sdk` | `createPawge`, `createPawgeWith`, option resolution |
| `@pawge/sdk/pets` | `OFFICIAL_PETS`, loaded on demand |
| `@pawge/sdk/cards` | Names and short descriptions of the official pets, without their code |
| `@pawge/sdk/react` · `/vue` · `/svelte` · `/element` | Framework wrappers |
| `@pawge/sdk/iife` | The script-tag build, `pawge.iife.js`; the sheepdog’s model is in `pawge-sheepdog.js` next to it |

## Learn more

- [Pawge](https://github.com/muquew/pawge#readme)
- [Every way to add a pet](https://github.com/muquew/pawge/blob/main/docs/OVERVIEW.md#every-way-to-add-a-pet)
- [Integration details](https://muquew.github.io/pawge/en/docs/reference/)
- [Integration examples](https://github.com/muquew/pawge/tree/main/apps/examples)

## License

[Apache-2.0](https://github.com/muquew/pawge/blob/main/LICENSE), except the sheepdog's model and animations (`dist/pawge-sheepdog.js`): they are adapted from Blender Studio's game DOGWALK, (CC) Blender Foundation | [studio.blender.org](https://studio.blender.org), under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). If your site shows the sheepdog, keep that credit somewhere on it, for example on your credits page.
