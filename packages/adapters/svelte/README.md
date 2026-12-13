# @pawge/svelte

Official Svelte adapter for [`@pawge/pawge`](https://www.npmjs.com/package/@pawge/pawge).

## Install

```bash
npm install @pawge/pawge @pawge/svelte
```

## Usage

```svelte
<script lang="ts">
  import { PawgePet } from '@pawge/svelte';
  import bookmark from '@pawge/pawge/pets/bookmark';
</script>

<PawgePet pet={bookmark} spawn="bottom-right" />
```

SSR safe (SvelteKit / SSR ready; `onMount` only runs in the browser).

## License

Apache-2.0 — see [LICENSE](./LICENSE).
