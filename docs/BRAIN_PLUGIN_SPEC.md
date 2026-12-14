# Autonomous Behaviour Brain & Plugin Interface Specification

> **Language & Authority:** This English document is authoritative for `BehaviourBrain` decision boundaries; a Chinese edition is at [BRAIN_PLUGIN_SPEC.zh-CN.md](./BRAIN_PLUGIN_SPEC.zh-CN.md). For puppet & pack contracts, see [PET_PUPPET_SPEC.md](./PET_PUPPET_SPEC.md).

This defines the **Decision Context (input) / High-Level Intent (output)** contract of `BehaviourBrain`, so optional external decision providers (future skill or AI plug-ins) can plug in without bypassing page discipline. The repository runs only a deterministic, zero-dependency local rule brain — no bundled AI models, no external runtime network calls.

## 1. Non-Bypassable Discipline Boundary

Decision sources (built-in rule brain or optional provider) read `getDecisionContext()` and return `BrainDecisionIntent | null`; the hard discipline layer validates and executes via `applyDecisionIntent`. It enforces:

- `restrictedZones` (password / payment / captcha: never stand or hop there)
- `inputExclusions` (general inputs: yield, keep outer wrappers clear)
- Active form yield + privacy posture (`cover_eyes`)
- Modal dialog yield (`yielding_modal`: drop z-index & pause)
- Instant yield on pointer drag; reduced-motion calm settling
- Never hijack page scrollbars (`allowScroll: false`); offscreen cap

**Cannot be bypassed:** every intent from a custom `decisionProvider` or passed to `brain.applyDecisionIntent(intent)` is validated by both `BehaviourBrain` and `PagePerception` / `PageWalker`. During form focus, sensitive-field interaction, open modals (`yielding_modal`), `prefers-reduced-motion: reduce`, or active pointer drag, external intents are ignored and safety yielding takes precedence.

**Deterministic fallback:** with no `decisionProvider`, or if it throws, returns `null`, or targets a restricted/excluded box or unreachable element, `BehaviourBrain` falls back to its built-in rule engine.

## 2. Decision Input: `BrainDecisionContext`

Via `brain.getDecisionContext()`, or passed synchronously to `decisionProvider(context)`:

```ts
interface BrainDecisionContext {
  perception: {
    viewport: { vw: number; vh: number; scrollX: number; scrollY: number;
                minGroundX: number; maxGroundX: number; groundY: number };
    platforms: Array<{
      id: string;
      kind: 'heading' | 'button' | 'image' | 'code' | 'quote' | 'card' | string;
      kindLabel: string;
      docTop: number;
      rect: { left: number; top: number; right: number; bottom: number; width: number; height: number };
      inViewport: boolean; climbable: boolean;
      material: string | null; materialConfidence: number | null;
      recentVisits: number;
    }>;
    restrictedZones: Array<{ id: string; kind: 'password' | 'payment' | 'captcha';
                             docLeft: number; docTop: number; width: number; height: number }>;
    inputExclusions: Array<{ docLeft: number; docTop: number; width: number; height: number }>;
  };
  pet: {
    mode: 'ground' | 'platform' | 'jump' | 'climb' | 'air' | 'drag';
    feetX: number; feetY: number; facing: 1 | -1;
    pose: string; expression: string;
    energy: number;            // circadian energy level in [0, 1]
    recentPlatforms: string[]; // recent platform IDs, newest last
    recentActions: string[];   // recent pose/action keys
  };
  skills: Array<{ id: string; element?: string; interaction: string; cooldownReady: boolean }>;
  userActivity: {
    idleSec: number;           // seconds since last click / scroll / key / pointer move
    formActive: boolean;       // an editable field holds focus
    formSensitive: boolean;    // focused field hits a restricted zone
    sensitiveKind: 'password' | 'payment' | 'captcha' | 'input' | null;
    localHour: number;         // effective local hour in [0, 24), overrides supported
  };
}
```

