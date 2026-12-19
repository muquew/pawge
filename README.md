<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/banner-dark.png">
    <img alt="Pawge. Turn any webpage into its little world. On the right, a real web article: the bookmark sprite has plucked the first letter of the title and is juggling it, while the pixel chameleon lies on a yellow card." src=".github/assets/banner-light.png" width="100%">
  </picture>
</p>

<p align="center"><b>A little pet that lives on your web page.</b> One line to add, and the page is exactly as it was when it leaves.</p>

<p align="center">
  <a href="#quick-start">Quick start</a> ·
  <a href="apps/site/src/content/en/start.md">Docs</a> ·
  <a href="#the-pets">Pets</a> ·
  <a href="#make-your-own">Make your own</a> ·
  <a href="apps/extension">Browser extension</a> ·
  <a href="README.zh-CN.md">简体中文</a>
</p>

<p align="center">
  <a href="https://github.com/muquew/pawge/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/muquew/pawge/actions/workflows/ci.yml/badge.svg?branch=next"></a>
  <a href="LICENSE"><img alt="License: Apache-2.0" src="https://img.shields.io/badge/license-Apache--2.0-c0432f"></a>
  <img alt="No network requests" src="https://img.shields.io/badge/network-zero%20requests-2f2a27">
</p>

<p align="center">
  <img alt="A 30-second film on an ordinary web article: the bookmark sprite plucks the first letter of the title and juggles it, the pixel chameleon tugs the Save button with its tongue, the bookmark sprite stamps the paragraph it finished, the chameleon turns yellow on a yellow card, and the bookmark sprite dog-ears a card. After the pets leave, the page has 0 changes left on it." src=".github/assets/film-en.webp" width="800">
</p>

<table>
  <tr>
    <td width="50%"><img alt="The bookmark sprite stands under the headline and tosses its first letter into the air." src=".github/assets/still-en-pluck.jpg"><br><b>Letter Juggle</b> · Bookmark sprite</td>
    <td width="50%"><img alt="The pixel chameleon lies on a yellow card and hooks the Save button above it with its tongue." src=".github/assets/still-en-tongue.jpg"><br><b>Tongue Tug</b> · Pixel chameleon</td>
  </tr>
  <tr>
    <td><img alt="The bookmark sprite stands below the end of a paragraph, which now carries a small coral stamp." src=".github/assets/still-en-stamp.jpg"><br><b>Read Stamp</b> · Bookmark sprite</td>
    <td><img alt="The pixel chameleon lies on a yellow card, its green turned to the card's yellow." src=".github/assets/still-en-camouflage.jpg"><br><b>Camouflage</b> · Pixel chameleon</td>
  </tr>
</table>

Every frame above is a real effect on a real page, and every one of them is borrowed. When the pet leaves, each change is handed back and the page is byte-for-byte what it was. Pawge never rewrites your content, makes no network requests and never reads the text on the page.

## Quick start

One script tag is enough. Both official pets are bundled in; host the file yourself and it runs under a strict `script-src 'self'` CSP.

```html
<script src="https://unpkg.com/@pawge/sdk/dist/pawge.iife.js"
        data-pets="bookmark,chameleon"
        defer></script>
```

Or install from npm:

```sh
npm install @pawge/sdk
```

```ts
import { createPawge } from '@pawge/sdk';
import { OFFICIAL_PETS } from '@pawge/sdk/pets';

const pawge = createPawge({ pets: [OFFICIAL_PETS.bookmark, OFFICIAL_PETS.chameleon] });
await pawge.mount();

// Point at something and it performs there
pawge.director.castSkill('stamp', { target: 'article p:last-of-type' });
```

The React, Vue, Svelte and `<pawge-companion>` wrappers, and every option, are in the [getting started guide](apps/site/src/content/en/start.md).

## Safe to install

- **Leaves no trace.** Every page effect goes through a transactional DOM sandbox, is rolled back when the pet leaves, and a self-check proves the page is restored.
- **Offline and unobservant.** Zero network requests. Perception reads geometry and styles, never text. Pets look away from password fields.
- **Polite.** Pets step aside for dialogs, stay out of iframes and are muted by default. Tested under a strict CSP with Trusted Types enforced.
- **Light.** Up to 60 fps while visible, fewer frames when idle, nothing at all when the tab is hidden.

## The pets

