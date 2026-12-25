/** 互动动词、材质反应与技能频率（蓝图 5.7、5.8）。 */
import type { PlatformMaterial } from './perception.js';
import type { SynthSoundPreset } from './pet.js';

/** 互动动词：技能对页面元素能做的全部事情 */
export type InteractionVerb =
  | 'press'  // 踩 / 按：沿法线下沉后回弹（T1 translate + scale）
  | 'tilt'   // 拽 / 推：绕接触点倾斜后回摆（T1 rotate）
  | 'bump'   // 顶 / 撞：短促晃动（T1 translate 关键帧）
  | 'fold'   // 折角：clip-path 裁角 + fxOver 纸背（T1 + T0）
  | 'pluck'  // 抠字：单字代理颠球后归位（T2 文字）
  | 'lift'   // 叼走：整块代理搬运后归位（T2 整块）
  | 'lens'   // 放大镜：原物不动，镜片里画它放大的复绘（T2 整块代理 keepOrigin + 圆形裁切；读不了整块时只有镜框）
  | 'mark';  // 印记：划线、盖章、脚印、蜕皮（T0）

export interface MaterialResponse {
  readonly material: PlatformMaterial;
  readonly verbs: ReadonlyArray<InteractionVerb>;   // 该材质允许的动词，不在表内的动词对其直接降级到 mark 或纯姿态表演
  readonly spring: { readonly stiffness: number; readonly damping: number; readonly maxDisplacePx: number; readonly maxTiltRad: number };
  readonly sound: SynthSoundPreset;
  readonly decal: 'ink' | 'stamp' | 'scuff' | 'shine' | 'footprint';
}

export type SkillFrequency = 'off' | 'rare' | 'normal' | 'lively';
