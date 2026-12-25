---
'@pawge/kit-motion': patch
---

Pets no longer pile onto each other or stand on nothing for long.

- Released over empty space, a pet lands on the window's bottom edge and makes its own way back onto the page. When no route back works (that stretch of the edge is cut away), it sinks out through the bottom edge at once and lands on the platform it was heading for. It no longer stands there for four seconds, or loops between the edge and offscreen.
- On a slow device, a pet spawned before the page was scanned waits just offscreen and comes in once it can see platforms. If there is still nowhere to stand, it stands on the bottom edge as before.
- On its way somewhere, a pet hops over a peer standing in its path instead of walking through it. When the peer stands on its takeoff spot, it takes off early.
- Coming back on screen, pets pick spots clear of each other, including a peer still in the air. Their return times are staggered a little, so two pets scrolled away together do not land on the same spot.
