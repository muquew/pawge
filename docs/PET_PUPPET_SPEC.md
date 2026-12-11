# Universal Web Pet Puppet Engine & Standard Pet Pack Specification

> **Language & Authority:** This English document is the authoritative specification for Pawge pet packs (`*.petpack.json`) and the puppet engine. A preserved Chinese edition is available at [PET_PUPPET_SPEC.zh-CN.md](./PET_PUPPET_SPEC.zh-CN.md).

---

## 1. Architecture & Responsibility Boundaries

Pawge uses a clean two-layer architecture — **"generic performance engine + pure-data pet pack"**:

1. **Generic Puppet Runtime Engine (`dist/pet-engine.min.js`)**
   - Zero external dependencies. Implements a 14-bone forward-kinematics rig, 2.5D pseudo-turn and depth occlusion switching, Verlet soft-body physics chains (ribbons, tails, or ears with floor clamping), and a three-layer parallel state machine (Body, Expression, Eye).
   - **Performance only, no autonomous decisions:** When to walk, climb, sleep, or yield is orchestrated externally by the page runtime (`PageWalker` + `BehaviourBrain`) or host code via standard APIs.
2. **Standard Pet Pack (`*.petpack.json`)**
   - **One pet = one standalone JSON file** (visual part definitions, bone pivots, soft-chain tuning, expression presets, and supported pose list).
   - Supports pure SVG vector primitives (`path`, `rect`, `circle`, `ellipse`) as well as transparent bitmap sprites (`type: "image"` with `.png` / `.webp` / `.svg`). During packing (`tools/pack/pack.mjs`), local images are inlined as Data URIs for single-file portability.
   - *Note:* Bookmark Sprite (`pets/bookmark/`) is Pawge's built-in reference pet pack, not the Pawge brand itself.
3. **Pawge Studio (`apps/studio/`)**
   - Pet-agnostic inspection workbench. Load any `.petpack.json` to test `80` / `120` / `240` sizes, `light` / `dark` / `color` backdrops, slow-motion and single-frame stepping, live physics/2.5D sliders, reference-sheet overlays, bone pivot inspection, and single-file pack export.

---

## 2. Standard Rig, Coordinates, and 2.5D Occlusion

The origin `(0, 0)` is anchored at the **center of the character's feet on the ground line**, simplifying landing alignment, jump scaling, and horizontal facing flips (`facing: 1 | -1`).

```text
root (overall position, squash/stretch, facing flip)
├── shadow (pose-computed ground shadow parameter { scaleX, opacity }; not drawn by built-in SvgPuppetRenderer)
└── body (unified torso/paper bone: tilt, breathing, sway, 2.5D turn projection)
    ├── legL (left leg; depth-sorted behind/in front during stride)
    ├── legR (right leg; far leg hides at turn=1 idle)
    ├── armL (left arm; switches behind/front draw slot by pose & turn)
    ├── armR (right arm; hides behind torso during 2.5D side turn)
    ├── face (eyes, lids, brows, blush, mouth; parallax & eye convergence with turn)
    ├── clip (top accessory/paperclip; split across clipBack behind & clipFront ahead)
    └── chains.<id>[0..N] (Verlet soft chains anchored to upper-back corner, never over face)
```

### Physical Draw Order & 2.5D Turn (`turn`: `0` .. `1`)

Layers are composited back-to-front in physical depth order:

`clipBack -> chains -> legs (far leg -> near leg; far leg hidden at turn=1 idle) -> back-arm slot -> body -> ribbon knot -> clipFront -> face -> front-arm slot`

As `turn` interpolates from `0` (front-facing) through `0.5` (three-quarter) to `1.0` (side profile), paper thickness narrows cleanly, far-side limbs occlude behind `body`, the far eye compresses and converges toward a single profile eye, and physics chain anchors hug the shifted silhouette edge.

---

## 3. Three-Layer State Machine & Gaze Arbitration

### Layer 1: Body Layer (`PetPuppetEngine.setPose`)

- **Core states:**
  - `stand`: 1D continuous blend driven by `speed` (`0` = subtle breathing idle -> `50` = 3/4 stroll -> `100` = forward-leaning run).
  - `sit`: Seated idle anchored cleanly on the ground line.
  - `sleep`: Calling `setPose('sleep')` or `pet.sleep()` transitions through `sleep_enter` -> `sleep`; calling `pet.wake()` or returning to `stand` plays `sleep_wake` -> `stand`.
  - `drag`: Suspended around the top anchor like a pendulum with stretch and chain inertia.
  - `cover_eyes`: Privacy-yield posture turning away (`turn` + arm shield) when the user focuses a sensitive field (`password` / `payment` / `captcha`).
