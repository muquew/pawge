# @pawge/pawge

A general-purpose, page-aware web pet component library — one script tag or one npm import, and a pet lives on your page.

**[Live demo](https://muquew.github.io/pawge/)** · [Guide & API](https://github.com/muquew/pawge/blob/main/docs/GUIDE.md) · [GitHub](https://github.com/muquew/pawge)

## Features

- **Page perception.** Senses headings, buttons, cards, and images, then walks and climbs on them; explores the whole page and returns to view when its platform scrolls away.
- **Privacy, without disturbance.** Turns away at password and payment fields, steps aside for forms, fades behind modals.
- **Behaviour and expression.** Thirty-plus poses, eleven expressions, a day–night rhythm, and memory of where it has been. Click it and it turns to greet you; scroll fast and it startles.
- **Two pets.** Bookmark sprite (default) and a code-drawn pixel chameleon with camouflage skin: `mount({ pet: 'chameleon' })`, or omit `pet` for the bookmark.
- **Offline, zero dependencies.** No accounts, no cloud services, no telemetry.

## Install

```bash
npm install @pawge/pawge
```

## Usage (Unified `mount(options)` Interface)

### ESM

```js
import { mount } from '@pawge/pawge';
import bookmark from '@pawge/pawge/pets/bookmark';

const handle = mount({
  pet: bookmark,
  autonomy: true,
  spawn: 'bottom-right',
});
```

### CommonJS

```js
const { mount } = require('@pawge/pawge');
const bookmark = require('@pawge/pawge/pets/bookmark');

const handle = mount({ pet: bookmark }); // or mount({ pet: 'chameleon' })
```

### Script Tag (CDN / Zero-Build)

```html
<script src="https://unpkg.com/@pawge/pawge/dist/pawge.min.js" data-pawge-pet="https://unpkg.com/@pawge/pawge/dist/packs/bookmark.petpack.json" defer></script>
```

Or programmatically via `window.Pawge.mount(options)` — the exact same options and handle contract as npm ESM/CJS.

## License

Apache-2.0 — see [LICENSE](./LICENSE).
