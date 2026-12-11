# @pawge/react

Official React adapter for [`@pawge/pawge`](https://www.npmjs.com/package/@pawge/pawge).

## Install

```bash
npm install @pawge/pawge @pawge/react
```

## Usage

```tsx
import { PawgePet } from '@pawge/react';
import bookmark from '@pawge/pawge/pets/bookmark';

export function App() {
  return <PawgePet pet={bookmark} autonomy spawn="bottom-right" />;
}
```

SSR safe (Next.js App Router / Pages Router ready via `'use client'` and effect-only mounting).

## License

FSL-1.1-ALv2 — see [LICENSE](./LICENSE).
