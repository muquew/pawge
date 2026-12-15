/** 不可绕过的安全裁决（蓝图 7.2）。 */
import type { Rect2D } from './primitives.js';

export type SafetyMode =
  | 'normal'
  | 'avertGaze'      // 敏感输入（密码 / 支付 / 验证码 / [data-pawge-sensitive]）聚焦：必须背身或捂眼，禁止看向该区域
  | 'yieldInput'     // 普通输入 / 打字：让出输入区附近，压低喧哗技能
  | 'yieldModal'     // 原生顶层或自定义模态：退至幕后、暂停主动技能
  | 'dragged'        // 用户拎起：一切自主行为暂停
  | 'quiet';         // 减动效 / 页面隐藏：安静栖息

export interface SafetyVerdict {
  readonly mode: SafetyMode;
  readonly avoidRects: ReadonlyArray<Rect2D>;   // 必须远离的区域（含敏感框外扩边距）
  readonly allowSkills: boolean;
  readonly allowDomEffects: boolean;
}
