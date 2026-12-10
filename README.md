<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/readme-banner-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="./assets/readme-banner-light.svg" />
    <img alt="Pawge — page-aware web pet library" src="./assets/readme-banner-light.svg" width="880" />
  </picture>
</p>

<p align="center">
  <strong>A generic, page-aware web pet runtime — one script tag or one npm import, and a pet actually lives on your page.</strong>
</p>

<p align="center">
  English · <a href="./README.zh-CN.md">简体中文</a>
</p>

<p align="center">
  <img alt="Version 0.1.0" src="https://img.shields.io/badge/version-0.1.0-EA6B58?style=flat-square" />
  <img alt="License FSL-1.1-ALv2" src="https://img.shields.io/badge/license-FSL--1.1--ALv2-3C3633?style=flat-square" />
  <img alt="Runtime 62.24 KB gzip" src="https://img.shields.io/badge/pawge.min.js-62.24_KB_gzip-EA6B58?style=flat-square" />
  <img alt="Zero Runtime Dependencies" src="https://img.shields.io/badge/dependencies-0_runtime-3C3633?style=flat-square" />
</p>

<p align="center">
  <a href="https://muquew.github.io/pawge/"><strong>Live Demo</strong></a> ·
  <a href="https://muquew.github.io/pawge/apps/studio/">Pawge Studio</a> ·
  <a href="./docs/GUIDE.md">Integration Guide &amp; API</a> ·
  <a href="./docs/README.md">All Docs</a>
</p>

