---
"@pawge/contracts": minor
"@pawge/core": minor
"@pawge/dom-sandbox": patch
"@pawge/kit-brain": minor
"@pawge/kit-motion": minor
"@pawge/kit-render-2d": minor
"@pawge/kit-skills": minor
"@pawge/testkit": patch
"@pawge/pet-bookmark": minor
"@pawge/pet-chameleon": minor
---

- The Pixel Chameleon's six tricks last as long as the Bookmark Sprite's. It tugs a button three times, harder each
  time, and the button leans after the tongue until it slips off; it bounces a letter on its head and admires it before
  pushing it home; it strolls off with a badge held in front of its mouth and brings it back; it swings by its tail under
  a card and climbs back up; it takes aim at the pointer, snaps at it and chews on nothing. A badge that won't come off
  (a real button) it lets go of, with a shrug.
- The Bookmark Sprite's tricks are redrawn: it folds into the plane crease by crease and unfolds the same way, its ribbon
  carries the seal and the pen, it holds its own magnifier, and it smooths the corner it folded. New lines and sounds go
  with them. On its own it draws one highlight to a screenful, so the seal and the magnifier get their turn.
- Both pets answer you better. Stroking makes them close their eyes and smile for as long as you do it, without getting
  up if they are sitting, reading or asleep, and with a purr. A tap gets a look, more taps a cross face, then their back. Thrown hard, a
  pet flies the way you threw it, is dizzy on the spot, then puts itself straight. After any of these it takes a moment before it
  gets on with its day.
- A pet greets you first and only then says how to play with it, once to a page, and not while a dialog is open. It
  knows you again when you come back some hours or days later: times in its memory are now real dates (older memories
  count as just now).
- Hanging by its tail, the chameleon has the curl of it round the card's edge. Sitting, it breathes instead of panting;
  dizzy, its eyes are crosses; on a white card its eyes still show. The paper plane takes off the way it aims.
- The bookmark never opens an eye while it covers them for a password.
- For authors: `ModularPetConfig.poseSec` (poses that always play to the end) and `touchSounds`; `gestures` in
  `createLifeMind`; `RoutineBeat.holdSec` and `poseBeat`; an optional `PetWorld.clock.wallNow()`; `tilt({ hold, toward, onMove })`,
  `pluck({ onCatch, restSec, onRest, toss })`, `magnify({ fromHand })` and `strokeAt` in `@pawge/kit-skills`; `hangDropRatio`
  and `glideFacing` in `@pawge/kit-motion`; `apart` for a fixed colour in a pixel pack. A pet with both
  `line.hello.first` and `line.hint.first` introduces itself; the page's own hint is then only a fallback after 20
  seconds.
- A pet sent to a card far below the window no longer hops off its bottom edge and back without end. A trick asked for on something that has scrolled away ends there instead of hopping off the bottom of the window and
  back. Two pets squeezed together no longer fidget back and forth. A letter or badge no longer blinks as a pet takes it. A ribbon moves with its pet when the page is laid out anew.
- Asked for a trick on something in a card that holds nothing else but words, the chameleon goes to the top edge of that
  card. It used to look for a stand among the words, find none, and say that it couldn't reach. The wait for a box that has
  only just come on screen now covers every box with a frame.
- A pet asked for a trick no longer gives up because the other pet stands between it and the thing: it hops over the other
  pet's head and walks on.
- A pet no longer spends its first hello where the page's words leave no room for the bubble, which left the visitor with
  two silent pets: the one with room above its head speaks, and if neither has any, one steps aside to where it fits.
  They greet you before they wave at each other. A mind can ask with the optional `roomToSpeak(key, x)`.
- The Bookmark Sprite's speech bubble stays above its paper clip (`VectorBody.crown` for bodies whose head is taller than their box).
- The Bookmark Sprite folds the corner of cards with an edge to them only: words without a box have no corner, and no top to stand on beside it.
