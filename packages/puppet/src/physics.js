/**
 * 通用木偶引擎 - 弹簧/Verlet 物理链系统
 * 适用于丝带、尾巴、耳朵、披风、呆毛等柔性挂件。
 */

export class SpringValue {
  constructor(initial = 0, stiffness = 180, damping = 18) {
    this.value = initial;
    this.target = initial;
    this.velocity = 0;
    this.stiffness = stiffness;
    this.damping = damping;
  }

  step(dt) {
    const clampedDt = Math.min(dt, 0.05);
    const force = (this.target - this.value) * this.stiffness;
    const damp = -this.velocity * this.damping;
    this.velocity += (force + damp) * clampedDt;
    this.value += this.velocity * clampedDt;
    return this.value;
  }

  impulse(dv) {
    this.velocity += dv;
  }

  snap(val) {
    this.value = val;
    this.target = val;
    this.velocity = 0;
  }
}

export class PhysicsChain {
  /**
   * @param {object} config
   * @param {number} config.segments      节点段数（4 节丝带 = 5 个点：1 个锚点 + 4 个物理点）
   * @param {number} config.segmentLength 每节长度
   * @param {number} config.gravity       重力加速度
   * @param {number} config.damping       阻尼 (0.8 ~ 0.98)
   * @param {number} config.windScale     风阻/运动反作用力系数
   * @param {number} config.waveAmp       待机微风摆动幅度
   * @param {number} config.waveFreq      待机微风频率
   * @param {number} config.restAngle     静止下垂偏角（弧度）
   */
  constructor(config = {}) {
    this.segments = config.segments ?? 4;
    this.segmentLength = config.segmentLength ?? 22;
    this.gravity = config.gravity ?? 420;
    this.damping = config.damping ?? 0.9;
    this.windScale = config.windScale ?? 0.75;
    this.waveAmp = config.waveAmp ?? 38;
    this.waveFreq = config.waveFreq ?? 2.4;
    this.restAngle = config.restAngle ?? 0.25;
    this.restOffsets = config.restOffsets ?? null; // 可选：每节相对锚点的自然 S 弯静止目标偏移 [{x, y}, ...]
    this.restStiffness = config.restStiffness ?? 18; // 回弹到自然 S 弯的柔和刚度

    this.points = [];
    this.reset(0, 0);
  }

  reset(anchorX, anchorY) {
    this.points = [];
    for (let i = 0; i <= this.segments; i++) {
      let x, y;
      if (this.restOffsets && i > 0 && this.restOffsets[i - 1]) {
        x = anchorX + this.restOffsets[i - 1].x;
        y = anchorY + this.restOffsets[i - 1].y;
      } else {
        x = anchorX + Math.sin(this.restAngle) * i * this.segmentLength;
        y = anchorY + Math.cos(this.restAngle) * i * this.segmentLength;
      }
      this.points.push({ x, y, prevX: x, prevY: y });
    }
  }

