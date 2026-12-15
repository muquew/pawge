import type { CharacterSpec, ContactMarker } from '@pawge/contracts';
import { CONTACT_MARKERS, CORE_EXPRESSIONS, CORE_POSES } from '@pawge/vocab';

/** 夹具共用的动作姿态：覆盖全部七种接触标记 */
export const FIXTURE_ACTIONS = ['wave', 'stomp', 'press', 'grab', 'toss', 'lick'] as const;

export const FIXTURE_CHARACTER: CharacterSpec = {
  id: 'fixture',
  heightPx: 72,
  footAnchor: 'bottomCenter',
  palette: { base: '#7fb0d8', accent: '#f2b84b', outline: '#2f3b48', shade: '#5f86a8' },
  poses: [...CORE_POSES, ...FIXTURE_ACTIONS, 'kick'],
  expressions: CORE_EXPRESSIONS,
  markers: CONTACT_MARKERS,
  fallback: { kick: 'stomp' },
  variants: [
    { id: 'vector', nameKey: 'v.vector', renderMode: 'canvas2d' },
    { id: 'rig', nameKey: 'v.rig', renderMode: 'canvas2d' },
    { id: 'pixel', nameKey: 'v.pixel', renderMode: 'canvas2d' },
    { id: 'atlas', nameKey: 'v.atlas', renderMode: 'canvas2d' },
  ],
  defaultVariant: 'vector',
};

/** 各姿态的标记（姿态 → [标记, 片段内相对时间 0-1]） */
export const FIXTURE_MARKERS: Readonly<Record<string, ReadonlyArray<readonly [ContactMarker, number]>>> = {
  walk: [['footDown', 0], ['footDown', 0.5]],
  run: [['footDown', 0], ['footDown', 0.5]],
  climb: [['footDown', 0.5]],
  land: [['landImpact', 0]],
  stomp: [['footDown', 0.5]],
  press: [['handHit', 0.25]],
  grab: [['grabClose', 0.25]],
  toss: [['release', 0.5]],
  lick: [['tongueReach', 0.25], ['tongueRetract', 0.5]],
};

export const GAIT_POSES: ReadonlySet<string> = new Set(['walk', 'run', 'climb']);
export const ONESHOT_POSES: ReadonlySet<string> = new Set(['land', 'interrupted']);
