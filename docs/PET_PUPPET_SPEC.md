# Universal Web Pet Puppet Engine & Standard Pet Pack Specification

> **Language & Authority:** This English document is authoritative for pet packs (`*.petpack.json`) and the puppet engine; a Chinese edition is at [PET_PUPPET_SPEC.zh-CN.md](./PET_PUPPET_SPEC.zh-CN.md).

## 1. Architecture & Responsibility Boundaries

Two layers: **generic performance engine + pure-data pet pack**.

1. **Puppet runtime engine (`dist/pet-engine.min.js`)** — zero dependencies; 14-bone forward-kinematics rig, 2.5D pseudo-turn with depth-occlusion switching, Verlet soft-body chains (ribbons, tails, ears; floor-clamped), and a three-layer parallel state machine (Body, Expression, Eye). Performance only: when to walk, climb, sleep, or yield is decided externally by the page runtime (`PageWalker` + `BehaviourBrain`) or host code via standard APIs.
2. **Pet pack (`*.petpack.json`)** — one pet = one standalone JSON file (parts, bone pivots, soft-chain tuning, expression presets, supported poses). Parts are SVG vector primitives (`path`, `rect`, `circle`, `ellipse`) or transparent bitmap sprites (`type: "image"`, `.png` / `.webp` / `.svg`); packing (`tools/pack/pack.mjs`) inlines local images as Data URIs. The built-in `bookmark` pack (`pets/bookmark/`) is a reference pet, not the Pawge brand.
3. **Pixel renderer (`packages/puppet/src/renderer-pixel.js`)** — first-class alongside the SVG puppet: packs declaring `renderer: 'pixel'` (e.g. `pets/chameleon/`) are drawn procedurally in code and carry their own perception, gait, camouflage, brain, and verb skills; `mount()` routes by pack renderer. Pixel packs declare `species`, `palette`, `expressions`, `supportedPoses`, and `skills` (each with a renderer `verb`) instead of `rig`/`parts`.

## 2. Standard Rig, Coordinates, and 2.5D Occlusion

Origin `(0, 0)` is the **center of the feet on the ground line**, simplifying landing alignment, jump scaling, and facing flips (`facing: 1 | -1`).

```text
root (overall position, squash/stretch, facing flip)
├── shadow (pose-computed ground shadow { scaleX, opacity }; not drawn by built-in SvgPuppetRenderer)
└── body (unified torso/paper bone: tilt, breathing, sway, 2.5D turn projection)
    ├── legL (depth-sorted behind/in front during stride)
    ├── legR (far leg hides at turn=1 idle)
    ├── armL (switches behind/front draw slot by pose & turn)
    ├── armR (hides behind torso during 2.5D side turn)
    ├── face (eyes, lids, brows, blush, mouth; parallax & eye convergence with turn)
    ├── clip (top accessory/paperclip; split across clipBack behind & clipFront ahead)
    └── chains.<id>[0..N] (Verlet soft chains anchored to upper-back corner, never over face)
```

Draw order (back-to-front, physical depth):

`clipBack -> chains -> legs (far -> near; far leg hidden at turn=1 idle) -> back-arm slot -> body -> ribbon knot -> clipFront -> face -> front-arm slot`

As `turn` goes `0` (front) -> `0.5` (three-quarter) -> `1.0` (side profile), paper thickness narrows, far-side limbs occlude behind `body`, the far eye compresses and converges toward a single profile eye, and chain anchors hug the shifted silhouette edge.

## 3. Three-Layer State Machine & Gaze Arbitration

### Layer 1: Body (`PetPuppetEngine.setPose`)

