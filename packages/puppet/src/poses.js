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

export const BUILTIN_POSES = {
  // 0: 站 / 走 / 跑（1D 速度连续混合）
  stand(ctx, out) {
    const t = ctx.time;
    const moveWeight = clamp(ctx.speed / 25, 0, 1);
    const runWeight = clamp((ctx.speed - 50) / 50, 0, 1);
    // 柔和待机微呼吸 + 头部轻微滞后跟随（提升待机生命感）
    const breath = Math.sin(t * 2.1);
    const breathLag = Math.sin(t * 2.1 - 0.55);
    const idleSway = Math.sin(t * 1.15);

    const stride = ctx.walkPhase;
    const stepSin = Math.sin(stride);
    const stepCos = Math.cos(stride);
    const bounce = Math.abs(stepSin);

    out.turn = lerp(0, lerp(0.52, 0.68, runWeight), moveWeight);

    const hopAmp = lerp(4.5, 10, runWeight) * moveWeight;
    out.root.y = -bounce * hopAmp;
    const squash = lerp(0.014 * breath, (bounce - 0.5) * lerp(0.045, 0.09, runWeight), moveWeight);
    out.root.scaleX = 1 - squash;
    out.root.scaleY = 1 + squash;
    out.shadow.scaleX = 1 - bounce * 0.18 * moveWeight;
    out.shadow.opacity = lerp(0.2, 0.12, bounce * moveWeight);

    const ribbonSide = ctx.ribbonSide ?? 1;
    const forwardSign = ribbonSide > 0 ? -1 : 1;
    out.bodyLower.y = lerp(breath * 1.1, 0, moveWeight);
    out.bodyLower.rot = lerp(idleSway * 1.5, forwardSign * lerp(5, 11, runWeight) + stepCos * 2.2, moveWeight);
    out.bodyUpper.rot = lerp(
      idleSway * 1.9 + breathLag * 1.1,
      forwardSign * lerp(4, 9, runWeight) - stepCos * 2.8,
      moveWeight
    );
    out.bodyUpper.scaleY = 1 + breath * 0.015 * (1 - moveWeight);
    out.face.y = lerp(breathLag * 0.9, 0, moveWeight);

    // 腿部：控制在合理步幅 ±18~32° 并配合抬脚与微弱前后位移，防止 3/4 侧身走路时脚尖打架交叉
    const legSwing = lerp(17, 30, runWeight) * moveWeight;
    const legLift = lerp(7, 13, runWeight) * moveWeight;
    out.legL.rot = stepSin * legSwing;
    out.legL.y = Math.min(0, stepCos) * legLift;
    out.legR.rot = -stepSin * legSwing;
    out.legR.y = Math.min(0, -stepCos) * legLift;

    const armSwing = lerp(20, 38, runWeight) * moveWeight;
    out.armL.rot = lerp(4 + breathLag * 3.5, -stepSin * armSwing + 8, moveWeight);
    out.armR.rot = lerp(-4 - breathLag * 3.5, stepSin * armSwing - 8, moveWeight);

    out.windX = ribbonSide * lerp(0, lerp(360, 740, runWeight), moveWeight);
    out.windY = -lerp(0, lerp(30, 120, runWeight), moveWeight);

    // 走路/跑步时自然目视前方，而不是回头盯着鼠标
    if (ctx.speed > 8) {
      out.gazeOverrideX = ctx.facing * lerp(32, 58, clamp(ctx.speed / 100, 0, 1));
      out.gazeOverrideY = 4;
      out.gazeReason = 'forward';
    }
  },

  // 1: 坐姿（双腿缩起，底边稳稳贴在地面线上，不沉入地下）
  sit(ctx, out) {
    const t = ctx.time;
    const breath = Math.sin(t * 2.1);
    const sway = Math.sin(t * 1.3);

    out.turn = 0.04;
    out.root.y = 7;
    out.root.scaleX = 1.05;
    out.root.scaleY = 0.94 + breath * 0.015;
    out.shadow.scaleX = 1.18;
    out.shadow.opacity = 0.24;

    out.bodyLower.rot = -3 + sway * 1.1;
    out.bodyUpper.rot = 3 + breath * 1.5;

    out.legL.y = -13;
    out.legL.x = -3;
    out.legL.rot = 26 + Math.sin(t * 2.7) * 5;
    out.legR.y = -13;
    out.legR.x = 3;
    out.legR.rot = -26 + Math.sin(t * 2.7 + 1.0) * 5;

    out.armL.rot = -16 + breath * 3;
    out.armR.rot = 16 - breath * 3;
    out.windX = 10;
  },

  // 2a: 睡眠三段 - 自然侧躺倒下（先轻蹲收腿困倦闭眼，再柔和侧身蜷曲落枕，丝带随重力垂落贴地）
  sleep_enter(ctx, out) {
    const p = clamp(ctx.poseTime / 1.05, 0, 1);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const lieSign = ribbonSide > 0 ? -1 : 1; // 背离丝带一侧倒下 (-1 = 向左倒)

    // 两拍过渡：前 28% 困倦微蹲收腿，后 72% 柔和侧倒蜷曲并带轻微落枕缓冲
    const crouch = Math.sin(clamp(p / 0.4, 0, 1) * Math.PI);
    const rollRaw = clamp((p - 0.16) / 0.84, 0, 1);
    const roll = 1 - Math.pow(1 - rollRaw, 3);
    const settle = rollRaw > 0.72 ? Math.sin(((rollRaw - 0.72) / 0.28) * Math.PI) * 1.8 : 0;

    out.turn = lerp(0, 0.06, roll);
    out.suppressEyes = p > 0.26;

    out.root.x = lerp(0, -lieSign * 74, roll);
    out.root.y = lerp(0, -35, roll) + crouch * 6 - settle;
    out.root.rot = lerp(0, lieSign * 84, roll) + lieSign * settle * 0.5;
    out.shadow.scaleX = lerp(1, 1.88, roll);
    out.shadow.opacity = lerp(0.2, 0.25, roll);

    // 腰部折痕柔和蜷曲成舒适 C 形，既有纸片折痕的灵动感又稳稳贴地
    out.bodyLower.rot = lerp(0, -lieSign * 6, roll);
    out.bodyUpper.rot = lerp(0, lieSign * 10, roll) - crouch * 4;
    out.face.y = lerp(0, 2.0, roll);

    // 双腿一前一后错落轻蜷
    out.legL.rot = lerp(0, 16, roll) + crouch * 10;
    out.legL.y = lerp(0, -7, roll) - crouch * 4;
    out.legR.rot = lerp(0, 34, roll) - crouch * 8;
    out.legR.x = lerp(0, -5, roll);
    out.legR.y = lerp(0, -9, roll) - crouch * 4;

    // 贴地侧手臂自然收枕在头侧，朝天侧手臂顺着身体上缘松弛搭放
    out.armL.rot = lerp(0, 86, roll);
    out.armL.x = lerp(0, 10, roll);
    out.armL.y = lerp(0, -6, roll);
    out.armR.rot = lerp(0, 56, roll);
    out.armR.x = lerp(0, -6, roll);
    out.armR.y = lerp(0, 8, roll);

    out.windY = lerp(0, 420, roll);
    out.chainRestScale = lerp(1, 0.32, roll);
    out.gravityScale = lerp(1, 1.15, roll);
    if (p >= 1) out.nextPose = 'sleep';
  },

  // 2b: 睡眠循环（舒适 C 形侧躺贴地安睡，慢呼吸带二次滞后起伏与轻微胸口舒张，丝带垂落贴地）
  sleep(ctx, out) {
    const t = ctx.time;
    const slowBreath = Math.sin(t * 1.25);
    const breathLag = Math.sin(t * 1.25 - 0.65);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const lieSign = ribbonSide > 0 ? -1 : 1;

    out.turn = 0.06;
    out.suppressEyes = true;

    out.root.x = -lieSign * 74;
    out.root.y = -35;
    out.root.rot = lieSign * 84 + slowBreath * 0.9;
    out.shadow.scaleX = 1.88 + slowBreath * 0.04;
    out.shadow.opacity = 0.25;

    // 折痕处轻柔呼吸起伏（极微弱 1.5% 呼吸感 + 刚体位姿相位差，告别生硬木板感）
    out.bodyLower.rot = -lieSign * 6 + slowBreath * 0.8;
    out.bodyUpper.y = slowBreath * 1.4;
    out.bodyUpper.rot = lieSign * 10 + slowBreath * 2.4;
    out.bodyUpper.scaleY = 1 + slowBreath * 0.015;
    out.face.y = 2.0 + breathLag * 1.0;

    // 错落微蜷的放松双腿
    out.legL.rot = 16 + breathLag * 1.4;
    out.legL.y = -7;
    out.legR.rot = 34 + breathLag * 2.4;
    out.legR.x = -5;
    out.legR.y = -9;

    // 左手枕在头侧，右手松弛搭在身侧随呼吸轻抬
    out.armL.rot = 86 + slowBreath * 1.0;
    out.armL.x = 10;
    out.armL.y = -6;
    out.armR.rot = 56 + breathLag * 4.2;
    out.armR.x = -6;
    out.armR.y = 8 + breathLag * 0.8;

    out.windX = 0;
    out.windY = 420;
    out.chainRestScale = 0.32;
    out.gravityScale = 1.15;
  },

  // 2c: 醒来（先微动揉醒睁眼，再撑身站起并舒展双臂伸个小懒腰，约 1.0s 自然回 stand）
  sleep_wake(ctx, out) {
    const p = clamp(ctx.poseTime / 1.0, 0, 1);
    const rise = clamp(p / 0.68, 0, 1);
    const ease = 1 - Math.pow(1 - rise, 3);
    const stretch = Math.sin(clamp((p - 0.36) / 0.56, 0, 1) * Math.PI);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const lieSign = ribbonSide > 0 ? -1 : 1;

    out.turn = lerp(0.06, 0, ease);
    out.suppressEyes = p < 0.28;

    out.root.x = lerp(-lieSign * 74, 0, ease);
    out.root.y = lerp(-35, 0, ease) - stretch * 5;
    out.root.rot = lerp(lieSign * 84, 0, ease);
    out.shadow.scaleX = lerp(1.88, 1, ease);
    out.shadow.opacity = lerp(0.25, 0.2, ease);

    out.bodyLower.rot = lerp(-lieSign * 6, 0, ease);
    out.bodyUpper.rot = lerp(lieSign * 10, 0, ease) - stretch * 7;
    out.bodyUpper.scaleY = 1 + stretch * 0.03;
    out.face.y = lerp(2.0, 0, ease) - stretch * 1.5;

    out.legL.rot = lerp(16, 0, ease);
    out.legL.y = lerp(-7, 0, ease);
    out.legR.rot = lerp(34, 0, ease);
    out.legR.x = lerp(-5, 0, ease);
    out.legR.y = lerp(-9, 0, ease);

    out.armL.rot = lerp(86, 0, ease) + stretch * 54;
    out.armL.x = lerp(10, 0, ease);
    out.armL.y = lerp(-6, 0, ease);
    out.armR.rot = lerp(56, 0, ease) - stretch * 54;
    out.armR.x = lerp(-6, 0, ease);
    out.armR.y = lerp(8, 0, ease);

    out.windY = lerp(420, 0, ease);
    out.chainRestScale = lerp(0.32, 1, ease);
    out.gravityScale = lerp(1.15, 1, ease);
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
    const hangH = ctx.hangHeight ?? 145;

    out.turn = 0.06;
    out.root.x = hangH * Math.sin(rad);
    out.root.y = -24 + hangH * (1 - Math.cos(rad)) * 0.45;
    out.root.rot = swingDeg;
    out.root.scaleX = 0.92;
    out.root.scaleY = 1.11;
    out.shadow.scaleX = 0.46;
    out.shadow.opacity = 0.07;

    out.bodyLower.y = 3.5;
    out.bodyLower.rot = clamp(-vx * 0.03 * ctx.facing, -14, 14) + dangle * 4;
    out.bodyUpper.rot = -swingDeg * 0.2;

    out.legL.y = 3;
    out.legL.rot = -10 + kick * 16;
    out.legR.y = 3;
    out.legR.rot = 10 - kick * 16;

    out.armL.rot = -14 + Math.sin(t * 8.5) * 12;
    out.armR.rot = 14 - Math.sin(t * 8.5) * 12;

    out.gravityScale = 1.55;
    out.windX = -vx * ctx.facing * 1.35;
    out.windY = -vy * 1.05;
  },

  // 4: 贴边爬（高举双臂交替向上攀爬 + 抬膝蹬腿）
  climb(ctx, out) {
    const t = ctx.time * 6.2;
    const s = Math.sin(t);
    const c = Math.cos(t);
    out.turn = 0.28;
    out.root.y = -8 + Math.abs(s) * -5;
    out.root.rot = s * 4.5;
    out.shadow.scaleX = 0.7;
    out.shadow.opacity = 0.12;

    out.bodyUpper.rot = -s * 8;
    out.bodyLower.rot = s * 5;
    // 双臂高举过肩交替抓握攀爬
    out.armL.rot = 82 + s * 32;
    out.armL.y = -6 - Math.max(0, s) * 8;
    out.armR.rot = -82 + s * 32;
    out.armR.y = -6 - Math.max(0, -s) * 8;
    // 双腿交替抬膝蹬踏
    out.legL.rot = c * 28;
    out.legL.y = -Math.max(0, -c) * 10;
    out.legR.rot = -c * 28;
    out.legR.y = -Math.max(0, c) * 10;
    out.windY = 140;
    out.gazeOverrideX = ctx.facing * 18;
    out.gazeOverrideY = -52;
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
    out.root.y = -20 + Math.sin(t * 6) * 4;
    out.root.rot = flail * 7;
    out.root.scaleX = 0.92;
    out.root.scaleY = 1.09;
    out.shadow.scaleX = 0.48;
    out.shadow.opacity = 0.07;

    out.bodyUpper.rot = -flail * 5;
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

    out.bodyUpper.rot = squash * 10;
    out.armL.rot = -squash * 45;
    out.armR.rot = squash * 45;
    out.legL.y = -squash * 8;
    out.legR.y = -squash * 8;
    out.windY = squash * 380;
    if (p >= 1) out.nextPose = 'stand';
  },

  // 8: 被抛飞（围绕身体质心在空中翻滚旋转，绝不沉入地面以下）
  toss(ctx, out) {
    const t = ctx.time;
    const rad = t * 6.5;
    const deg = (rad * 180) / Math.PI;
    const pivotHeight = 76; // 在 SVG +Y 向下坐标系中，绕 (0, -H) 顺时针旋转后的质心补偿
    out.turn = 0.15;
    out.root.y = -18 - pivotHeight * (1 - Math.cos(rad)) + Math.sin(t * 4.5) * 6;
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

  // 9: 扒边探头（侧身探出半个身子 + 双手扒边 + 好奇张望）
  peek(ctx, out) {
    const t = ctx.time;
    const bob = Math.sin(t * 2.3);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const fwd = ribbonSide > 0 ? -1 : 1;
    out.turn = 0.34;
    out.root.y = 18 + bob * 3;
    out.root.rot = fwd * (14 + Math.sin(t * 1.4) * 3);
    out.shadow.scaleX = 0.68;
    out.shadow.opacity = 0.11;

    out.bodyUpper.rot = fwd * 6 + bob * 2;
    out.armL.rot = 64;
    out.armL.y = -4;
    out.armR.rot = -58;
    out.armR.y = -4;
    out.legL.rot = 16;
    out.legL.y = -6;
    out.legR.rot = -16;
    out.legR.y = -6;
    out.gazeOverrideX = ctx.facing * 65;
    out.gazeOverrideY = -12 + Math.sin(t * 1.8) * 18;
    out.gazeReason = 'pose';
  },

  // 10: 专注阅读（双手捧住虚空小书微微前倾，眼神左右匀速扫行读书）
  read(ctx, out) {
    const t = ctx.time;
    const scan = ((t * 0.65) % 1) * 2 - 1;
    const nod = Math.sin(t * 2.4);
    out.turn = 0.08;
    out.root.y = 7;
    out.root.scaleX = 1.02;
    out.root.scaleY = 0.98;
    out.bodyUpper.rot = 8 + nod * 2.0;
    out.face.y = 4.5;
    // 双手收拢到胸前捧书姿势
    out.armL.rot = -32 + nod * 3;
    out.armL.x = 12;
    out.armL.y = -4;
    out.armR.rot = 32 - nod * 3;
    out.armR.x = -12;
    out.armR.y = -4;
    out.gazeOverrideX = scan * 70;
    out.gazeOverrideY = 48;
    out.gazeReason = 'pose';
  },

  // 11: 打哈欠 + 伸懒腰（带张嘴打哈欠表情联动，播完自动顺滑回待机）
  yawn_stretch(ctx, out) {
    const p = clamp(ctx.poseTime / 2.1, 0, 1);
    const stretch = Math.sin(clamp((p - 0.08) / 0.74, 0, 1) * Math.PI);
    out.suppressEyes = stretch > 0.3;
    if (stretch > 0.35) out.mouthOverride = 'surprised';
    out.root.y = -stretch * 8;
    out.root.scaleX = 1 - stretch * 0.08;
    out.root.scaleY = 1 + stretch * 0.14;
    out.bodyUpper.rot = -stretch * 10;
    out.armL.rot = stretch * 88;
    out.armL.y = -stretch * 4;
    out.armR.rot = -stretch * 88;
    out.armR.y = -stretch * 4;
    out.legL.rot = stretch * 8;
    out.legR.rot = -stretch * 8;
    out.shadow.scaleX = 1 - stretch * 0.12;
    if (p >= 1) out.nextPose = 'stand';
  },

  // 12: 四处看（大幅左右转身张望 + 单手轻遮额前远眺感）
  look_around(ctx, out) {
    const t = ctx.time;
    const scan = Math.sin(t * 1.7);
    out.turn = Math.abs(scan) * 0.44;
    out.bodyUpper.rot = scan * 10;
    out.bodyLower.rot = scan * 4;
    out.face.x = scan * 9;
    out.face.y = Math.cos(t * 3.4) * 2.2;
    out.gazeOverrideX = scan * 88;
    out.gazeOverrideY = -10;
    out.gazeReason = 'pose';
    out.armL.rot = 22 + scan * 22;
    out.armR.rot = -22 + scan * 22;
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
    out.bodyUpper.rot = -sway * 10;
    out.armL.rot = 54 + sway * 18;
    out.armR.rot = -54 + sway * 18;
    out.legL.rot = sway * 14;
    out.legR.rot = -sway * 10;
    out.windX = sway * 260;
    out.windY = -130;
  },

  // 14: 开心蹦（连跳欢呼）
  happy_hop(ctx, out) {
    const t = ctx.time * 7.2;
    const hop = Math.abs(Math.sin(t));
    const sway = Math.sin(t * 0.5);
    out.root.y = -hop * 24;
    out.root.rot = sway * 8;
    out.root.scaleX = 1 - (hop - 0.5) * 0.11;
    out.root.scaleY = 1 + (hop - 0.5) * 0.13;
    out.shadow.scaleX = 1 - hop * 0.36;
    out.shadow.opacity = 0.2 * (1 - hop * 0.5);
    out.armL.rot = 72 * hop + 12;
    out.armR.rot = -72 * hop - 12;
    out.legL.rot = sway * 16;
    out.legR.rot = -sway * 16;
    out.windY = -hop * 180;
  },

  // 15: 受惊（瞬间弹起微颤，播完顺滑回正）
  startle(ctx, out) {
    const p = clamp(ctx.poseTime / 0.85, 0, 1);
    const jump = Math.sin(clamp(p / 0.45, 0, 1) * Math.PI);
    const shiver = Math.sin(ctx.time * 48) * (1 - p);

    out.root.y = -jump * 24;
    out.root.x = shiver * 4;
    out.root.scaleX = 1 - jump * 0.13;
    out.root.scaleY = 1 + jump * 0.16;
    out.shadow.scaleX = 1 - jump * 0.36;
    out.bodyUpper.rot = shiver * 6;
    out.armL.rot = 78 * Math.max(jump, 0.45 * (1 - p));
    out.armR.rot = -78 * Math.max(jump, 0.45 * (1 - p));
    out.legL.rot = -16 * jump;
    out.legR.rot = 16 * jump;
    out.windY = -jump * 280;
    if (p >= 1) out.nextPose = 'stand';
  },

  // 16: 挥手打招呼（书签精灵专属：高举小手欢快招手）
  wave(ctx, out) {
    const t = ctx.time;
    const wave = Math.sin(t * 11);
    const bob = Math.sin(t * 5.5);
    out.turn = 0.08;
    out.root.y = -Math.abs(bob) * 5;
    out.bodyUpper.rot = -6 + wave * 3;
    out.armL.rot = 98 + wave * 24;
    out.armL.y = -4;
    out.armR.rot = -14 + bob * 4;
  },

  // 17a: 梳理进入（坐下倾斜身体，抬起丝带侧小爪准备舔爪/理毛）
  groom_enter(ctx, out) {
    const p = clamp(ctx.poseTime / 0.48, 0, 1);
    const ease = 1 - Math.pow(1 - p, 2);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const armSign = ribbonSide >= 0 ? -1 : 1;

    out.turn = lerp(0, 0.16, ease);
    out.root.y = lerp(0, 7, ease);
    out.root.scaleX = lerp(1, 1.04, ease);
    out.root.scaleY = lerp(1, 0.95, ease);
    out.legL.y = lerp(0, -13, ease);
    out.legL.x = lerp(0, -3, ease);
    out.legL.rot = lerp(0, 26, ease);
    out.legR.y = lerp(0, -13, ease);
    out.legR.x = lerp(0, 3, ease);
    out.legR.rot = lerp(0, -26, ease);

    out.bodyLower.rot = lerp(0, -armSign * 3, ease);
    out.bodyUpper.rot = lerp(0, -armSign * 9, ease);
    out.face.y = lerp(0, 3.5, ease);

    if (ribbonSide >= 0) {
      out.armL.rot = lerp(0, -14, ease);
      out.armR.rot = lerp(0, -48, ease);
      out.armR.x = lerp(0, -10, ease);
      out.armR.y = lerp(0, -10, ease);
    } else {
      out.armR.rot = lerp(0, 14, ease);
      out.armL.rot = lerp(0, 48, ease);
      out.armL.x = lerp(0, 10, ease);
      out.armL.y = lerp(0, -10, ease);
    }
    out.gazeOverrideX = ribbonSide * 30 * ease;
    out.gazeOverrideY = 34 * ease;
    out.gazeReason = 'pose';
    if (p >= 1) out.nextPose = 'groom';
  },

  // 17b: 梳理循环（坐姿低头慢节奏舔爪 / 理顺丝带，丝带跟随轻拂）
  groom(ctx, out) {
    const t = ctx.time;
    const slow = t * 2.1;
    const lick = Math.sin(slow) * 0.5 + 0.5;
    const dip = Math.pow(Math.max(0, Math.sin(slow)), 1.5);
    const breath = Math.sin(t * 1.6);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const armSign = ribbonSide >= 0 ? -1 : 1;

    out.turn = 0.16 + lick * 0.04;
    out.root.y = 7;
    out.root.scaleX = 1.04 + breath * 0.01;
    out.root.scaleY = 0.95 - breath * 0.01;
    out.legL.y = -13;
    out.legL.x = -3;
    out.legL.rot = 26 + breath * 2.2;
    out.legR.y = -13;
    out.legR.x = 3;
    out.legR.rot = -26 - breath * 2.2;

    out.bodyLower.rot = -armSign * 3 + breath * 1.2;
    out.bodyUpper.rot = -armSign * (9 + dip * 7.5);
    out.face.y = 3.5 + dip * 2.8;
    out.face.x = ribbonSide * dip * 2.2;
    if (dip > 0.72) out.suppressEyes = true;

    if (ribbonSide >= 0) {
      out.armL.rot = -14 + breath * 2.5;
      out.armR.rot = -48 - lick * 18;
      out.armR.x = -10 - lick * 2;
      out.armR.y = -10 - lick * 3.5;
    } else {
      out.armR.rot = 14 - breath * 2.5;
      out.armL.rot = 48 + lick * 18;
      out.armL.x = 10 + lick * 2;
      out.armL.y = -10 - lick * 3.5;
    }

    out.windX = -ribbonSide * (30 + lick * 75);
    out.gazeOverrideX = ribbonSide * 34;
    out.gazeOverrideY = 38;
    out.gazeReason = 'pose';
  },

  // 17c: 梳理退出（收起小爪平稳起身回到站立）
  groom_exit(ctx, out) {
    const p = clamp(ctx.poseTime / 0.42, 0, 1);
    const ease = 1 - Math.pow(1 - p, 2);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const armSign = ribbonSide >= 0 ? -1 : 1;

    out.turn = lerp(0.16, 0, ease);
    out.root.y = lerp(7, 0, ease);
    out.root.scaleX = lerp(1.04, 1, ease);
    out.root.scaleY = lerp(0.95, 1, ease);
    out.legL.y = lerp(-13, 0, ease);
    out.legL.x = lerp(-3, 0, ease);
    out.legL.rot = lerp(26, 0, ease);
    out.legR.y = lerp(-13, 0, ease);
    out.legR.x = lerp(3, 0, ease);
    out.legR.rot = lerp(-26, 0, ease);

    out.bodyLower.rot = lerp(-armSign * 3, 0, ease);
    out.bodyUpper.rot = lerp(-armSign * 9, 0, ease);
    out.face.y = lerp(3.5, 0, ease);

    if (ribbonSide >= 0) {
      out.armL.rot = lerp(-14, 0, ease);
      out.armR.rot = lerp(-48, 0, ease);
      out.armR.x = lerp(-10, 0, ease);
      out.armR.y = lerp(-10, 0, ease);
    } else {
      out.armR.rot = lerp(14, 0, ease);
      out.armL.rot = lerp(48, 0, ease);
      out.armL.x = lerp(10, 0, ease);
      out.armL.y = lerp(-10, 0, ease);
    }
    if (p >= 1) out.nextPose = 'stand';
  },

  // 18a: 吃喝进入（安稳坐下微倾侧身，双手先捧在胸前准备将食物送入口中）
  eat_enter(ctx, out) {
    const p = clamp(ctx.poseTime / 0.45, 0, 1);
    const ease = 1 - Math.pow(1 - p, 2);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const fwd = ribbonSide > 0 ? -1 : 1;

    out.turn = lerp(0, 0.34, ease);
    out.root.y = lerp(0, 7, ease);
    out.root.scaleX = lerp(1, 1.04, ease);
    out.root.scaleY = lerp(1, 0.95, ease);
    out.legL.y = lerp(0, -13, ease);
    out.legL.x = lerp(0, -3, ease);
    out.legL.rot = lerp(0, 26, ease);
    out.legR.y = lerp(0, -13, ease);
    out.legR.x = lerp(0, 3, ease);
    out.legR.rot = lerp(0, -26, ease);

    out.bodyLower.rot = lerp(0, fwd * 4, ease);
    out.bodyUpper.rot = lerp(0, fwd * 9, ease);
    out.face.y = lerp(0, 4, ease);
    out.face.x = lerp(0, fwd * 4, ease);

    if (ribbonSide >= 0) {
      out.armL.rot = lerp(0, -16, ease);
      out.armR.rot = lerp(0, 138, ease);
      out.armR.x = lerp(0, -14, ease);
      out.armR.y = lerp(0, -10, ease);
    } else {
      out.armR.rot = lerp(0, 16, ease);
      out.armL.rot = lerp(0, -138, ease);
      out.armL.x = lerp(0, 14, ease);
      out.armL.y = lerp(0, -10, ease);
    }

    out.gazeOverrideX = ctx.facing * 42 * ease;
    out.gazeOverrideY = 46 * ease;
    out.gazeReason = 'pose';
    if (p >= 1) out.nextPose = 'eat';
  },

  // 18b: 吃喝循环（清楚的「端起食物递向嘴边 → 低头小口张嘴咬住 → 放下小手满足咀嚼」三拍节奏，配 content 表情）
  eat(ctx, out) {
    const t = ctx.time;
    const feed = Math.sin(t * 2.6) * 0.5 + 0.5;          // 缓抬手送入嘴边再轻落回
    const chew = Math.abs(Math.sin(t * 7.8)) * (1 - feed * 0.6); // 放下手后连续小口嚼嚼点头
    const bitePeak = Math.pow(feed, 2.2);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const fwd = ribbonSide > 0 ? -1 : 1;

    out.turn = 0.34;
    out.root.y = 7;
    out.root.scaleX = 1.04 + chew * 0.025;
    out.root.scaleY = 0.95 - chew * 0.025;
    out.legL.y = -13;
    out.legL.x = -3;
    out.legL.rot = 26 + Math.sin(t * 2.1) * 2.5;
    out.legR.y = -13;
    out.legR.x = 3;
    out.legR.rot = -26 - Math.sin(t * 2.1) * 2.5;

    out.bodyLower.rot = fwd * (4 + chew * 2.5);
    out.bodyUpper.rot = fwd * (9 + bitePeak * 8 + chew * 3);
    out.face.y = 4 + bitePeak * 4 + chew * 2.5;
    out.face.x = fwd * 4;

    // 清晰递食到嘴：前爪从胸前(-10)抬高到嘴边(-25)送吃，另一手托稳底部
    if (ribbonSide >= 0) {
      out.armL.rot = -16 - bitePeak * 12;
      out.armL.x = 8;
      out.armL.y = -4;
      out.armR.rot = 138 + feed * 22;
      out.armR.x = -14 - feed * 4;
      out.armR.y = -10 - feed * 15;
    } else {
      out.armR.rot = 16 + bitePeak * 12;
      out.armR.x = -8;
      out.armR.y = -4;
      out.armL.rot = -138 - feed * 22;
      out.armL.x = 14 + feed * 4;
      out.armL.y = -10 - feed * 15;
    }

    if (bitePeak > 0.65) out.mouthOverride = 'surprised';
    else if (chew > 0.45) out.mouthOverride = 'happy';

    out.windX = ribbonSide * (12 + chew * 18);
    out.gazeOverrideX = ctx.facing * 45;
    out.gazeOverrideY = 48;
    out.gazeReason = 'pose';
  },

  // 18c: 吃喝退出（吃完放下前爪满意抬头，起身回到站立）
  eat_exit(ctx, out) {
    const p = clamp(ctx.poseTime / 0.44, 0, 1);
    const ease = 1 - Math.pow(1 - p, 2);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const fwd = ribbonSide > 0 ? -1 : 1;

    out.turn = lerp(0.34, 0, ease);
    out.root.y = lerp(7, 0, ease);
    out.root.scaleX = lerp(1.04, 1, ease);
    out.root.scaleY = lerp(0.95, 1, ease);
    out.legL.y = lerp(-13, 0, ease);
    out.legL.x = lerp(-3, 0, ease);
    out.legL.rot = lerp(26, 0, ease);
    out.legR.y = lerp(-13, 0, ease);
    out.legR.x = lerp(3, 0, ease);
    out.legR.rot = lerp(-26, 0, ease);

    out.bodyLower.rot = lerp(fwd * 4, 0, ease);
    out.bodyUpper.rot = lerp(fwd * 9, 0, ease);
    out.face.y = lerp(4, 0, ease);
    out.face.x = lerp(fwd * 4, 0, ease);

    if (ribbonSide >= 0) {
      out.armL.rot = lerp(-16, 0, ease);
      out.armR.rot = lerp(138, 0, ease);
      out.armR.x = lerp(-14, 0, ease);
      out.armR.y = lerp(-10, 0, ease);
    } else {
      out.armR.rot = lerp(16, 0, ease);
      out.armL.rot = lerp(-138, 0, ease);
      out.armL.x = lerp(14, 0, ease);
      out.armL.y = lerp(-10, 0, ease);
    }
    if (p >= 1) out.nextPose = 'stand';
  },

  // 19a: 韵律弹跳进入（微屈蓄节拍，准备原地开心律动）
  bounce_enter(ctx, out) {
    const p = clamp(ctx.poseTime / 0.3, 0, 1);
    const c = Math.sin(p * Math.PI * 0.5);

    out.root.y = 6 * c;
    out.root.scaleX = 1 + 0.08 * c;
    out.root.scaleY = 1 - 0.1 * c;
    out.legL.y = -5 * c;
    out.legR.y = -5 * c;
    out.armL.rot = 16 * c;
    out.armR.rot = -16 * c;
    if (p >= 1) out.nextPose = 'bounce';
  },

  // 19b: 韵律弹跳循环（节奏均匀的原地轻快小幅弹跳，配 happy 表情尤佳）
  bounce(ctx, out) {
    const phase = ctx.time * 6.8;
    const hop = Math.abs(Math.sin(phase));
    const sway = Math.sin(phase * 0.5);

    out.turn = Math.abs(sway) * 0.12;
    out.root.y = -hop * 22;
    out.root.rot = sway * 4.5;
    out.root.scaleX = 1 - (hop - 0.35) * 0.08;
    out.root.scaleY = 1 + (hop - 0.35) * 0.1;
    out.shadow.scaleX = 1 - hop * 0.32;
    out.shadow.opacity = 0.2 * (1 - hop * 0.45);

    out.bodyUpper.rot = -sway * 4;
    out.armL.rot = 18 + hop * 36;
    out.armR.rot = -18 - hop * 36;
    out.legL.rot = sway * 9;
    out.legL.y = -hop * 5;
    out.legR.rot = -sway * 9;
    out.legR.y = -hop * 5;
    out.windY = (0.3 - hop) * 210;
  },

  // 19c: 韵律弹跳退出（轻缓冲停稳回到站立）
  bounce_exit(ctx, out) {
    const p = clamp(ctx.poseTime / 0.36, 0, 1);
    const ease = 1 - Math.pow(1 - p, 2);
    const hop = (1 - ease) * Math.sin(p * Math.PI) * 8;

    out.root.y = -hop;
    out.root.scaleX = lerp(1.04, 1, ease);
    out.root.scaleY = lerp(0.96, 1, ease);
    out.armL.rot = lerp(18, 0, ease);
    out.armR.rot = lerp(-18, 0, ease);
    if (p >= 1) out.nextPose = 'stand';
  },

  // 20a: 扑进入（俯身压低蓄力蹲伏，小幅度后蓄准备，前爪探前）
  pounce_enter(ctx, out) {
    const p = clamp(ctx.poseTime / 0.56, 0, 1);
    const c = 1 - Math.pow(1 - p, 2);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const fwd = ribbonSide > 0 ? -1 : 1; // 局部朝向（位于 smoothFacing 镜像内）
    const worldFwd = ctx.facing < 0 ? -1 : 1; // 世界坐标前扑方向（root.x 位于镜像外）
    const wiggle = Math.sin(p * Math.PI * 5) * clamp((p - 0.16) / 0.84, 0, 1);

    out.turn = lerp(0, 0.58, c);
    out.root.x = -worldFwd * 14 * c;
    out.root.y = 20 * c;
    out.root.rot = fwd * 18 * c;
    out.root.scaleX = 1 + 0.16 * c;
    out.root.scaleY = 1 - 0.22 * c;
    out.shadow.scaleX = 1 + 0.24 * c;

    // 双腿向上收压在身体下后方，脚底稳贴地面以上
    out.legL.y = -24 * c;
    out.legR.y = -24 * c;
    out.legL.rot = fwd * 30 * c;
    out.legR.rot = fwd * 18 * c;

    out.bodyLower.rot = -fwd * 8 * c + wiggle * 9;
    out.bodyUpper.rot = fwd * 16 * c - wiggle * 4;
    out.face.y = 5 * c;
    out.face.x = fwd * 6 * c;

    // 前爪前探蓄势，后爪向后收劲平衡
    if (ribbonSide >= 0) {
      out.armL.rot = 38 * c;
      out.armL.x = -5 * c;
      out.armR.rot = -32 * c;
    } else {
      out.armR.rot = -38 * c;
      out.armR.x = 5 * c;
      out.armL.rot = 32 * c;
    }

    out.mouthOverride = 'angry';
    out.windX = ribbonSide * 110 * c;
    out.gazeOverrideX = worldFwd * 88;
    out.gazeOverrideY = 26;
    out.gazeReason = 'pose';
    if (p >= 1) out.nextPose = 'pounce';
  },

  // 20b: 扑中段（契合桌面体型的干脆小扑弧线：沿 ctx.facing 方向前跃 ~44px、腾空 ~62px，前爪平伸扑下）
  pounce(ctx, out) {
    const p = clamp(ctx.poseTime / 0.52, 0, 1);
    const air = Math.sin(p * Math.PI);
    const fwdEase = Math.sin(p * Math.PI * 0.5);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const fwd = ribbonSide > 0 ? -1 : 1;
    const worldFwd = ctx.facing < 0 ? -1 : 1;

    out.turn = 0.64;
    out.root.x = lerp(-worldFwd * 14, worldFwd * 44, fwdEase);
    out.root.y = lerp(20, 0, clamp(p / 0.16, 0, 1)) - air * 62;
    // 起跳微仰 → 顶峰/俯冲前倾 34° 落扑
    out.root.rot = fwd * lerp(14, 34, p);
    out.root.scaleX = 1 - air * 0.07;
    out.root.scaleY = 1 + air * 0.14;
    out.shadow.scaleX = 1 - air * 0.48;
    out.shadow.opacity = 0.2 * (1 - air * 0.6);

    out.bodyLower.rot = fwd * lerp(4, -10, p);
    out.bodyUpper.rot = fwd * lerp(14, 16, p);
    out.face.x = fwd * 6;

    // 前侧爪伸出轮廓外抓扑，后侧爪向后扬起保持灵动平衡
    if (ribbonSide >= 0) {
      out.armL.rot = 48 + 18 * air;
      out.armL.x = -8;
      out.armL.y = -4;
      out.armR.rot = -40 - 16 * air;
    } else {
      out.armR.rot = -48 - 18 * air;
      out.armR.x = 8;
      out.armR.y = -4;
      out.armL.rot = 40 + 16 * air;
    }

    out.legL.y = -10 * air;
    out.legR.y = -10 * air;
    out.legL.rot = fwd * 44 * air;
    out.legR.rot = fwd * 32 * air;

    out.mouthOverride = 'happy';
    out.windX = ribbonSide * 860;
    out.windY = Math.cos(p * Math.PI) * 320;
    out.gazeOverrideX = worldFwd * 90;
    out.gazeOverrideY = lerp(-6, 36, p);
    out.gazeReason = 'pose';
    if (p >= 1) out.nextPose = 'pounce_exit';
  },

  // 20c: 扑退出（落地压低按爪 → 趴地盯住扑点开心停留一拍 → 从容抬身轻步回站立）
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

    out.turn = lerp(0.64, 0, easeBack);
    out.root.x = lerp(worldFwd * 44, 0, easeBack);
    out.root.y = lerp(0, 17, Math.sin(landCurve * Math.PI * 0.5)) * (1 - easeBack) + pressPulse * 3 - hopLift;
    out.root.rot = lerp(lerp(34, 21, landCurve) * fwd, 0, easeBack) + fwd * pat * 1.6;
    out.root.scaleX = (1 + holdWeight * 0.14 + pressPulse * 0.1) * (1 - easeBack * 0.02);
    out.root.scaleY = (1 - holdWeight * 0.18 - pressPulse * 0.08) * (1 + easeBack * 0.02);
    out.shadow.scaleX = 1 + holdWeight * 0.28;

    // 趴低按爪期间双腿收在身侧不穿地，轻喘小抬爪增加活气
    out.legL.y = -21 * holdWeight - hopLift * 0.25;
    out.legR.y = -21 * holdWeight - hopLift * 0.25;
    out.legL.rot = fwd * 22 * holdWeight;
    out.legR.rot = fwd * 12 * holdWeight;

    out.bodyLower.rot = lerp(-fwd * 8, 0, easeBack) - fwd * pat * 2.5;
    out.bodyUpper.rot = lerp(fwd * 14, 0, easeBack) + fwd * pat * 4;
    out.face.y = 4 * holdWeight;
    out.face.x = fwd * 5 * holdWeight;

    if (ribbonSide >= 0) {
      out.armL.rot = lerp(46, 0, easeBack) + pat * 9;
      out.armL.x = lerp(-6, 0, easeBack);
      out.armL.y = lerp(-2, 0, easeBack);
      out.armR.rot = lerp(-28, 0, easeBack) - pat * 5;
    } else {
      out.armR.rot = lerp(-46, 0, easeBack) - pat * 9;
      out.armR.x = lerp(6, 0, easeBack);
      out.armR.y = lerp(-2, 0, easeBack);
      out.armL.rot = lerp(28, 0, easeBack) + pat * 5;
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

  // 21a: 侧身贴边攀爬（2.5D 侧转面向墙边，双臂交替向上探抓/下拉，双膝交替蹬边，支持上爬与下爬）
  climb_edge(ctx, out) {
    const phase = ctx.climbPhase ?? ctx.time * 6.4;
    const s = Math.sin(phase);
    const c = Math.cos(phase);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const fwd = ribbonSide > 0 ? -1 : 1;
    const isDown = ctx.externalVy > 10;

    out.turn = 0.54;
    out.root.y = -4 - Math.abs(s) * 4;
    out.root.rot = fwd * 8 + s * 3.2;
    out.shadow.scaleX = 0.56;
    out.shadow.opacity = 0.08;

    out.bodyLower.rot = -fwd * 3 + c * 4;
    out.bodyUpper.rot = fwd * 7 - s * 5;
    out.face.x = fwd * 4;

    if (ribbonSide >= 0) {
      out.armL.rot = 96 + s * 22;
      out.armL.x = -6;
      out.armL.y = -7 - Math.max(0, s) * 8;
      out.armR.rot = 166 - s * 24;
      out.armR.x = -19;
      out.armR.y = -5 - Math.max(0, -s) * 8;
    } else {
      out.armR.rot = -96 - s * 22;
      out.armR.x = 6;
      out.armR.y = -7 - Math.max(0, s) * 8;
      out.armL.rot = -166 + s * 24;
      out.armL.x = 19;
      out.armL.y = -5 - Math.max(0, -s) * 8;
    }

    const liftL = Math.max(0, -s);
    const liftR = Math.max(0, s);
    out.legL.rot = -fwd * (8 + liftL * 24);
    out.legL.y = -4 - liftL * 10;
    out.legR.rot = -fwd * (8 + liftR * 24);
    out.legR.y = -4 - liftR * 10;

    out.windX = ribbonSide * 30;
    out.windY = isDown ? -110 : 170;
    out.gazeOverrideX = ctx.facing * 36;
    out.gazeOverrideY = isDown ? 58 : -58;
    out.gazeReason = 'pose';
  },

  // 21b: 攀爬停顿/挂壁观望（抓紧元素边缘呼吸停住，准备继续或上下反向）
  climb_hold(ctx, out) {
    const breath = Math.sin(ctx.time * 2.2);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const fwd = ribbonSide > 0 ? -1 : 1;

    out.turn = 0.52;
    out.root.y = -4 + breath * 1.5;
    out.root.rot = fwd * 8;
    out.shadow.scaleX = 0.54;
    out.shadow.opacity = 0.08;

    out.bodyLower.rot = -fwd * 2 + breath * 1.2;
    out.bodyUpper.rot = fwd * 6 - breath * 1.5;
    out.face.x = fwd * 4;

    if (ribbonSide >= 0) {
      out.armL.rot = 100 + breath * 3;
      out.armL.x = -6;
      out.armL.y = -8;
      out.armR.rot = 162 - breath * 3;
      out.armR.x = -19;
      out.armR.y = -5;
    } else {
      out.armR.rot = -100 - breath * 3;
      out.armR.x = 6;
      out.armR.y = -8;
      out.armL.rot = -162 + breath * 3;
      out.armL.x = 19;
      out.armL.y = -5;
    }

    out.legL.rot = -fwd * 14;
    out.legL.y = -6;
    out.legR.rot = -fwd * 20;
    out.legR.y = -9;

    out.windX = ribbonSide * 24;
    out.windY = 30;
    out.gazeOverrideX = ctx.facing * 30;
    out.gazeOverrideY = -12 + Math.sin(ctx.time * 1.2) * 20;
    out.gazeReason = 'pose';
  },

  // 21c: 翻身上台（爬至元素顶端台沿时前倾撑手提膝落脚上台，播完回 stand）
  climb_crest(ctx, out) {
    const p = clamp(ctx.poseTime / 0.4, 0, 1);
    const ease = 1 - Math.pow(1 - p, 2);
    const lift = Math.sin(p * Math.PI);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const fwd = ribbonSide > 0 ? -1 : 1;

    out.turn = lerp(0.52, 0.08, ease);
    out.root.y = lerp(-5, 0, ease) - lift * 12;
    out.root.rot = lerp(fwd * 14, 0, ease);
    out.root.scaleX = 1 + lift * 0.06;
    out.root.scaleY = 1 - lift * 0.05;
    out.shadow.scaleX = lerp(0.56, 1, ease);
    out.shadow.opacity = lerp(0.09, 0.2, ease);

    out.bodyUpper.rot = lerp(fwd * 12, 0, ease);
    out.bodyLower.rot = lerp(-fwd * 4, 0, ease);
    out.legL.y = lerp(-16, 0, ease);
    out.legR.y = lerp(-16, 0, ease);
    out.legL.rot = lerp(-fwd * 16, 0, ease);
    out.legR.rot = lerp(-fwd * 10, 0, ease);

    if (ribbonSide >= 0) {
      out.armL.rot = lerp(52, 0, ease);
      out.armL.x = lerp(-5, 0, ease);
      out.armR.rot = lerp(125, 0, ease);
      out.armR.x = lerp(-14, 0, ease);
    } else {
      out.armR.rot = lerp(-52, 0, ease);
      out.armR.x = lerp(5, 0, ease);
      out.armL.rot = lerp(-125, 0, ease);
      out.armL.x = lerp(14, 0, ease);
    }

    out.windY = lift * 180;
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
    out.bodyUpper.rot += bounce * 11;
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
    out.bodyUpper.rot += wiggle * 8;
    out.armL.rot += press * 18;
    out.armR.rot -= press * 18;
  },
};
