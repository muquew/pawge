# Pawge

**A general-purpose, page-aware web pet component library — one script tag or one npm import, and a pet lives on your page.**

English | [简体中文](./README.zh-CN.md)

## What is Pawge

Pawge puts a small living pet inside any webpage. The page itself is the
pet's world: headings are ledges it can stand on, images and buttons are
things it climbs and plays with, and a fast scroll is a gust of wind it
reacts to. It is not a mascot built for one site — it is a component any
site can embed, and any creator can make new pets for.

A Pawge pet is a **code puppet**: hand-drawn parts posed by a small generic
engine. Body actions, facial expressions and the eyes are three independent
layers, so any expression can ride on any action. The engine only rotates
and moves rigid parts — it never stretches or warps the drawing.

A pet itself is **pure data**: one pack of parts and configuration
(`*.petpack.json`). The engine hardcodes no pet. Creators will make,
share and remix pets in the **Creative Workshop**; everything a creator
produces converges to a pet pack.

## Design principles

1. **The page is the world.** The pet perceives real page elements and
   lives on them — and stays out of the way of sensitive places such as
   password and payment fields.
2. **A pet is data, not code.** One standard pack format for every pet;
   a pack can never execute scripts.
3. **Drawn, not warped.** Blink, breath and poses are authored into the
   parts; code schedules and selects, it does not deform the picture.
4. **Fully offline.** No accounts, no cloud service, no telemetry.
5. **A quiet companion.** The pet speaks through action and expression,
   never through proactive speech bubbles.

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
  workshop/      (step 6, deferred) gallery + creator
  site/          the public site — its home page starts in task 03
tools/           build / validate / pack scripts
docs/            the pet-pack & puppet specification
tasks/           numbered task briefs — how this repository gets built
```

Dependencies only point downward: apps build on core, core builds on
puppet, and puppet knows nothing about pages or workshops.

## Status and roadmap

Pawge is being rebuilt from scratch, one reviewed step at a time.
Nothing here is released yet: no npm package, no public site.

| Step | What | Status |
| --- | --- | --- |
| 0 | Repository skeleton | ✅ Done |
| 1 | The puppet itself: engine + Studio console | ✅ Done — engine, Studio and the bookmark pet's full action set are in; final art: design package approved 2026-12-10, parts redraw is [task 14](./tasks/14-pet-art-redraw/) (code-drawn art is a placeholder until then) |
| 2 | Pet-pack standard + build tooling | ✅ Done — format, validator and packer in daily use since [task 02](./tasks/02-remove-shadow/) |
| 3 | Page perception + physics: the pet lives on a real page | ✅ Done — perception and platforms in [task 04](./tasks/04-page-perception/), element-side climbing in [task 06](./tasks/06-climbing/) |
| 4 | Behaviour brain: the pet decides what to do | ✅ Done — [task 05](./tasks/05-behaviour-brain/): the pet lives autonomously on the home page |
| 5 | Integrations: script tag, npm, framework adapters, extension, WordPress | ✅ Done — foundation [task 08](./tasks/08-public-entry/), npm package + unified interface [task 10](./tasks/10-npm-package/), framework adapters [task 11](./tasks/11-framework-adapters/), WordPress plugin [task 12](./tasks/12-wordpress-plugin/); the browser extension is suspended by decision (2026-12-10); repo tidy-up + single-source versioning is [task 13](./tasks/13-repo-tidy-version/) |
| 6 | Creative Workshop: make, exhibit and share pets | ⏸ Deferred by decision (2026-12-10) — polish the single bookmark pet to perfection first (task 14); the workshop and the pet-production flow follow after |
| 7 | The three-page public site | 🔨 In progress — the home page is in ([task 03](./tasks/03-site-home/)) and doubles as the step-3/4 testbed; the owner page follows step 7, the workshop page follows step 6 (deferred) |
| 8 | Release | ⬜ Not started |

## Quick start

```bash
npm run build       # build the engine bundle + pack all pets into dist/
npm run validate    # strictly validate every pack under pets/
npm test            # delivery-grade regression assertions
```

Then open `apps/studio/index.html` in a browser: the Studio console loads
every packed pet automatically. Drag the pet, throw it, switch expressions,
tune the physics, compare it against the design sheet, and export the tuned
pack with one click. The Studio's stage and layer panels are built to be
reused as the Workshop's inner core in step 6.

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

## How this repository is built

Work here is issued as numbered task briefs in [`tasks/`](./tasks/), each
in its own folder with its reference assets. Every change arrives as a
pull request, is reviewed against the brief's acceptance criteria —
including hands-on verification in the Studio — and is approved step by
step before the next step begins. See [`tasks/README.md`](./tasks/README.md)
for the protocol.

## License

FSL-1.1-ALv2 — see [`LICENSE`](./LICENSE). Pawge is free for any
non-competing use; each release converts to the Apache License, Version 2.0
two years after it is made available.