<table>
  <tr>
    <td align="center" width="50%">
      <img alt="Bookmark sprite" src=".github/assets/pet-bookmark.png" height="140"><br>
      <b>Bookmark sprite</b> · <code>bookmark</code><br>
      <sub>A paper sprite that grew up between the pages. Loves reading and tidying, and is a little proud of it.</sub>
    </td>
    <td align="center" width="50%">
      <img alt="Pixel chameleon" src=".github/assets/pet-chameleon.png" height="140"><br>
      <b>Pixel chameleon</b> · <code>chameleon</code><br>
      <sub>A curious, slightly shy pixel lizard. Likes to hide and watch, and blushes when found.</sub>
    </td>
  </tr>
  <tr>
    <td valign="top">Key Stomp · Dog-ear · Letter Juggle · Highlighter · Read Stamp · Magnifier<br><sub>Three art styles: 2D rig (default), vector and toon 3D</sub></td>
    <td valign="top">Camouflage · Tongue Tug · Letter Snatch · Badge Heist · Card Hop · Shed<br><sub>Hand-placed pixel art</sub></td>
  </tr>
</table>

Want your own pet on other sites too? The [browser extension](apps/extension) (Chromium, Firefox, Safari) brings it along and lets it walk with you from tab to tab.

## Make your own

```sh
pnpm create pawge-pet my-pet
cd my-pet && pnpm install
pnpm studio
```

The scaffold is a working pet that already passes every conformance suite. Replace it one layer at a time: a body from one of five backends (vector, 2D rig, pixel, atlas or toon 3D), motion, a brain with a personality, and skills that play through the sandbox. Pet Studio gives you a hostile test page, a tier-by-tier skill inspector and a chaos injector. Read the [pet creation guide](apps/site/src/content/en/create.md).

<p align="center">
  <img alt="Pet Studio: the bookmark sprite and the pixel chameleon on the topology playground, with the Studio panel listing pets, debug overlays, simulators and the skill inspector." src=".github/assets/studio.png" width="800">
</p>

## How it works

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/architecture-dark.png">
    <img alt="Architecture: perception reads the page, the micro-kernel drives a pet made of body, motion, brain, render and skills, and every effect goes through the DOM sandbox and is rolled back. The stage, memory and sound sit beside the kernel." src=".github/assets/architecture-light.png" width="100%">
  </picture>
</p>

The kernel only speaks the contracts in [`@pawge/contracts`](packages/contracts); a pet is any module that implements them. The complete specification is in [`docs/BLUEPRINT_0_TO_1.md`](docs/BLUEPRINT_0_TO_1.md).

<details>
<summary>All packages</summary>

| Package | What it is |
| --- | --- |
| [`@pawge/sdk`](packages/sdk) | **Start here.** `createPawge`, the single-tag IIFE, and React, Vue, Svelte and Web Component wrappers |
| [`@pawge/pet-bookmark`](pets/bookmark) · [`@pawge/pet-chameleon`](pets/chameleon) | The two official pets |
| [`create-pawge-pet`](tools/create-pawge-pet) | Scaffold a new pet |
| [`@pawge/studio`](apps/studio) | Pet Studio, run with `pawge studio` |
| [`@pawge/testkit`](packages/testkit) | Conformance suites and test doubles for every plug-in point |
| [`@pawge/kit-render-2d`](packages/kit-render-2d) · [`@pawge/kit-render-3d`](packages/kit-render-3d) | Render pipelines and body backends |
| [`@pawge/kit-motion`](packages/kit-motion) · [`@pawge/kit-brain`](packages/kit-brain) · [`@pawge/kit-skills`](packages/kit-skills) | Motion and pathfinding, brain and personality, skills and pet assembly |
| [`@pawge/core`](packages/core) | The micro-kernel |
| [`@pawge/stage`](packages/stage) · [`@pawge/perception`](packages/perception) · [`@pawge/dom-sandbox`](packages/dom-sandbox) | Stage and input, page perception, transactional DOM effects |
| [`@pawge/storage`](packages/storage) · [`@pawge/audio`](packages/audio) | Versioned memory and cross-tab roaming, procedural sound |
| [`@pawge/contracts`](packages/contracts) · [`@pawge/vocab`](packages/vocab) | Types for every contract, and their runtime vocabulary |
| [`@pawge/pet-dummy-box`](pets/dummy-box) | The grey-box reference pet |

Also here: the [official site](apps/site) and [integration examples](apps/examples) for every entry point.

</details>

## Development

Requires Node 22.12+ and pnpm 10 (`corepack enable`).

```sh
pnpm install
pnpm check      # types, lint, dependency graph, unit tests, build, i18n, end-to-end
pnpm --filter @pawge/studio dev   # Pet Studio
pnpm --filter @pawge/site dev     # the official site
```

Pawge supports current stable Chromium, Firefox and Safari on desktop and mobile; without WebGL2 a pet switches to its 2D art, and the [release audit](docs/RELEASE_AUDIT.md) shows how each baseline is tested. Read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request, and see [SECURITY.md](SECURITY.md) to report a vulnerability.

## License

[Apache-2.0](LICENSE)
