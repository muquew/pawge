# Autonomous Behaviour Brain & Plugin Interface Specification

> **Language & Authority:** This English document is the authoritative specification for `BehaviourBrain` decision boundaries. A preserved Chinese edition is available at [BRAIN_PLUGIN_SPEC.zh-CN.md](./BRAIN_PLUGIN_SPEC.zh-CN.md). For puppet & pack contracts, see [PET_PUPPET_SPEC.md](./PET_PUPPET_SPEC.md).

This specification defines the **Decision Context (Input) / High-Level Intent (Output)** contract exposed by `BehaviourBrain`, allowing optional external decision providers (such as future skill or AI plugins) to plug in safely without bypassing page discipline. The repository itself runs purely on a deterministic, zero-dependency local rule brain with **no bundled AI models or external runtime network calls**.

---

## 1. Architecture & Non-Bypassable Discipline Boundary

```text
+-----------------------------------------------------------------------+
|              Hard Politeness & Safety Discipline Layer                |
|  - restrictedZones (password / payment / captcha: never stand or hop) |
|  - inputExclusions (general inputs: yield & keep outer wrappers clear)|
|  - Active form yield + privacy posture (`cover_eyes`)                 |
|  - Modal dialog yield (`yielding_modal`: drop z-index & pause)        |
|  - Instant yield on pointer drag + reduced-motion calm settling       |
|  - Never hijack page scrollbars (allowScroll: false) + offscreen cap  |
+-----------------------------------^-----------------------------------+
                                    | Validates & executes (`applyDecisionIntent`)
+-----------------------------------+-----------------------------------+
|         Decision Source (Built-In Rule Brain / Optional Provider)     |
|   Reads `getDecisionContext()` -> returns `BrainDecisionIntent | null`|
+-----------------------------------------------------------------------+
```

- **Cannot be bypassed:** Every intent returned by a custom `decisionProvider` or passed manually to `brain.applyDecisionIntent(intent)` is validated by both `BehaviourBrain` and `PagePerception` / `PageWalker`. During form focus, sensitive field interaction, open modals (`yielding_modal`), `prefers-reduced-motion: reduce`, or active pointer drag, external intents are ignored and safety yielding takes immediate precedence.
- **Deterministic fallback:** If no `decisionProvider` is supplied, if the provider throws or returns `null`, or if the chosen target lands inside a restricted/excluded box or unreachable element, `BehaviourBrain` seamlessly falls back to its built-in rule engine.

---

## 2. Decision Input: `BrainDecisionContext`

Obtained via `brain.getDecisionContext()` or passed synchronously to `decisionProvider(context)`:

```ts
interface BrainDecisionContext {
  perception: {
    viewport: {
      vw: number;
      vh: number;
      scrollX: number;
      scrollY: number;
      minGroundX: number;
      maxGroundX: number;
      groundY: number;
    };
    platforms: Array<{
      id: string;
      kind: 'heading' | 'button' | 'image' | 'code' | 'quote' | 'card' | string;
      kindLabel: string;
      docTop: number;
      rect: {
        left: number;
        top: number;
        right: number;
        bottom: number;
        width: number;
        height: number;
      };
      inViewport: boolean;
      climbable: boolean;
      recentVisits: number;
    }>;
    restrictedZones: Array<{
      id: string;
      kind: 'password' | 'payment' | 'captcha';
      docLeft: number;
      docTop: number;
      width: number;
      height: number;
    }>;
    inputExclusions: Array<{
      docLeft: number;
      docTop: number;
      width: number;
      height: number;
    }>;
  };

  pet: {
    mode: 'ground' | 'platform' | 'jump' | 'climb' | 'air' | 'drag';
    feetX: number;
    feetY: number;
    facing: 1 | -1;
    pose: string;
    expression: string;
    energy: number;            // Circadian energy level in [0, 1]
    recentPlatforms: string[]; // Sliding window of recent platform IDs (newest last)
    recentActions: string[];   // Sliding window of recent pose/action keys
  };

  userActivity: {
    idleSec: number;           // Seconds since last click / scroll / key / pointer move
    formActive: boolean;       // Whether an editable field currently holds focus
    formSensitive: boolean;    // Whether the focused field hits a restricted zone
    sensitiveKind: 'password' | 'payment' | 'captcha' | 'input' | null;
    localHour: number;         // Effective local hour in [0, 24) (supports overrides)
  };
}
```

