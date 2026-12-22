---
"@pawge/contracts": patch
"@pawge/core": patch
"@pawge/kit-brain": patch
"@pawge/kit-motion": patch
"@pawge/kit-skills": patch
"@pawge/perception": patch
"@pawge/stage": patch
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
- On a page where words fill the whole screen, down to its bottom edge, pets wait off screen until there is room. They
  used to stand on top of each other in the middle of the bottom edge and never move.
