---
"@pawge/contracts": patch
"@pawge/core": patch
"@pawge/kit-brain": patch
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
  the window's bottom edge too) and follows once if the page scrolls on meanwhile; it gives up when the words have gone
  out of its ribbon's reach. Before, it stood where it was, found the spot out of reach and gave up. One seal to a
  section, and every other answer at the most, so that the highlighter and the lens get their turn; those no longer set
  out for words they cannot reach either. What it does of its own accord for someone reading it does in silence: the
  lines come when you ask for the trick. Asked for a stamp without saying where, it stamps the blank at the end of a
  section, not a heading.
- `ReaderWatch.sectionsRead(snapshot)` replaces `sectionPassed`, `consume('section')` and `sectionEnd()`: the last block of
  every section on screen that the reader has read to the end; dividers, and the card a section sits in, aside. The last
  section of a page counts too, with no heading below it. A last line behind a sticky header or a tab bar is not on
  screen. `READ_SECTION_MIN_MS` is now how long that line has been on screen. `sectionEnd(snapshot)`,
  `isWritten(platform)` and `inPlainSight(snapshot, rect)` are new exports.
- `SkillDefinition.answersEvent`: for a skill that answers something the visitor did (went to another page of the site, came
  back to the tab) rather than a pause in reading. It is not held back by a highlight drawn half a minute ago; the
  Bookmark Sprite's page turn and dog-ear use it.
- Asked for a trick while it waits far outside the window, or for the chameleon's camouflage while it is in the air, a pet
  does it instead of saying it found nowhere to. `director.emitCue` without a target brings a pet out from behind its card
  before it waves.
- A trick asked for while the pet hides behind a card starts once it is out and standing. The part of a body hidden behind
  the card it peeks from takes no clicks, right clicks included (`PetModule.isBehindAt`).
- `LocomotionSnapshot.scale`: how large the pet is shown, for skills that work out where they can stand and reach.
- A pet does not start a trick on a whim when the skill scores under `HABIT_SCORE` (0.05): a skill can say "ask me and I
  will, but by myself I would not get there".
- testkit: `SimPage` offers its cards to hide behind and scrolls `lines`; `createSimStage({ scale })` shows pets at
  another size; `describeBehaviourConformance` also runs every
  event while the pet leaps behind a card and while it hides there, and fails on a pet that never comes out (`hides: true`
  says it must hide in the first place).
