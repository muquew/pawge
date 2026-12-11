# @pawge/pawge

A general-purpose, page-aware web pet component library — one script tag or one npm import, and a pet lives on your page.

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

const handle = mount({ pet: bookmark });
```

### Script Tag (CDN / Zero-Build)

```html
<script src="https://unpkg.com/@pawge/pawge/dist/pawge.min.js" data-pawge-pet="https://unpkg.com/@pawge/pawge/dist/packs/bookmark.petpack.json" defer></script>
```

Or programmatically via `window.Pawge.mount(options)` — the exact same options and handle contract as npm ESM/CJS.

## License

FSL-1.1-ALv2 — see [LICENSE](./LICENSE).