- **Action & multi-stage poses:** Single-shot and three-stage loops automatically chain `*_enter` -> `*` -> `*_exit` (`groom`, `eat`, `bounce`, `pounce`, plus `jump` -> `fall` -> `land` -> `stand`).
- **Additive layer:** `pet.triggerInteract('pet' | 'poke')` overlays squash/rebound feedback without interrupting the active pose.

### Layer 2: Expression Layer (`PetPuppetEngine.setExpression`)

- Eyelids, brows, pupil scale, and blush blend smoothly (~130ms exponential interpolation) independently of body motion.
- Valid `eyeStyle` values (enforced by [`tools/pack/validate.mjs`](../tools/pack/validate.mjs)):
  - `open` | `closed_sleepy` | `closed_happy` | `dizzy`
- Built-in `mouth` shapes:
  - `smile` | `happy` | `sad` | `surprised` | `angry` | `cat` | `wavy` | `smug` | `thinking` (or custom entries defined under `parts.customMouths`).
- The built-in `bookmark` starter pack ships **11 expressions**: `neutral`, `happy`, `sad`, `angry`, `surprised`, `sleepy`, `shy`, `dizzy`, `smug`, `thinking`, and `content`.

### Layer 3: Eye Layer & Gaze Arbitration (`gazeMode = 'auto'`)

1. **Suppressed (highest priority):** Sleeping poses or closed-eye expressions (`suppressEyes: true`, e.g., `sleepy`, `shy`, `dizzy`, or `cover_eyes`) lock pupils and ignore `triggerBlink()`.
2. **Pose-driven gaze:** Walking/running (`stand` with `speed > 8`) looks forward; `read` scans side-to-side; `look_around` sweeps; `climb` looks upward; `fall` looks down.
3. **Idle cursor tracking:** During idle/sit/wave states, eyes follow `setLook(x, y)` clamped inside an elliptical socket bound.

---

## 4. Standard Pet Pack Schema (`*.petpack.json`)

Validated directly against [`tools/pack/validate.mjs`](../tools/pack/validate.mjs).

### Top-Level Fields

| Field | Required | Type | Validation Rules & Notes |
|---|---|---|---|
| `formatVersion` (currently `1`; the validator rejects other values), `id` | Yes | `string` | Matches `/^[a-z0-9_-]+$/`. Used as filename `<id>.petpack.json` and global pack cache key. |
| `name` | Yes | `string` | Non-empty display name shown in Studio and host UIs. |
| `description` | No | `string` | Short summary of the pet pack. |
| `referenceImage` | No | `string` | Relative path to design sheet for Studio overlay comparison (stripped from production exports by `pack.mjs`). |
| `viewBox` | Yes | `object` | `{ width, height, originX, originY }` — all finite numbers. Ground contact is `(originX, originY)` in SVG space. |
| `palette` | Yes | `object` | Required: `body` (string), `stroke` (string), `strokeWidth` (number). Optional: `bodyShade`, `accent`, `accentDark`, `blush`. Parts can reference tokens such as `$body`, `$bodyShade`, `$stroke`, `$accent`, `$accentDark`, `$foldShade`, `$bodyFlat`. |
| `rig` | Yes | `object` | Required pivots `{ x, y }`: `bodyPivot` (relative to ground origin) and `legLPivot`, `legRPivot`, `armLPivot`, `armRPivot`, `facePivot`, `clipPivot` (relative to `bodyPivot`), plus positive `eyeSpan`. Optional: `bodyHalfWidth`, `eyeY`, `mouthY`, `ribbonSide` (`1` or `-1`). |
| `chains` | No | `object` | Map of chain IDs (`0..N` Verlet chains). Each requires `segments` (`1..12`), `widths` array (`length === segments + 1` if present), `restOffsets` array (`length === segments` if present), plus `segmentLength`, `anchorX`, `anchorY`, `gravity`, `damping`, `windScale`, `waveAmp`, `waveFreq`, `restStiffness`, `fill`, `shade`. |
| `parts` | Yes | `object` | Required non-empty arrays: `body`, `armL`, `armR`, `legL`, `legR`. Optional: `clipBack`, `clipFront`, `customMouths`. Legacy `bodyLower` / `bodyUpper` slots are rejected. Each item is either `{ tag: "path" | "rect" | "circle" | "ellipse", attrs: { ... } }` or `{ type: "image", src: "./sprite.png", x, y, width, height }`. |
| `expressions` | Yes | `array` | Non-empty array of expression presets. Must include an entry with `name: "neutral"`. Duplicate names are rejected. `eyeStyle` must be in `VALID_EYE_STYLES`; `mouth` must match `BUILTIN_MOUTHS` or `parts.customMouths`. |
| `supportedPoses` | No | `string[]` | Non-empty string array that must include `"stand"`. Any pose outside the 35 built-in poses triggers a validator warning indicating runtime registration via `registerPose()` is required. |

