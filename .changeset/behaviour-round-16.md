---
"@pawge/kit-motion": minor
"@pawge/kit-skills": minor
"@pawge/contracts": minor
"@pawge/perception": minor
"@pawge/pet-chameleon": minor
---

However you put a pet down, it stays with you, and a trick either happens or says it didn't:

- Pets that don't treat the window's edges as a path (`climbViewportWalls: false`, both official pets) never drop out of
  the window when a visitor lets go of them. With nothing underneath they go straight to the nearest spot, or bounce off
  the bottom edge to one however far it is, or as a last resort wait on the edge itself.
- Let go on a card's title and the pet hops onto the line beside it instead of falling through the text into the next card.
- A pet that arrives before the page has been scanned, on a screen that turns out to be all text, finds a place on it
  instead of waiting out of sight for good.
- A named target that is in view but beyond an ordinary leap is leapt to instead of refused.
- New `SkillDefinition.leavesTarget`: the skill steps off its target before touching it, so it can be cast on the very
  thing the pet is standing on. The chameleon's tongue tricks and Badge Heist use it.
- A skill that ends while still on its way (it couldn't reach its target) is reported as interrupted, not complete.
- New optional `PageSnapshot.scrollY`. When the page jumps a long way at once (an in-page link, back to top), the pet
  leaves with the part of the page it stood on and comes back in, instead of dropping on the spot onto the new heading.
