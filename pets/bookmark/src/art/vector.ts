/**
 * 书签精灵 · 程序化矢量方案（P4.1 候选）：一张竖长纸签，右上角折角、头顶回形针、顶孔垂一条丝带流苏，
 * 纸面印三行小字，墨线小手小脚。节奏与接触时机沿用 kit-render-2d 的软团子姿态语法（softPoseTiming /
 * softPoseParams），这里只负责外形：换外形不改任何姿态节奏，技能的接触标记与灰盒一致。
 */
import { SOFT_POSE_NAMES, softPoseParams, softPoseTiming, type ChainSlot, type VectorBody, type VectorDrawState } from '@pawge/kit-render-2d';
import { ACTION_POSES, CONTACT_MARKERS, CORE_EXPRESSIONS, CORE_POSES } from '@pawge/vocab';
import { BOOKMARK_PRIVATE_EXPRESSIONS } from '../character.js';

/** 纸签尺寸（以站立高度 H 为单位） */
const PAPER_W = 0.42;
const LEG_H = 0.13;
const TOP_R = 0.1;
const FOLD = 0.13;

const TASSEL: ChainSlot = {
  id: 'tassel',
  spec: { segments: 6, segmentLengthPx: 4.5, restAngleRad: 0.06, stiffness: 0.1, damping: 0.9, gravityScale: 0.9, maxBendRad: 0.9 },
  width: [3, 1.2],
  token: 'accent',
  layer: 'back',
};

interface Frame {
  readonly H: number;
  readonly w: number;
  readonly bottom: number;
  readonly top: number;
  readonly lean: number;
}

function frame(s: VectorDrawState): Frame {
  const H = s.heightPx;
  const k = softPoseParams(s);
  const w = H * PAPER_W * k.width;
  const bottom = -H * (LEG_H + k.lift + k.bob);
  const top = bottom - H * (k.height - LEG_H);
  const dizzy = s.pose === 'dizzy' ? Math.sin(s.poseTime * 7) * 0.12 : 0;
  return { H, w, bottom, top, lean: k.lean + dizzy };
}

export function createBookmarkVectorBody(): VectorBody {
  const poses = SOFT_POSE_NAMES.filter((p) => (CORE_POSES as ReadonlyArray<string>).includes(p) || (ACTION_POSES as ReadonlyArray<string>).includes(p));
  return {
    poses,
    expressions: [...CORE_EXPRESSIONS, ...BOOKMARK_PRIVATE_EXPRESSIONS],
    markers: CONTACT_MARKERS,
    timing: softPoseTiming,
    box(s) {
      const f = frame(s);
      return { left: -f.w / 2, top: f.top, right: f.w / 2, bottom: 0 };
    },
    paintBox(s) {
      const f = frame(s);
      const arm = f.H * 0.3;
      return { left: -f.w / 2 - arm, top: f.top - f.H * 0.12 - arm * 0.6, right: f.w / 2 + arm, bottom: 2 };
    },
    head(s) {
      const f = frame(s);
      return { x: 0, y: f.top + (f.bottom - f.top) * 0.3 };
    },
    key(s) {
      return s.expression.dominant;
    },
    chains: [TASSEL],
    chainAnchor(_id, s, out) {
      const f = frame(s);
      // 系在纸签左上角（背面），向后下方垂出纸边；随前倾绕脚底转动
      const x = -f.w * 0.46;
      const y = f.top + f.H * 0.05;
      const c = Math.cos(f.lean);
      const sn = Math.sin(f.lean);
      out.x = x * c - (y - f.bottom) * sn;
      out.y = f.bottom + x * sn + (y - f.bottom) * c;
      out.angle = Math.PI * 0.62 + f.lean;
    },
    draw(ctx, s) {
      drawBookmark(ctx, s);
    },
  };
}