- `stand`: 1D continuous blend by `speed` (`0` breathing idle -> `50` 3/4 stroll -> `100` forward-leaning run); `sit`: seated idle on the ground line.
- `sleep`: `setPose('sleep')` / `pet.sleep()` runs `sleep_enter` -> `sleep`; `pet.wake()` / returning to `stand` plays `sleep_wake` -> `stand`.
- `drag`: suspended around the top anchor like a pendulum, with stretch and chain inertia.
- `cover_eyes`: privacy yield — turns away (`turn` + arm shield) when a sensitive field (`password` / `payment` / `captcha`) is focused.
- Multi-stage poses auto-chain `*_enter` -> `*` -> `*_exit` (`groom`, `eat`, `bounce`, `pounce`, `cast` — wind-up leaning back with ribbon raised, release push, recover); traversal chains `jump` -> `fall` -> `land` -> `stand`.
- Additive layer: `pet.triggerInteract('pet' | 'poke')` overlays squash/rebound without interrupting the active pose.

### Layer 2: Expression (`PetPuppetEngine.setExpression`)

Eyelids, brows, pupil scale, and blush blend (~130ms exponential interpolation) independently of body motion. Valid `eyeStyle` values (enforced by [`tools/pack/validate.mjs`](../tools/pack/validate.mjs)): `open` | `closed_sleepy` | `closed_happy` | `dizzy`. Built-in `mouth` shapes: `smile` | `happy` | `sad` | `surprised` | `angry` | `cat` | `wavy` | `smug` | `thinking`, plus custom entries under `parts.customMouths`. The `bookmark` pack ships **11 expressions**: `neutral`, `happy`, `sad`, `angry`, `surprised`, `sleepy`, `shy`, `dizzy`, `smug`, `thinking`, `content`.

### Layer 3: Eye & Gaze Arbitration (`gazeMode = 'auto'`)

1. **Suppressed (highest):** sleeping poses or closed-eye expressions (`suppressEyes: true`, e.g. `sleepy`, `shy`, `dizzy`, `cover_eyes`) lock pupils and ignore `triggerBlink()`.
2. **Pose-driven:** walking/running (`stand`, `speed > 8`) looks forward; `read` scans side-to-side; `look_around` sweeps; `climb` looks up; `fall` looks down.
3. **Idle cursor tracking:** in idle/sit/wave, eyes follow `setLook(x, y)`, clamped inside an elliptical socket bound.

## 4. Pet Pack Schema (`*.petpack.json`)

Validated by [`tools/pack/validate.mjs`](../tools/pack/validate.mjs).

| Field | Required | Type | Validation & Notes |
|---|---|---|---|
| `formatVersion` | Yes | `number` | Must be `1`; the validator rejects any other value. |
| `id` | Yes | `string` | Matches `/^[a-z0-9_-]+$/`; filename `<id>.petpack.json` and global pack cache key. |
| `name` | Yes | `string` | Non-empty display name (host UIs). |
| `description` | No | `string` | Short summary. |
| `referenceImage` | No | `string` | Relative path to design sheet for design-sheet overlay; stripped from production exports by `pack.mjs`. |
| `viewBox` | Yes | `object` | `{ width, height, originX, originY }`, all finite numbers; ground contact is `(originX, originY)` in SVG space. |
| `palette` | Yes | `object` | Required: `body`, `stroke` (strings), `strokeWidth` (number). Optional: `bodyShade`, `accent`, `accentDark`, `blush`. Parts may reference `$body`, `$bodyShade`, `$stroke`, `$accent`, `$accentDark`, `$foldShade`, `$bodyFlat`. |
| `rig` | Yes | `object` | Required pivots `{ x, y }`: `bodyPivot` (relative to ground origin); `legLPivot`, `legRPivot`, `armLPivot`, `armRPivot`, `facePivot`, `clipPivot` (relative to `bodyPivot`); positive `eyeSpan`. Optional: `bodyHalfWidth`, `eyeY`, `mouthY`, `ribbonSide` (`1` or `-1`). |
| `chains` | No | `object` | Map of chain IDs (`0..N` Verlet chains). Each requires `segments` (`1..12`), `widths` (`length === segments + 1` if present), `restOffsets` (`length === segments` if present), plus `segmentLength`, `anchorX`, `anchorY`, `gravity`, `damping`, `windScale`, `waveAmp`, `waveFreq`, `restStiffness`, `fill`, `shade`. |
| `parts` | Yes | `object` | Required non-empty arrays: `body`, `armL`, `armR`, `legL`, `legR`. Optional: `clipBack`, `clipFront`, `customMouths`. Legacy `bodyLower` / `bodyUpper` are rejected. Each item: `{ tag: "path" \| "rect" \| "circle" \| "ellipse", attrs: { ... } }` or `{ type: "image", src: "./sprite.png", x, y, width, height }`. |
| `expressions` | Yes | `array` | Non-empty; must include `name: "neutral"`; duplicate names rejected. `eyeStyle` must be in `VALID_EYE_STYLES`; `mouth` must match `BUILTIN_MOUTHS` or `parts.customMouths`. |
| `supportedPoses` | No | `string[]` | Non-empty, must include `"stand"`. A pose outside the 38 built-ins warns that runtime registration via `registerPose()` is required. |
| `skills` | No | `SkillDef[]` | Skill set (see below). Omit to use the engine generic pool. Out-of-range interaction/element/effect kinds fail validation. |
| `materialBias` | No | `Record<MaterialName, number>` | Multiplier map (1 = neutral, max 4) biasing material inference for this pet. |

