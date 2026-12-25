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
- Tricks of their own are at least 150 s apart (`normal`), 420 s (`rare`) or 45 s (`lively`).
- Small talk is at most one bubble every 25 s for the whole page. What a pet answers when touched or called is not held back. Trick names are no longer shown unless switched on in the menu.
- Strolling is always at walking pace, and a pet scaled up no longer looks like it is running when it walks.
- The chameleon breathes once every 2.5 s; both pets fidget about a third as often.
