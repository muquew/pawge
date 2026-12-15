/** 角色规格与标准姿态、表情、接触标记词表（蓝图 2.4）。 */
/** 标准姿态词表：必备姿态每个后端都必须实现；可选姿态缺失时按 fallback 回退 */
export type CorePose =
  | 'idle' | 'walk' | 'run' | 'jump' | 'fall' | 'land' | 'climb' | 'hang'
  | 'sit' | 'lie' | 'sleep' | 'dragged' | 'thrown' | 'dizzy'
  | 'peek' | 'coverEyes' | 'turnAway' | 'interrupted';
export type ActionPose =
  | 'wave' | 'cheer' | 'stretch' | 'look' | 'read' | 'shrug'
  | 'windup' | 'stomp' | 'press' | 'push' | 'pull' | 'grab' | 'carry' | 'toss' | 'catch' | 'kick' | 'lick';

export type CoreExpression =
  | 'neutral' | 'happy' | 'joy' | 'curious' | 'focused' | 'surprised'
  | 'shy' | 'sleepy' | 'annoyed' | 'sad' | 'dizzy' | 'love';

/** 标准接触标记：动作作用到世界的确切帧（第 5.6 节） */
export type ContactMarker =
  | 'footDown' | 'handHit' | 'grabClose' | 'release' | 'tongueReach' | 'tongueRetract' | 'landImpact';

export interface CharacterSpec {
  readonly id: string;                 // 与 PetMeta.id 一致
  readonly heightPx: number;           // scale = 1 时的站立高度，取值 56 - 96，基准 72
  readonly footAnchor: 'bottomCenter'; // 所有后端统一以脚底中心为原点
  readonly palette: {                  // 语义色板令牌（CSS 颜色字符串）：后端只按令牌取色，便于调色板覆盖与主题适配
    readonly base: string; readonly accent: string; readonly outline: string; readonly shade: string;
  };
  readonly poses: ReadonlyArray<CorePose | ActionPose | `x-${string}`>;            // x- 前缀为宠物私有姿态
  readonly expressions: ReadonlyArray<CoreExpression | `x-${string}`>;
  readonly markers: ReadonlyArray<ContactMarker>;
  readonly fallback: Readonly<Record<string, string>>; // 例：{ kick: 'stomp', stomp: 'jump', lick: 'grab' }，链尾必须是 CorePose
  /** 同一角色可并存多套美术方案（皮肤），共用全部行为与记忆 */
  readonly variants: ReadonlyArray<{
    readonly id: string;               // 例：'vector' | 'rig' | 'pixel' | 'atlas' | 'toon3d'
    readonly nameKey: string;
    readonly renderMode: 'canvas2d' | 'webgl2';
  }>;
  readonly defaultVariant: string;     // 其 renderMode 必须等于 PetMeta.renderMode
}
