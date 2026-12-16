import type { CharacterSpec, ContactMarker } from '@pawge/contracts';

/**
 * 占位资产的共用规则（蓝图 2.4、9.2 第 3 条）：任意 CharacterSpec 都能得到一套可用的占位躯体，
 * 供 Studio 对比台、脚手架与测试使用。与 kit-render-3d 的 buildPlaceholderGlb 对应。
 */

/** 各姿态的标准接触标记（姿态 → [标记, 片段内相对时间 0-1]）；没有列出的姿态不发标记 */
export const PLACEHOLDER_MARKERS: Readonly<Record<string, ReadonlyArray<readonly [ContactMarker, number]>>> = {
  walk: [['footDown', 0], ['footDown', 0.5]],
  run: [['footDown', 0], ['footDown', 0.5]],
  climb: [['footDown', 0.5]],
  land: [['landImpact', 0]],
  stomp: [['footDown', 0.5]],
  kick: [['footDown', 0.4]],
  press: [['handHit', 0.25]],
  push: [['handHit', 0.3]],
  grab: [['grabClose', 0.25]],
  pull: [['grabClose', 0.25]],
  catch: [['grabClose', 0.5]],
  toss: [['release', 0.5]],
  lick: [['tongueReach', 0.25], ['tongueRetract', 0.5]],
};

export const PLACEHOLDER_GAIT_POSES: ReadonlySet<string> = new Set(['walk', 'run', 'climb']);
export const PLACEHOLDER_ONESHOT_POSES: ReadonlySet<string> = new Set(['land', 'interrupted']);

export interface PlaceholderOptions {
  /** 只为这些姿态生成片段（缺省为角色规格的全部姿态）；未生成的姿态由木偶沿 fallback 回退 */
  readonly poses?: ReadonlyArray<string> | undefined;
  /** 覆盖标准标记表 */
  readonly markers?: Readonly<Record<string, ReadonlyArray<readonly [ContactMarker, number]>>> | undefined;
}

export function posesFor(character: CharacterSpec, opts: PlaceholderOptions): ReadonlyArray<string> {
  return opts.poses ?? character.poses;
}

export function markersFor(opts: PlaceholderOptions): Readonly<Record<string, ReadonlyArray<readonly [ContactMarker, number]>>> {
  return opts.markers ?? PLACEHOLDER_MARKERS;
}
