---
'@pawge/kit-motion': patch
'@pawge/kit-skills': patch
'@pawge/dom-sandbox': patch
'@pawge/perception': patch
'@pawge/pet-bookmark': patch
'@pawge/pet-chameleon': patch
---

Skill demos play out where they were asked for, and the bookmark sprite's reading pose reads as reading.

- A pet standing on the window's bottom edge that is asked to go somewhere it can't reach from there sinks out through the bottom edge and lands on the target. It no longer performs from the edge, far from what it was asked to perform on. This applies to pets that don't climb the viewport's sides.
- Walking under the sticky page header now gives up after 1.2 s instead of 2.5 s.
- `glideTo` can glide across the card the pet already stands on, when the goal is at least two body heights away.
- Lifting a picture (a badge `<img>` or inline SVG) clones it instead of repainting it on the canvas. A repaint left the original's place empty and drew nothing in its mouth.
- `lift` takes `hold: 'at'` and `heldScale`, so a small thing can be carried in the mouth rather than balanced on the head.
- After a visitor's requested skill ends, the pet's own skills wait 12 s (`AUTO_AFTER_USER_SEC`). The pointer resting on the Play button no longer sets off another trick right away.
- A finger lifting off a touch screen no longer counts as a pointer resting on the page.
- Stamps can be given a size (`radiusPx`).
- Bookmark sprite:
  - When reading, it rests its chin on one hand. The other hand runs along the line at its feet.
  - Its seal lands in the blank after a paragraph's last line.
  - Its paper plane flies even when it already stands on the card.
- Chameleon:
  - Asked to catch a pointer drawn on the page, it comes within reach and catches that pointer.
  - It carries a badge in its mouth and walks it back before putting it down.
  - It plucks a heading's first letter from that end of the line.
