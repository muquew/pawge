/**
 * 通用木偶引擎 - 全套内置动作库（Body Layer Poses & Additive Interacts）
 * 包含：
 * - 基础姿态：stand (0~100 1D混合)、sit、sleep、drag
 * - 睡眠三段：sleep_enter（躺下）→ sleep（睡眠循环）→ sleep_wake（醒来）
 * - 物理/平台动作：climb（爬）、jump（跳）、fall（掉落）、land（落地冲击）、toss（被抛飞）、peek（扒边缘探头）
 * - 活气日常动作：groom（理毛）、yawn_stretch（打哈欠+伸懒腰）、look_around（四处看）、eat（吃东西）、happy_hop（开心蹦）、startle（受惊）、pounce（扑）
 * 所有动作均可通过 pet.registerPose() 覆盖或无限扩展。
 */

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}


/**
 * 施法姿态变体（数据驱动，作者在 SkillDef.castPose 里选 variant 并调 amplitude/wind）。
 * 三段时序不变：cast_enter 蓄力 0.5s → cast 释放 0.55s（投射在释放帧射出）→ cast_exit 收势 0.5s；
 * 变体只在基础 cast 姿态上叠加各自的身体语言，不 warp 已绘制部件，scale 保持适度。
 * variant: spin 旋身 / reach 踮脚伸手（折页角）/ sweep 丝带横扫（划重点/划线）/ fling 后仰甩出 /
 *          magnet 被吸向前（摘字）/ hop 小跳（盖章/书签定位）/ tap 轻敲 / orbit 双臂画圈（放大镜）/ breeze 迎风。
 */
function applyCastVariant(phase, p, ctx, out) {
  const cp = ctx.castPose;
  if (!cp || !cp.variant) return;
  // 保持期（释放后陪播）动作降幅：是“还在做这件事”，不是反复重放释放
  const holding = phase === 'cast' && cp.holdMs > 550 && ctx.poseTime > 0.55;
  const A = clamp(cp.amplitude ?? 1, 0, 1.5) * (holding ? 0.55 : 1);
  if (A <= 0) return;
  const W = clamp(cp.wind ?? 1, -2, 2);
  const ribbonSide = ctx.ribbonSide ?? 1;
  const fwd = ribbonSide > 0 ? -1 : 1;
  const worldFwd = ctx.facing < 0 ? -1 : 1;
  const ns = ribbonSide >= 0 ? 1 : -1; // 近侧臂向前转的符号
  const near = ribbonSide >= 0 ? out.armL : out.armR;
  const far = ribbonSide >= 0 ? out.armR : out.armL;
  const e = phase === 'enter' ? 1 - Math.pow(1 - p, 2) : phase === 'exit' ? Math.pow(1 - p, 2) : 1;
  const t = clamp(e * A, 0, 1);
  const PI = Math.PI;
  const sin = Math.sin;

  switch (cp.variant) {
    case 'spin': // 旋身：转身旋起、双臂风车、丝带盘旋
      if (phase === 'cast') {
        const sw = sin(p * PI * 2);
        out.turn = clamp(out.turn + sin(p * PI) * 0.52 * A, 0, 1);
        out.root.rot += fwd * sw * 16 * A;
        out.root.y -= sin(p * PI) * 12 * A;
        out.body.rot += fwd * sw * 10 * A;
        out.armL.rot += sw * 85 * A;
        out.armR.rot -= sw * 85 * A;
        out.legL.rot += sw * 18 * A;
        out.legR.rot -= sw * 18 * A;
        out.windX = ribbonSide * (700 + 500 * sin(p * PI)) * W;
        out.windY = -650 * W * sin(p * PI);
      } else {
        out.root.y += 4 * e * A;
        out.armL.rot += 55 * e * A;
        out.armR.rot -= 55 * e * A;
        out.turn = clamp(out.turn + 0.18 * e * A, 0, 1);
        out.windX += ribbonSide * 260 * e * W;
        out.windY -= 260 * e * W;
      }
      break;
    case 'reach': // 踮脚伸手向上（折页角/折角）、回形针微光
      out.root.y -= 13 * e * A + (phase === 'cast' ? sin(p * PI * 2) * 2 * A : 0);
      out.root.scaleY += 0.045 * e * A;
      out.root.scaleX -= 0.02 * e * A;
      out.armL.rot = lerp(out.armL.rot, 168, t);
      out.armR.rot = lerp(out.armR.rot, -168, t);
      out.armL.y -= 6 * e * A;
      out.armR.y -= 6 * e * A;
      out.legL.rot *= 1 - 0.7 * e;
      out.legR.rot *= 1 - 0.7 * e;
      out.legL.y += 5 * e * A;
      out.legR.y += 5 * e * A;
      out.face.y -= 4 * e * A;
      out.clipGlow = e * A;
      out.clip.y -= 3 * e * A;
      out.shadow.scaleX -= 0.08 * e;
      out.windY -= 120 * e * W;
      out.gazeOverrideY = -42;
      break;
    case 'sweep': // 丝带横扫（划重点/划线）：横臂大扫、丝带水平横摆
      if (phase === 'cast') {
        const arc = sin((p * 2 - 0.5) * PI);
        out.root.x += worldFwd * sin(p * PI) * 14 * A;
        out.root.rot += fwd * arc * 11 * A;
        out.body.rot += fwd * arc * 7 * A;
        near.rot = lerp(near.rot, ns * (95 + 55 * arc), clamp(A, 0, 1));
        far.rot = lerp(far.rot, ns * 42, clamp(A, 0, 1));
        out.turn = clamp(lerp(out.turn, 0.58 + 0.18 * sin(p * PI), clamp(A, 0, 1)), 0, 1);
        out.windX = Math.cos(p * PI * 2) * 880 * W;
        out.windY = -40 * W;
      } else {
        near.rot = lerp(near.rot, ns * 100, t);
        out.root.rot += fwd * 6 * e * A;
        out.windX = lerp(out.windX, ribbonSide * 520 * W, e);
        out.windY = lerp(out.windY, -30 * W, e);
      }
      break;
    case 'fling': // 折纸飞镖：蓄力后仰、释放猛地向前甩出
      if (phase === 'enter') {
        out.root.x -= worldFwd * 9 * e * A;
        out.root.rot -= fwd * 11 * e * A;
        out.body.rot -= fwd * 6 * e * A;
        near.rot = lerp(near.rot, -ns * 135, t);
        far.rot += ns * 30 * e * A;
        out.windX -= ribbonSide * 180 * e * W;
      } else if (phase === 'cast') {
        const fling = 1 - Math.pow(1 - clamp(p / 0.38, 0, 1), 3);
        out.root.x += worldFwd * lerp(-9, 17, fling) * A;
        out.root.rot += fwd * lerp(-11, 15, fling) * A;
        out.body.rot += fwd * 10 * fling * A;
        near.rot = lerp(near.rot, lerp(-ns * 135, ns * 150, fling), clamp(A, 0, 1));
        out.windX = ribbonSide * lerp(-200, 920, fling) * W;
        out.windY = lerp(-160, -420, fling) * W;
      } else {
        out.root.x += worldFwd * 10 * e * A;
        near.rot = lerp(near.rot, ns * 120, e * 0.6);
      }
      break;
    case 'magnet': // 被吸向前（摘字）：身体被吸向前、回形针颤动
      out.root.x += worldFwd * 15 * e * A + (phase === 'cast' ? sin(ctx.time * 40) * 0.8 * A : 0);
      out.root.rot += fwd * 10 * e * A;
      out.body.rot += fwd * 6 * e * A;
      near.rot = lerp(near.rot, ns * 118, t);
      far.rot = lerp(far.rot, ns * 96, t);
      out.legL.rot -= fwd * 12 * e * A;
      out.legR.rot -= fwd * 8 * e * A;
      out.clip.x += worldFwd * 3.5 * e * A;
      out.clip.rot += sin(ctx.time * 52) * 4.5 * e * A;
      out.clipGlow = 0.55 * e * A;
      out.windX += ribbonSide * 300 * e * W;
      break;
    case 'hop': // 小跳翻页摇摆（盖章/书签定位）：小跳起、左右翻页式摇摆
      if (phase === 'cast') {
        const hop = sin(p * PI);
        out.root.y -= 27 * hop * A;
        out.shadow.scaleX -= 0.22 * hop;
        out.shadow.opacity = Math.max(0.05, out.shadow.opacity - 0.07 * hop);
        out.body.rot += sin(p * PI * 2) * 9 * A;
        out.root.rot += sin(p * PI * 2 + 0.6) * 5 * A;
        out.armL.rot += sin(p * PI * 2) * 48 * A;
        out.armR.rot -= sin(p * PI * 2) * 48 * A;
        out.legL.y -= 10 * hop * A;
        out.legR.y -= 12 * hop * A;
        out.windY = -520 * hop * W;
        out.windX += ribbonSide * 220 * sin(p * PI * 2) * W;
      } else if (phase === 'enter') {
        out.root.y += 6 * e * A;
        out.root.scaleY -= 0.05 * e * A;
        out.armL.rot -= 34 * e * A;
        out.armR.rot += 34 * e * A;
      } else {
        out.root.y += 3 * e * A;
        out.root.scaleY -= 0.04 * e * A;
      }
      break;
    case 'tap': // 通用·轻敲：近臂两下轻敲、身体小点头
      if (phase === 'cast') {
        const tap = sin(p * PI * 4);
        out.body.rot += tap * 4 * A;
        out.face.y += tap * 1.5 * A;
        near.rot += ns * (35 + 30 * tap) * A;
        out.root.y += Math.abs(sin(p * PI * 2)) * 2.5 * A;
      } else {
        near.rot += ns * 40 * e * A;
      }
      break;
    case 'orbit': // 双臂画圈（放大镜）：双臂画圈、回形针微光
      if (phase === 'cast') {
        const o = p * PI * 2;
        out.armL.rot += sin(o) * 65 * A;
        out.armR.rot += sin(o + PI) * 65 * A;
        out.root.x += Math.cos(o) * 5 * A;
        out.root.y -= (0.5 + 0.5 * sin(o)) * 6 * A;
        out.body.rot += Math.cos(o) * 6 * A;
        out.clipGlow = 0.6 * A * (0.6 + 0.4 * sin(o));
        out.windX = ribbonSide * 450 * W * sin(o);
        out.windY = -350 * W;
      } else {
        out.armL.rot += 45 * e * A;
        out.armR.rot -= 45 * e * A;
        out.clipGlow = 0.5 * e * A;
      }
      break;
    case 'breeze': // 迎风前倾：迎风前倾、双臂后拖、丝带扬起
      out.root.rot += fwd * 7 * e * A;
      out.root.x += worldFwd * 6 * e * A;
      out.armL.rot -= 38 * e * A;
      out.armR.rot += 38 * e * A;
      out.windX = lerp(out.windX, ribbonSide * 780 * W, e);
      out.windY = lerp(out.windY, -160 * W, e);
      if (phase === 'cast') {
        out.body.rot += sin(p * PI * 2) * 4 * A;
        out.root.y -= sin(p * PI) * 4 * A;
      }
      break;
    default:
      break;
  }
}

