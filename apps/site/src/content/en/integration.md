## Script tag attributes {#script-tag-attributes}

On the `<script>` tag each name starts with `data-`; on a `<pawge-companion>` element, write it without. Invalid values fall back to the defaults, and unknown pet names are ignored.

| Attribute | Purpose |
| --- | --- |
| `data-pets` | Comma-separated official pet names, such as `bookmark`. All of them are on the [install page](/en/install/#site) |
| `data-locale` | Interface and speech language; defaults to the browser’s |
| `data-muted` | `false` to make sounds by default (muted by default) |
| `data-scale` | Pet scale, 0.5 – 2.0 |
| `data-skill-frequency` | How active pets are: `off`, `rare`, `normal`, `lively` |
| `data-dom-effects` | Effect depth: `full`, `composite-only`, `overlay-only`, `off` |
| `data-presence` | `roaming` (one tab per browser; the `presenceMode` option) or `independent` |
| `data-app-pages` | Behavior on app-like pages: `normal`, `edge`, `hide` |
| `data-allow-iframe` | Present: pets may appear inside an iframe |
| `data-hotkeys` | `toggle key,menu key`, for example `Alt+P,Alt+M` |
| `data-max-pets` | Maximum pets on screen |
| `data-z-index` | Stage stacking level |
| `data-storage` | Where memory is kept: `auto`, `indexeddb`, `localstorage`, `memory` |
| `data-storage-namespace` | Keeps memory apart between sites sharing an origin |
| `data-debug` | Present: debug mode, which warns about unknown `data-pawge-*` attributes |

Once mounted, `window.Pawge.instance` gives you the instance, and `window.Pawge.ready` resolves when the pets are in place.

## Framework components and the Web Component {#framework-components-and-the-web-component}

All framework components and `<pawge-companion>` elements on a page share one instance: the first one’s options win, and it unmounts when the last one leaves. The components render no DOM of their own.

In React, get the instance with `usePawge` or `onReady`; there is only ever one stage, `StrictMode` included:

```tsx
import { PawgeCompanion, usePawge } from '@pawge/sdk/react';

const pawge = usePawge({ pets: 'bookmark' });
// or
<PawgeCompanion pets="bookmark" onReady={(p) => p.on('skill', (e) => console.log(e.skillId, e.stage))} />
```

Vue emits `@ready`; in Svelte pass `onReady`. Without a framework, use the element:

```ts
import { definePawgeCompanion } from '@pawge/sdk/element';

definePawgeCompanion();
// <pawge-companion pets="bookmark" locale="en"></pawge-companion>
```

The element dispatches `pawge-ready` and `pawge-unknown-pets` events, and `element.pawge` returns the instance.

## Server-side rendering {#server-side-rendering}

No package touches `window` or `document` at module top level, so every import is safe in Node and edge runtimes. Only `mount()` uses browser APIs, and the framework components call it only when mounting on the client; server-rendered output is empty.

## Where memory is kept {#where-memory-is-kept}

Each pet keeps one versioned numeric summary, under keys starting `pawge:v1:`, in the visitor’s own browser: IndexedDB first, then `localStorage`, and memory only if neither is available. Each site has its own; sites sharing an origin can separate theirs with `storageNamespace`.

```ts
const json = await pawge.exportMemory('bookmark'); // readable JSON text
await pawge.importMemory('bookmark', json);         // false when validation fails
await pawge.clearMemory();                          // no id clears every pet
```

When a visitor brings the Pawge extension along, the pets on your site come first and the extension steps aside. To keep the extension’s pets off your site too, add `<meta name="pawge" content="off">`.

## CSP and Trusted Types {#csp-and-trusted-types}

The Pawge runtime never uses `innerHTML`, `eval` or any string injection, so it runs without errors on pages that enforce Trusted Types. Pets are drawn entirely on canvas, without external images and without `blob:` or `data:` URLs, so they appear even on pages with `img-src 'none'`. Where only `'self'` scripts are allowed, host `pawge.iife.js` on your own domain.

This site runs under the policy below:

```csp
default-src 'self'; img-src 'self'; style-src 'self'; script-src 'self';
object-src 'none'; base-uri 'none'; form-action 'none';
require-trusted-types-for 'script'; trusted-types 'none'
```

If you ever see a CSP violation in your developer tools on this site, that is a bug; please report it on [GitHub](https://github.com/muquew/pawge/issues).
