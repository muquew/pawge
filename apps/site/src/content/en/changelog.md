## 1.0.0 (unreleased)

The first public release of Pawge after a ground-up rewrite. When 1.0 ships, the previous `@pawge/pawge` package and the old framework adapters will be deprecated in favour of `@pawge/sdk`.

**Pets**

- Bookmark Sprite: an off-white paper body with a silver paper clip and a coral ribbon, animated as a paper puppet whose body, limbs, ribbon and ten faces are cut from its design sheets. A studious reading companion whose signature skills include folding card corners, plucking and juggling heading letters, highlighting and stamping what you read.
- Pixel Chameleon: Pixel Frog’s sprite from Pixel Adventure 2 (CC0), with the missing poses edited from its frames; when it hides, the whole sprite takes the colour underfoot. A curious explorer whose signature skills include colour-matched camouflage, tongue-pulling buttons and shedding its skin on a ledge.
- The two pets sit together, greet each other and have a special welcome after a long time apart. Pets can be hot-swapped atomically without a reload.

**Integration**

- `@pawge/sdk`: ESM, a single `data-*` script tag (with both official pets inlined, suited to strict-CSP sites), React / Vue / Svelte components and the `<pawge-companion>` web component. Server-side rendering outputs nothing.
- The `PawgeDirector` orchestration API, an event table, diagnostics fields and stable error codes.
- `data-pawge-*` page landmarks, so site owners can tell pets where to play and what to leave alone.

**Experience and safety**

- Eight interaction verbs; every skill has a full effect-depth fallback ladder, and every change to the page is reversible with zero residue.
- A safety verdict no pet can bypass: turning away from sensitive fields, stepping behind dialogs, making room while you type.
- 120 Hz fixed-step physics, path-finding inside nested scroll areas, keeping several pets from overlapping; roaming between same-origin tabs in one browser.
- Procedurally synthesised sound effects, muted by default and quiet whenever the page plays audio or video.
- Zero network traffic, zero `innerHTML`, compatible with strict CSP and Trusted Types; respects `prefers-reduced-motion` and offers a keyboard-reachable menu.

**Browser extension**

- MV3 builds for Chromium, Firefox and Safari (installed in developer mode); your pet follows you between tabs across different sites.
- Minimal permissions, and the code never reads a tab's address or title; per-site rules; a coexistence handshake with a site's own pets.

**Creating pets**

- The pet kits `kit-render-2d`, `kit-render-3d`, `kit-motion`, `kit-brain` and `kit-skills`, plus the `@pawge/testkit` conformance suites.
- Pet Studio and the `create-pawge-pet` scaffold.
