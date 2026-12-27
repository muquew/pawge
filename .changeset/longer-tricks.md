---
"@pawge/contracts": minor
"@pawge/kit-motion": minor
"@pawge/kit-skills": patch
"@pawge/pet-bookmark": minor
---

- The Bookmark Sprite's tricks last longer. As a paper plane it stays up for about six seconds: a loop, a turn round the
  page, then down onto the card. It reads a section over before it stamps it, holds the dog-ear longer, draws its
  highlight and moves its magnifier more slowly, and does two somersaults when you ask for one. Seals and highlighted
  lines stay for 16 seconds.
- The plane points the way it flies and is seen turning round at either end. With reduced motion on it glides straight
  over, as before.
- `glideTo` takes an optional `airSec`: how long to stay in the air. Where that is longer than the glide itself, it flies
  a round over the page first, inside the window; where there is no room for one, it glides straight over.
- A glide that is cut short ends there: a new move command, or a trick that is stopped midway, lets the pet drop instead
  of flying the rest of the route. Locomotion adapters may offer `endGlide()` for this; the skill runner calls it when it
  stops a trick.
- If the page moves while the plane is up (you scroll the card right under the header, a line appears above it, the card
  itself keeps moving), it still comes down on the card. It no longer flies through it to the bottom of the window or
  hangs in the air.
