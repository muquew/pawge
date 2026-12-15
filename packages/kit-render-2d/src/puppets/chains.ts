import type { PhysicsChain, PhysicsChainFactory, PhysicsChainRoot, PhysicsChainSpec } from '@pawge/contracts';

/**
 * 没有注入物理链工厂时的静止链：每帧按根节点与静止弯曲角摆出形状，不做动力学。
 * 躯体后端因此不必依赖 kit-motion 也能完整绘制丝带与尾巴；宠物包组装时注入
 * kit-motion 的 createVerletChain 即获得“只旋转不拉伸”的二级运动（实施计划 G14）。
 */
export class RestChain implements PhysicsChain {
  readonly #spec: PhysicsChainSpec;
  readonly #nodes: Array<{ x: number; y: number }>;
  readonly #angles: number[];

  constructor(spec: PhysicsChainSpec) {
    this.#spec = spec;
    const n = Math.max(1, Math.floor(spec.segments));
    this.#nodes = Array.from({ length: n + 1 }, () => ({ x: 0, y: 0 }));
    this.#angles = new Array<number>(n).fill(0);
  }

  get nodes(): ReadonlyArray<{ readonly x: number; readonly y: number }> {
    return this.#nodes;
  }

  get angles(): ReadonlyArray<number> {
    return this.#angles;
  }

  reset(root: PhysicsChainRoot): void {
    this.#layout(root);
  }

  step(_dt: number, root: PhysicsChainRoot): void {
    this.#layout(root);
  }

  impulse(): void {
    // 静止链不响应冲量
  }

  #layout(root: PhysicsChainRoot): void {
    let x = root.x;
    let y = root.y;
    let a = root.angleRad;
    const first = this.#nodes[0];
    if (first) {
      first.x = x;
      first.y = y;
    }
    for (let i = 0; i < this.#angles.length; i++) {
      a += this.#spec.restAngleRad;
      x += Math.cos(a) * this.#spec.segmentLengthPx;
      y += Math.sin(a) * this.#spec.segmentLengthPx;
      this.#angles[i] = a;
      const n = this.#nodes[i + 1];
      if (n) {
        n.x = x;
        n.y = y;
      }
    }
  }
}

export const createRestChain: PhysicsChainFactory = (spec) => new RestChain(spec);
