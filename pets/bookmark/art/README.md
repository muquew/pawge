# Bookmark Sprite art

The Bookmark Sprite is Pawge's own character. Every piece in this folder is cut from its original design sheets,
which live on the `main` branch at commit `d579882`:

| Sheet on `main` | Pieces cut from it |
| --- | --- |
| `pets/bookmark/design/02-parts.webp` | `parts/`: body, both arms, both legs, the paper clip and the silk ribbon |
| `pets/bookmark/design/03-expressions.webp` | `face/`: eyes and mouth of the ten drawn faces |

Nothing here is redrawn. The pieces keep the sheets' own pixels; cutting them out only turned the sheet background
transparent, filled from the frame edges so the paper inside stays opaque, and closed the few outline gaps where a
piece touched its neighbour on the sheet. One piece is derived: `parts/body-back.png` is the body mirrored and toned
a little darker, for when the sprite turns its back.

`face/offsets.json` records where each eye and mouth layer sat on its card of the expression sheet, so the runtime
puts them back in the same place on the body.

## Into the runtime

`pack.mjs` lays every PNG into one WebP atlas and writes it, inlined, to `src/art/atlas.ts`. Run it after changing
any image here:

```sh
node pets/bookmark/art/pack.mjs
```

`src/art/cutout.ts` draws the sprite from that atlas as a paper puppet: the body bends at its fold, turns by
narrowing like a card, and shows its back past a quarter turn; arms, legs and clip hang from fixed points on the
body; the face is swapped layer by layer; the ribbon is a physics chain drawn in strips. On dark pages a pale
outline is drawn under the whole figure so it stays readable. `src/art/poses.ts` holds the poses.

## License

[Apache-2.0](../../../LICENSE), like the rest of Pawge.