## 3. Decision Output: `BrainDecisionIntent`

Providers emit declarative intents, never DOM nodes, coordinates, or bones directly:

```ts
type BrainDecisionIntent =
  | { type: 'walk_ground';   // targetX clamped to [minGroundX, maxGroundX], checked vs blocks & focused forms
      targetX: number; speed?: number; /* clamped [20, 75] */ expression?: string; reason?: string }
  | { type: 'walk_platform'; // offsetX clamped to [standMinOffset, standMaxOffset]
      offsetX: number; speed?: number; /* clamped [18, 48] */ expression?: string }
  | { type: 'jump_platform'; // platformId must exist in perception.platforms, pass reach/safety checks
      platformId: string; preferClimb?: boolean; /* prefer side-edge climb when reachable */ reason?: string }
  | { type: 'leave_platform'; reason?: string }
  | { type: 'idle_action';   // pose: name registered in pet.poseRegistry, e.g. 'sit' | 'groom' | 'eat' | 'read' | 'peek' |
                              // 'look_around' | 'bounce' | 'pounce' | 'wave' | 'yawn_stretch'
      pose: string; expression?: string; durationSec?: number; /* clamped [1.5, 7] */ reason?: string }
  | { type: 'cast_skill';   // skillId from context.skills (omit = context-picked);
      skillId?: string;     // platformId from context.perception.platforms (omit = context-picked)
      platformId?: string; reason?: string };
```

> Controlled poses (`sleep`, `drag`, `cover_eyes`) belong exclusively to the circadian schedule, pointer-drag handlers, and privacy discipline; intents invoking them are rejected by `applyDecisionIntent`.
>
> `cast_skill` goes through the same casting guards as autonomous casting: skill cooldown, a 30s minimum gap between intent casts, the hourly cap for the configured `skillFrequency`, and all safety yielding (form/privacy focus, modal, sleep, drag, reduced motion for autonomous paths) — an intent can never cast at a forbidden, offscreen, hovered, or focused target, and cannot bypass `skills: false` or `skillEffects` configuration.

## 4. Custom `decisionProvider` Example

When assembling the core runtime directly (`@pawge/pawge` exports, `createPageWorld` / `BehaviourBrain`), attach a synchronous `decisionProvider`:

```js
import { BehaviourBrain } from '@pawge/pawge';

const brain = new BehaviourBrain({
  perception, walker, pet,
  // Return an intent, or null to delegate to the built-in rule brain.
  decisionProvider(ctx) {
    if (ctx.userActivity.formActive || ctx.userActivity.idleSec > 120) return null;
    const unvisitedHeading = ctx.perception.platforms.find(
      (p) => p.inViewport && p.kind === 'heading' && p.recentVisits === 0
    );
    if (unvisitedHeading && ctx.pet.mode === 'ground') {
      return { type: 'jump_platform', platformId: unvisitedHeading.id, reason: 'Inspect unread heading' };
    }
    return null;
  },
});
```

## 5. Circadian Rhythm & Clock Override Hooks

- **Daytime (`06:00–23:00`):** awake and roaming; brief ambient naps (`8–12s`) only after extended inactivity (`DAYTIME_IDLE_FOR_NAP_SEC = 480`, 8 minutes).
- **Night (`23:00–06:00`):** energy drains faster; longer sleep cycles (`24–38s`).
- **Offscreen watchdog:** excursions above/below the viewport are bounded (`OFFSCREEN_WATCHDOG_SEC = 3.0s`) before returning into view.

Hour resolution precedence (highest first), for testing day/night without changing the OS clock:

1. `brain.setLocalHourOverride(hourOrNull)` — instance override in `[0, 24)` (`2` = `02:00`; `null` restores normal resolution).
2. `window.__PAWGE_LOCAL_HOUR__` — page-wide numeric override (automated checks, Studio toggles).
3. `getLocalHour()` constructor callback — custom clock provider.
4. `new Date().getHours()` — system local hour.
