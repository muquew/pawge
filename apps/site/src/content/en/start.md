## One script tag

Put this single line in your page’s `<head>` or at the end of `<body>`. Pets are muted by default, and the first time they appear they introduce the visitor to their menu.

```html
<script src="https://unpkg.com/@pawge/sdk/dist/pawge.iife.js"
        data-pets="bookmark,chameleon"
        data-locale="en"
        defer></script>
```

`pawge.iife.js` inlines both official pets and requests no other files, so it works on sites with a strict `script-src 'self'` CSP (just host the file on your own domain). Once mounted, `window.Pawge.instance` gives you the instance and `window.Pawge.ready` resolves when the pets are in place.

The common `data-*` attributes share their names with the attributes of the `<pawge-companion>` element:

| Attribute | Purpose |
| --- | --- |
| `data-pets` | Comma-separated official pet names: `bookmark`, `chameleon` |
| `data-locale` | Interface and speech language; defaults to the browser’s |
| `data-muted` | `false` to make sounds by default (muted by default) |
| `data-dom-effects` | Effect depth: `full`, `composite-only`, `overlay-only`, `off` |
| `data-skill-frequency` | Activity: `off`, `rare`, `normal`, `lively` |
| `data-max-pets`, `data-scale`, `data-z-index` | Pet limit, scale, stacking order |
| `data-presence` | `roaming` (one tab per browser) or `independent` |
| `data-app-pages` | Behaviour on app-like pages: `normal`, `edge`, `hide` |
| `data-hotkeys` | `toggle key,menu key`, for example `Alt+P,Alt+M` |

Invalid values fall back to the defaults; unknown pet names are ignored. See the [reference](../reference/) for the full list.

## npm

```sh
npm install @pawge/sdk
```

```ts
import { createPawge } from '@pawge/sdk';
import { OFFICIAL_PETS } from '@pawge/sdk/pets';

const pawge = createPawge({
  pets: [OFFICIAL_PETS.bookmark, OFFICIAL_PETS.chameleon],
  locale: 'en',
});
await pawge.mount();
```

Official pets load on demand: only the pets you use are downloaded. `mount()` and `unmount()` can be called repeatedly with the same result.

## Framework components

All framework components and `<pawge-companion>` elements on a page share one page-level instance: the first one’s options win, and it unmounts when the last one leaves. The components render no DOM of their own.

**React** (18+, `StrictMode`-safe):

```tsx
import { PawgeCompanion } from '@pawge/sdk/react';

export function App() {
  return <PawgeCompanion pets="bookmark,chameleon" onReady={(p) => p.director.say('Hello')} />;
}
```

You can also get the instance with `usePawge({ pets: 'bookmark' })`.

**Vue** (3.3+):

```ts
import { PawgeCompanion } from '@pawge/sdk/vue';
// In a template: <PawgeCompanion pets="bookmark,chameleon" @ready="onReady" />
```

**Svelte** (no dependency on the svelte package itself):

```svelte
<script>
  import { pawge } from '@pawge/sdk/svelte';
</script>
<div use:pawge={{ pets: 'bookmark,chameleon' }}></div>
```

**Web Component**:

```ts
import { definePawgeCompanion } from '@pawge/sdk/element';
definePawgeCompanion();
// <pawge-companion pets="bookmark,chameleon" locale="en"></pawge-companion>
```

The element dispatches `pawge-ready` and `pawge-unknown-pets` events, and `element.pawge` returns the instance.

## Server-side rendering

No package touches `window` or `document` at module top level, so every import is safe in Node and edge runtimes. Only `mount()` uses browser APIs, and the framework components call it only when mounting on the client; server-rendered output is empty.

## FAQ

**Can a pet break my page?** No. Pets never rewrite page content. When they need to “touch” the page they only borrow compositor animations and overlay canvases, and restore everything byte for byte afterwards. You can limit how far they go with `domEffects`, or add `data-pawge-no-fx` to an area.

**What about password fields and payment forms?** The perception layer recognises them as sensitive: the pet looks away and no effect ever touches them. You can also mark areas with `data-pawge-sensitive`.

**Will it slow my page down?** Pets run at up to 60 fps only while visible, drop frames when idle, and stop completely when the tab is hidden.

**Does it work inside iframes?** It does not mount in child frames by default, so third-party embeds never show a second pet. Set `allowIframe: true` if you need it.
