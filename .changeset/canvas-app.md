---
"@pawge/contracts": minor
"@pawge/core": patch
"@pawge/kit-motion": patch
"@pawge/kit-skills": patch
"@pawge/perception": patch
"@pawge/testkit": minor
---

- On a page with a toolbar over one big canvas (a drawing, sheet or map app) the pet stays in the window. The canvas was
  kept clear of, which left nowhere to stand, so the pet waited below the bottom edge for good. Now, when a picture that
  can't be scrolled away leaves too little room in the window for the pets on the page, they stand on the window's bottom
  edge in front of it. With enough free room elsewhere (cards, a side panel) they still keep clear of the picture.
- `PageSnapshot.backdrops` lists those pictures. It is optional: snapshots written by hand can leave it out.
