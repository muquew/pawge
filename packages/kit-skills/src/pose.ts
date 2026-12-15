/**
 * 姿态与表情解析（蓝图 2.4）：请求的姿态不在躯体后端支持的子集里时，沿 CharacterSpec.fallback 链回退，
 * 链尾必是每个后端都实现的 CorePose；表情不支持时回到 neutral。
 */
import type { CharacterSpec, PuppetCapabilities } from '@pawge/contracts';

const MAX_CHAIN = 8;

export function resolvePose(requested: string, character: CharacterSpec, caps: PuppetCapabilities): string {
  let cur = requested;
  for (let i = 0; i < MAX_CHAIN; i++) {
    if (caps.poses.includes(cur)) return cur;
    const next = character.fallback[cur];
    if (next === undefined) break;
    cur = next;
  }
  return caps.poses.includes(cur) ? cur : 'idle';
}

export function resolveExpression(requested: string, caps: PuppetCapabilities): string {
  return caps.expressions.includes(requested) ? requested : 'neutral';
}