export const BUILTIN_POSES = {
  // 0: 站 / 走 / 跑（1D 速度连续混合；走路为真侧面 turn≈0.92~1.0）
  stand(ctx, out) {
    const t = ctx.time;
    const moveWeight = clamp(ctx.speed / 25, 0, 1);
    const runWeight = clamp((ctx.speed - 50) / 50, 0, 1);
    const breath = Math.sin(t * 2.1);
    const breathLag = Math.sin(t * 2.1 - 0.55);
    const idleSway = Math.sin(t * 1.15);

    const stride = ctx.walkPhase;
    const stepSin = Math.sin(stride);
    const stepCos = Math.cos(stride);
    const bounce = Math.abs(stepSin);

    out.turn = lerp(0, lerp(0.92, 1.0, runWeight), moveWeight);

    const hopAmp = lerp(4.0, 9.5, runWeight) * moveWeight;
    out.root.y = -bounce * hopAmp;
    const squash = lerp(0.014 * breath, (bounce - 0.5) * lerp(0.045, 0.085, runWeight), moveWeight);
    out.root.scaleX = 1 - squash;
    out.root.scaleY = 1 + squash;
    out.shadow.scaleX = 1 - bounce * 0.18 * moveWeight;
    out.shadow.opacity = lerp(0.2, 0.12, bounce * moveWeight);

    const ribbonSide = ctx.ribbonSide ?? 1;
    const forwardSign = ribbonSide > 0 ? -1 : 1;
    out.body.y = lerp(breath * 1.1, 0, moveWeight);
    out.body.rot = lerp(
      idleSway * 1.8 + breathLag * 1.0,
      forwardSign * lerp(5.5, 10.5, runWeight) + stepCos * 2.0,
      moveWeight
    );
    out.body.scaleY = 1 + breath * 0.014 * (1 - moveWeight);
    out.face.y = lerp(breathLag * 0.8, 0, moveWeight);

    // 腿部：侧身行走前后步态分明
    const legSwing = lerp(20, 30, runWeight) * moveWeight;
    const legLift = lerp(7, 13, runWeight) * moveWeight;
    out.legL.rot = stepSin * legSwing;
    out.legL.y = Math.min(0, stepCos) * legLift;
    out.legR.rot = -stepSin * legSwing;
    out.legR.y = Math.min(0, -stepCos) * legLift;

    const armSwing = lerp(24, 38, runWeight) * moveWeight;
    if (forwardSign < 0) {
      out.armL.rot = lerp(-16 + breathLag * 3.5, -18 + stepSin * armSwing, moveWeight);
      out.armR.rot = lerp(16 - breathLag * 3.5, 18 - stepSin * armSwing, moveWeight);
    } else {
      out.armR.rot = lerp(16 - breathLag * 3.5, 18 - stepSin * armSwing, moveWeight);
      out.armL.rot = lerp(-16 + breathLag * 3.5, -18 + stepSin * armSwing, moveWeight);
    }

    out.windX = ribbonSide * lerp(0, lerp(380, 760, runWeight), moveWeight);
    out.windY = -lerp(0, lerp(30, 120, runWeight), moveWeight);

    if (ctx.speed > 8) {
      out.gazeOverrideX = ctx.facing * lerp(36, 62, clamp(ctx.speed / 100, 0, 1));
      out.gazeOverrideY = 4;
      out.gazeReason = 'forward';
    }
  },

  // 1: 坐姿（对照 04 设计稿：整片稳落地面，双腿向左右前方对称舒展贴地，双臂自然垂撑身侧）
  sit(ctx, out) {
    const t = ctx.time;
    const breath = Math.sin(t * 2.1);
    const sway = Math.sin(t * 1.3);
    const ribbonSide = ctx.ribbonSide ?? 1;

    out.turn = 0.06;
    out.root.y = 14;
    out.root.scaleX = 1.03;
    out.root.scaleY = 0.96 + breath * 0.014;
    out.shadow.scaleX = 1.24;
    out.shadow.opacity = 0.25;

    out.body.rot = sway * 1.4;
    out.armLInFront = true;
    out.armRInFront = true;
    out.farLegFaceFwd = false;

    const wiggle = Math.sin(t * 2.4) * 3.2;
    out.legL.x = -2;
    out.legL.y = -5;
    out.legL.rot = 62 + wiggle;
    out.legR.x = 2;
    out.legR.y = -5;
    out.legR.rot = -62 - wiggle * 0.9;

    out.armL.x = -1;
    out.armL.y = 1;
    out.armL.rot = 4 + breath * 2.0;
    out.armR.x = 1;
    out.armR.y = 1;
    out.armR.rot = -4 - breath * 2.0;
    out.windX = ribbonSide * 42;
    out.windY = -12;
    out.chainRestScale = 0.35;
  },

  // 2a: 睡眠三段 - 自然侧躺倒下（对照 04 设计稿：丝带侧贴枕地铺开，一手枕脸一手搭身）
  sleep_enter(ctx, out) {
    const p = clamp(ctx.poseTime / 1.05, 0, 1);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const lieSign = ribbonSide > 0 ? 1 : -1;

    const crouch = Math.sin(clamp(p / 0.36, 0, 1) * Math.PI);
    const rollRaw = clamp((p - 0.14) / 0.86, 0, 1);
    const roll = 1 - Math.pow(1 - rollRaw, 3);
    const settle = rollRaw > 0.72 ? Math.sin(((rollRaw - 0.72) / 0.28) * Math.PI) * 1.6 : 0;

    out.turn = lerp(0, 0.14, roll);
    out.suppressEyes = p > 0.24;
    out.armLInFront = roll > 0.3;
    out.armRInFront = roll > 0.3;

    out.root.x = lerp(0, -lieSign * 72, roll);
    out.root.y = lerp(0, -55, roll) + crouch * 6 - settle;
    out.root.rot = lerp(0, lieSign * 88, roll) + lieSign * settle * 0.4;
    out.shadow.scaleX = lerp(1, 1.92, roll);
    out.shadow.opacity = lerp(0.2, 0.26, roll);

    out.body.rot = lerp(0, lieSign * 2.5, roll);
    out.face.y = lerp(0, 1.5, roll);

    out.legL.rot = lerp(0, 8, roll) - crouch * 5;
    out.legL.x = lerp(0, -5, roll);
    out.legL.y = lerp(0, 2, roll) - crouch * 2;
    out.legR.rot = lerp(0, -6, roll) + crouch * 5;
    out.legR.x = lerp(0, -3, roll);
    out.legR.y = lerp(0, -3, roll) - crouch * 2;

    out.armL.rot = lerp(0, -66, roll);
    out.armL.x = lerp(0, 8, roll);
    out.armL.y = lerp(0, 4, roll);
    out.armR.rot = lerp(0, -108, roll);
    out.armR.x = lerp(0, -6, roll);
    out.armR.y = lerp(0, -4, roll);

    out.windX = lerp(0, 160, roll);
    out.windY = lerp(0, 300, roll);
    out.chainRestScale = lerp(1, 0.3, roll);
    out.gravityScale = lerp(1, 1.35, roll);
    if (p >= 1) out.nextPose = 'sleep';
  },

  // 2b: 睡眠循环（对照 04 设计稿：整片水平侧躺，丝带沿地板下缘向左侧长铺展开，呼吸轻微起伏）
  sleep(ctx, out) {
    const t = ctx.time;
    const slowBreath = Math.sin(t * 1.25);
    const breathLag = Math.sin(t * 1.25 - 0.65);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const lieSign = ribbonSide > 0 ? 1 : -1;

    out.turn = 0.14;
    out.suppressEyes = true;
    out.armLInFront = true;
    out.armRInFront = true;

    out.root.x = -lieSign * 72;
    out.root.y = -55;
    out.root.rot = lieSign * 88 + slowBreath * 0.8;
    out.shadow.scaleX = 1.92 + slowBreath * 0.04;
    out.shadow.opacity = 0.26;

    out.body.y = slowBreath * 1.0;
    out.body.rot = lieSign * 2.5 + slowBreath * 1.4;
    out.body.scaleY = 1 + slowBreath * 0.015;
    out.face.y = 1.5 + breathLag * 0.8;

    out.legL.rot = 8 + breathLag * 1.6;
    out.legL.x = -5;
    out.legL.y = 2;
    out.legR.rot = -6 + breathLag * 2.0;
    out.legR.x = -3;
    out.legR.y = -3;

    out.armL.rot = -66 + breathLag * 2.2;
    out.armL.x = 8;
    out.armL.y = 4 - breathLag * 0.6;
    out.armR.rot = -108 + slowBreath * 1.2;
    out.armR.x = -6;
    out.armR.y = -4;

    out.windX = 160;
    out.windY = 300;
    out.chainRestScale = 0.3;
    out.gravityScale = 1.35;
  },

  // 2c: 醒来
  sleep_wake(ctx, out) {
    const p = clamp(ctx.poseTime / 1.0, 0, 1);
    const rise = clamp(p / 0.68, 0, 1);
    const ease = 1 - Math.pow(1 - rise, 3);
    const stretch = Math.sin(clamp((p - 0.36) / 0.56, 0, 1) * Math.PI);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const lieSign = ribbonSide > 0 ? 1 : -1;

    out.turn = lerp(0.14, 0, ease);
    out.suppressEyes = p < 0.28;
    if (p < 0.45) {
      out.armLInFront = true;
      out.armRInFront = true;
    }

    out.root.x = lerp(-lieSign * 72, 0, ease);
    out.root.y = lerp(-55, 0, ease) - stretch * 5;
    out.root.rot = lerp(lieSign * 88, 0, ease);
    out.shadow.scaleX = lerp(1.92, 1, ease);
    out.shadow.opacity = lerp(0.26, 0.2, ease);

    out.body.rot = lerp(lieSign * 2.5, 0, ease) - stretch * 5;
    out.body.scaleY = 1 + stretch * 0.03;
    out.face.y = lerp(1.5, 0, ease) - stretch * 1.5;

    out.legL.rot = lerp(8, 0, ease);
    out.legL.x = lerp(-5, 0, ease);
    out.legL.y = lerp(2, 0, ease);
    out.legR.rot = lerp(-6, 0, ease);
    out.legR.x = lerp(-3, 0, ease);
    out.legR.y = lerp(-3, 0, ease);

    out.armL.rot = lerp(-66, 0, ease) + stretch * 68;
    out.armL.x = lerp(8, 0, ease);
    out.armL.y = lerp(4, 0, ease);
    out.armR.rot = lerp(-108, 0, ease) - stretch * 68;
    out.armR.x = lerp(-6, 0, ease);
    out.armR.y = lerp(-4, 0, ease);

    out.windX = lerp(160, ribbonSide * 80, ease);
    out.windY = lerp(220 * (1 - rise), 0, rise);
    out.chainRestScale = lerp(0.02, 1, ease);
    out.gravityScale = lerp(1.35, 1, ease);
    if (p >= 1) out.nextPose = 'stand';
  },

  // 3: 被拎起（通用顶部挂点单摆悬吊：根据不同宠物 rig 自动计算吊点高度）
  drag(ctx, out) {
    const t = ctx.time;
    const dangle = Math.sin(t * 5.2);
    const kick = Math.sin(t * 10.5);
    const vx = clamp(ctx.externalVx, -650, 650);
    const vy = clamp(ctx.externalVy, -650, 650);

    const swingDeg = clamp(-vx * 0.055 * ctx.facing, -26, 26) + dangle * 5.5;
    const rad = (swingDeg * Math.PI) / 180;
    const hangH = ctx.hangHeight ?? 155;

    out.turn = 0.06;
    out.root.x = hangH * Math.sin(rad);
    out.root.y = -24 + hangH * (1 - Math.cos(rad)) * 0.45;
    out.root.rot = swingDeg;
    out.root.scaleX = 0.94;
    out.root.scaleY = 1.09;
    out.shadow.scaleX = 0.46;
    out.shadow.opacity = 0.07;

    out.body.y = 2.0;
    out.body.rot = clamp(-vx * 0.025 * ctx.facing, -12, 12) - swingDeg * 0.18;

    out.legL.y = 2;
    out.legL.rot = -10 + kick * 16;
    out.legR.y = 2;
    out.legR.rot = 10 - kick * 16;

    out.armL.rot = -14 + Math.sin(t * 8.5) * 12;
    out.armR.rot = 14 - Math.sin(t * 8.5) * 12;

    out.gravityScale = 1.55;
    out.windX = -vx * ctx.facing * 1.35;
    out.windY = -vy * 1.05;
  },

  // 4: 贴边爬（双手交替前抓高边 + 抬膝踩踏墙缘）
  climb(ctx, out) {
    const t = ctx.time * 6.2;
    const s = Math.sin(t);
    const c = Math.cos(t);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const fwd = ribbonSide > 0 ? -1 : 1;

    out.turn = 0.8;
    out.showFarArm = true;
    out.farLegFaceFwd = true;
    out.root.y = -8 + Math.abs(s) * -5;
    out.root.rot = fwd * 6 + s * 3.5;
    out.shadow.scaleX = 0.65;
    out.shadow.opacity = 0.1;

    out.body.rot = -s * 4.5;
    if (ribbonSide >= 0) {
      out.armL.rot = 88 + s * 22;
      out.armL.x = -5;
      out.armL.y = -4 - Math.max(0, s) * 8;
      out.armR.rot = 138 - s * 18;
      out.armR.x = -24;
      out.armR.y = -15 - Math.max(0, -s) * 8;
    } else {
      out.armR.rot = -88 - s * 22;
      out.armR.x = 5;
      out.armR.y = -4 - Math.max(0, s) * 8;
      out.armL.rot = -138 + s * 18;
      out.armL.x = 24;
      out.armL.y = -15 - Math.max(0, -s) * 8;
    }
    const liftL = Math.max(0, -c);
    const liftR = Math.max(0, c);
    out.legL.rot = -fwd * (28 + liftL * 24);
    out.legL.y = -6 - liftL * 8;
    out.legR.rot = -fwd * (28 + liftR * 24);
    out.legR.y = -6 - liftR * 8;
    out.windX = ribbonSide * 30;
    out.windY = 160;
    out.gazeOverrideX = ctx.facing * 32;
    out.gazeOverrideY = -48;
    out.gazeReason = 'pose';
  },

  // 5: 跳（蓄力→腾空→自动衔接落地缓冲→站立，控制在画框安全高度内）
  jump(ctx, out) {
    const p = clamp(ctx.poseTime / 0.88, 0, 1);
    if (p < 0.22) {
      const c = Math.sin((p / 0.22) * Math.PI * 0.5);
      out.root.y = c * 11;
      out.root.scaleX = 1 + c * 0.14;
      out.root.scaleY = 1 - c * 0.16;
      out.shadow.scaleX = 1 + c * 0.16;
      out.armL.rot = -22 * c;
      out.armR.rot = 22 * c;
    } else {
      const air = (p - 0.22) / 0.78;
      const h = Math.sin(air * Math.PI);
      const vel = Math.cos(air * Math.PI);
      out.root.y = -h * 42;
      out.root.scaleX = 1 - Math.abs(vel) * 0.09;
      out.root.scaleY = 1 + Math.abs(vel) * 0.11;
      out.shadow.scaleX = 1 - h * 0.48;
      out.shadow.opacity = 0.2 * (1 - h * 0.6);
      out.armL.rot = 54 * h;
      out.armR.rot = -54 * h;
      out.legL.rot = -14 + air * 26;
      out.legR.rot = 14 - air * 26;
      out.windY = vel * 340;
    }
    if (p >= 1) out.nextPose = 'land';
  },

  // 6: 掉落（高空自由落体，四肢惊慌乱挥、丝带朝上猛吹）
  fall(ctx, out) {
    const t = ctx.time;
    const flail = Math.sin(t * 16);
    out.turn = 0.12;
    out.root.y = Math.sin(t * 6) * 3;
    out.root.rot = flail * 7;
    out.root.scaleX = 0.92;
    out.root.scaleY = 1.09;
    out.shadow.scaleX = 0.48;
    out.shadow.opacity = 0.07;

    out.body.rot = -flail * 4;
    out.armL.rot = 68 + flail * 18;
    out.armR.rot = -68 + flail * 18;
    out.legL.rot = flail * 24;
    out.legR.rot = -flail * 24;
    out.windY = -580;
    out.windX = 80;
    out.gazeOverrideX = 0;
    out.gazeOverrideY = 58;
    out.gazeReason = 'pose';
  },

  // 7: 落地（受 landingImpact 0~100 控制冲击力度，播完回 stand）
  land(ctx, out) {
    const impact = clamp((ctx.landingImpact ?? 50) / 100, 0.1, 1);
    const dur = lerp(0.35, 0.72, impact);
    const p = clamp(ctx.poseTime / dur, 0, 1);
    const env = Math.exp(-5.2 * p) * Math.sin(p * Math.PI * 2.6);
    const squash = Math.sin(clamp(p / 0.38, 0, 1) * Math.PI) * impact;

    out.root.y = squash * 20;
    out.root.scaleX = 1 + squash * 0.34 - env * 0.08 * impact;
    out.root.scaleY = 1 - squash * 0.32 + env * 0.08 * impact;
    out.shadow.scaleX = 1 + squash * 0.42;
    out.shadow.opacity = 0.22 + squash * 0.12;

    out.body.rot = squash * 8;
    out.armL.rot = -squash * 45;
    out.armR.rot = squash * 45;
    out.legL.y = -squash * 8;
    out.legR.y = -squash * 8;
    out.windY = squash * 380;
    if (p >= 1) out.nextPose = 'stand';
  },

  // 8: 被抛飞（围绕身体中心在空中翻滚旋转，倒立时也保持离地安全高度不穿地）
  toss(ctx, out) {
    const t = ctx.time;
    const rad = t * 6.5;
    const deg = (rad * 180) / Math.PI;
    const pivotHeight = 96;
    out.turn = 0.15;
    out.root.y = -28 - pivotHeight * (1 - Math.cos(rad)) + Math.sin(t * 4.5) * 6;
    out.root.x = -pivotHeight * Math.sin(rad);
    out.root.rot = deg;
    out.root.scaleX = 0.96;
    out.root.scaleY = 1.04;
    out.shadow.scaleX = 0.42;
    out.shadow.opacity = 0.07;

    out.armL.rot = 55;
    out.armR.rot = -55;
    out.legL.rot = 22;
    out.legR.rot = -22;
    out.windX = Math.cos(rad) * 420;
    out.windY = -Math.sin(rad) * 420 - 180;
  },

  // 9: 扒边探头（侧身紧靠边缘扒手稳住，倾斜身体往下探出半个身子好奇张望）
  peek(ctx, out) {
    const t = ctx.time;
    const bob = Math.sin(t * 2.3);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const fwd = ribbonSide > 0 ? -1 : 1;
    out.turn = 0.48;
    out.farLegFaceFwd = true;
    out.root.y = 12 + bob * 2.5;
    out.root.rot = fwd * (20 + Math.sin(t * 1.4) * 3);
    out.shadow.scaleX = 0.72;
    out.shadow.opacity = 0.14;

    out.body.rot = fwd * 5 + bob * 1.8;
    if (ribbonSide >= 0) {
      out.armLInFront = true;
      out.armL.x = -6;
      out.armL.y = 2;
      out.armL.rot = 28 + bob * 4;
    } else {
      out.armRInFront = true;
      out.armR.x = 6;
      out.armR.y = 2;
      out.armR.rot = -28 - bob * 4;
    }
    out.legL.rot = -fwd * 24;
    out.legL.y = -8;
    out.legR.rot = -fwd * 6;
    out.legR.y = -4;
    out.gazeOverrideX = ctx.facing * 72;
    out.gazeOverrideY = 18 + Math.sin(t * 1.8) * 14;
    out.gazeReason = 'pose';
  },

  // 10: 专注阅读（舒适坐稳或微屈前倾，双手从两侧向胸前抱弯捧住虚空书本，眼神左右均匀扫读）
  read(ctx, out) {
    const t = ctx.time;
    const scan = ((t * 0.65) % 1) * 2 - 1;
    const nod = Math.sin(t * 2.4);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const fwd = ribbonSide > 0 ? -1 : 1;
    out.turn = 0.12;
    out.root.y = 14;
    out.root.scaleX = 1.03;
    out.root.scaleY = 0.96;
    out.body.rot = fwd * 3 + nod * 1.8;
    out.face.y = 3.0;
    out.armLInFront = true;
    out.armRInFront = true;
    out.farLegFaceFwd = true;
    out.legL.x = -3;
    out.legL.y = -8;
    out.legL.rot = -fwd * 78;
    out.legR.x = -12;
    out.legR.y = -6;
    out.legR.rot = -fwd * 56;
    // 双臂向内环抱捧书于胸前
    out.armL.rot = -104 + nod * 3;
    out.armL.x = 2;
    out.armL.y = 4;
    out.armR.rot = 104 - nod * 3;
    out.armR.x = -2;
    out.armR.y = 4;
    out.windX = ribbonSide * 58;
    out.windY = -12;
    out.gazeOverrideX = scan * 70;
    out.gazeOverrideY = 48;
    out.gazeReason = 'pose';
    out.chainRestScale = 0.35;
  },

  // 11: 打哈欠 + 伸懒腰（双臂高举舒展过肩 + 惊呼张嘴联动）
  yawn_stretch(ctx, out) {
    const p = clamp(ctx.poseTime / 2.1, 0, 1);
    const stretch = Math.sin(clamp((p - 0.08) / 0.74, 0, 1) * Math.PI);
    out.suppressEyes = stretch > 0.28;
    if (stretch > 0.35) out.mouthOverride = 'surprised';
    out.root.y = -stretch * 8;
    out.root.scaleX = 1 - stretch * 0.08;
    out.root.scaleY = 1 + stretch * 0.14;
    out.body.rot = -stretch * 8;
    out.armL.rot = stretch * 124;
    out.armL.y = -stretch * 6;
    out.armR.rot = -stretch * 124;
    out.armR.y = -stretch * 6;
    out.legL.rot = stretch * 8;
    out.legR.rot = -stretch * 8;
    out.shadow.scaleX = 1 - stretch * 0.12;
    if (p >= 1) out.nextPose = 'stand';
  },

  // 12: 四处看（大幅左右转身张望）
  look_around(ctx, out) {
    const t = ctx.time;
    const scan = Math.sin(t * 1.7);
    out.turn = Math.abs(scan) * 0.44;
    out.body.rot = scan * 9;
    out.face.x = scan * 6;
    out.face.y = Math.cos(t * 3.4) * 2.0;
    out.gazeOverrideX = scan * 88;
    out.gazeOverrideY = -10;
    out.gazeReason = 'pose';
    out.armL.rot = 18 + scan * 18;
    out.armR.rot = -18 + scan * 18;
  },

  // 13: 微风飘舞（书签精灵专属：纸片轻盈被风托起摇曳）
  flutter(ctx, out) {
    const t = ctx.time;
    const floatY = Math.sin(t * 2.8);
    const sway = Math.sin(t * 1.9);
    out.turn = Math.abs(sway) * 0.28;
    out.root.y = -18 + floatY * 7;
    out.root.rot = sway * 14;
    out.shadow.scaleX = 0.65 - floatY * 0.08;
    out.shadow.opacity = 0.1;
    out.body.rot = -sway * 8;
    out.armL.rot = 54 + sway * 18;
    out.armR.rot = -54 + sway * 18;
    out.legL.rot = sway * 14;
    out.legR.rot = -sway * 10;
    out.windX = sway * 260;
    out.windY = -130;
  },

  // 14: 开心蹦（对照 04 设计稿：欢呼雀跃大字张臂跃起 + 曲腿俏皮踢蹬）
  happy_hop(ctx, out) {
    const t = ctx.time * 7.2;
    const hop = Math.abs(Math.sin(t));
    const sway = Math.sin(t * 0.5);
    out.turn = 0.08;
    out.root.y = -8 - hop * 24;
    out.root.rot = sway * 6.5;
    out.root.scaleX = 1 - (hop - 0.5) * 0.1;
    out.root.scaleY = 1 + (hop - 0.5) * 0.12;
    out.shadow.scaleX = 0.92 - hop * 0.34;
    out.shadow.opacity = 0.18 * (1 - hop * 0.5);
    out.armL.rot = 104 + hop * 18;
    out.armR.rot = -104 - hop * 18;
    out.legL.rot = -22 - hop * 20 + sway * 10;
    out.legL.y = -5 - hop * 6;
    out.legR.rot = 22 + hop * 20 - sway * 10;
    out.legR.y = -5 - hop * 6;
    out.windY = -hop * 200;
  },

  // 15: 受惊（瞬间弹起微颤，播完顺滑回正）
  startle(ctx, out) {
    const p = clamp(ctx.poseTime / 0.85, 0, 1);
    const jump = Math.sin(clamp(p / 0.45, 0, 1) * Math.PI);
    const shiver = Math.sin(ctx.time * 48) * (1 - p);

    if (jump > 0.28) out.mouthOverride = 'surprised';
    out.root.y = -jump * 24;
    out.root.x = shiver * 4;
    out.root.scaleX = 1 - jump * 0.13;
    out.root.scaleY = 1 + jump * 0.16;
    out.shadow.scaleX = 1 - jump * 0.36;
    out.body.rot = shiver * 6;
    out.armL.rot = 78 * Math.max(jump, 0.45 * (1 - p));
    out.armR.rot = -78 * Math.max(jump, 0.45 * (1 - p));
    out.legL.rot = -16 * jump;
    out.legR.rot = 16 * jump;
    out.windY = -jump * 280;
    if (p >= 1) out.nextPose = 'stand';
  },

  // 16: 挥手打招呼（高举小手欢快招手）
  wave(ctx, out) {
    const t = ctx.time;
    const wave = Math.sin(t * 11);
    const bob = Math.sin(t * 5.5);
    out.turn = 0.08;
    out.root.y = -Math.abs(bob) * 5;
    out.body.rot = -5 + wave * 3;
    out.armL.rot = 114 + wave * 24;
    out.armL.y = -4;
    out.armR.rot = -6 + bob * 4;
  },

  // 17a: 梳理进入（对照 04 设计稿：坐地前伸双腿、一臂曲起至嘴边微笑准备舔毛）
  groom_enter(ctx, out) {
    const p = clamp(ctx.poseTime / 0.48, 0, 1);
    const ease = 1 - Math.pow(1 - p, 2);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const fwd = ribbonSide > 0 ? -1 : 1;

    out.turn = lerp(0, 0.16, ease);
    out.root.y = lerp(0, 14, ease);
    out.root.scaleX = lerp(1, 1.03, ease);
    out.root.scaleY = lerp(1, 0.96, ease);
    out.shadow.scaleX = lerp(1, 1.24, ease);
    out.shadow.opacity = lerp(0.2, 0.25, ease);

    out.armLInFront = true;
    out.armRInFront = true;
    out.farLegFaceFwd = true;
    out.suppressedEyeStyle = 'closed_happy';

    out.legL.x = lerp(0, -5, ease);
    out.legL.y = lerp(0, -9, ease);
    out.legL.rot = lerp(0, -fwd * 82, ease);
    out.legR.x = lerp(0, 6, ease);
    out.legR.y = lerp(0, -7, ease);
    out.legR.rot = lerp(0, -fwd * 75, ease);

    out.body.rot = lerp(0, fwd * 4, ease);
    out.face.y = lerp(0, 2.0, ease);

    if (ribbonSide >= 0) {
      out.armL.x = lerp(0, 4, ease);
      out.armL.y = lerp(0, -6, ease);
      out.armL.rot = lerp(0, -134, ease);
      out.armR.x = lerp(0, 1, ease);
      out.armR.y = lerp(0, 1, ease);
      out.armR.rot = lerp(0, 6, ease);
    } else {
      out.armR.x = lerp(0, -4, ease);
      out.armR.y = lerp(0, -6, ease);
      out.armR.rot = lerp(0, 134, ease);
      out.armL.x = lerp(0, -1, ease);
      out.armL.y = lerp(0, 1, ease);
      out.armL.rot = lerp(0, -6, ease);
    }
    out.gazeOverrideX = ribbonSide * 26 * ease;
    out.gazeOverrideY = 30 * ease;
    out.gazeReason = 'pose';
    if (p >= 1) out.nextPose = 'groom';
  },

  // 17b: 梳理循环（对照 04 设计稿：笑弯弯眼 ^ ^、一臂自然撑地、一臂抬向嘴边舔爪）
  groom(ctx, out) {
    const t = ctx.time;
    const slow = t * 2.2;
    const lick = Math.sin(slow) * 0.5 + 0.5;
    const dip = Math.pow(Math.max(0, Math.sin(slow)), 1.4);
    const breath = Math.sin(t * 1.6);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const fwd = ribbonSide > 0 ? -1 : 1;

    out.turn = 0.16 + lick * 0.03;
    out.root.y = 14;
    out.root.scaleX = 1.03 + breath * 0.01;
    out.root.scaleY = 0.96 - breath * 0.01;
    out.shadow.scaleX = 1.24;
    out.shadow.opacity = 0.25;

    out.armLInFront = true;
    out.armRInFront = true;
    out.farLegFaceFwd = true;
    out.suppressEyes = true;
    out.suppressedEyeStyle = 'closed_happy';

    out.legL.x = -5;
    out.legL.y = -9;
    out.legL.rot = -fwd * (82 + breath * 2.0);
    out.legR.x = 6;
    out.legR.y = -7;
    out.legR.rot = -fwd * (75 - breath * 2.0);

    out.body.rot = fwd * (5.5 + dip * 3.0);
    out.face.y = 3.0 + dip * 2.0;

    if (ribbonSide >= 0) {
      out.armL.x = 4 + lick * 3;
      out.armL.y = -6 - lick * 4;
      out.armL.rot = -134 - lick * 8;
      out.armR.x = 1;
      out.armR.y = 1;
      out.armR.rot = 6 - breath * 2.0;
    } else {
      out.armR.x = -4 - lick * 3;
      out.armR.y = -6 - lick * 4;
      out.armR.rot = 134 + lick * 8;
      out.armL.x = -1;
      out.armL.y = 1;
      out.armL.rot = -6 + breath * 2.0;
    }

    out.windX = ribbonSide * (48 + lick * 32);
    out.windY = -12;
    out.chainRestScale = 0.35;
    out.gazeOverrideX = ribbonSide * 30;
    out.gazeOverrideY = 34;
    out.gazeReason = 'pose';
  },

  // 17c: 梳理退出
  groom_exit(ctx, out) {
    const p = clamp(ctx.poseTime / 0.42, 0, 1);
    const ease = 1 - Math.pow(1 - p, 2);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const fwd = ribbonSide > 0 ? -1 : 1;

    out.turn = lerp(0.16, 0, ease);
    out.root.y = lerp(14, 0, ease);
    out.root.scaleX = lerp(1.03, 1, ease);
    out.root.scaleY = lerp(0.96, 1, ease);
    out.armLInFront = p < 0.7;
    out.armRInFront = p < 0.7;
    out.farLegFaceFwd = p < 0.5;
    out.suppressedEyeStyle = 'closed_happy';

    out.legL.x = lerp(-5, 0, ease);
    out.legL.y = lerp(-9, 0, ease);
    out.legL.rot = lerp(-fwd * 82, 0, ease);
    out.legR.x = lerp(6, 0, ease);
    out.legR.y = lerp(-7, 0, ease);
    out.legR.rot = lerp(-fwd * 75, 0, ease);

    out.body.rot = lerp(fwd * 4, 0, ease);
    out.face.y = lerp(2.0, 0, ease);

    if (ribbonSide >= 0) {
      out.armL.x = lerp(4, 0, ease);
      out.armL.y = lerp(-6, 0, ease);
      out.armL.rot = lerp(-134, 0, ease);
      out.armR.x = lerp(1, 0, ease);
      out.armR.y = lerp(1, 0, ease);
      out.armR.rot = lerp(6, 0, ease);
    } else {
      out.armR.x = lerp(-4, 0, ease);
      out.armR.y = lerp(-6, 0, ease);
      out.armR.rot = lerp(134, 0, ease);
      out.armL.x = lerp(-1, 0, ease);
      out.armL.y = lerp(1, 0, ease);
      out.armL.rot = lerp(-6, 0, ease);
    }
    if (p >= 1) out.nextPose = 'stand';
  },

  // 18a: 吃喝进入
  eat_enter(ctx, out) {
    const p = clamp(ctx.poseTime / 0.45, 0, 1);
    const ease = 1 - Math.pow(1 - p, 2);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const fwd = ribbonSide > 0 ? -1 : 1;

    out.turn = lerp(0, 0.34, ease);
    out.root.y = lerp(0, 15, ease);
    out.root.scaleX = lerp(1, 1.03, ease);
    out.root.scaleY = lerp(1, 0.96, ease);
    out.armLInFront = true;
    out.armRInFront = true;
    out.farLegFaceFwd = true;

    out.legL.x = lerp(0, -5, ease);
    out.legL.y = lerp(0, -9, ease);
    out.legL.rot = lerp(0, -fwd * 80, ease);
    out.legR.x = lerp(0, 6, ease);
    out.legR.y = lerp(0, -7, ease);
    out.legR.rot = lerp(0, -fwd * 74, ease);

    out.body.rot = lerp(0, fwd * 6, ease);
    out.face.y = lerp(0, 3.0, ease);
    out.face.x = lerp(0, fwd * 3, ease);

    if (ribbonSide >= 0) {
      out.armL.rot = lerp(0, -92, ease);
      out.armL.x = lerp(0, 6, ease);
      out.armL.y = lerp(0, 14, ease);
      out.armR.rot = lerp(0, 6, ease);
      out.armR.x = lerp(0, 2, ease);
      out.armR.y = lerp(0, -2, ease);
    } else {
      out.armR.rot = lerp(0, 92, ease);
      out.armR.x = lerp(0, -6, ease);
      out.armR.y = lerp(0, 14, ease);
      out.armL.rot = lerp(0, -6, ease);
      out.armL.x = lerp(0, -2, ease);
      out.armL.y = lerp(0, -2, ease);
    }

    out.gazeOverrideX = ctx.facing * 42 * ease;
    out.gazeOverrideY = 46 * ease;
    out.gazeReason = 'pose';
    if (p >= 1) out.nextPose = 'eat';
  },

  // 18b: 吃喝循环（小爪在嘴下方送食不挡眼，满足咀嚼）
  eat(ctx, out) {
    const t = ctx.time;
    const feed = Math.sin(t * 2.6) * 0.5 + 0.5;
    const chew = Math.abs(Math.sin(t * 7.8)) * (1 - feed * 0.6);
    const bitePeak = Math.pow(feed, 2.2);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const fwd = ribbonSide > 0 ? -1 : 1;

    out.turn = 0.34;
    out.root.y = 15;
    out.root.scaleX = 1.03 + chew * 0.025;
    out.root.scaleY = 0.96 - chew * 0.025;
    out.armLInFront = true;
    out.armRInFront = true;
    out.farLegFaceFwd = true;

    out.legL.x = -5;
    out.legL.y = -9;
    out.legL.rot = -fwd * 80;
    out.legR.x = 6;
    out.legR.y = -7;
    out.legR.rot = -fwd * 74;

    out.body.rot = fwd * (6 + bitePeak * 5 + chew * 2.5);
    out.face.y = 3.0 + bitePeak * 3.0 + chew * 2.0;
    out.face.x = fwd * 3;

    if (ribbonSide >= 0) {
      out.armL.rot = -92 - feed * 10;
      out.armL.x = 6 + feed * 2;
      out.armL.y = 14 - feed * 4;
      out.armR.rot = 6 + bitePeak * 8;
      out.armR.x = 2;
      out.armR.y = -2;
    } else {
      out.armR.rot = 92 + feed * 10;
      out.armR.x = -6 - feed * 2;
      out.armR.y = 14 - feed * 4;
      out.armL.rot = -6 - bitePeak * 8;
      out.armL.x = -2;
      out.armL.y = -2;
    }

    if (bitePeak > 0.65) out.mouthOverride = 'surprised';
    else if (chew > 0.45) out.mouthOverride = 'happy';

    out.windX = ribbonSide * (68 + chew * 18);
    out.windY = -12;
    out.chainRestScale = 0.35;
    out.gazeOverrideX = ctx.facing * 45;
    out.gazeOverrideY = 48;
    out.gazeReason = 'pose';
  },

  // 18c: 吃喝退出
  eat_exit(ctx, out) {
    const p = clamp(ctx.poseTime / 0.44, 0, 1);
    const ease = 1 - Math.pow(1 - p, 2);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const fwd = ribbonSide > 0 ? -1 : 1;

    out.turn = lerp(0.34, 0, ease);
    out.root.y = lerp(15, 0, ease);
    out.root.scaleX = lerp(1.03, 1, ease);
    out.root.scaleY = lerp(0.96, 1, ease);
    out.armLInFront = p < 0.7;
    out.armRInFront = p < 0.7;
    out.farLegFaceFwd = p < 0.5;

    out.legL.x = lerp(-5, 0, ease);
    out.legL.y = lerp(-9, 0, ease);
    out.legL.rot = lerp(-fwd * 80, 0, ease);
    out.legR.x = lerp(6, 0, ease);
    out.legR.y = lerp(-7, 0, ease);
    out.legR.rot = lerp(-fwd * 74, 0, ease);

    out.body.rot = lerp(fwd * 6, 0, ease);
    out.face.y = lerp(3.0, 0, ease);
    out.face.x = lerp(fwd * 3, 0, ease);

    if (ribbonSide >= 0) {
      out.armL.rot = lerp(-92, 0, ease);
      out.armL.x = lerp(6, 0, ease);
      out.armL.y = lerp(14, 0, ease);
      out.armR.rot = lerp(6, 0, ease);
      out.armR.x = lerp(2, 0, ease);
      out.armR.y = lerp(-2, 0, ease);
    } else {
      out.armR.rot = lerp(92, 0, ease);
      out.armR.x = lerp(-6, 0, ease);
      out.armR.y = lerp(14, 0, ease);
      out.armL.rot = lerp(-6, 0, ease);
      out.armL.x = lerp(-2, 0, ease);
      out.armL.y = lerp(-2, 0, ease);
    }
    if (p >= 1) out.nextPose = 'stand';
  },

  // 19a: 韵律弹跳进入（微屈蓄节拍，准备开心大字蹦跳）
  bounce_enter(ctx, out) {
    const p = clamp(ctx.poseTime / 0.28, 0, 1);
    const c = Math.sin(p * Math.PI * 0.5);

    out.root.y = 8 * c;
    out.root.scaleX = 1 + 0.08 * c;
    out.root.scaleY = 1 - 0.1 * c;
    out.legL.y = -5 * c;
    out.legR.y = -5 * c;
    out.armL.rot = -16 * c;
    out.armR.rot = 16 * c;
    if (p >= 1) out.nextPose = 'bounce';
  },

  // 19b: 韵律弹跳循环（对照 04 设计稿：张臂上举 45~60° 轻快跳跃 + 双脚凌空俏皮曲踢）
  bounce(ctx, out) {
    const phase = ctx.time * 6.8;
    const hop = Math.abs(Math.sin(phase));
    const sway = Math.sin(phase * 0.5);

    out.turn = Math.abs(sway) * 0.1;
    out.root.y = -8 - hop * 24;
    out.root.rot = sway * 5.0;
    out.root.scaleX = 1 - (hop - 0.35) * 0.08;
    out.root.scaleY = 1 + (hop - 0.35) * 0.1;
    out.shadow.scaleX = 0.92 - hop * 0.34;
    out.shadow.opacity = 0.2 * (1 - hop * 0.48);

    out.body.rot = -sway * 4;
    out.armL.rot = 102 + hop * 18;
    out.armR.rot = -102 - hop * 18;
    out.legL.rot = -20 - hop * 20 + sway * 7;
    out.legL.y = -5 - hop * 6;
    out.legR.rot = 20 + hop * 20 - sway * 7;
    out.legR.y = -5 - hop * 6;
    out.windY = (0.25 - hop) * 240;
  },

  // 19c: 韵律弹跳退出
  bounce_exit(ctx, out) {
    const p = clamp(ctx.poseTime / 0.34, 0, 1);
    const ease = 1 - Math.pow(1 - p, 2);
    const hop = (1 - ease) * Math.sin(p * Math.PI) * 8;

    out.root.y = -hop;
    out.root.scaleX = lerp(1.04, 1, ease);
    out.root.scaleY = lerp(0.96, 1, ease);
    out.armL.rot = lerp(64, 0, ease);
    out.armR.rot = lerp(-64, 0, ease);
    out.legL.rot = lerp(-14, 0, ease);
    out.legR.rot = lerp(14, 0, ease);
    if (p >= 1) out.nextPose = 'stand';
  },

  // 20a: 扑进入（对照 04 设计稿：3/4 清晰瞪眼压低前倾蓄力、远手前探、近手收腰准备）
  pounce_enter(ctx, out) {
    const p = clamp(ctx.poseTime / 0.56, 0, 1);
    const c = 1 - Math.pow(1 - p, 2);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const fwd = ribbonSide > 0 ? -1 : 1;
    const worldFwd = ctx.facing < 0 ? -1 : 1;
    const wiggle = Math.sin(p * Math.PI * 5) * clamp((p - 0.16) / 0.84, 0, 1);

    out.turn = lerp(0, 0.48, c);
    out.showFarArm = true;
    out.farLegFaceFwd = true;
    out.root.x = -worldFwd * 14 * c;
    out.root.y = 14 * c;
    out.root.rot = fwd * (18 * c);
    out.root.scaleX = 1 + 0.06 * c;
    out.root.scaleY = 1 - 0.1 * c;
    out.shadow.scaleX = 1 + 0.24 * c;

    out.legL.y = -12 * c;
    out.legR.y = -10 * c;
    out.legL.rot = -fwd * 38 * c;
    out.legR.rot = -fwd * 28 * c;

    out.body.rot = fwd * 6 * c + wiggle * 4;
    out.face.y = 3 * c;
    out.face.x = fwd * 3 * c;

    if (ribbonSide >= 0) {
      out.armLInFront = true;
      out.armL.rot = 68 * c;
      out.armL.x = -6 * c;
      out.armL.y = 2 * c;
      out.armRInFront = false;
      out.armR.rot = 152 * c;
      out.armR.x = -16 * c;
      out.armR.y = -2 * c;
    } else {
      out.armRInFront = true;
      out.armR.rot = -68 * c;
      out.armR.x = 6 * c;
      out.armR.y = 2 * c;
      out.armLInFront = false;
      out.armL.rot = -152 * c;
      out.armL.x = 16 * c;
      out.armL.y = -2 * c;
    }

    out.mouthOverride = 'angry';
    out.windX = ribbonSide * 110 * c;
    out.gazeOverrideX = worldFwd * 88;
    out.gazeOverrideY = 26;
    out.gazeReason = 'pose';
    if (p >= 1) out.nextPose = 'pounce';
  },

  // 20b: 扑中段（清晰真侧面腾空前扑，零重影）
  pounce(ctx, out) {
    const p = clamp(ctx.poseTime / 0.52, 0, 1);
    const air = Math.sin(p * Math.PI);
    const fwdEase = Math.sin(p * Math.PI * 0.5);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const fwd = ribbonSide > 0 ? -1 : 1;
    const worldFwd = ctx.facing < 0 ? -1 : 1;

    out.turn = 0.88;
    out.showFarArm = true;
    out.farLegFaceFwd = true;
    out.root.x = lerp(-worldFwd * 12, worldFwd * 34, fwdEase);
    out.root.y = lerp(14, 0, clamp(p / 0.16, 0, 1)) - air * 44;
    out.root.rot = fwd * lerp(18, 30, p);
    out.root.scaleX = 1 - air * 0.06;
    out.root.scaleY = 1 + air * 0.12;
    out.shadow.scaleX = 1 - air * 0.48;
    out.shadow.opacity = 0.2 * (1 - air * 0.6);

    out.body.rot = fwd * lerp(6, 10, p);
    out.face.x = fwd * 3;

    if (ribbonSide >= 0) {
      out.armLInFront = true;
      out.armL.rot = 64 + 18 * air;
      out.armL.x = -6;
      out.armL.y = -4;
      out.armR.rot = 176 + 12 * air;
      out.armR.x = -14;
    } else {
      out.armRInFront = true;
      out.armR.rot = -64 - 18 * air;
      out.armR.x = 6;
      out.armR.y = -4;
      out.armL.rot = -176 - 12 * air;
      out.armL.x = 14;
    }

    out.legL.y = -10 * air;
    out.legR.y = -10 * air;
    out.legL.rot = -fwd * 38 * air;
    out.legR.rot = -fwd * 24 * air;

    out.mouthOverride = 'happy';
    out.windX = ribbonSide * 860;
    out.windY = Math.cos(p * Math.PI) * 320;
    out.gazeOverrideX = worldFwd * 90;
    out.gazeOverrideY = lerp(-6, 36, p);
    out.gazeReason = 'pose';
    if (p >= 1) out.nextPose = 'pounce_exit';
  },

  // 20c: 扑退出（清晰 3/4 趴地按爪，不沉穿地面线，再轻快起立回站立）
  pounce_exit(ctx, out) {
    const p = clamp(ctx.poseTime / 1.38, 0, 1);
    const landCurve = clamp(p / 0.16, 0, 1);
    const pressPulse = Math.sin(clamp((p - 0.04) / 0.2, 0, 1) * Math.PI);
    const returnPhase = clamp((p - 0.72) / 0.28, 0, 1);
    const easeBack = 1 - Math.pow(1 - returnPhase, 2);
    const holdWeight = Math.sin(landCurve * Math.PI * 0.5) * (1 - easeBack);
    const pat = Math.sin(clamp((p - 0.2) / 0.5, 0, 1) * Math.PI * 2) * (1 - returnPhase);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const fwd = ribbonSide > 0 ? -1 : 1;
    const worldFwd = ctx.facing < 0 ? -1 : 1;
    const hopLift = Math.sin(returnPhase * Math.PI) * 4;

    out.turn = lerp(0.46, 0, easeBack);
    out.showFarArm = p < 0.72;
    out.farLegFaceFwd = p < 0.72;
    out.root.x = lerp(worldFwd * 34, 0, easeBack);
    out.root.y = lerp(0, 8, Math.sin(landCurve * Math.PI * 0.5)) * (1 - easeBack) + pressPulse * 2 - hopLift;
    out.root.rot = lerp(lerp(28, 16, landCurve) * fwd, 0, easeBack) + fwd * pat * 1.6;
    out.root.scaleX = (1 + holdWeight * 0.08) * (1 - easeBack * 0.02);
    out.root.scaleY = (1 - holdWeight * 0.1) * (1 + easeBack * 0.02);
    out.shadow.scaleX = 1 + holdWeight * 0.28;

    out.legL.y = -14 * holdWeight - hopLift * 0.25;
    out.legR.y = -12 * holdWeight - hopLift * 0.25;
    out.legL.rot = -fwd * 28 * holdWeight;
    out.legR.rot = -fwd * 18 * holdWeight;

    out.body.rot = lerp(fwd * 8, 0, easeBack) + fwd * pat * 3.0;
    out.face.y = 3.0 * holdWeight;
    out.face.x = fwd * 3 * holdWeight;

    if (ribbonSide >= 0) {
      out.armLInFront = p < 0.75;
      out.armL.rot = lerp(48, 0, easeBack) + pat * 9;
      out.armL.x = lerp(2, 0, easeBack);
      out.armR.rot = lerp(168, 0, easeBack);
      out.armR.x = lerp(-14, 0, easeBack);
    } else {
      out.armRInFront = p < 0.75;
      out.armR.rot = lerp(-48, 0, easeBack) - pat * 9;
      out.armR.x = lerp(-2, 0, easeBack);
      out.armL.rot = lerp(-168, 0, easeBack);
      out.armL.x = lerp(14, 0, easeBack);
    }

    if (p < 0.82) out.mouthOverride = 'cat';
    if (p < 0.76) {
      out.gazeOverrideX = worldFwd * 78;
      out.gazeOverrideY = 38;
      out.gazeReason = 'pose';
    }
    out.windX = ribbonSide * (pressPulse * 240 + pat * 160);
    out.windY = pressPulse * 210 - pat * 60;
    if (p >= 1) out.nextPose = 'stand';
  },

  // 21a: 侧身贴边攀爬（双手交替向前探抓墙边 + 双膝蹬墙上爬）
  climb_edge(ctx, out) {
    const phase = ctx.climbPhase ?? ctx.time * 6.4;
    const s = Math.sin(phase);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const fwd = ribbonSide > 0 ? -1 : 1;
    const isDown = ctx.externalVy > 10;

    out.turn = 0.8;
    out.showFarArm = true;
    out.farLegFaceFwd = true;
    out.root.y = -4 - Math.abs(s) * 4;
    out.root.rot = fwd * 6 + s * 2.8;
    out.shadow.scaleX = 0.56;
    out.shadow.opacity = 0.08;

    out.body.rot = fwd * 4 - s * 4;
    out.face.x = fwd * 3;

    if (ribbonSide >= 0) {
      out.armL.rot = 90 + s * 22;
      out.armL.x = -5;
      out.armL.y = -4 - Math.max(0, s) * 8;
      out.armR.rot = 140 - s * 18;
      out.armR.x = -24;
      out.armR.y = -16 - Math.max(0, -s) * 8;
    } else {
      out.armR.rot = -90 - s * 22;
      out.armR.x = 5;
      out.armR.y = -4 - Math.max(0, s) * 8;
      out.armL.rot = -140 + s * 18;
      out.armL.x = 24;
      out.armL.y = -16 - Math.max(0, -s) * 8;
    }

    const liftL = Math.max(0, -s);
    const liftR = Math.max(0, s);
    out.legL.rot = -fwd * (32 + liftL * 24);
    out.legL.y = -6 - liftL * 8;
    out.legR.rot = -fwd * (32 + liftR * 24);
    out.legR.y = -6 - liftR * 8;

    out.windX = ribbonSide * 30;
    out.windY = isDown ? -110 : 170;
    out.gazeOverrideX = ctx.facing * 36;
    out.gazeOverrideY = isDown ? 58 : -58;
    out.gazeReason = 'pose';
  },

  // 21b: 攀爬停顿/挂壁观望（双手一上一下稳抓墙边观望）
  climb_hold(ctx, out) {
    const breath = Math.sin(ctx.time * 2.2);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const fwd = ribbonSide > 0 ? -1 : 1;

    out.turn = 0.8;
    out.showFarArm = true;
    out.farLegFaceFwd = true;
    out.root.y = -4 + breath * 1.5;
    out.root.rot = fwd * 6;
    out.shadow.scaleX = 0.54;
    out.shadow.opacity = 0.08;

    out.body.rot = fwd * 4 - breath * 1.2;
    out.face.x = fwd * 3;

    if (ribbonSide >= 0) {
      out.armL.rot = 88 + breath * 3;
      out.armL.x = -5;
      out.armL.y = -3;
      out.armR.rot = 138;
      out.armR.x = -24;
      out.armR.y = -16;
    } else {
      out.armR.rot = -88 - breath * 3;
      out.armR.x = 5;
      out.armR.y = -3;
      out.armL.rot = -138;
      out.armL.x = 24;
      out.armL.y = -16;
    }

    out.legL.rot = -fwd * 34;
    out.legL.y = -8;
    out.legR.rot = -fwd * 42;
    out.legR.y = -11;

    out.windX = ribbonSide * 24;
    out.windY = 30;
    out.gazeOverrideX = ctx.facing * 30;
    out.gazeOverrideY = -12 + Math.sin(ctx.time * 1.2) * 20;
    out.gazeReason = 'pose';
  },

  // 21c: 翻身上台（撑手提膝干净利落落台上立）
  climb_crest(ctx, out) {
    const p = clamp(ctx.poseTime / 0.4, 0, 1);
    const ease = 1 - Math.pow(1 - p, 2);
    const lift = Math.sin(p * Math.PI);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const fwd = ribbonSide > 0 ? -1 : 1;

    out.turn = lerp(0.86, 0.08, ease);
    out.root.y = lerp(-5, 0, ease) - lift * 12;
    out.root.rot = lerp(fwd * 14, 0, ease);
    out.root.scaleX = 1 + lift * 0.06;
    out.root.scaleY = 1 - lift * 0.05;
    out.shadow.scaleX = lerp(0.56, 1, ease);
    out.shadow.opacity = lerp(0.09, 0.2, ease);

    out.body.rot = lerp(fwd * 8, 0, ease);
    out.legL.y = lerp(-16, 0, ease);
    out.legR.y = lerp(-16, 0, ease);
    out.legL.rot = lerp(-fwd * 20, 0, ease);
    out.legR.rot = lerp(-fwd * 14, 0, ease);

    if (ribbonSide >= 0) {
      out.armL.rot = lerp(-18, 0, ease);
      out.armR.rot = lerp(18, 0, ease);
    } else {
      out.armR.rot = lerp(18, 0, ease);
      out.armL.rot = lerp(-18, 0, ease);
    }

    out.windY = lift * 180;
    if (p >= 1) out.nextPose = 'stand';
  },

  // 22: 隐私捂眼（侧转背对敏感区 + 平静闭眼 + 双手对称抬起挡住视线）
  cover_eyes(ctx, out) {
    const t = ctx.time;
    const p = clamp(ctx.poseTime / 0.26, 0, 1);
    const raise = 1 - Math.pow(1 - p, 2);
    const breath = Math.sin(t * 2.2);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const fwd = ribbonSide > 0 ? -1 : 1;

    out.turn = lerp(0, 0.28, raise);
    out.root.y = 3 * raise + breath * 0.9;
    out.root.scaleX = 1 + 0.015 * raise;
    out.root.scaleY = 1 - 0.025 * raise + breath * 0.006;
    out.shadow.scaleX = 0.96;
    out.shadow.opacity = 0.22;

    out.armLInFront = true;
    out.armRInFront = true;
    out.showFarArm = true;
    out.suppressEyes = true;
    out.suppressedEyeStyle = 'closed_sleepy';
    out.mouthOverride = 'thinking';

    out.body.rot = -fwd * (3.2 * raise);
    out.face.x = fwd * 1.5 * raise;
    out.face.y = 1.5 * raise;

    out.armL.rot = lerp(0, 152, raise) + breath * 1.0;
    out.armL.x = lerp(0, 10 + fwd * 2, raise);
    out.armL.y = lerp(0, 1, raise) + breath * 0.5;

    out.armR.rot = lerp(0, -152, raise) - breath * 1.0;
    out.armR.x = lerp(0, -10 + fwd * 2, raise);
    out.armR.y = lerp(0, 1, raise) + breath * 0.5;

    out.legL.rot = lerp(0, 3, raise);
    out.legR.rot = lerp(0, -3, raise);
    out.windX = ribbonSide * 20;
    out.windY = -6;
  },
  // 22a: 施法蓄力（动作解读：聚力——身体微后仰、双臂回收、丝带被气流扬起，约 0.5s）
  cast_enter(ctx, out) {
    const p = clamp(ctx.poseTime / 0.5, 0, 1);
    const c = 1 - Math.pow(1 - p, 2);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const fwd = ribbonSide > 0 ? -1 : 1;
    const worldFwd = ctx.facing < 0 ? -1 : 1;
    const tremble = Math.sin(p * Math.PI * 6) * c * (1 - p) * 1.6;

    out.turn = lerp(0, 0.34, c);
    out.showFarArm = true;
    out.root.x = -worldFwd * 7 * c;
    out.root.y = 5 * c;
    out.root.rot = -fwd * 7 * c + tremble;
    out.root.scaleX = 1 + 0.03 * c;
    out.root.scaleY = 1 - 0.045 * c;
    out.shadow.scaleX = 1 + 0.12 * c;
    out.body.rot = -fwd * 4 * c;
    out.face.y = -2 * c;
    out.legL.rot = -fwd * 14 * c;
    out.legR.rot = -fwd * 9 * c;
    out.legL.y = -4 * c;
    out.legR.y = -3 * c;
    out.armLInFront = true;
    out.armRInFront = true;
    out.armL.rot = lerp(0, -58, c);
    out.armL.x = -5 * c;
    out.armL.y = 3 * c;
    out.armR.rot = lerp(0, 58, c);
    out.armR.x = 5 * c;
    out.armR.y = 3 * c;
    out.windX = ribbonSide * 160 * c;
    out.windY = -520 * c;
    out.gazeOverrideX = worldFwd * 84;
    out.gazeOverrideY = -6;
    out.gazeReason = 'pose';
    applyCastVariant('enter', p, ctx, out);
    if (p >= 1) out.nextPose = 'cast';
  },

  // 22b: 施法释放（动作解读：放出——前倾推出、双臂向前送出；带 holdMs 时
  // 停留在释放姿态陪互动主体播完，变体动作以约 1.1s 周期轻轻循环）
  cast(ctx, out) {
    const holdSec = clamp(((ctx.castPose && ctx.castPose.holdMs) || 0) / 1000, 0, 6);
    const dur = Math.max(0.55, holdSec);
    const p = clamp(ctx.poseTime / 0.55, 0, 1);
    const variantP = holdSec > 0.55 ? (ctx.poseTime % 1.15) / 1.15 : p;
    const push = Math.sin(clamp(p / 0.42, 0, 1) * Math.PI * 0.5);
    const hold = 1 - clamp((p - 0.55) / 0.45, 0, 1) * 0.35;
    const k = push * hold;
    const ribbonSide = ctx.ribbonSide ?? 1;
    const fwd = ribbonSide > 0 ? -1 : 1;
    const worldFwd = ctx.facing < 0 ? -1 : 1;

    out.turn = lerp(0.34, 0.5, k);
    out.showFarArm = true;
    out.root.x = lerp(-worldFwd * 7, worldFwd * 12, k);
    out.root.y = lerp(5, -3, k);
    out.root.rot = fwd * lerp(-7, 11, k);
    out.root.scaleX = 1 - 0.025 * k;
    out.root.scaleY = 1 + 0.04 * k;
    out.shadow.scaleX = 1.12 - 0.14 * k;
    out.body.rot = fwd * lerp(-4, 6, k);
    out.face.x = fwd * 2.5 * k;
    out.legL.rot = fwd * 16 * k;
    out.legR.rot = fwd * 8 * k;
    out.armLInFront = true;
    out.armRInFront = true;
    if (ribbonSide >= 0) {
      out.armL.rot = lerp(-58, 96, k);
      out.armL.x = lerp(-5, -9, k);
      out.armL.y = lerp(3, -6, k);
      out.armR.rot = lerp(58, 74, k);
      out.armR.x = lerp(5, -4, k);
      out.armR.y = lerp(3, -3, k);
    } else {
      out.armR.rot = lerp(58, -96, k);
      out.armR.x = lerp(5, 9, k);
      out.armR.y = lerp(3, -6, k);
      out.armL.rot = lerp(-58, -74, k);
      out.armL.x = lerp(-5, 4, k);
      out.armL.y = lerp(3, -3, k);
    }
    out.windX = ribbonSide * lerp(160, 620, k);
    out.windY = lerp(-520, -140, k);
    out.gazeOverrideX = worldFwd * 90;
    out.gazeOverrideY = 2;
    out.gazeReason = 'pose';
    applyCastVariant('cast', variantP, ctx, out);
    if (ctx.poseTime >= dur) out.nextPose = 'cast_exit';
  },

  // 22c: 施法收势（动作解读：收势——缓缓收回双臂、丝带落回，回到站立）
  cast_exit(ctx, out) {
    const p = clamp(ctx.poseTime / 0.5, 0, 1);
    const ease = 1 - Math.pow(1 - p, 2);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const fwd = ribbonSide > 0 ? -1 : 1;
    const worldFwd = ctx.facing < 0 ? -1 : 1;
    const settle = Math.sin(p * Math.PI) * 2.2;

    out.turn = lerp(0.5, 0, ease);
    out.root.x = lerp(worldFwd * 12, 0, ease);
    out.root.y = lerp(-3, 0, ease) + settle * 0.4;
    out.root.rot = fwd * lerp(11, 0, ease);
    out.root.scaleX = lerp(0.975, 1, ease);
    out.root.scaleY = lerp(1.04, 1, ease);
    out.body.rot = fwd * lerp(6, 0, ease);
    out.armLInFront = p < 0.7;
    out.armRInFront = p < 0.7;
    out.armL.rot = lerp(ribbonSide >= 0 ? 96 : -74, 0, ease);
    out.armR.rot = lerp(ribbonSide >= 0 ? 74 : -96, 0, ease);
    out.legL.rot = fwd * lerp(16, 0, ease);
    out.legR.rot = fwd * lerp(8, 0, ease);
    out.windX = ribbonSide * lerp(620, 60, ease);
    out.windY = lerp(-140, -20, ease);
    applyCastVariant('exit', p, ctx, out);
    if (p >= 1) out.nextPose = 'stand';
  },

};

export const BUILTIN_INTERACTS = {
  // 戳身：Q 弹缩身回弹
  poke(progress, out) {
    const env = Math.sin(progress * Math.PI);
    const bounce = Math.sin(progress * Math.PI * 2.5) * (1 - progress);
    out.root.scaleX += bounce * 0.16;
    out.root.scaleY -= bounce * 0.16;
    out.root.y -= env * 6;
    out.body.rot += bounce * 9;
    out.armL.rot -= env * 28;
    out.armR.rot += env * 28;
  },
  // 摸头：温顺微压头 + 满足轻晃
  pet(progress, out) {
    const press = Math.sin(progress * Math.PI);
    const wiggle = Math.sin(progress * Math.PI * 4) * (1 - progress * 0.45);
    out.root.y += press * 5;
    out.root.scaleX += press * 0.08;
    out.root.scaleY -= press * 0.09;
    out.body.rot += wiggle * 7;
    out.armL.rot += press * 18;
    out.armR.rot -= press * 18;
  },
};
