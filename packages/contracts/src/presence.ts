/** 跨窗口 / 跨站点灵魂漫游（蓝图 6.2）。 */
export interface RoamingSlotHandoff {
  readonly petId: string;
  readonly enterEdge: 'left' | 'right';
  readonly yRatio: number; // [0.1, 0.95] 保持跨窗口进出高度视觉连续
  readonly vxSign: -1 | 1;
  readonly liveDrives?: { readonly energy: number; readonly mood: number; readonly affinity: number; readonly curiosity: number } | undefined;
  readonly expression?: string | undefined;
  /** 走的时候还没消的气（0–100，可选）：刚被扔过、被戳烦了的，换一页也还绷着脸，不一翻页就忘 */
  readonly annoyance?: number | undefined;
}

export interface RoamingHandoffBundle {
  readonly emittedAt: number;
  readonly slots: ReadonlyArray<RoamingSlotHandoff>; // 原生支持单宠与同屏多宠小队整编跨窗口漫游
}

export interface PresenceAdapter {
  readonly isPrimaryActive: boolean;
  /** 主权变化通知（获得或失去）；内核据此停放或恢复槽位，不依赖帧循环（全部槽位停放时舞台不跑 rAF） */
  onPrimaryChange(cb: (primary: boolean) => void): () => void;
  /** 请求把宠物叫到本标签页（菜单“叫它过来”）；与焦点触发的请求共用 3s 间隔，被间隔或状态拒绝时返回 false */
  requestPrimary(): boolean;
  onTransferOut(cb: (edge: 'left' | 'right') => Promise<RoamingHandoffBundle | null>): () => void;
  onTransferIn(cb: (bundle: RoamingHandoffBundle) => void): () => void;
  dispose(): void;
}
