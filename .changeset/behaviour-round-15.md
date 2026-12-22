---
"@pawge/kit-motion": minor
---

Pets keep their footing when the page moves under them:

- A jump belongs to the page, not the screen: scroll while a pet is in the air and its whole arc moves with the stand it
  is heading for, so it still lands there. If that stand disappears mid-jump, the pet lands on whatever is below.
- A pet standing inside a clipped box (`overflow: hidden`) that slides up to a sticky header rides along with it, instead
  of being treated as having stepped off and falling down the screen.
- Pets that don't treat the window's edges as a path (`climbViewportWalls: false`, both official pets) no longer rest on
  the window's bottom edge. When their stand scrolls out below, they go with it and jump back once there is somewhere to
  stand. Only a pet with nothing else in view (just dropped or just arrived) waits on the edge until something scrolls in.
- Coming back from behind the header, a pet picks a stand near the header or one it can reach from the side or from
  below. A drop of more than about a third of the window is the last resort.
