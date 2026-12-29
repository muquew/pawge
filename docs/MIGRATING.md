# Moving from 0.1.x to 1.0

Pawge 1.0 is a rewrite under a new package name, `@pawge/sdk`. Your 0.1.x site keeps working as it is: `@pawge/pawge` stays on npm and nothing switches over by itself. It just gets no more updates. [简体中文](MIGRATING.zh-CN.md)

## Script tag

```diff
- <script src="https://unpkg.com/@pawge/pawge/dist/pawge.min.js" data-pawge-pet="bookmark" defer></script>
+ <script src="https://unpkg.com/@pawge/sdk@1/dist/pawge.iife.js" data-pets="bookmark" defer></script>
```

Change both the address and the attribute. The new script doesn't read `data-pawge-pet`, so no pet appears if you only change the address.

## npm

```sh
npm uninstall @pawge/pawge @pawge/react @pawge/vue @pawge/svelte @pawge/angular
npm install @pawge/sdk
```

```diff
- import { mount } from '@pawge/pawge';
- import bookmark from '@pawge/pawge/pets/bookmark';
- const handle = mount({ pet: bookmark });
- await handle.ready;
+ import { createPawge } from '@pawge/sdk';
+ import { OFFICIAL_PETS } from '@pawge/sdk/pets';
+ const pawge = createPawge({ pets: [OFFICIAL_PETS.bookmark] });
+ await pawge.mount();
```

The package is ESM only, so `require('@pawge/pawge')` has no direct replacement: use `import`, or `await import('@pawge/sdk')` in a CommonJS file.

| Framework | 0.1.x | 1.0 |
| --- | --- | --- |
| React | `<PawgePet pet={bookmark} />` from `@pawge/react` | `<PawgeCompanion pets="bookmark" />` from `@pawge/sdk/react` |
| Vue | `<PawgePet :pet="bookmark" />` from `@pawge/vue` | `<PawgeCompanion pets="bookmark" />` from `@pawge/sdk/vue` |
| Svelte | `<PawgePet pet={bookmark} />` from `@pawge/svelte` | `<div use:pawge={{ pets: 'bookmark' }} />` with `pawge` from `@pawge/sdk/svelte` |
| Angular | `<pawge-pet [pet]="pet" />` from `@pawge/angular` | `<pawge-companion pets="bookmark">`: call `definePawgeCompanion()` from `@pawge/sdk/element` once, and add `CUSTOM_ELEMENTS_SCHEMA` to the component |
| WordPress | The 0.1.x plugin | The plugin still works with 0.1.x. For 1.0, add the script tag above to your theme |

## Options

| 0.1.x | 1.0 |
| --- | --- |
| `pet` | `pets`. Name every pet you want: leaving it out no longer gives you the bookmark sprite |
| `size` (pixels) | `scale` (0.5 to 2, a multiple of the pet's own size) |
| `skills: false` | `skillFrequency: 'off'` |
| `skillFrequency: 'low' / 'normal' / 'high'` | `skillFrequency: 'rare' / 'normal' / 'lively'` |
| `skillEffects: 'real' / 'visual' / 'off'` | `domEffects: 'full' / 'overlay-only' / 'off'` |
| `onSkill`, `onStateChange` | `pawge.on('skill', …)`, `pawge.on('stateChange', …)` |
| `autonomy`, `spawn`, `container`, `speech` | Gone. Pets choose where to go themselves |
| `handle.castSkill(id, target)` | `pawge.director.castSkill(id, { target })`. The skills are new, and so are their ids |
| `handle.destroy()` | `pawge.unmount()` |

## Page markup

| 0.1.x | 1.0 |
| --- | --- |
| `data-pawge-zone="payment"` (or `password`, `captcha`) | `data-pawge-sensitive` |
| `data-pawge-ignore` | The same |

## Custom pets

`.petpack.json` files don't load in 1.0. Pets are now small packages: start one with `pnpm create pawge-pet my-pet` and read the [pet creation guide](CREATE_A_PET.md).