function drawBookmark(ctx: CanvasRenderingContext2D, s: VectorDrawState): void {
  const f = frame(s);
  const { H, w, bottom, top } = f;
  const k = softPoseParams(s);
  const pal = s.palette;
  const lw = Math.max(1.4, H * 0.032);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.lineWidth = lw;
  ctx.strokeStyle = pal.css('outline');

  // —— 腿：墨线 + 小椭圆脚 ——
  const gait = k.pose.gait ? Math.sin(s.input.gaitPhase * Math.PI * 2) : 0;
  if (k.pose.legs !== 'none') {
    for (const side of [-1, 1] as const) {
      let fx = side * w * 0.22 + gait * side * H * 0.08;
      let fy = -H * 0.02;
      if (k.pose.legs === 'tuck') fy = bottom + H * 0.03;
      else if (k.pose.legs === 'dangle') fy = -H * 0.02 + Math.sin(s.poseTime * 6 + side) * H * 0.015;
      else if (k.pose.legs === 'sit') {
        fx = side * w * 0.3 + H * 0.07;
        fy = bottom + H * 0.02;
      }
      const lift = k.pose.gait && side * gait > 0 ? H * 0.04 * side * gait : 0;
      ctx.beginPath();
      ctx.moveTo(side * w * 0.2, bottom);
      ctx.lineTo(fx, fy - lift - H * 0.03);
      ctx.stroke();
      ctx.fillStyle = pal.css('outline');
      ctx.beginPath();
      ctx.ellipse(fx + H * 0.025, fy - lift - H * 0.022, H * 0.05, H * 0.026, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.save();
  ctx.translate(0, bottom);
  ctx.rotate(f.lean);
  ctx.translate(0, -bottom);

  // —— 后手 ——
  drawArm(ctx, -w * 0.5, top + (bottom - top) * 0.55, k.armB, H, pal.css('outline'), pal.css('base'), true);

  // —— 纸签：圆角顶边，右上折角 ——
  const l = -w / 2;
  const r = w / 2;
  const rr = Math.min(H * TOP_R, w * 0.3);
  const fold = Math.min(H * FOLD, w * 0.4, (bottom - top) * 0.3);
  ctx.fillStyle = pal.css('base');
  ctx.beginPath();
  ctx.moveTo(l, bottom);
  ctx.lineTo(l, top + rr);
  ctx.quadraticCurveTo(l, top, l + rr, top);
  ctx.lineTo(r - fold, top);
  ctx.lineTo(r, top + fold);
  ctx.lineTo(r, bottom);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // 折角背面
  ctx.fillStyle = pal.css('shade');
  ctx.beginPath();
  ctx.moveTo(r - fold, top);
  ctx.lineTo(r - fold, top + fold);
  ctx.lineTo(r, top + fold);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // 顶孔
  ctx.beginPath();
  ctx.arc(-w * 0.18, top + H * 0.05, H * 0.018, 0, Math.PI * 2);
  ctx.stroke();

  // 纸面小字：三行，最后一行短；脸在上方
  const textTop = top + (bottom - top) * 0.62;
  const lineGap = (bottom - top) * 0.1;
  ctx.save();
  ctx.strokeStyle = pal.css('shade');
  ctx.lineWidth = Math.max(1, H * 0.022);
  for (let i = 0; i < 3; i++) {
    const y = textTop + i * lineGap;
    if (y > bottom - lineGap * 0.5) break;
    ctx.beginPath();
    ctx.moveTo(l + w * 0.2, y);
    ctx.lineTo(r - w * (i === 2 ? 0.42 : 0.2), y);
    ctx.stroke();
  }
  ctx.restore();

  drawFace(ctx, s, w * 0.06, top + (bottom - top) * 0.33, H);

  // —— 回形针：夹在顶边左侧 ——
  drawClip(ctx, l + w * 0.28, top, H, pal.css('outline'));

  // —— 前手 ——
  drawArm(ctx, w * 0.5, top + (bottom - top) * 0.55, k.armF, H, pal.css('outline'), pal.css('base'), false);
  ctx.restore();
}

function drawClip(ctx: CanvasRenderingContext2D, x: number, y: number, H: number, ink: string): void {
  const h = H * 0.17;
  const wd = H * 0.07;
  ctx.save();
  ctx.strokeStyle = ink;
  ctx.lineWidth = Math.max(1.1, H * 0.022);
  ctx.beginPath();
  // 外圈：从纸内向上绕出再回到纸内
  ctx.moveTo(x - wd * 0.25, y + h * 0.45);
  ctx.lineTo(x - wd * 0.25, y - h * 0.35);
  ctx.arc(x + wd * 0.15, y - h * 0.35, wd * 0.4, Math.PI, 0);
  ctx.lineTo(x + wd * 0.55, y + h * 0.25);
  ctx.arc(x + wd * 0.3, y + h * 0.25, wd * 0.25, 0, Math.PI);
  ctx.lineTo(x + wd * 0.05, y - h * 0.2);
  ctx.stroke();
  ctx.restore();
}

function drawArm(ctx: CanvasRenderingContext2D, x: number, y: number, angle: number, H: number, ink: string, paper: string, back: boolean): void {
  // angle 0 = 自然下垂，π/2 = 平举向前，π = 举过头顶
  const len = H * 0.2;
  const ex = x + Math.sin(angle) * len;
  const ey = y + Math.cos(angle) * len;
  ctx.save();
  if (back) ctx.globalAlpha = 0.85;
  ctx.strokeStyle = ink;
  ctx.lineWidth = Math.max(1.3, H * 0.03);
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(ex, ey);
  ctx.stroke();
  // 纸片小手：一枚小圆
  ctx.fillStyle = paper;
  ctx.beginPath();
  ctx.arc(ex, ey, H * 0.035, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function drawFace(ctx: CanvasRenderingContext2D, s: VectorDrawState, x: number, y: number, H: number): void {
  const pal = s.palette;
  const ex = H * 0.075;
  const er = H * 0.032;
  const e = s.expression.dominant;
  const open = s.pose === 'sleep' || s.pose === 'coverEyes' ? 0 : s.expression.eyeOpen;
  const gx = s.gaze.eyeX * er * 0.5;
  const gy = s.gaze.eyeY * er * 0.4;
  ctx.save();
  ctx.fillStyle = pal.css('outline');
  ctx.strokeStyle = pal.css('outline');
  ctx.lineWidth = Math.max(1.1, H * 0.022);
  for (const side of [-1, 1] as const) {
    const px = x + side * ex;
    ctx.beginPath();
    if (open < 0.2 || e === 'sleepy' || s.pose === 'sleep') {
      ctx.moveTo(px - er, y);
      ctx.quadraticCurveTo(px, y + er * 0.7, px + er, y);
      ctx.stroke();
    } else if (e === 'happy' || e === 'joy' || e === 'x-proud') {
      ctx.moveTo(px - er, y + er * 0.3);
      ctx.quadraticCurveTo(px, y - er * 1.1, px + er, y + er * 0.3);
      ctx.stroke();
    } else if (e === 'love') {
      ctx.moveTo(px, y + er);
      ctx.bezierCurveTo(px - er * 1.4, y - er * 0.1, px - er * 0.7, y - er * 1.3, px, y - er * 0.45);
      ctx.bezierCurveTo(px + er * 0.7, y - er * 1.3, px + er * 1.4, y - er * 0.1, px, y + er);
      ctx.fillStyle = pal.css('accent');
      ctx.fill();
      ctx.fillStyle = pal.css('outline');
    } else if (e === 'dizzy') {
      ctx.arc(px, y, er, 0, Math.PI * 1.6);
      ctx.moveTo(px + er * 0.4, y);
      ctx.arc(px, y, er * 0.4, 0, Math.PI * 1.6);
      ctx.stroke();
    } else if (e === 'x-squint' || e === 'focused' || e === 'annoyed') {
      // 眯眼：扁眼 + 眉线
      ctx.ellipse(px + gx, y + gy + er * 0.15, er * 0.8, er * 0.4 * Math.max(0.3, open), 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      const tilt = e === 'annoyed' ? side * 0.35 : e === 'x-squint' ? -side * 0.15 : 0;
      ctx.moveTo(px - er * 1.1, y - er * (0.75 + tilt));
      ctx.lineTo(px + er * 1.1, y - er * (0.75 - tilt));
      ctx.stroke();
    } else {
      const rad = e === 'surprised' ? er * 1.25 : e === 'curious' && side === 1 ? er * 1.15 : er;
      ctx.ellipse(px + gx, y + gy, rad * 0.8, rad * open, 0, 0, Math.PI * 2);
      ctx.fill();
      if (e === 'sad') {
        ctx.beginPath();
        ctx.moveTo(px - er, y - er * (1.3 - side * 0.3));
        ctx.lineTo(px + er, y - er * (1.3 + side * 0.3));
        ctx.stroke();
      }
    }
  }
  // 嘴
  const my = y + H * 0.07;
  ctx.beginPath();
  if (e === 'joy' || e === 'surprised') {
    ctx.ellipse(x, my, H * 0.028, H * (e === 'joy' ? 0.024 : 0.032), 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (e === 'sad' || e === 'annoyed') {
    ctx.moveTo(x - H * 0.032, my + H * 0.012);
    ctx.quadraticCurveTo(x, my - H * 0.016, x + H * 0.032, my + H * 0.012);
    ctx.stroke();
  } else if (e === 'x-proud') {
    // 得意：一边嘴角上扬
    ctx.moveTo(x - H * 0.03, my);
    ctx.quadraticCurveTo(x + H * 0.005, my + H * 0.025, x + H * 0.04, my - H * 0.018);
    ctx.stroke();
  } else {
    ctx.moveTo(x - H * 0.028, my);
    ctx.quadraticCurveTo(x, my + (e === 'neutral' || e === 'sleepy' || e === 'x-squint' ? H * 0.012 : H * 0.028), x + H * 0.028, my);
    ctx.stroke();
  }
  // 腮红
  if (e === 'shy' || e === 'love' || e === 'happy' || e === 'x-proud') {
    ctx.fillStyle = pal.css('accent');
    ctx.globalAlpha = 0.45;
    for (const side of [-1, 1] as const) {
      ctx.beginPath();
      ctx.ellipse(x + side * ex * 1.55, y + er * 1.5, er * 0.85, er * 0.45, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  ctx.restore();
}
