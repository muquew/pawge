# Chameleon art credits

The chameleon is Pixel Frog's chameleon from **Pixel Adventure 2**.

| | |
|---|---|
| Author | Pixel Frog |
| Pack | Pixel Adventure 2, https://pixelfrog-assets.itch.io/pixel-adventure-2 |
| License | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/): free to use, modify and redistribute, also commercially, no attribution required |
| File | `assets/Enemies/Chameleon/spritesheet.png` (36 frames, 84×38 each: hit 0–4, run 5–12, tongue 13–22, idle 23–35, facing left) |
| Copied from | https://github.com/skaarj1989/PixelAdventure at commit `077f683`, which ships the pack's files with credit to Pixel Frog |

`pa2-chameleon.png` in this folder is that sheet, unchanged.

## What we changed

- `src/art/pa2-frames.ts` holds the frames we use as text grids, mirrored to face right and cropped to the body.
- `src/art/sprite.ts` builds every pose from them with pixel edits of the original art: squash and stretch rows,
  hops, the head-down climb and hang, the tail hooked overhead, sitting and lying, and the eyes lifted into
  overlays so they can look around and change expression.
- The fixed colours follow the camouflage like the palette tokens do, so the whole sprite turns to the colour
  it hides on.

The pack costs from USD 5 on itch.io. The license doesn't ask for it, but buying a copy supports the author.
