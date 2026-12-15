# Changelog

## Unreleased

- Site consolidation: one page. The Studio and pixel-prototype pages are
  gone; the demo site now carries a two-pet showcase (pick a pet, trigger
  its skills/actions/expressions, camouflage perches, day/night stage),
  and both pets live on the page itself.
- Pixel chameleon is a proper pet (`pets/chameleon/petpack.json`,
  `renderer: 'pixel'`): mount it with `mount({ pet: 'chameleon' })` or
  `data-pawge-pet="chameleon"`, import it from
  `@pawge/pawge/pets/chameleon`. `mount()` with no `pet` defaults to the
  bookmark sprite.

## 0.1.7 — 2026-12-13

- Relicensed from FSL-1.1-ALv2 to Apache-2.0. Earlier releases remain
  under FSL-1.1-ALv2 (each converting to Apache-2.0 two years after
  publication, as before).

## 0.1.6 — 2026-12-12

- Offscreen hard deadline: if the pet stays out of view for 3 seconds it
  now returns regardless of soft guards (scroll startle, platform edge
  traversal, jump approach). Fixes a case where crossing a wide platform
  at walking speed left the pet offscreen for ~13 seconds. Form focus,
  modal yielding and sleep still exempt the return.

## 0.1.5 — 2026-12-11

- Climb fix: a platform flush with the viewport edge could send the pet
  to an unreachable wall foothold and leave it standing still. Wall
  footholds must now be reachable (otherwise the other side is used),
  and a transit watchdog recovers any stuck jump/climb/leaving state
  after 4 seconds without progress.

## 0.1.4 — 2026-12-11

- Scroll-follow fix: on long pages the pet now returns to view within
  about 3 seconds when continuous scrolling leaves it behind (previously
  up to 6.5 seconds).

## 0.1.3 — 2026-12-11

- Privacy fix: cover_eyes now persists through the whole escape walk
  when a password/payment field is focused — no mid-way peek.
- Pet packs now carry `formatVersion: 1`; the validator enforces it.
- npm metadata: homepage points to the live demo, richer keywords,
  package README lists features.

## 0.1.2 — 2026-12-11

- Visit diversity: no more two-platform A-B-A-B loops; the pet explores
  more platform kinds across the page.
- Slow-scroll return: if its platform scrolls out of view, the pet
  returns to a visible platform or the ground instead of disappearing.
- Presence and feedback: the demo pet spawns in view on a hero platform,
  clicking it gets a friendly turn-and-hop response, and fast scrolling
  visibly startles it.
- WordPress plugin zip now attaches to every GitHub Release
  automatically.

## 0.1.1 — 2026-12-11

- Fix `@pawge/svelte` source entry importing the unpublished bare name
  `pawge`; it now imports `@pawge/pawge`.
- `data-pawge-zone` containers now register as forbidden zones on their
  own: payment/password/captcha zones trigger the privacy manners,
  ordinary zones trigger yielding, even with no standard input inside.
- Type declarations completed (platform kinds, brain states, brain
  decision provider); `spawn` object options all take effect.
- Release automation hardened: rerunnable publish, tag/version check,
  exact changelog extraction.
- Documentation corrections across the guide, specs, and package
  READMEs.

## 0.1.0 — 2026-12-11

First public release.

- `@pawge/pawge` — core library: page perception (headings, buttons,
  links, images, cards become platforms), physics, and a rule-based
  behaviour brain with circadian sleep, visit diversity, visible
  yielding, and privacy manners (covers its eyes at
  password/payment/captcha fields).
- Bookmark paper-spirit pet bundled as the default pet pack; pet
  appearance is fully decoupled from the core (`.petpack.json` pure-data
  packs).
- Framework adapters: `@pawge/react`, `@pawge/vue`, `@pawge/svelte`,
  `@pawge/angular`. Script-tag form via unpkg/jsDelivr, zero
  dependencies, fully offline.
- Demo site at https://muquew.github.io/pawge/ and Studio debug console
  at https://muquew.github.io/pawge/apps/studio/
- Bilingual docs (English / 简体中文): README and integration guide.
