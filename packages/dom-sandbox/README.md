# @pawge/dom-sandbox

> Transactional DOM effects for Pawge: leases on compositor animations, glyphs and regions, with zero-residue rollback.

Every effect a pet has on the page is a lease: a compositor animation (T1), a hidden glyph or region stood in by a canvas proxy (T2), or nothing at all (T0 overlay). Leases are exclusive, yield to host changes, respect interruption quotas and roll back byte for byte, with a self-check to prove it.

Most sites only need [`@pawge/sdk`](https://github.com/muquew/pawge/tree/next/packages/sdk), which bundles this package for you. Install this one directly when you assemble your own runtime or write a pet.

## Install

```sh
npm install @pawge/dom-sandbox
```

## Learn more

- [Pawge](https://github.com/muquew/pawge#readme)

## License

[Apache-2.0](https://github.com/muquew/pawge/blob/next/LICENSE)
