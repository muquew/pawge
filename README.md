<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/banner-dark.png">
    <img alt="Pawge. Turn any webpage into its little world. The bookmark sprite peeks over a browser window while the pixel chameleon crouches at its corner." src=".github/assets/banner-light.png" width="100%">
  </picture>
</p>

<h3 align="center">A tiny companion that lives on your web page, and plays with what it finds there.</h3>

<p align="center">
  <a href="#quick-start"><b>Quick start</b></a> ·
  <a href="apps/site/src/content/en/start.md">Docs</a> ·
  <a href="#meet-the-pets">Pets</a> ·
  <a href="apps/site/src/content/en/create.md">Make a pet</a> ·
  <a href="apps/extension">Browser extension</a> ·
  <a href="README.zh-CN.md">简体中文</a>
</p>

<p align="center">
  <a href="https://github.com/muquew/pawge/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/muquew/pawge/actions/workflows/ci.yml/badge.svg?branch=next"></a>
  <a href="LICENSE"><img alt="License: Apache-2.0" src="https://img.shields.io/badge/license-Apache--2.0-c0432f"></a>
  <img alt="TypeScript strict" src="https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white">
  <img alt="No network requests" src="https://img.shields.io/badge/network-zero%20requests-2f2a27">
  <a href="CONTRIBUTING.md"><img alt="PRs welcome" src="https://img.shields.io/badge/PRs-welcome-1f9d55"></a>
</p>

<p align="center">
  <img alt="The pixel chameleon snatches a letter from the title with its tongue; the bookmark sprite stamps a finished card, inspects a code block with its magnifier, borrows a letter to juggle and dog-ears a card." src=".github/assets/demo.webp" width="800">
</p>

Pawge puts a small creature on any web page. It walks along headings, naps on cards, climbs the edges of the window and, when it feels like it, plays with the page: stomping a button, dog-earing a card, stamping a paragraph you finished, snatching a letter from a title. Every one of those effects is borrowed and returned. **Pawge never rewrites your content**, and when the pet leaves, the page is byte-for-byte what it was.

<p align="center">
  <img alt="The bookmark sprite sits on a card next to two lines it highlighted." src=".github/assets/promo-highlight.png" width="32%">
  <img alt="The bookmark sprite waves from a card it just stamped DONE." src=".github/assets/promo-stamp.png" width="32%">
  <img alt="The pixel chameleon snatches the letter o out of Hello, world with its tongue." src=".github/assets/promo-tongue.png" width="32%">
</p>

## Highlights

- 🐾 **One script tag, or one component.** Drop in `<script data-pets>`, or use the React, Vue, Svelte or `<pawge-companion>` wrappers. Server-side rendering safe.
- 🧭 **It understands the page.** A read-only perception layer maps headings, cards, sticky bars, nested scrollers, Shadow DOM and modals inside an 8 ms idle budget, and never reads your text.
- 🫧 **Zero-residue effects.** Page interactions go through a transactional DOM sandbox with four effect tiers. Every lease rolls back, and a self-check proves it.
- 🔒 **Polite by default.** Pets look away from password fields, step aside for dialogs, stay out of iframes, make no network requests and stay muted until asked. Tested under a strict CSP with Trusted Types enforced.
- 🔋 **Light on the page.** Up to 60 fps while visible, fewer frames when idle, and nothing at all when the tab is hidden.
- 🧩 **Built to be extended.** Body, motion, brain and render pipeline are four independent contracts. Mix the official kits with your own code, and check your pet with the same conformance suites the official pets pass.
- 🧳 **Your own pet, everywhere.** The browser extension lets visitors bring their own pet across sites, and it walks from tab to tab.

## Quick start

**A single script tag.** Both official pets are inlined, so it works under a strict `script-src 'self'` CSP if you host the file yourself:

```html
<script src="https://unpkg.com/@pawge/sdk/dist/pawge.iife.js"
        data-pets="bookmark,chameleon"
        defer></script>
```

**npm:**

```sh
npm install @pawge/sdk
```

```ts
import { createPawge } from '@pawge/sdk';
import { OFFICIAL_PETS } from '@pawge/sdk/pets';

const pawge = createPawge({ pets: [OFFICIAL_PETS.bookmark, OFFICIAL_PETS.chameleon] });
await pawge.mount();
```

