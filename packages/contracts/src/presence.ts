/** 跨窗口 / 跨站点灵魂漫游（蓝图 6.2）。 */
export interface RoamingSlotHandoff {
  readonly petId: string;
  readonly enterEdge: 'left' | 'right';
  readonly yRatio: number; // [0.1, 0.95] 保持跨窗口进出高度视觉连续
  readonly vxSign: -1 | 1;
  readonly liveDrives?: { readonly energy: number; readonly mood: number; readonly affinity: number; readonly curiosity: number } | undefined;
  readonly expression?: string | undefined;
}

export interface RoamingHandoffBundle {
  readonly emittedAt: number;
  readonly slots: ReadonlyArray<RoamingSlotHandoff>; // 原生支持单宠与同屏多宠小队整编跨窗口漫游
}

export interface PresenceAdapter {
  readonly isPrimaryActive: boolean;
  onTransferOut(cb: (edge: 'left' | 'right') => Promise<RoamingHandoffBundle | null>): () => void;
  onTransferIn(cb: (bundle: RoamingHandoffBundle) => void): () => void;
  dispose(): void;
}
