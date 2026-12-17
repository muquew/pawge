## In one sentence

Pawge looks at the **shape** of a page, never its **content**; it keeps a few numbers in your browser and never sends anything over the network.

## What Pawge reads

- **Geometry**: where elements are and how big, scroll containers, sticky bars, dialogs and the visible area, so the pet knows where to stand and where to walk.
- **Semantics**: whether an element is a heading, button, card, image or code block, taken from tag names, ARIA roles and the `data-pawge-*` landmarks a site adds.
- **Materials**: background and text colours, corner radii and borders, so the pet's reactions fit the page.
- **Signals**: whether the page is hidden, whether audio or video is playing, whether you prefer reduced motion, and whether focus is in an input (only *that* you are typing, never *what*).
- **One character**: skills that pluck a letter need to draw one visible character on a canvas. That single character is read in memory at that moment and thrown away; it is never stored or sent.

## What Pawge never reads

- The contents of inputs, text areas and editable regions, passwords, payment details or one-time codes;
- cookies, the clipboard or form contents;
- the page's text as a whole, its address, path or title.

Static rules enforce these bans across the whole codebase: any line of code that reads them fails the build. When a sensitive field is focused (passwords, payment, one-time codes and anything a site marks `[data-pawge-sensitive]`), the pet turns away or covers its eyes and leaves that area. No pet can override this, including pets you write yourself.

## What Pawge stores

Each pet keeps one versioned **numeric summary**: drives such as mood and energy, how many times you have met, and which skills it did recently. It never stores addresses, page text or anything you typed.

| How you use Pawge | Where it is stored | Scope |
| --- | --- | --- |
| A site's SDK | The site's `localStorage`, under keys starting `pawge:v1:<pet id>:` | Each site has its own memory; sites sharing an origin can separate theirs with `storageNamespace` |
| The browser extension | The extension's own `storage.local` | One memory shared across all sites |

The extension's site rules are the only exception: they hold host names **you added yourself**, live in the settings area, never enter the pet's memory, and the extension never records the sites you visit on its own.

## Export and erase

You can export the memory as JSON to inspect it at any time, or erase it in one step (memory and storage are cleared together, and older tabs cannot write it back):

- **Visitors**: the Memory section of the pet's menu, or of the extension console;
- **Site owners**:

```ts
const json = await pawge.exportMemory('bookmark'); // readable JSON text
await pawge.importMemory('bookmark', json);         // false when validation fails
await pawge.clearMemory();                          // no id clears every pet
```

## Zero network traffic

The core runtime and the official pets make no network requests: no remote scripts, fonts, images or audio. The pets are drawn in memory and their sounds are synthesised on the fly. `fetch`, `XMLHttpRequest`, `WebSocket` and `sendBeacon` are banned across the codebase by static rules. This site likewise has no third-party scripts, no analytics and no cookies.

## CSP and Trusted Types

The Pawge runtime never uses `innerHTML`, `eval` or any string injection, so it runs without errors on pages that enforce Trusted Types. Pets are drawn purely on canvas, without external images and without `blob:` or `data:` URLs, so they appear even on pages with `img-src 'none'`.

This site is the proof: it runs under the CSP below and requires every script sink to go through Trusted Types:

```text
default-src 'self'; img-src 'self'; style-src 'self'; script-src 'self';
object-src 'none'; base-uri 'none'; form-action 'none';
require-trusted-types-for 'script'; trusted-types 'none'
```

If you ever see a CSP violation in your developer tools on this site, that is a bug; please report it on [GitHub](https://github.com/muquew/pawge/issues).
