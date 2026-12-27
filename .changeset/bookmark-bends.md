---
"@pawge/kit-render-2d": minor
"@pawge/pet-bookmark": minor
"@pawge/studio": patch
---

- The Bookmark Sprite is drawn a new way. It used to be rigid pieces cut from its design sheets; now its body, limbs,
  clip and ribbon are outlines traced from those sheets, so the paper bends, the arms and legs have elbows and knees,
  it walks side-on with its feet planted on the ground, and it turns through its front to face the other way. Every
  pose is animated afresh; its look, its skills and its size stay as they were.
- Its pictures no longer ship inside the script, so the one-line script is about 40 KB smaller (compressed, 218 KB).
- Its art needs no decoding any more: `createBookmarkBody` replaces `createBookmarkCutoutBody`, and
  `whenBookmarkArtReady` and `bookmarkArtDecoded` are gone.
- `VectorBody` takes an optional `step(dt, state, scale)`, called once per frame before drawing, for anything on the
  body that swings on a spring of its own.
- A hanging chain (ribbon, tail) is drawn from exactly where it is tied. In quick moves such as a jump it used to
  trail a few pixels behind and show a gap.
