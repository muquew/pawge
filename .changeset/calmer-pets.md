---
"@pawge/vocab": minor
"@pawge/contracts": minor
"@pawge/core": minor
"@pawge/kit-brain": minor
"@pawge/kit-motion": patch
"@pawge/kit-skills": patch
"@pawge/pet-bookmark": minor
"@pawge/pet-chameleon": minor
---

Calmer pets. They keep the reader company; they no longer keep moving:

- After a walk, a trick or a greeting a pet stays put for 25-55 s (`LifeMindConfig.pauseSec`), and it changes its resting pose every 12-20 s instead of every 3-5 s.
- Pets take turns: while one walks or performs (`PetPeerInfo.performing`), and for a few seconds after, the others stay where they are.
- Tricks of their own are at least 150 s apart (`normal`), 420 s (`rare`) or 45 s (`lively`). Tricks that answer the visitor (the pointer resting beside it, a section just read, coming back to the tab) have an allowance of their own: 60 s, 180 s or 20 s (`REACTION_MIN_INTERVAL_SEC`). A trick that ends before it gets where it was going uses up neither.
- A pet that arrives before the page has been scanned appears straight on its perch once there is one, instead of leaping up from the bottom of the window; with content to stand on, it no longer starts on the window's bottom edge.
- Small talk is at most one bubble every 25 s for the whole page. What a pet answers when touched or called is not held back. Trick names are no longer shown unless switched on in the menu; switched on, they are always shown (`bubble.show({ asked: true })`).
- Strolling is always at walking pace, and a pet scaled up no longer looks like it is running when it walks.
- The chameleon breathes once every 2.5 s; both pets fidget about a third as often.
- A pet that dozes off on its own sleeps for at least 4 minutes, and once up it stays up for at least 5 (`OWN_SLEEP_SEC`, `OWN_AWAKE_SEC`). In the drowsy hours of the morning and evening it used to fall asleep and wake again every few seconds.
- Asked to catch a pointer that is far off, the chameleon goes over to it first instead of shooting its tongue across the page.
