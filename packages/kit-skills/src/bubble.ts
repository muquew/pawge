import type { PuppetAdapter } from '@pawge/contracts';

/**
 * 气泡挂在哪：躯体给了头的位置就对准头（横着长的宠物头在身体一端），否则碰撞框上沿正中。
 * 视口坐标；躯体还没挂上时返回 null。
 */
export function bubbleAnchor(puppet: PuppetAdapter): { readonly x: number; readonly y: number } | null {
  const head = puppet.getHeadAnchor?.() ?? null;
  if (head) return head;
  const b = puppet.getBounds();
  return b ? { x: b.x + b.width / 2, y: b.y } : null;
}
