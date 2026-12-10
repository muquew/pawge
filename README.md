<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/readme-banner-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="./assets/readme-banner-light.svg" />
    <img alt="Pawge" src="./assets/readme-banner-light.svg" width="880" />
  </picture>
</p>

<p align="center">
  <strong>One script tag, and a pet lives on your page.</strong>
</p>

<p align="center">
  English · <a href="./README.zh-CN.md">简体中文</a> ·
  <a href="https://muquew.github.io/pawge/">Live Demo</a> ·
  <a href="./docs/GUIDE.md">Guide &amp; API</a> ·
  <a href="./docs/README.md">Docs</a>
</p>

<p align="center">
  <img alt="A pet living on a webpage" src="./assets/social-preview-en.png" width="880" />
</p>

## Quickstart

```html
<script src="https://unpkg.com/pawge/dist/pawge.min.js" data-pawge-pet="bookmark" defer></script>
```

Or with npm:

```bash
npm install pawge
```

```js
import { mount } from 'pawge';
import bookmark from 'pawge/pets/bookmark';

mount({ pet: bookmark });
```

All attributes, options, and troubleshooting: [Integration Guide](./docs/GUIDE.md).

## Why Pawge

- **Page perception.** Senses headings, buttons, cards, and images, then walks and climbs on them; follows as the page scrolls.
- **Privacy, without disturbance.** Turns away at password and payment fields, steps aside for forms, fades behind modals.
- **Behaviour and expression.** Thirty-plus poses, eleven expressions, a day–night rhythm, and memory of where it has been.
- **Offline, zero dependencies.** No accounts, no cloud services, no telemetry.

## Integrations

| | Package | |
|---|---|---|
| Script tag | `dist/pawge.min.js` | [Guide](./docs/GUIDE.md#1-script-tag-auto-mount--attributes) |
| Vanilla JS / TS | [`pawge`](./packages/pawge/README.md) | [Guide](./docs/GUIDE.md#2-programmatic-api-pawgemountoptions) |
| React 18+ | [`@pawge/react`](./packages/adapters/react/README.md) | |
| Vue 3 | [`@pawge/vue`](./packages/adapters/vue/README.md) | |
| Svelte 4+ | [`@pawge/svelte`](./packages/adapters/svelte/README.md) | |
| Angular 16+ | [`@pawge/angular`](./packages/adapters/angular/README.md) | |
| WordPress | [plugin zip](./packages/adapters/wordpress/README.md) | |

## Pet packs

A pet is one pure-data `*.petpack.json` file — parts, rig, expressions. The engine hardcodes no character; `bookmark` is just the starter pet. Format: [PET_PUPPET_SPEC.md](./docs/PET_PUPPET_SPEC.md), template: [`pets/_template/`](./pets/_template/petpack.json).

## Roadmap

- Creative Workshop for sharing pet packs
- Skills and optional AI brain plug-ins ([spec](./docs/BRAIN_PLUGIN_SPEC.md))
- Browser extension

## Contributing

See [CONTRIBUTING.md](./CONTRIBUTING.md). Local checks: `npm run build && npm test`.

## License

[FSL-1.1-ALv2](./LICENSE): free to use, study, and modify, including on commercial sites — but not to redistribute as a competing commercial product. Each release converts to Apache 2.0 two years after publication.
