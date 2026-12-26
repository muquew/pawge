---
"@pawge/vocab": minor
"@pawge/contracts": minor
"@pawge/testkit": minor
"@pawge/kit-motion": minor
"@pawge/kit-skills": minor
"@pawge/kit-brain": minor
"@pawge/kit-render-2d": patch
"@pawge/perception": patch
"@pawge/pet-bookmark": patch
"@pawge/pet-chameleon": patch
"create-pawge-pet": patch
---

Whatever happens around a pet, what it does next makes sense.

- A sleeping pet keeps its bed. Scrolling, resizing the window, content inserted above, a re-rendered node or an inner scroller all carry it along with the block it sleeps on; it no longer leaves for another place in its sleep. If the bed itself goes, it wakes with a start and then falls. If the visitor has been reading further down for a minute, it wakes, comes along and stays awake.
- A pet always wakes before it moves: it opens its eyes, or has its stretch, where it lies, and only then goes where it was called, does its trick or makes room. When it follows a visitor who read on, two sleepers do not leave at the same moment.
- A pet that was woken, by anything, stays awake for at least two minutes; naps count. At night it used to doze off again in each new place.
- Pets leave a sleeping peer alone: no greeting, no visiting.
- Motion no longer moves a pet that is performing. A trick stops when the ground goes, or when it has been out of view for a second, instead of carrying on to nobody. Asked for a trick on the way somewhere, a pet stops first; still in the air or on a wall when the show should start, it lands and then performs.
- A pose always matches what the body is doing: no sitting or lying in mid-air, no sliding while seated, no closed eyes on a walk, no hints from a sleeper.
- Standing pets keep their place when the window is resized or the page reflows. Scrolling never startles a pet and never drops it down most of the window: it goes out with the block it stands on and comes back over the edge it left by. This now holds inside inner scrollers too (chat windows, app shells), under sticky headers and behind bottom bars.
- A block whose top edge is behind a sticky header, a bottom bar or a dialog no longer vanishes from the page snapshot, which used to drop whoever stood or slept on it.
- Told to sleep, a pet lies down at once instead of standing around first. With reduced motion it sits with its eyes open and sleeps when it is tired.
- Pets that use the window as their desk (the default for new pets) climb a low step from where they stand instead of sinking below the floor first, walk to the foot of a wall without doubling back, and no longer slide off or shuffle beside a peer at the window's edge.
- The chameleon swings round to its tail-hang instead of popping there in one frame; the bookmark no longer shuffles back and forth before a trick when it is already in place, stands still while it draws a highlight, and lands its paper plane where it can be seen.

For pet authors: `describeBehaviourConformance` runs a pet through all of this on a simulated page (`createSimStage`, `SimPage`) and fails on any senseless move (`behaviourFaults`); new pets from `create-pawge-pet` include it. Motion adapters may implement `LocomotionAdapter.setComposure` and report `lying`, `disturbed` and `bodyClip` (all optional; `createModularPet` covers adapters without them). `STILL_POSES` lists the poses that only make sense while staying put.
