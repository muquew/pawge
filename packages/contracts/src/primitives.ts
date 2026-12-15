/** 基础几何与不透明实体句柄（蓝图 2.1）。全部坐标采用布局视口 CSS 像素（第 2 章开头的唯一不变量）。 */
export type EntityId = string & { readonly __brand: 'PawgeEntityId' };

export interface Rect2D {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** 底座各域上报给 core 环形诊断的一条记录（实施计划 G9、G10） */
export interface DiagnosticEntry {
  readonly level: 'info' | 'warn' | 'fault';
  readonly code: string;
  readonly detail: string;
}