**React** (Vue, Svelte and the Web Component work the same way):

```tsx
import { PawgeCompanion } from '@pawge/sdk/react';

export function App() {
  return <PawgeCompanion pets="bookmark,chameleon" />;
}
```

Then direct the show if you like:

```ts
pawge.director.goToElement('#pricing');
pawge.director.castSkill('stamp', { target: 'article p:last-of-type' });
pawge.director.say('Welcome back!');
```

See the [getting started guide](apps/site/src/content/en/start.md) for every option, framework wrapper and FAQ.

## Meet the pets

<table>
  <tr>
    <td align="center" width="50%">
      <img alt="Bookmark sprite" src=".github/assets/pet-bookmark.png" height="120"><br>
      <b>Bookmark sprite</b> · <code>bookmark</code><br>
      <sub>A paper sprite that grew up between the pages. Loves reading, loves tidying, quietly proud of it.</sub>
    </td>
    <td align="center" width="50%">
      <img alt="Pixel chameleon" src=".github/assets/pet-chameleon.png" height="120"><br>
      <b>Pixel chameleon</b> · <code>chameleon</code><br>
      <sub>A curious, slightly shy pixel lizard. Likes to hide and watch, and blushes when found.</sub>
    </td>
  </tr>
  <tr>
    <td valign="top">
      Key Stomp · Dog-ear · Letter Juggle · Highlighter · Read Stamp · Magnifier<br>
      <sub>Three art styles: 2D rig (default), procedural vector and toon 3D</sub>
    </td>
    <td valign="top">
      Camouflage · Tongue Tug · Letter Snatch · Badge Heist · Card Hop · Shed<br>
      <sub>Bit-packed pixel art</sub>
    </td>
  </tr>
</table>

## Make your own pet

```sh
pnpm create pawge-pet my-pet
cd my-pet && pnpm install
pnpm studio
```

The scaffold generates a working pet that already passes every conformance suite. Replace it one layer at a time: a body from one of five backends (vector, 2D rig, pixel, atlas or toon 3D), motion, a brain with drives and personality, and skills that play through the sandbox. **Pet Studio** gives you a hostile test page, a backend comparison bench, a tier-by-tier skill inspector and a chaos injector.

<p align="center">
  <img alt="Pet Studio: the two official pets on the topology playground, with the Studio panel listing pets, debug overlays, simulators and the skill inspector." src=".github/assets/studio.png" width="800">
</p>

Read the [pet creation guide](apps/site/src/content/en/create.md).

## How it works

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/architecture-dark.png">
    <img alt="Architecture: perception reads the page, the micro-kernel drives a pet made of body, motion, brain, render and skills, and every effect goes through the DOM sandbox and is rolled back. The stage, memory and sound sit beside the kernel." src=".github/assets/architecture-light.png" width="100%">
  </picture>
</p>

The platform and the pets are fully decoupled. The kernel only speaks the contracts in [`@pawge/contracts`](packages/contracts); a pet is any module that implements them. The complete specification is in [`docs/BLUEPRINT_0_TO_1.md`](docs/BLUEPRINT_0_TO_1.md).

## Packages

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

Also in this repository: the [browser extension](apps/extension) for Chromium, Firefox and Safari, the [official site](apps/site), and [integration examples](apps/examples) for every entry point.

## Browser support

Current stable Chromium, Firefox and Safari, on desktop and mobile. Every capability Pawge relies on has a documented minimum version and a fallback: no WebGL2 switches a pet to its 2D art, no compositor support drops effects to overlays, and pets keep living either way. The [release audit](docs/RELEASE_AUDIT.md) shows how each baseline is tested.

## Development

Requires Node 22.12+ and pnpm 10 (`corepack enable`).

```sh
pnpm install
pnpm check      # types, lint, dependency graph, unit tests, build, i18n, end-to-end
pnpm --filter @pawge/studio dev   # Pet Studio
pnpm --filter @pawge/site dev     # the official site
```

Read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request. To report a vulnerability, see [SECURITY.md](SECURITY.md).

## License

[Apache-2.0](LICENSE)
