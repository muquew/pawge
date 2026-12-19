<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/banner-dark.png">
    <img alt="Pawge. Keep a pet on your page. Two real frames from the film: the bookmark sprite stamps a paragraph it finished, and the pixel chameleon turns yellow on a yellow card." src=".github/assets/banner-light.png" width="100%">
  </picture>
</p>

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
  <a href="LICENSE"><img alt="License: Apache-2.0" src="https://img.shields.io/badge/license-Apache--2.0-16130f"></a>
  <img alt="TypeScript strict" src="https://img.shields.io/badge/TypeScript-strict-16130f?logo=typescript&logoColor=white">
  <img alt="No network requests" src="https://img.shields.io/badge/network-zero%20requests-16130f">
  <a href="CONTRIBUTING.md"><img alt="PRs welcome" src="https://img.shields.io/badge/PRs-welcome-ffe14a?labelColor=16130f"></a>
</p>

<p align="center">
  <img alt="A 30-second film made with code: on an ordinary article, the bookmark sprite juggles a letter from the title and stamps a paragraph, the pixel chameleon tugs a button with its tongue and turns yellow on a yellow card, a corner gets dog-eared, and when the pets leave the page has zero changes." src=".github/assets/film-en.webp" width="800">
</p>

Pawge puts a small pet on any web page. It walks along your headings, naps on your cards and, now and then, plays with what it finds: it stamps a paragraph you finished, dog-ears a card, tugs a button, borrows a letter from a title. Every one of those effects is borrowed and handed back. **Pawge never rewrites your content**, and when the pet leaves, the page is exactly as it was.

<table>
  <tr>
    <td width="50%"><img alt="The bookmark sprite juggles the letter e it borrowed from the title." src=".github/assets/still-en-pluck.jpg"></td>
    <td width="50%"><img alt="The pixel chameleon's tongue catches the Save button." src=".github/assets/still-en-tongue.jpg"></td>
  </tr>
  <tr>
    <td><b>Letter Juggle.</b> Borrows a letter, bounces it, puts it back.</td>
    <td><b>Tongue Tug.</b> Catches a button and tugs it toward itself.</td>
  </tr>
  <tr>
    <td><img alt="A vermilion stamp with a tick lands at the end of the paragraph the bookmark sprite just read." src=".github/assets/still-en-stamp.jpg"></td>
    <td><img alt="The pixel chameleon has turned yellow, matching the yellow card it stands on." src=".github/assets/still-en-camouflage.jpg"></td>
  </tr>
  <tr>
    <td><b>Read Stamp.</b> Marks the paragraph you just finished.</td>
    <td><b>Camouflage.</b> Turns the colour of whatever it stands on.</td>
  </tr>
</table>

<sub>Every frame above is a real pet on a real page, rendered by code: <code>apps/studio/scripts/render-film.mjs</code>.</sub>

## Highlights

- **One script tag, or one component.** Drop in `<script data-pets>`, or use the React, Vue, Svelte or `<pawge-companion>` wrappers. Server-side rendering safe.
- **It understands the page.** A read-only perception layer maps headings, cards, sticky bars, nested scrollers, Shadow DOM and modals inside an 8 ms idle budget, and never reads your text.
- **Zero-residue effects.** Page interactions go through a transactional DOM sandbox with four effect tiers. Every lease rolls back, and a self-check proves it.
- **Polite by default.** Pets look away from password fields, step aside for dialogs, stay out of iframes, make no network requests and stay muted until asked. Tested under a strict CSP with Trusted Types enforced.
- **Light on the page.** Up to 60 fps while visible, fewer frames when idle, and nothing at all when the tab is hidden.
- **Built to be extended.** Body, motion, brain and render pipeline are four independent contracts. Mix the official kits with your own code, and check your pet with the same conformance suites the official pets pass.
- **Your own pet, everywhere.** The browser extension lets visitors bring their own pet across sites, and it walks from tab to tab.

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
      <img alt="Bookmark sprite: an off-white paper tag with a vermilion thread through the top, ink arms and a small smile." src=".github/assets/pet-bookmark.png" height="150"><br>
      <b>Bookmark sprite</b> · <code>bookmark</code><br>
      <sub>A paper sprite raised between the pages of a book. Quiet, earnest, fond of tidying, and now and then a little proud of itself.</sub>
    </td>
    <td align="center" width="50%">
      <img alt="Pixel chameleon: a green pixel lizard with a helmet crest, a curled tail and a big amber eye." src=".github/assets/pet-chameleon.png" height="150"><br>
      <b>Pixel chameleon</b> · <code>chameleon</code><br>
      <sub>A curious, slightly shy pixel lizard. It peeks from behind cards, and when you spot it, it turns the colour of whatever it stands on.</sub>
    </td>
  </tr>
  <tr>
    <td valign="top">
      Read Stamp · Dog-ear · Letter Juggle · Key Stomp · Magnifier · Highlighter<br>
      <sub>A paper tag drawn in code as vectors. <a href="pets/bookmark/design">Design sheets</a></sub>
    </td>
    <td valign="top">
      Camouflage · Tongue Tug · Letter Snatch · Badge Heist · Card Hop · Shed<br>
      <sub>Native pixel art, scaled by whole numbers only. <a href="pets/chameleon/design">Design sheets</a></sub>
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
    <img alt="Architecture: perception reads the page's geometry, the micro-kernel drives a pet made of body, motion, brain, render and skills, and every effect is a lease through the DOM sandbox that is rolled back. The stage and memory and sound sit under the kernel." src=".github/assets/architecture-light.png" width="100%">
  </picture>
</p>

The platform and the pets are fully decoupled. The kernel only speaks the contracts in [`@pawge/contracts`](packages/contracts); a pet is any module that implements them. The complete specification is in [`docs/BLUEPRINT_0_TO_1.md`](docs/BLUEPRINT_0_TO_1.md); the look of the pets, the site and the brand is in [`docs/ART_DIRECTION.md`](docs/ART_DIRECTION.md) and [`docs/BRAND.md`](docs/BRAND.md).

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