### 38 Built-In Poses (`BUILTIN_POSES`)

- **Core & drag:** `stand`, `sit`, `sleep_enter`, `sleep`, `sleep_wake`, `drag`
- **Physics & traversal:** `climb`, `climb_edge`, `climb_hold`, `climb_crest`, `jump`, `fall`, `land`, `toss`
- **Ambient & character:** `peek`, `read`, `yawn_stretch`, `look_around`, `flutter`, `happy_hop`, `startle`, `wave`, `cover_eyes`
- **Multi-stage loops:** `groom_enter`, `groom`, `groom_exit`, `eat_enter`, `eat`, `eat_exit`, `bounce_enter`, `bounce`, `bounce_exit`, `pounce_enter`, `pounce`, `pounce_exit`, `cast_enter`, `cast`, `cast_exit`

### Skills (`SkillDef[]`)

A skill is a page interaction: the pet does a visible, reversible thing to page content — highlight a line, fold a corner, stamp, pluck a glyph, magnify, tie a bookmark ribbon — and the page is restored exactly afterwards. Authors choose the interaction and its presentation; the engine owns target suitability (a glyph needs a heading, a fold needs a card), forbidden/privacy-zone exclusion, snapshot-and-restore discipline, and timing. Custom interaction code is not open — new interactions enter only as engine primitives.

```json
{
  "id": "highlight-mark",
  "interaction": "highlight",
  "name": { "en": "Highlight", "zh-CN": "划重点" },
  "element": "light",
  "power": 0.6, "cooldownMs": 80000, "pose": "cast", "weight": 1.15,
  "castPose": { "variant": "sweep", "amplitude": 1, "wind": 1 },
  "description": { "en": "Sweeps its ribbon along a line of text.", "zh-CN": "丝带扫过一行文字。" },
  "line": { "en": "This is the key line.", "zh-CN": "这行是重点。" },
  "particle": { "color": "#EFC65C", "shape": "ribbon", "count": 6 },
  "targetPreference": { "materials": ["paper"], "platformKinds": ["heading", "quote"] }
}
```

