<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/readme-banner-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="./assets/readme-banner-light.svg" />
    <img alt="Pawge" src="./assets/readme-banner-light.svg" width="880" />
  </picture>
</p>

<p align="center"><a href="https://www.npmjs.com/package/@pawge/pawge"><img alt="npm" src="https://img.shields.io/npm/v/@pawge/pawge" /></a></p>

<p align="center"><strong>One script tag, and a pet lives on your page.</strong></p>

<p align="center">
  English · <a href="./README.zh-CN.md">简体中文</a> ·
  <a href="https://muquew.github.io/pawge/">Live Demo</a> ·
  <a href="./docs/GUIDE.md">Guide &amp; API</a> ·
  <a href="./docs/README.md">Docs</a>
</p>

## Features

- **Page perception.** Senses headings, buttons, cards, and images, walks and climbs on them, explores the whole page without looping between two spots, and returns to view when its platform scrolls away.
- **Privacy, without disturbance.** Turns away at password and payment fields, steps aside for forms, and fades behind modals.
- **Skills.** Occasionally it does something to the page itself: highlights a line, folds a card's corner, stamps it read, plucks a glyph out of a heading and puts it back, magnifies text with its paperclip, or ties its ribbon to an element as a bookmark. Every mark rests a few seconds, then the page is restored exactly. Fully configurable (`skills`, `speech`, `skillFrequency`, `skillEffects`), gentle by default.
- **Behaviour and expression.** Thirty-plus poses, eleven expressions, a day–night rhythm, and memory of where it has been; click it and it turns to greet you, scroll fast and it startles.
- **Two pets.** The bookmark sprite (default) and a code-drawn pixel chameleon whose camouflage skill recolors its skin to its surroundings — `mount({ pet: 'chameleon' })`, or omit `pet` for the bookmark. Both live on the [demo page](https://muquew.github.io/pawge/); click a pet for its skills, actions, and expressions.
- **Offline, zero dependencies.** No accounts, no cloud services, no telemetry.

## Quickstart

Script tag — no build step:

```html
<script src="https://unpkg.com/@pawge/pawge/dist/pawge.min.js" data-pawge-pet="bookmark" defer></script>
```

npm — for bundled projects (`npm install @pawge/pawge`):

```js
import { mount } from '@pawge/pawge';
import bookmark from '@pawge/pawge/pets/bookmark';

mount({ pet: bookmark }); // or mount({ pet: 'chameleon' }); omit pet for the bookmark
```

Framework adapters wrap the same mount API: [`@pawge/react`](./packages/adapters/react/README.md) · [`@pawge/vue`](./packages/adapters/vue/README.md) · [`@pawge/svelte`](./packages/adapters/svelte/README.md) · [`@pawge/angular`](./packages/adapters/angular/README.md) · [WordPress plugin](./packages/adapters/wordpress/README.md) (zip on [Releases](https://github.com/muquew/pawge/releases)). All attributes, options, and troubleshooting: [Integration Guide](./docs/GUIDE.md).

## Pet packs

A pet is one pure-data `*.petpack.json` file; the engine hardcodes no character. Two ship in [`pets/`](./pets/): `bookmark` (SVG puppet: parts, rig, expressions) and `chameleon` (pixel renderer: drawn in code, camouflage skin). See the [format spec](./docs/PET_PUPPET_SPEC.md) and [`pets/_template/`](./pets/_template/petpack.json).

## Roadmap

- Creative Workshop for sharing pet packs
- Optional AI brain plug-ins ([spec](./docs/BRAIN_PLUGIN_SPEC.md))
- Browser extension

## Contributing

See [CONTRIBUTING.md](./CONTRIBUTING.md). Local checks: `npm run build && npm test`.

## License

[Apache-2.0](./LICENSE): free to use, study, modify, and redistribute, including in commercial products. The Pawge name and logo are not licensed under Apache-2.0 — forks must not present themselves as the official Pawge.
