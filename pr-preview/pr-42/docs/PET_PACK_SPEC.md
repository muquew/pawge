# Pet Pack Format v2 & Generic 2D Skeletal Runtime

> **Language & Authority:** This English document is authoritative for `formatVersion: 2` pet packs and the `@pawge/rig` runtime; a Chinese edition is at [PET_PACK_SPEC.zh-CN.md](./PET_PACK_SPEC.zh-CN.md).
>
> **Status:** the v2 runtime ships alongside the v1 puppet engine ([PET_PUPPET_SPEC.md](./PET_PUPPET_SPEC.md)) until the page runtime switches over; v1 is then removed.

## 1. Principles

1. **The runtime knows no pet.** It has no notion of arms, legs, faces, paper, clips or ribbons. Bone count, hierarchy and names, all art, all motion and all tuning come from the pack.
2. **2D skeletal animation, hand-keyed.** Every motion is authored keyframes on bones and slots. Views (front, three-quarter, side, back) are drawn, not computed; turning is an authored clip. The runtime never squashes art to fake depth.
3. **Natural secondary motion.** Ribbons, tails and ears are bone chains driven by physics; the art bound to them is one continuous skinned vector shape, so it bends smoothly and never stretches.
4. **A behaviour contract, not a rig contract.** The page runtime (walker + brain) asks for *what* to do; the pack maps each request to its own clips. A pet that lacks an action declares nothing and falls back.

## 2. Coordinates

SVG-like 2D: `x` right, `y` down, rotations in degrees, positive = clockwise on screen. The character origin `(0, 0)` is the point on the ground line under the pet; `canvas` places it in the drawing (`viewBox = -originX -originY width height`). Physics treats `y = 0` as the floor while the pet stands.

## 3. Pack Schema

```jsonc
{
  "formatVersion": 2,
  "id": "my-pet",                         // /^[a-z0-9_-]+$/
  "name": { "en": "My Pet", "zh-CN": "我的宠物" },   // or a plain string
  "description": "…",
  "canvas": { "width": 220, "height": 200, "originX": 110, "originY": 176 },
  "facing": 1,                            // art faces right (1) or left (-1)
  "palette": { "body": "#fff", "ink": "#333" },   // "$body" in any art attribute
  "defs": [ /* optional gradients: linearGradient / radialGradient / stop / clipPath */ ],
  "skeleton": { "bones": [ /* §3.1 */ ] },
  "slots": [ /* §3.2 */ ],
  "attachments": { /* §3.3 */ },
  "animations": { /* §4 */ },
  "constraints": { "ik": [ /* §5.1 */ ], "physics": [ /* §5.2 */ ] },
  "look": [ { "bone": "pupils", "x": [-2, 2], "y": [-1.5, 1.5] } ],
  "actions": { /* §6.1 */ },
  "expressions": { /* §6.2 */ },
  "blink": "blink",
  "turn": "turn",                         // optional clip played on facing change
  "reactions": { "poke": "react_poke", "pet": "react_pet" }
}
```

### 3.1 Bones

`{ "name", "parent"?, "x"?, "y"?, "rotation"?, "scaleX"?, "scaleY"?, "length"? }` — the setup pose, relative to the parent. Parents must be listed before children. `length` points along the bone's local `+x` and is required for IK and physics bones.

### 3.2 Slots

`{ "name", "bone", "attachment"? }`. Array order is the default back-to-front draw order. A slot shows at most one attachment at a time; `null` shows nothing.

### 3.3 Attachments

`attachments.<slot>.<name>` is one of:

- **Rigid** — `{ "parts": [Element...] }`, drawn in the slot bone's local space. `Element = { "tag", "attrs", "children"? }`, `tag ∈ g, path, rect, circle, ellipse, line, polyline, polygon, image, linearGradient, radialGradient, stop, clipPath`. Event attributes and `javascript:` URLs are rejected; local images are inlined by `pack.mjs`.
- **Skinned** — `{ "skin": [bone...], "parts": [{ "attrs": { "d", … }, "weights"? }] }`, a path drawn in character space at the setup pose using absolute `M L Q C Z` only. Each point follows the listed bones: by default the two nearest bone segments with a sharp falloff (rigid along a bone, blended across a joint); `weights` overrides per point as `[bone, w, bone, w, …]` in point order.

## 4. Animations

```jsonc
"walk": {
  "duration": 0.6,           // seconds
  "loop": true,              // default true
  "bones": {
    "body":  { "rotate": [[0, 4]], "translate": [[0, 0, 2, "smooth"], [0.3, 0, 0.2, "smooth"], [0.6, 0, 2]] },
    "footL": { "translate": [[0, -7, 0, "out"], [0.15, 0, -6, "in"], [0.3, 7, 0], [0.6, -7, 0]] }
  },
  "slots": { "eyes": { "attachment": [[0, "open"], [0.4, "closed"]], "alpha": [[0, 1]] } },
  "order": [[0, ["tail", "legL", "legR", "body", "eyes", "pupils", "mouth"]]],
  "events": [[0.15, "step"]]
}
```

- Bone values are **deltas on the setup pose**: rotation and translation add, scale multiplies.
- Keys are `[t, value…, ease?]`, sorted, within `0..duration`. `ease` shapes the segment to the next key: `linear` (default) · `step` · `smooth` · `in` · `out` · `[x1, y1, x2, y2]` cubic Bézier.
- `order` keys list **every** slot back to front.
- `ik` keys `[t, mix, bend]` override an IK constraint per clip (`mix` eases, `bend` steps) — e.g. legs bow outward in a front view but bend forward in a side view.

### 4.1 Tracks

Clips play on tracks, applied in this order; a later track overrides only the channels it keys:

| Track | Plays | Notes |
|---|---|---|
| 0 expression | the current expression clip (loops) | face only, by convention |
| 1 blink | the `blink` clip, every 2.4–6 s | suppressed while eyes are owned or closed |
| 2 action | the current action's clips | an action that keys face slots wins over the expression |
| 3 reaction | `reactions.*` | **additive** on top of everything |
| 4 turn | the `turn` clip | the mirror flips at its midpoint |

Switching a clip on a track cross-fades (default 0.15–0.2 s).

## 5. Constraints

Solved each frame after animation, in character space.

### 5.1 IK — `{ "name", "bones": [parent, child], "target": <bone>, "bend": 1 | -1, "mix"? }`

Rotates the two bones so the child's tip reaches the target bone's origin; `bend` picks the side the joint bends to. Key the target bone (e.g. a foot target on the root) to plant feet.

### 5.2 Physics — `{ "name", "bones": [b0, b1, …], "gravity", "damping", "stiffness", "inertia", "wind", "limit", "ground" }`

| Field | Default | Meaning |
|---|---|---|
| `gravity` | 600 | downward acceleration, canvas units/s² |
| `damping` | 0.9 | velocity kept per 1/60 s (air) |
| `stiffness` | 8 | spring back to the animated bend between neighbouring segments, per s |
| `inertia` | 1 | 1 = tips keep their world position while the pet moves |
| `wind` | 0 | constant sideways force |
| `limit` | 55 | max bend away from the rest bend per joint, degrees |
| `ground` | true | collide with the floor the page runtime reports |

Each bone's tip is a Verlet point simulated as if in the world, so the chain trails, swings and settles by itself; bones are only **rotated** toward their points, so lengths never change. Chains must be parent → child, each with a positive `length`.

## 6. Behaviour Contract

### 6.1 Actions

The page runtime requests these names. **Required:** `stand`, `fall`, `drag`, `sleep`, `cover_eyes`. Anything else is optional and falls back:

| Action | Fallback | | Action | Fallback |
|---|---|---|---|---|
| `sit` | `stand` | | `peek` | `look_around` |
| `sleep` | `sit` | | `read` · `look_around` · `yawn_stretch` | `stand` |
| `drag` · `jump` · `toss` · `flutter` | `fall` | | `happy_hop` | `bounce` |
| `fall` · `land` | `stand` | | `bounce` · `startle` · `wave` · `groom` · `eat` · `pounce` | `stand` |
| `climb_edge` | `stand` | | `cover_eyes` | `stand` |
| `climb_hold` · `climb_crest` | `climb_edge` | | | |

`cover_eyes` is required because privacy is a product promise: every pet must have a visible "I am not looking" pose. The runtime exposes `can(action)` so the brain can skip behaviours a pet cannot perform (e.g. never climb without `climb_edge`).

```jsonc
"actions": {
  "stand": { "idle": "idle", "walk": { "anim": "walk", "from": 4, "rate": [0.7, 1.6] }, "run": { "anim": "run", "from": 60, "rate": [0.9, 1.4] } },
  "sleep": { "enter": "sleep_enter", "anim": "sleep", "exit": "sleep_wake", "face": "action", "look": false },
  "jump":  { "anim": "jump", "then": "fall" },
  "cover_eyes": { "anim": "cover_eyes", "face": "action", "look": false }
}
```

| Field | Meaning |
|---|---|
| `anim` | main clip (loops unless the clip says `loop: false`) |
| `enter` / `exit` | played once before / after the main clip |
| `then` | action to start when a non-looping `anim` finishes |
| `mix` | cross-fade seconds |
| `face: "action"` | the action owns the face: no blinking, no expression on keyed slots |
| `look` | `false` = eyes ignore the cursor; `[x, y]` = fixed gaze (-1..1) |
| `stand.idle` / `walk` / `run` | locomotion inside `stand`, chosen by speed 0–100; `from` = threshold, `rate` = playback-speed range |

### 6.2 Expressions

`"expressions": { "<name>": "<clip>" | { "anim": "<clip>", "eyesClosed"?: true } }`. Contract names: `neutral` (required), `happy`, `sad`, `angry`, `surprised`, `sleepy`, `shy`, `dizzy`, `smug`, `thinking`, `content`; missing ones fall back to `neutral`. `eyesClosed` suspends blinking and gaze.

### 6.3 Runtime API (`PawgeRig.createRigPet(el, pack)`)

| Method | Purpose |
|---|---|
| `setAction(name, { immediate? })` | request an action (fallbacks applied) |
| `setSpeed(0..100)` · `setFacing(±1)` | locomotion |
| `setExpression(name)` · `blink(times)` · `react(type)` | face and reactions |
| `setLook(x, y)` | gaze, normalized -1..1 |
| `setVelocity(vx, vy)` · `setGround(offset)` | world motion and floor distance, for physics |
| `can(action)` · `resolve(action)` · `getState()` | capability queries |
| `step(dt)` · `start()` · `stop()` · `destroy()` · `setPaused()` · `setTimeScale()` · `on(cb)` | lifecycle |

## 7. Tooling

- Validate: `node tools/pack/validate.mjs <petpack.json>` (dispatches on `formatVersion`).
- Build the runtime: `npm run build:rig` → `dist/pawge-rig(.min).js` (global `PawgeRig`).
- Try a pack: `apps/lab/` (serve over http, or drop a `.petpack.json` onto the page). The lab loads `apps/lab/fixtures/test-blob.petpack.json`, a kernel test fixture deliberately unlike the bookmark (no arms, IK legs, a physics tail as one skinned path) — it proves decoupling and is not a product pet.