- `interaction`: one of `highlight`, `dog-ear`, `stamp`, `pluck-glyph`, `magnify`, `bookmark-tie`, `tap-ripple`, `underline`, `corner-fold`. The bundled bookmark pet uses the first six; the generic pool uses the last three.
- `element` (optional with `interaction`): one of 10 — `fire`, `water`, `electric`, `ice`, `wind`, `shadow`, `light`, `gravity`, `sound`, `data`. It sets ink colour and material affinity for target picking. Legacy skills that declare only `element` + `effects` (1–3 of the 13 primitives) still validate and run: the engine maps the element to a page interaction (e.g. `data` → `pluck-glyph`, `gravity` → `bookmark-tie`).
- `mark` (optional, bilingual): seal text for `interaction: "stamp"` (default 已阅 / READ).
- `pose` must be declared in `supportedPoses` (usually `cast`; missing at runtime falls back to `stand`). `name`/`line` are bilingual; `weight` biases autonomous choice; `targetPreference` biases target picking.
- `castPose` (optional) picks the cast body language layered over the `cast_enter`/`cast`/`cast_exit` timing: `variant` is one of `spin`, `reach` (tiptoe reach-up), `sweep` (horizontal ribbon sweep), `fling`, `magnet` (pulled forward + clip tremble), `hop` (small hop + page-flip sway), `tap`, `orbit`, `breeze`. `amplitude` (0–1.5) scales the pose, `wind` (-2–2) scales ribbon wind. `description` (optional, bilingual) is shown in the demo-site showcase.
- `particle.color` tints the interaction's ink/ribbon accent; `particle.shape` names the material motif (`paper-scrap`, `ribbon`, `dart`, `clip`, `glyph`, `ink-drop`, `ink-bloom`, `ember-scrap`, `frost`, `static-scrap`, `paper-ring`, `ash-scrap`, `paper-petal`).

### Minimal Valid Example

Passes `node tools/pack/validate.mjs my-pet.petpack.json` as written:

```json
{
  "formatVersion": 1,
  "id": "paper-blob",
  "name": "Paper Blob",
  "viewBox": { "width": 200, "height": 200, "originX": 100, "originY": 176 },
  "palette": { "body": "#FEF1E9", "stroke": "#3C3633", "strokeWidth": 4 },
  "rig": {
    "bodyPivot": { "x": 0, "y": -30 }, "legLPivot": { "x": -14, "y": -2 }, "legRPivot": { "x": 14, "y": -2 },
    "armLPivot": { "x": -30, "y": -44 }, "armRPivot": { "x": 30, "y": -44 },
    "facePivot": { "x": 0, "y": -72 }, "clipPivot": { "x": 0, "y": -108 }, "eyeSpan": 16, "mouthY": 12
  },
  "parts": {
    "body": [{ "tag": "rect", "attrs": { "x": -30, "y": -100, "width": 60, "height": 100, "rx": 14, "fill": "$body", "stroke": "$stroke", "stroke-width": 4 } }],
    "armL": [{ "tag": "rect", "attrs": { "x": -8, "y": 0, "width": 10, "height": 24, "rx": 5, "fill": "$body", "stroke": "$stroke", "stroke-width": 3.5 } }],
    "armR": [{ "tag": "rect", "attrs": { "x": -2, "y": 0, "width": 10, "height": 24, "rx": 5, "fill": "$body", "stroke": "$stroke", "stroke-width": 3.5 } }],
    "legL": [{ "tag": "rect", "attrs": { "x": -6, "y": 0, "width": 12, "height": 28, "rx": 6, "fill": "$body", "stroke": "$stroke", "stroke-width": 3.5 } }],
    "legR": [{ "tag": "rect", "attrs": { "x": -6, "y": 0, "width": 12, "height": 28, "rx": 6, "fill": "$body", "stroke": "$stroke", "stroke-width": 3.5 } }]
  },
  "expressions": [{ "name": "neutral", "label": "Neutral", "eyeStyle": "open", "mouth": "smile" }],
  "supportedPoses": ["stand", "sit", "sleep_enter", "sleep", "sleep_wake", "drag", "cover_eyes"]
}
```

## 5. Pet Authoring Pipeline

1. Copy [`pets/_template/`](../pets/_template/petpack.json) to `pets/<new_id>/`; fill in `viewBox`, `palette`, `rig`, `parts`, `expressions`.
2. Validate: `node tools/pack/validate.mjs pets/<new_id>/petpack.json`
3. Pack (`dist/packs/<new_id>.petpack.json`, offline `.petpack.js` fallback, `manifest.js`): `node tools/pack/pack.mjs --all`
4. Mount it on the demo site (`apps/site/`, showcase section) or any page via `Pawge.mount({ pet: '<new_id>' })`; verify poses, expressions, and skills live, then ship the finalized `.petpack.json`.
