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
        // 柔和弹簧牵引向原稿 S 弯自然形态（静止保持优雅 S 弯，移动/甩动时被风力流畅拉展）
        const targetX = anchorX + this.restOffsets[i - 1].x;
        const targetY = anchorY + this.restOffsets[i - 1].y;
        ax += (targetX - p.x) * this.restStiffness;
        ay += (targetY - p.y) * this.restStiffness + this.gravity * 0.12 * gravityScale;
      } else {
        const curlX = Math.sin(this.restAngle + i * 0.12) * 55;
        ax += curlX;
        ay += this.gravity * gravityScale;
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
        // 柔和地面碰撞约束：坐下或躺睡时丝带末端轻轻搭在地面上，绝不穿透地面线
        const floorLimit = forces.floorY ?? 0;
        if (curr.y > floorLimit) {
          curr.y = floorLimit;
          curr.x += (curr.x >= prev.x ? 1 : -1) * 0.6;
        }
      }
    }

    return this.points;
  }
}
