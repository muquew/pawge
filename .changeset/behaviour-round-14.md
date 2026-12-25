---
"@pawge/kit-motion": minor
---

While the page scrolls, a pet standing on something rides along with it, like standing on paper: it no longer lets go
and falls across the screen, even when the page carries it behind a sticky header or off an edge (new
`scrollSettleSec` param, 0.25 s by default; 0 restores the old handling). Once the page has settled, a pet that is only
partly in view walks or leaps to a stand it can see, and one carried out of view comes back from the edge it left by:
it drops from behind the header, leaps up from the bottom, or jumps in from the side, never appearing in mid-air. Two
pets coming back together arrive a moment apart and avoid a spot the other already holds. It comes back after 0.8 s
(`offscreenReturnSec`, was 1.2 s).

Official pets, which don't treat the window's edges as a path (`climbViewportWalls: false`), use the window's bottom
edge only for a moment. A pet dropped over empty space bounces off it straight onto a card it can reach. One that
lands there anyway leaps back onto the page within 0.3 s instead of walking along the edge.
