---
"@pawge/contracts": patch
"@pawge/core": patch
"@pawge/kit-brain": patch
"@pawge/kit-motion": patch
"@pawge/kit-skills": patch
"@pawge/perception": patch
"@pawge/stage": patch
"@pawge/pet-bookmark": patch
"@pawge/pet-chameleon": patch
---

- Pets only stand on edges people can see, on any site and without markers. Perception now works out the colours just
  outside and just inside an element's top edge and keeps the stretches where they differ. White boxes on white, fully
  transparent shadows and borders, gradient-filled titles, art on a transparent background, sections that share a colour
  with the one above and cards hidden under an overlay are no longer ledges, walls or things to hide behind. Dividers
  (`<hr>`, thin bars) now are ledges.
- Art whose content can't be known from styles (transparent PNG or SVG, canvas, iframe) is reported with `perch: 'never'`
  unless it has a frame. Bodies and bubbles keep off it.
- `PageSnapshot.platforms[].framed` says whether a block has a visible box or is only words.
- Colours written as `oklch()`, `oklab()`, `lab()`, `lch()` and `color()` are understood, and percentage corner radii
  are measured against the element.
- Pages without a doctype report the window's height as the viewport, not the whole page's.
- Speech bubbles keep off sticky headers.
- With no clear ledge in view, the official pets hop up from below and stand on the window's bottom edge where no words
  are, instead of staying away until you scroll. If even that edge is all words they accept a ledge where the body
  crosses a card's border but still covers no text, and otherwise wait off screen. On first opening such a page one pet
  shows itself where it covers the least.
- A pet that finds out, once the page has been read, that its ledge is under a line of text moves off it.
- Pets no longer chase a place that has been scrolled out of the window.
- `PageSnapshot.platforms[].lines`: a paragraph's short last line is reported on its own, so the space after it is free.
- Icon-only buttons and links count as something not to stand in front of.
- Phone pages wider than the screen, and the on-screen keyboard: the pets' floor is the bottom of what you can see
  (`PageSnapshot.viewport.top` / `bottom`), not of the larger layout viewport.
- Small elements a site names as a target are found even when they are too small to stand on.
- A line with a `{verb}` placeholder is never spoken with the placeholder showing.
