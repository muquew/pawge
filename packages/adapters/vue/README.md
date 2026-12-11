# @pawge/vue

Official Vue 3 adapter for [`@pawge/pawge`](https://www.npmjs.com/package/@pawge/pawge).

## Install

```bash
npm install @pawge/pawge @pawge/vue
```

## Usage

```vue
<script setup lang="ts">
import { PawgePet } from '@pawge/vue';
import bookmark from '@pawge/pawge/pets/bookmark';
</script>

<template>
  <PawgePet :pet="bookmark" spawn="bottom-right" />
</template>
```

SSR safe (Nuxt / `renderToString` ready; only mounts inside `onMounted` when DOM is present).

## License

FSL-1.1-ALv2 — see [LICENSE](./LICENSE).