---

## 3. Decision Output: `BrainDecisionIntent`

Providers emit declarative high-level intents rather than manipulating DOM nodes, coordinates, or bones directly:

```ts
type BrainDecisionIntent =
  | {
      type: 'walk_ground';
      targetX: number;       // Clamped into [minGroundX, maxGroundX]; checked against blocks & focused forms
      speed?: number;        // Walk speed clamped to [20, 75]
      expression?: string;
      reason?: string;
    }
  | {
      type: 'walk_platform';
      offsetX: number;       // Relative platform offset clamped to [standMinOffset, standMaxOffset]
      speed?: number;        // Walk speed clamped to [18, 48]
      expression?: string;
    }
  | {
      type: 'jump_platform';
      platformId: string;    // Must exist in perception.platforms and pass reach/safety checks
      preferClimb?: boolean; // Prefer climbing along a valid side edge when reachable
      reason?: string;
    }
  | {
      type: 'leave_platform';
      reason?: string;
    }
  | {
      type: 'idle_action';
      pose: string;          // Registered pose name, e.g. 'sit' | 'groom' | 'eat' | 'read' | 'peek' | 'look_around' | 'bounce' | 'pounce' | 'wave' | 'yawn_stretch'
      expression?: string;
      durationSec?: number;  // Duration clamped to [1.5, 7] seconds
      reason?: string;
    };
```

> **Note:** Controlled discipline and circadian poses such as `sleep`, `drag`, and `cover_eyes` are governed exclusively by the circadian schedule, pointer drag handlers, and privacy discipline layer. Intents attempting to invoke controlled poses directly are rejected by `applyDecisionIntent`.

---

## 4. Custom `decisionProvider` Example

When assembling the lower-level core runtime directly (via `@pawge/pawge` exports or `createPageWorld` / `BehaviourBrain`), attach a synchronous `decisionProvider`:

```js
import { BehaviourBrain } from '@pawge/pawge';

const brain = new BehaviourBrain({
  perception,
  walker,
  pet,
  // Return an intent, or return null to delegate back to Pawge's built-in rule brain.
  decisionProvider(ctx) {
    if (ctx.userActivity.formActive || ctx.userActivity.idleSec > 120) return null;
    const unvisitedHeading = ctx.perception.platforms.find(
      (p) => p.inViewport && p.kind === 'heading' && p.recentVisits === 0
    );
    if (unvisitedHeading && ctx.pet.mode === 'ground') {
      return {
        type: 'jump_platform',
        platformId: unvisitedHeading.id,
        reason: 'Inspect unread heading',
      };
    }
    return null;
  },
});
```

---

## 5. Circadian Rhythm & Clock Override Hooks

By default, `BehaviourBrain` adjusts activity around local time:
- **Daytime (`06:00–23:00`):** Keeps the pet awake and roaming; only allows brief ambient naps (`8–12s`) after extended user inactivity (`DAYTIME_IDLE_FOR_NAP_SEC = 480`, 8 minutes).
- **Night (`23:00–06:00`):** Drains energy faster and enters longer sleep cycles (`24–38s`).
- **Offscreen Watchdog:** Exploratory excursions above/below the current viewport are bounded (`OFFSCREEN_WATCHDOG_SEC = 7.5s`) before returning cleanly into view.

To test day/night behavior without altering the OS clock, `BehaviourBrain` resolves the current hour in this precedence order (highest to lowest):

1. `brain.setLocalHourOverride(hourOrNull)` — instance override in `[0, 24)` (e.g. `2` for `02:00`; `null` restores normal resolution).
2. `window.__PAWGE_LOCAL_HOUR__` — page-wide numeric override for automated checks or Studio toggles.
3. `getLocalHour()` constructor callback — custom clock provider.
4. `new Date().getHours()` — system local hour fallback.
