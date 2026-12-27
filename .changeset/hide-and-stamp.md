---
"@pawge/contracts": patch
"@pawge/kit-motion": patch
"@pawge/kit-skills": patch
"@pawge/testkit": patch
"@pawge/pet-bookmark": patch
"@pawge/pet-chameleon": patch
---

- The Pixel Chameleon really hides behind cards now. It leaps in behind one, stays down for a moment, then looks out over
  the top edge with its casque and eyes; done watching, it gets up on the card, or leaps out from behind it when there is
  no room up there. Only the head needs space above the card, so most pages with cards will do, phones included. Before,
  it needed another ledge running behind the card, which ordinary pages do not have.
- `MotionLocomotionOptions.peekOver` turns this on for any pet (how deep it ducks, how much of its 'peek' pose shows).
  Without it `enterPeek` works as before. `LocomotionSnapshot.bodyClip` also covers a body ducked behind an edge.
- A pet that cannot get to the card it picked goes to the nearest one it can get to. The time it watches for starts once
  it is there.
- Of its own accord the Bookmark Sprite only sets out to stamp the end of a section it can get to, walks up to it (along
  the window's bottom edge too) and follows once if the page scrolls on meanwhile. Before, it stood where it was, found
  the spot out of reach and gave up. One seal to a section, and no line said over it unless you asked for the stamp. It no
  longer spends its turn on a highlight or a lens it cannot reach either.
- `ReaderWatch.sectionsRead(snapshot)` replaces `sectionPassed`, `consume('section')` and `sectionEnd()`: the last block of
  every section on screen that the reader has read to the end, dividers aside. `READ_SECTION_MIN_MS` is now how long that block has been on
  screen.
- A trick asked for while the pet hides behind a card starts once it is out and standing. The part of a body hidden behind
  the card it peeks from takes no clicks.
- testkit: `SimPage` offers its cards to hide behind and scrolls `lines`; `describeBehaviourConformance` also runs every
  event while the pet leaps behind a card and while it hides there, and fails on a pet that never comes out (`hides: true`
  says it must hide in the first place).