### 35 Built-In Poses (`BUILTIN_POSES`)

- **Core & drag:** `stand`, `sit`, `sleep_enter`, `sleep`, `sleep_wake`, `drag`
- **Physics & traversal:** `climb`, `climb_edge`, `climb_hold`, `climb_crest`, `jump`, `fall`, `land`, `toss`
- **Ambient & character:** `peek`, `read`, `yawn_stretch`, `look_around`, `flutter`, `happy_hop`, `startle`, `wave`, `cover_eyes`
- **Multi-stage loops:** `groom_enter`, `groom`, `groom_exit`, `eat_enter`, `eat`, `eat_exit`, `bounce_enter`, `bounce`, `bounce_exit`, `pounce_enter`, `pounce`, `pounce_exit`

### Minimal Valid Example

Copy this minimal pack into `my-pet.petpack.json` and run `node tools/pack/validate.mjs my-pet.petpack.json` — it passes validation as written:

```json
{
  "id": "paper-blob",
  "name": "Paper Blob",
  "viewBox": { "width": 200, "height": 200, "originX": 100, "originY": 176 },
  "palette": {
    "body": "#FEF1E9",
    "stroke": "#3C3633",
    "strokeWidth": 4
  },
  "rig": {
    "bodyPivot": { "x": 0, "y": -30 },
    "legLPivot": { "x": -14, "y": -2 },
    "legRPivot": { "x": 14, "y": -2 },
    "armLPivot": { "x": -30, "y": -44 },
    "armRPivot": { "x": 30, "y": -44 },
    "facePivot": { "x": 0, "y": -72 },
    "clipPivot": { "x": 0, "y": -108 },
    "eyeSpan": 16,
    "mouthY": 12
  },
  "parts": {
    "body": [{ "tag": "rect", "attrs": { "x": -30, "y": -100, "width": 60, "height": 100, "rx": 14, "fill": "$body", "stroke": "$stroke", "stroke-width": 4 } }],
    "armL": [{ "tag": "rect", "attrs": { "x": -8, "y": 0, "width": 10, "height": 24, "rx": 5, "fill": "$body", "stroke": "$stroke", "stroke-width": 3.5 } }],
    "armR": [{ "tag": "rect", "attrs": { "x": -2, "y": 0, "width": 10, "height": 24, "rx": 5, "fill": "$body", "stroke": "$stroke", "stroke-width": 3.5 } }],
    "legL": [{ "tag": "rect", "attrs": { "x": -6, "y": 0, "width": 12, "height": 28, "rx": 6, "fill": "$body", "stroke": "$stroke", "stroke-width": 3.5 } }],
    "legR": [{ "tag": "rect", "attrs": { "x": -6, "y": 0, "width": 12, "height": 28, "rx": 6, "fill": "$body", "stroke": "$stroke", "stroke-width": 3.5 } }]
  },
  "expressions": [
    { "name": "neutral", "label": "Neutral", "eyeStyle": "open", "mouth": "smile" }
  ],
  "supportedPoses": ["stand", "sit", "sleep_enter", "sleep", "sleep_wake", "drag", "cover_eyes"]
}
```

---

## 5. Pet Authoring Pipeline

1. Copy [`pets/_template/`](../pets/_template/petpack.json) to `pets/<new_id>/` and populate `viewBox`, `palette`, `rig`, `parts`, and `expressions`.
2. Validate schema and asset paths:
   ```bash
   node tools/pack/validate.mjs pets/<new_id>/petpack.json
   ```
3. Pack standalone assets (`dist/packs/<new_id>.petpack.json`, offline `.petpack.js` fallback, and Studio `manifest.js`):
   ```bash
   node tools/pack/pack.mjs --all
   ```
4. Open `apps/studio/index.html` (or drag your `.petpack.json` directly into Studio), verify animations across `80` / `120` / `240` px and light/dark/color backdrops, tune physics, and export the finalized `.petpack.json`.
