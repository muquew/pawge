# Sheepdog art credits

The sheepdog is made from the dog in **DOGWALK**, a game by Blender Studio. Thank you to everyone who made it, and for giving it away.

| | |
|---|---|
| Author | (CC) Blender Foundation \| [studio.blender.org](https://studio.blender.org) |
| Work | The dog's model, texture and animation clips from DOGWALK |
| License | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/): free to use, change and share, also commercially, as long as the author is named and changes are pointed out |
| Copied from | https://github.com/nikitalita/DOGWALK, a copy of the game's project: `assets/char/chocomel` and the `chocomel` clips in `animations` |

`src/art/model-data.ts` holds the result, and is under the same CC BY 4.0 license. The code in this package is Apache-2.0.
Blender Studio has not endorsed Pawge. Its logos and the game's name are not part of the pet.

## What we changed

The scripts are in [`build/`](build/).

- The model is one mesh with fewer bones and a smaller texture.
- We picked some of the clips, cut them, thinned out their keys and kept the dog in one place. Lying down and getting up
  are the waking clip, played backwards or at another speed.
- The mouth is closed in every clip, and opens again when the dog is happy.
- The clips hold each pose for a moment, like puppet film. We fill in the way from pose to pose, so the dog moves smoothly.
- New: standing quietly, hanging by the scruff, being dizzy, the wagging tail, and the expressions (head, ears, fringe and tail).
