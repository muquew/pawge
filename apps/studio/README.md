# @pawge/studio

> Pet Studio: a hostile test page, backend comparison bench, skill inspector and chaos injector for Pawge pets.

Pet Studio is where pets are polished. It runs your pet next to the official ones on a page full of hard topology: nested scrollers, sticky bars, Shadow DOM, cross-origin iframes, custom dialogs and playing video. Its interface is in Chinese for now.

<p align="center"><img alt="Pet Studio" src="https://github.com/muquew/pawge/raw/main/.github/assets/studio.png" width="760"></p>

## Install

```sh
npm install --save-dev @pawge/studio
```

## Usage

In a pet project (the scaffold sets this up):

```sh
pawge studio [--pet src/index.ts] [--export createMyPet] [--port 4173]
```

The entry and factory default to `"pawge": { "studio": { "pet", "export" } }` in your `package.json`.

What you get:

- **Topology playground** with debug overlays for platforms, materials, avoid zones and canvas bounds
- **Backend comparison bench**: the same character side by side on different body backends
- **Skill inspector**: cast tier by tier and check for zero residue
- **Chaos injector**: high-frequency re-renders, random clicks and injected faults
- **Simulators** for frame rate caps, time of day and pinch zoom

## Learn more

- [Pawge](https://github.com/muquew/pawge#readme)
- [Pet creation guide](https://github.com/muquew/pawge/blob/main/docs/CREATE_A_PET.md)

## License

[Apache-2.0](https://github.com/muquew/pawge/blob/main/LICENSE)
