---
"@pawge/perception": minor
"@pawge/kit-motion": minor
"@pawge/kit-skills": minor
"@pawge/pet-bookmark": patch
"@pawge/pet-chameleon": patch
---

Words with no box round them are never a floor, big or small (`PlatformInfo.ledge` is gone): a pet stands only on
things with a visible edge. They still count as words its body and bubbles keep off.

Scrolling never leaves a pet hanging out of sight. A jump of the page (wheel, keyboard, an in-page link) leaves it at
the spot on screen where it was and lets it drop from there (new `dropOnJumpScroll` param, on by default). A card it
stands on, or a wall it climbs, carried below the window's bottom puts it on the window's bottom edge, from where it
walks back; a free fall skips a surface right at the bottom edge.

The pet's own "right-click me" hint waits while a skill plays and for 4 s after (`HINT_AFTER_SKILL_SEC`), so it no
longer cuts into a demo. `pluck` takes `onReturn`: the chameleon's tongue pushes the juggled letter back home instead of
it floating back alone. Asked to catch a pointer far up or down the page, the chameleon first goes to the stand nearest
it and, asked by the visitor, its tongue reaches the whole way. The bookmark's stamp lands in the blank after the last
line on the side it stands, and its highlighter waits until its ribbon can reach the line.
