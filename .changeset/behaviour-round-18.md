---
"@pawge/contracts": patch
"@pawge/kit-motion": patch
"@pawge/kit-skills": patch
"@pawge/perception": patch
"@pawge/pet-bookmark": patch
"@pawge/pet-chameleon": patch
---

- Perception no longer reports a block you can't see as a ledge: an empty paragraph waiting for a message, a list item
  that only wraps other blocks. A paragraph too long to measure word by word, or a button drawn with a pseudo-element,
  now counts as text (bodies keep off it) instead of something to stand on.
- A pet whose card slides behind a second sticky bar under the page header counts as hidden and comes back into view.
  It used to stay behind that bar.
- A skill the visitor asks for on a page packed with text now happens: when no ledge near the target is clear of words,
  the pet covers a few for a moment (`navigateToPlatform(…, { overContent: true })`, `goToStand` in kit-skills). What a
  pet does on its own still never covers words.
- A pet carried off screen at the top of a page with no clear ledge comes back after four seconds. It used to wait for
  the visitor to scroll.
- The Bookmark Sprite's page turn ends on its feet; it no longer spins back through the card into the next pose.
