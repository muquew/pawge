# @pawge/perception

> Read-only page perception for Pawge: platforms, walls, occluders and avoid zones, in an 8 ms idle budget.

Scans the page in idle time and produces a `PageSnapshot`: walkable platforms, walls, occluders, materials and zones to keep away from. It reads geometry and computed style only, never text, and understands nested scrollers, sticky elements, open Shadow DOM, media and SPA navigation.

Most sites only need [`@pawge/sdk`](https://github.com/muquew/pawge/tree/next/packages/sdk), which bundles this package for you. Install this one directly when you assemble your own runtime or write a pet.

## Install

```sh
npm install @pawge/perception
```

## Learn more

- [Pawge](https://github.com/muquew/pawge#readme)

## License

[Apache-2.0](https://github.com/muquew/pawge/blob/next/LICENSE)
