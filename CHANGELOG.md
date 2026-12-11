# Changelog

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
- Documentation corrections across the guide, specs, and package READMEs.

## 0.1.0 — 2026-12-11

First public release.

- `@pawge/pawge` — core library: page perception (headings, buttons, links,
  images, cards become platforms), physics, and a rule-based behaviour brain
  with circadian sleep, visit diversity, visible yielding, and privacy
  manners (covers its eyes at password/payment/captcha fields).
- Bookmark paper-spirit pet bundled as the default pet pack; pet appearance
  is fully decoupled from the core (`.petpack.json` pure-data packs).
- Framework adapters: `@pawge/react`, `@pawge/vue`, `@pawge/svelte`,
  `@pawge/angular`. Script-tag form via unpkg/jsDelivr, zero dependencies,
  fully offline.
- Demo site at https://muquew.github.io/pawge/ and Studio debug console at
  https://muquew.github.io/pawge/apps/studio/
- Bilingual docs (English / 简体中文): README and integration guide.