> **Demo availability:** The GitHub Pages deployment goes live at [`https://muquew.github.io/pawge/`](https://muquew.github.io/pawge/) in the next milestone; locally you can preview [`apps/site/index.html`](./apps/site/index.html) and [`apps/studio/index.html`](./apps/studio/index.html) immediately after running `npm run build`.

---

## 30-Second Quickstart

### Option 1: Single `<script>` Tag (Zero Build)

Drop one tag into any HTML page — bare pack ID `'bookmark'` resolves `./packs/bookmark.petpack.json` next to the script automatically:

```html
<script
  src="https://unpkg.com/pawge/dist/pawge.min.js"
  data-pawge-pet="bookmark"
  defer
></script>
```

<details>
<summary>Programmatic control or self-hosted bundle (`dist/pawge.min.js`)</summary>

```html
<script src="./dist/pawge.min.js" defer></script>
<script>
  window.addEventListener('DOMContentLoaded', () => {
    const handle = window.Pawge.mount({
      pet: './dist/packs/bookmark.petpack.json',
      spawn: 'bottom-right',
      autonomy: true,
    });
  });
</script>
```

</details>

### Option 2: npm Package (ESM / CommonJS)

```bash
npm install pawge
```

```js
import { mount } from 'pawge';
import bookmark from 'pawge/pets/bookmark';

const handle = mount({
  pet: bookmark,
  autonomy: true,
  spawn: 'bottom-right',
});
```

<details>
<summary>CommonJS equivalent</summary>

```js
const { mount } = require('pawge');
const bookmark = require('pawge/pets/bookmark');

const handle = mount({ pet: bookmark });
```

</details>

Need all `<script>` attributes, `Pawge.mount(options)` fields, `PawgeHandle` lifecycle methods, or troubleshooting? See the **[Integration Guide & API Reference](./docs/GUIDE.md)**.

---

## Features (Implemented Today)

- **True DOM Page Perception (`PagePerception`):** Scans semantic headings, images, quotes, code blocks, cards, and buttons into standable platforms with real gravity jumps, edge climbing, and drop-offs — never mutates page layout and never hijacks your scrollbar (`allowScroll: false`).
- **Privacy & Politeness Discipline (`cover_eyes` & Yielding):** Password fields, payment sections, and CAPTCHA controls register automatically as `restrictedZones`; the pet turns away covering its eyes (`cover_eyes`) on focus, moves aside during normal typing, fades behind open modal dialogs (`yielding_modal`), pauses cleanly when dragged, and settles still under `prefers-reduced-motion: reduce`.
- **Circadian Rhythm & 2.5D Puppet Physics (`PetPuppetEngine`):** Explores actively during daytime (`06:00–23:00`) and sleeps longer at night (`23:00–06:00`), rendered on a 14-bone 2.5D forward-kinematics rig with Verlet soft-chain physics and additive pet/poke reactions.
- **Zero Dependencies & Offline-Ready:** `dist/pawge.min.js` is `261.25 KB` minified (`62.24 KB` gzip) with zero runtime dependencies, zero network telemetry, and automatic `.petpack.js` fallback even when opening local HTML via `file://`.
- **Pure-Data Pet Packs (`*.petpack.json`):** The engine hardcodes zero characters. Any vector SVG or transparent bitmap pet pack plugs straight into the same runtime and passes [`tools/pack/validate.mjs`](./tools/pack/validate.mjs).
- **Framework Adapters & WordPress:** Thin SSR-safe wrappers sharing the identical `PawgeMountOptions` contract across React, Vue 3, Svelte, Angular, plus a zero-external-request WordPress plugin.

---

## Integration Overview

| Target | Package / Entry | Usage | Documentation |
|---|---|---|---|
| **HTML `<script>` / CDN** | `dist/pawge.min.js` (`261.25 KB` min / `62.24 KB` gzip) | `<script src=".../pawge.min.js" data-pawge-pet="bookmark" defer></script>` | [GUIDE.md](./docs/GUIDE.md#1-script-tag-auto-mount--attributes) |
| **Vanilla JS / TS (npm)** | [`pawge`](./packages/pawge/README.md) | `mount({ pet: bookmark })` (ESM & CJS + `.d.ts`) | [GUIDE.md](./docs/GUIDE.md#2-programmatic-api-pawgemountoptions) |
| **React (18+)** | [`@pawge/react`](./packages/adapters/react/README.md) | `<PawgePet pet={bookmark} spawn="bottom-right" />` | [packages/adapters/react](./packages/adapters/react/README.md) |
| **Vue 3** | [`@pawge/vue`](./packages/adapters/vue/README.md) | `<PawgePet :pet="bookmark" spawn="bottom-right" />` | [packages/adapters/vue](./packages/adapters/vue/README.md) |
| **Svelte (4+)** | [`@pawge/svelte`](./packages/adapters/svelte/README.md) | `<PawgePet pet={bookmark} spawn="bottom-right" />` | [packages/adapters/svelte](./packages/adapters/svelte/README.md) |
| **Angular (16+)** | [`@pawge/angular`](./packages/adapters/angular/README.md) | `<pawge-pet [pet]="pet" spawn="bottom-right" />` | [packages/adapters/angular](./packages/adapters/angular/README.md) |
| **WordPress (6.0+)** | [`@pawge/wordpress`](./packages/adapters/wordpress/README.md) | Install plugin `.zip` -> configure under `Settings -> Pawge` | [packages/adapters/wordpress](./packages/adapters/wordpress/README.md) |

---

## Pet Packs & Authoring

A Pawge pet pack is one standalone `*.petpack.json` file pairing SVG/image parts, standard rig pivots, soft-chain tuning, and expressions — see [`PET_PUPPET_SPEC.md`](./docs/PET_PUPPET_SPEC.md) for the schema, 35 built-in poses, and a minimal working example.

> **Important distinction:** **Bookmark Sprite (`bookmark`, `7.66 KB` JSON / `2.18 KB` gzip)** is simply the built-in starter pet shipped in [`pets/bookmark/`](./pets/bookmark/petpack.json), **not** the Pawge brand or identity itself. Pawge's engine and logo represent any web pet living on a page.

To build your own pet pack:
1. Start from [`pets/_template/petpack.json`](./pets/_template/petpack.json).
2. Validate with `node tools/pack/validate.mjs pets/<id>/petpack.json` and bundle with `node tools/pack/pack.mjs --all`.
3. Preview at `80`/`120`/`240` px across light, dark, and colored backdrops in Pawge Studio ([`apps/studio/index.html`](./apps/studio/index.html)).

---

## Project Status & Roadmap

- **Current Release (`v0.1.0`):** Zero-dependency core runtime, DOM perception & privacy yielding, Bookmark Sprite starter pack, Pawge Studio workbench, bilingual `apps/site` live demo, single-file script build, `pawge` npm package, React/Vue/Svelte/Angular adapters, and WordPress plugin are built and verified in this repository.
- **Roadmap (Planned, Not Yet Implemented):**
  - **Pet Pack Workshop:** Community pack sharing, discovery manifest, and preview gallery.
  - **Optional Brain Skills & AI Plugins:** External narrative/contextual decision providers built strictly atop the non-bypassable [`BrainDecisionIntent`](./docs/BRAIN_PLUGIN_SPEC.md) contract.
  - **Browser Extension Shell:** Personal companion wrapper outside site-owner script tags.

---

## Documentation & Contributing

- **Documentation Hub:** Browse [`docs/README.md`](./docs/README.md) for the complete map of guides, authoritative specs, and language markers.
- **Contributing:** Read [`CONTRIBUTING.md`](./CONTRIBUTING.md) (English summary at top + full contributor conventions & PR template).
- **Local Development Commands:**

```bash
npm run i18n:check     # Validate locale catalogs and keys
npm run build          # Build dist/ runtime, i18n slices, packs, npm & adapter packages, WordPress zip
npm run validate       # Validate all pet packs in pets/
npm test               # Run Puppeteer headless regression suite (Chromium/Edge)
npm run version:check  # Verify single-source version alignment across all packages
```

---

## License (`FSL-1.1-ALv2`)

Pawge is licensed under the **Functional Source License, Version 1.1, Apache 2.0 Future License (`FSL-1.1-ALv2`)**:

- **You are free to:** View and study the source code, modify it, run Pawge on your own personal or commercial website/internal tools, or embed it in non-competing software and services.
- **You may not:** Redistribute Pawge (or modified versions of it) as a **competing commercial product or commercial service** during the protected window.
- **Converts to Apache 2.0:** Every released version automatically converts to **Apache License 2.0** on the **second anniversary** of the date it was first made publicly available.

Read the full legal text in [`LICENSE`](./LICENSE).
