# Pawge in depth

Everything the [README](../README.md) leaves out: what Pawge does well, every way to install it, how to make your own pet, how it is built, and how to work on it. [简体中文](OVERVIEW.zh-CN.md)

## Highlights

- **One script tag, or one component.** Drop in `<script data-pets>`, or use the React, Vue, Svelte or `<pawge-companion>` wrappers. Server-side rendering safe.
- **It understands the page.** A read-only perception layer maps headings, cards, sticky bars, nested scrollers, Shadow DOM and modals inside an 8 ms idle budget, and never reads your text.
- **Zero-residue effects.** Page interactions go through a transactional DOM sandbox with three effect tiers. Every lease rolls back, and a self-check proves it.
- **Polite by default.** Pets look away from password fields, step aside for dialogs, stay out of iframes, make no network requests beyond loading their own files and stay muted until asked. Tested under a strict CSP with Trusted Types enforced.
- **Light on the page.** Up to 60 fps while visible, fewer frames when idle, and nothing at all when the tab is hidden.
- **Built to be extended.** Body, motion, brain and render pipeline are four independent contracts. Mix the official kits with your own code, and check your pet with the same conformance suites the official pets pass.
- **A pet on any site.** With the browser extension, visitors can take the official pets to any site, and a pet walks with them from tab to tab.

## Every way to add a pet

Every official pet has an id. The samples below have just `bookmark` in them: for another pet, put its id there instead; for more than one, list them all with commas in between.

| Pet | id |
| --- | --- |
| Bookmark sprite | `bookmark` |
| Pixel chameleon | `chameleon` |
| Sheepdog | `sheepdog` |

**A single script tag.** Each pet is a file of its own (`pawge-bookmark.js`, `pawge-chameleon.js`, `pawge-sheepdog.js`), which the script fetches from its own folder, only for the pets you list. It works under a strict `script-src 'self'` CSP if you host the files yourself: put them in one folder, all from the same version.

```html
<script src="https://unpkg.com/@pawge/sdk@1/dist/pawge.iife.js"
        data-pets="bookmark"
        defer></script>
```

**npm:**

```sh
npm install @pawge/sdk
```

```ts
import { createPawge } from '@pawge/sdk';
import { OFFICIAL_PETS } from '@pawge/sdk/pets';

const pawge = createPawge({ pets: [OFFICIAL_PETS.bookmark] });
await pawge.mount();
```

**React** (Vue has the same component in `@pawge/sdk/vue`, [Svelte](https://muquew.github.io/pawge/en/install/#svelte) uses an action, and the Web Component is a `<pawge-companion>` tag):

```tsx
import { PawgeCompanion } from '@pawge/sdk/react';

export function App() {
  return <PawgeCompanion pets="bookmark" />;
}
```

Then direct the show if you like:

```ts
pawge.director.goToElement('#pricing');
pawge.director.castSkill('stamp', { target: 'article p:last-of-type' });
pawge.director.say('Welcome back!');
```

See [integration details](https://muquew.github.io/pawge/en/docs/reference/) for the script tag attributes, the framework wrappers, memory, SSR and CSP.

## Make your own pet

```sh
pnpm create @pawge/pet my-pet
cd my-pet && pnpm install
pnpm studio
```

The scaffold generates a working pet that already passes every conformance suite. Replace it one layer at a time: a body from one of five backends (vector, 2D rig, pixel, atlas or toon 3D), motion, a brain with drives and personality, and skills that play through the sandbox. **Pet Studio** gives you a hostile test page, a backend comparison bench, a tier-by-tier skill inspector and a chaos injector.

<p align="center">
  <img alt="Pet Studio: the three official pets on a sample article. The panel on the right lists them, with sections for skills, stress tests, what they see of the page, the environment and how they are running." src="../.github/assets/studio.png" width="800">
</p>

Read the [pet creation guide](CREATE_A_PET.md).

## How it works

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../.github/assets/architecture-dark.png">
    <img alt="Architecture: perception reads the page's geometry, the micro-kernel drives a pet made of body, motion, brain, render and skills, and every effect is a lease through the DOM sandbox that is rolled back. The stage and memory and sound sit under the kernel." src="../.github/assets/architecture-light.png" width="100%">
  </picture>
</p>

The platform and the pets are fully decoupled. The kernel only speaks the contracts in [`@pawge/contracts`](../packages/contracts); a pet is any module that implements them. The complete specification is in [`docs/BLUEPRINT_0_TO_1.md`](BLUEPRINT_0_TO_1.md); the look of the pets, the site and the brand is in [`docs/ART_DIRECTION.md`](ART_DIRECTION.md) and [`docs/BRAND.md`](BRAND.md).

## Packages

| Package | What it is |
| --- | --- |
| [`@pawge/sdk`](../packages/sdk) | **Start here.** `createPawge`, the single-tag IIFE, and React, Vue, Svelte and Web Component wrappers |
| [`@pawge/pet-bookmark`](../pets/bookmark) · [`@pawge/pet-chameleon`](../pets/chameleon) · [`@pawge/pet-sheepdog`](../pets/sheepdog) | The three official pets |
| [`@pawge/create-pet`](../tools/create-pawge-pet) | Scaffold a new pet |
| [`@pawge/studio`](../apps/studio) | Pet Studio, run with `pawge studio` |
| [`@pawge/testkit`](../packages/testkit) | Conformance suites and test doubles for every plug-in point |
| [`@pawge/kit-render-2d`](../packages/kit-render-2d) · [`@pawge/kit-render-3d`](../packages/kit-render-3d) | Render pipelines and body backends |
| [`@pawge/kit-motion`](../packages/kit-motion) · [`@pawge/kit-brain`](../packages/kit-brain) · [`@pawge/kit-skills`](../packages/kit-skills) | Motion and pathfinding, brain and personality, skills and pet assembly |
| [`@pawge/core`](../packages/core) | The micro-kernel |
| [`@pawge/stage`](../packages/stage) · [`@pawge/perception`](../packages/perception) · [`@pawge/dom-sandbox`](../packages/dom-sandbox) | Stage and input, page perception, transactional DOM effects |
| [`@pawge/storage`](../packages/storage) · [`@pawge/audio`](../packages/audio) | Versioned memory and cross-tab roaming, procedural sound |
| [`@pawge/contracts`](../packages/contracts) · [`@pawge/vocab`](../packages/vocab) | Types for every contract, and their runtime vocabulary |
| [`@pawge/pet-dummy-box`](../pets/dummy-box) | The grey-box reference pet |

Also in this repository: the [browser extension](../apps/extension) for Chromium, Firefox and Safari, the [official site](../apps/site), and [integration examples](../apps/examples) for every entry point.

## Browser support

Current stable Chromium, Firefox and Safari, on desktop and mobile. Every capability Pawge relies on has a documented minimum version and a fallback. Without WebGL2, a 3D pet switches to its 2D art; one that has none, like the sheepdog, doesn’t appear, and the others come as usual. Without compositor support, effects drop to overlays and pets carry on as before. The [release audit](RELEASE_AUDIT.md) shows how each baseline is tested.

## Development

Requires Node 22.12+ and pnpm 10 (`npm install -g pnpm@10`).

```sh
pnpm install
pnpm exec playwright install   # once: the browsers the tests run in
pnpm check      # types, lint, dependency graph, unit tests, build, i18n, end-to-end
pnpm --filter @pawge/studio dev   # Pet Studio
pnpm --filter @pawge/site dev     # the official site
```

Read [CONTRIBUTING.md](../CONTRIBUTING.md) before opening a pull request. To report a vulnerability, see [SECURITY.md](../SECURITY.md).
