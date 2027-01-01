## Script tag attributes {#script-tag-attributes}

On the `<script>` tag, each name starts with `data-`. On a `<pawge-companion>` element, leave that prefix off. Invalid values fall back to the defaults, and unknown pet names are ignored.

| Attribute | Purpose |
| --- | --- |
| `data-pets` | Comma-separated official pet names, such as `bookmark`. All of them are [listed below](#pet-names) |
| `data-locale` | Interface and speech language; defaults to the browser’s |
| `data-muted` | Pets start out muted; `false` starts them with sound on |
| `data-scale` | Pet scale, 0.5 – 2.0 |
| `data-skill-frequency` | How active pets are: `off`, `rare`, `normal`, `lively` |
| `data-dom-effects` | Effect depth: `full`, `composite-only`, `overlay-only`, `off` |
| `data-presence` | `roaming` keeps a pet in one tab at a time, `independent` gives every tab its own (the `presenceMode` option) |
| `data-app-pages` | Behavior on app-like pages: `normal`, `edge`, `hide` |
| `data-allow-iframe` | Add it to let pets appear inside an iframe |
| `data-hotkeys` | `toggle key,menu key`, for example `Alt+P,Alt+M` |
| `data-max-pets` | Maximum pets on screen |
| `data-z-index` | `z-index` of the layer the pets are drawn on |
| `data-storage` | Where memory is kept: `auto`, `indexeddb`, `localstorage`, `memory` |
| `data-storage-namespace` | Keeps memory apart between sites sharing an origin. Only letters, digits, `.`, `_` and `-`, up to 64 characters; with anything else no pet appears |
| `data-debug` | Only for work on Pawge itself: adds an internal check after page effects |

Once mounted, `window.Pawge.instance` gives you the instance, and `window.Pawge.ready` resolves when the pets are in place.

## Framework components and the Web Component {#framework-components-and-the-web-component}

All framework components and `<pawge-companion>` elements on a page share one instance. That instance takes its options from the first component or element, and unmounts when the last of them is removed. In the framework components, changing `muted`, `domEffects`, `scale`, `skillFrequency` or `locale` in `options` later takes effect right away. The components render no DOM of their own.

In React, there is only ever one stage, even in `StrictMode`. You can get the instance with `usePawge` or `onReady`:

```tsx
import { PawgeCompanion, usePawge } from '@pawge/sdk/react';

const pawge = usePawge({ pets: 'bookmark' });
// or
<PawgeCompanion pets="bookmark" onReady={(p) => p.on('skill', (e) => console.log(e.skillId, e.stage))} />
```

In Vue, listen for `@ready`, and in Svelte, pass `onReady`. If you don’t use a framework, you can use the element instead:

```ts
import { definePawgeCompanion } from '@pawge/sdk/element';

definePawgeCompanion();
// <pawge-companion pets="bookmark" locale="en"></pawge-companion>
```

The element dispatches `pawge-ready` and `pawge-unknown-pets` events, and `element.pawge` returns the instance.

## Server-side rendering {#server-side-rendering}

Nothing in the package touches `window` or `document` at module top level, so every import is safe in Node and edge runtimes. Only `mount()` uses browser APIs, and the framework components call it only when mounting on the client, so server-rendered output is empty.

## Where memory is kept {#where-memory-is-kept}

Each pet keeps one versioned numeric summary in the visitor’s own browser, under keys starting with `pawge:v1:` (`<namespace>/pawge:v1:` if you set `storageNamespace`). It’s saved in IndexedDB or, failing that, in `localStorage`. If neither is available, it’s gone as soon as the page is reloaded or closed. Each site keeps its own copy, and sites that share an origin can keep theirs apart with `storageNamespace`.

```ts
const json = await pawge.exportMemory('bookmark'); // readable JSON text
await pawge.importMemory('bookmark', json);         // false when validation fails
await pawge.clearMemory();                          // no id clears every pet
```

If a visitor has the Pawge extension, the pets on your site come first and the extension steps aside. To keep the extension’s pets off your site too, add `<meta name="pawge" content="off">`.

## CSP and Trusted Types {#csp-and-trusted-types}

The Pawge runtime never uses `innerHTML`, `eval` or any string injection, so it runs without errors on pages that enforce Trusted Types. Pets are drawn entirely on canvas, without external images and without `blob:` or `data:` URLs, so they appear even on pages with `img-src 'none'`. Where only `'self'` scripts are allowed, host `pawge.iife.js` on your own domain, and next to it the file of each pet you use: `pawge-bookmark.js`, `pawge-chameleon.js`, `pawge-sheepdog.js`. Take them all from the same version.

The sheepdog’s model and movements are adapted from Blender Studio’s game DOGWALK, under CC BY 4.0. If your site has a sheepdog, please keep this credit somewhere on it, for example on a credits page: (CC) Blender Foundation | studio.blender.org.

This site runs under the policy below:

```csp
default-src 'self'; img-src 'self'; style-src 'self'; script-src 'self';
object-src 'none'; base-uri 'none'; form-action 'none';
require-trusted-types-for 'script'; trusted-types 'none'
```
