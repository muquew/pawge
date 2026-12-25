---
"@pawge/kit-motion": minor
"@pawge/perception": minor
"@pawge/core": patch
---

Pets follow the page when its layout moves, and arrive on it cleanly:

- Perception notices layout shifts. When something above opens, loads or is inserted, everything below moves without
  changing size, and no observer reports it. Pets used to keep standing where the card had been; now the positions of
  everything near the viewport are measured again, whatever caused the shift.
- After a reload, Back or a link into the middle of a page, pets that don't treat the window's edges as a path
  (`climbViewportWalls: false`) come straight in from the side onto a real ledge. They no longer appear for a moment at a
  spawn point or walk in along the window's bottom edge, and two arriving together take turns.
- In the middle of a page they wait out of sight rather than stand on the text being read; at the top of a page they
  still show up whatever is there.
- A pet choosing its own place never picks one on top of another pet.
- Let go over a paragraph with nowhere clear right below, a pet takes the nearest clear ledge instead of covering words.
