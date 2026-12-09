# Pawge

**A general-purpose, page-aware web pet component library — one script tag or one npm import, and a pet lives on your page.**

Pawge treats the page itself as the pet's world. The pet is a code puppet:
rigid drawn parts posed by a small generic engine — body actions, expressions
and eyes are three independent layers, and nothing warps the drawing. A pet is
pure data: one pack of parts and configuration (`*.petpack.json`). The engine
hardcodes no pet; the Creative Workshop will be where pets are made.

> **Status: early rebuild, step by step.** This repository is being rebuilt
> from scratch in reviewed steps. What is here now: the puppet engine, the
> pet-pack standard and tooling, the first pet (the Bookmark Spirit), and the
> Studio debug console. Page perception, the behaviour brain, integrations,
> the Workshop and the public site land in later steps.

## Repository layout

```text
packages/
  puppet/        the generic puppet engine (bones, SVG renderer, physics)
  core/          (step 3–4) page perception, page physics, behaviour brain
  cdn/           (step 5) the one-script-tag entry
  adapters/      (step 5) react / vue / svelte / extension / wordpress
pets/            pet packs — pure data, never code (bookmark, _template)
apps/
  studio/        the Studio debug console — the future Workshop's inner core
  workshop/      (step 6) gallery + creator
  site/          (step 7) the three-page public site
tools/           build / validate / pack scripts
docs/            the pet-pack & puppet specification
```

Dependencies only point downward: apps build on core, core builds on puppet,
and puppet knows nothing about pages or workshops.

## Quick start

```bash
npm run build       # build the engine bundle + pack all pets into dist/
npm run validate    # strictly validate every pack under pets/
npm test            # delivery-grade regression assertions
```

Then open `apps/studio/index.html` in a browser: the Studio console loads
every packed pet automatically. Drag the pet, throw it, switch expressions,
tune physics, and export the tuned pack with one click.

## Using the engine from a host page

```js
// 1. include dist/pet-engine.min.js once
// 2. load any standard pet pack JSON (pets can be hot-swapped at runtime)
const pack = await fetch('/packs/bookmark.petpack.json').then((r) => r.json());
const pet = PetPuppet.createPetPuppet(document.getElementById('pet-host'), pack);

// 3. the host only issues commands:
pet.setPose('stand').setSpeed(52).setFacing(1); // walk right, eyes look ahead
pet.setExpression('happy');                     // expression layer, independent
pet.triggerBlink();
pet.setBackdropMode('dark');
```

## License

FSL-1.1-ALv2 — see [`LICENSE`](./LICENSE). Pawge is free for any
non-competing use; each release converts to the Apache License, Version 2.0
two years after it is made available.