  /**
   * 更新物理链
   * @param {number} dt      帧时间（秒）
   * @param {number} anchorX 锚点 X（角色局部坐标系）
   * @param {number} anchorY 锚点 Y（角色局部坐标系）
   * @param {object} forces  { windX, windY, time, stiffness }
   */
  update(dt, anchorX, anchorY, forces = {}) {
    const clampedDt = Math.min(dt, 0.033);
    const dt2 = clampedDt * clampedDt;
    const windX = (forces.windX ?? 0) * this.windScale;
    const windY = (forces.windY ?? 0) * this.windScale;
    const time = forces.time ?? 0;
    const gravityScale = forces.gravityScale ?? 1;
    const restScale = forces.restStiffnessScale ?? 1;
    const rotRad = ((forces.rootRot ?? 0) * Math.PI) / 180;
    const cosR = Math.cos(rotRad);
    const sinR = Math.sin(rotRad);
    // 世界重力 (0, g) 投影到 root 局部坐标系：(sin(rot)*g, cos(rot)*g)
    const gravDirX = sinR;
    const gravDirY = cosR;
    const rootY = forces.rootY ?? 0;
    const floorWorldY = forces.floorWorldY ?? -4;

    // 锚点固定
    this.points[0].x = anchorX;
    this.points[0].y = anchorY;
    this.points[0].prevX = anchorX;
    this.points[0].prevY = anchorY;

    // Verlet 积分
    for (let i = 1; i < this.points.length; i++) {
      const p = this.points[i];
      const vx = (p.x - p.prevX) * this.damping;
      const vy = (p.y - p.prevY) * this.damping;
      p.prevX = p.x;
      p.prevY = p.y;

      // 沿链条传播的柔和正弦微风
      const phase = time * this.waveFreq - i * 0.9;
      const segNorm = i / this.segments;
      const breezeX = Math.sin(phase) * this.waveAmp * segNorm;
      const breezeY = Math.cos(phase * 0.85) * (this.waveAmp * 0.25) * segNorm;

      let ax = windX + breezeX;
      let ay = windY + breezeY;

      if (this.restOffsets && this.restOffsets[i - 1]) {
        // 站立时柔和弹簧牵引向 S 弯自然形态；侧躺睡觉时释放 S 弯拉力，随真实世界重力自然垂落贴地
        const targetX = anchorX + this.restOffsets[i - 1].x;
        const targetY = anchorY + this.restOffsets[i - 1].y;
        const effStiff = this.restStiffness * restScale;
        const gravWeight = 0.12 + (1 - restScale) * 0.88;
        ax += (targetX - p.x) * effStiff + gravDirX * this.gravity * gravWeight * gravityScale;
        ay += (targetY - p.y) * effStiff + gravDirY * this.gravity * gravWeight * gravityScale;
      } else {
        const curlX = Math.sin(this.restAngle + i * 0.12) * 55;
        ax += curlX * restScale + gravDirX * this.gravity * gravityScale;
        ay += gravDirY * this.gravity * gravityScale;
      }

      p.x += vx + ax * dt2;
      p.y += vy + ay * dt2;
    }

    // 距离约束迭代（保持丝带不拉长）
    const iterations = 6;
    for (let iter = 0; iter < iterations; iter++) {
      this.points[0].x = anchorX;
      this.points[0].y = anchorY;
      for (let i = 1; i < this.points.length; i++) {
        const prev = this.points[i - 1];
        const curr = this.points[i];
        const dx = curr.x - prev.x;
        const dy = curr.y - prev.y;
        const dist = Math.hypot(dx, dy) || 0.0001;
        const diff = (dist - this.segmentLength) / dist;

        if (i === 1) {
          curr.x -= dx * diff;
          curr.y -= dy * diff;
        } else {
          prev.x += dx * diff * 0.25;
          prev.y += dy * diff * 0.25;
          curr.x -= dx * diff * 0.75;
          curr.y -= dy * diff * 0.75;
        }
        // 世界空间地面碰撞约束：无论站立还是侧躺，丝带都轻轻搭在地面上并向外侧自然铺开，防止向回折死角
        const outDir = forces.ribbonSide ?? (this.restOffsets?.[0]?.x >= 0 ? 1 : -1);
        const worldY = rootY + curr.x * sinR + curr.y * cosR;
        if (worldY > floorWorldY) {
          const pen = worldY - floorWorldY;
          curr.x -= pen * sinR;
          curr.y -= pen * cosR;
          if (Math.abs(rotRad) < 0.35) {
            curr.x += outDir * Math.min(pen * 0.4, 2.2);
          }
        }
        // 兼容直立局部平面安全约束
        if (Math.abs(rotRad) < 0.05 && forces.floorY !== undefined && curr.y > forces.floorY) {
          curr.y = forces.floorY;
          if (curr.x * outDir < prev.x * outDir + 6) {
            curr.x += outDir * 1.4;
          }
        }
      }
    }

    return this.points;
  }
}
