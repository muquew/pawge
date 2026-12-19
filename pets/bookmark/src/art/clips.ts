/**
 * 书签精灵 2D 骨骼的手调片段（蓝图 2.5.2）：四个私有姿态、技能要用的动作姿态，以及欢呼、爬、挂、被拖、下落这些舞台常用姿态的专门表演。
 * 其余姿态沿用占位片段 + rig.ts 的 decorate 修饰。
 *
 * 骨骼约定（见 rig.ts）：hip 旋转为正 = 身体前倾（朝 +x）；head 旋转为正 = 折线以上的半张纸向前折；
 * armU 旋转为负 = 前臂向前上方抬起；armB 旋转为正 = 后臂向后上方抬起；root 缩放沿屏幕水平方向。
 */
import type { RigClip, RigKey1, RigKey2 } from '@pawge/kit-render-2d';
import { BOOKMARK_DESIGN } from './design.js';

const A = BOOKMARK_DESIGN.anchors;

type Ease = 'linear' | 'smooth' | 'step';

function k1(...keys: ReadonlyArray<readonly [number, number, Ease?]>): RigKey1[] {
  return keys.map(([t, v, e]): RigKey1 => [t, v, e ?? 'smooth']);
}

function k2(...keys: ReadonlyArray<readonly [number, number, number, Ease?]>): RigKey2[] {
  return keys.map(([t, x, y, e]): RigKey2 => [t, x, y, e ?? 'smooth']);
}

/** 前臂压到纸前的插槽切换（与 rig.ts 的 ARM_FRONT 一致） */
function armFront(armIds: readonly string[]): Record<string, ReadonlyArray<readonly [number, string | null]>> {
  const out: Record<string, ReadonlyArray<readonly [number, string | null]>> = {};
  for (const id of armIds) {
    out[`${id}Back`] = [[0, null]];
    out[`${id}Front`] = [[0, id]];
  }
  return out;
}

/** 平躺时髋的位置（与 rig.ts 的 flat 一致） */
const HIP_Y = A.legL[1];
const LIE_HIP: readonly [number, number] = [-24, -A.halfWidth - HIP_Y];
/** 挂：从髋到回形针夹口的距离（荡秋千的半径，髋绕夹口转） */
const HANG_R = HIP_Y - (A.topY - 10);

export function bookmarkClips(armIds: readonly string[]): Record<string, RigClip> {
  const front = armFront(armIds);
  const legX = LIE_HIP[0] - (A.paperBottomY - HIP_Y) - 1;
  return {
    /** 卷成纸卷睡：平躺后折线以上的半张纸向上卷起盖住自己，随呼吸微微张合 */
    'x-curlSleep': {
      duration: 4,
      loop: true,
      bones: {
        hip: { translate: k2([0, LIE_HIP[0], LIE_HIP[1]]), rotate: k1([0, Math.PI / 2]) },
        body: { rotate: k1([0, -0.12], [2, -0.16], [4, -0.12]) },
        head: { rotate: k1([0, -1.05], [2, -1.15], [4, -1.05]) },
        armU: { rotate: k1([0, 0.5]) },
        armB: { rotate: k1([0, -0.7]) },
        legL: { translate: k2([0, legX - A.legL[0] + 6, -A.halfWidth + A.legL[0] * 0.55 - HIP_Y + 1]), rotate: k1([0, 2.3]) },
        legR: { translate: k2([0, legX - A.legR[0] + 8, -A.halfWidth + A.legR[0] * 0.55 - HIP_Y + 1]), rotate: k1([0, 2.0]) },
      },
    },
    /** 像书签一样插在卡片边沿立正：下半截没入卡片（腿收起、髋下沉），双臂贴身，偶尔挺一挺 */
    'x-standInCard': {
      duration: 3,
      loop: true,
      bones: {
        hip: { translate: k2([0, 0, 9], [1.4, 0, 9], [1.6, 0, 7.6], [1.9, 0, 9]) },
        body: { rotate: k1([0, 0], [1.5, -0.03], [3, 0]) },
        armU: { rotate: k1([0, 0.28]) },
        armB: { rotate: k1([0, -0.28]) },
      },
      slots: { legL0: [[0, null]], legL1: [[0, null]], legR0: [[0, null]], legR1: [[0, null]] },
    },
    /** 扶正头顶回形针：前臂举到夹子处拨两下，头跟着歪一歪 */
    'x-adjustClip': {
      duration: 1.8,
      loop: true,
      bones: {
        // 纸顶朝举起的手歪过去，把回形针送到手边
        hip: { rotate: k1([0, 0.1], [0.9, 0.14], [1.8, 0.1]) },
        head: { rotate: k1([0, 0.5], [0.5, 0.62], [0.9, 0.5], [1.3, 0.6], [1.8, 0.5]) },
        armB: { rotate: k1([0, 0.2]) },
      },
      slots: front,
      ik: [
        {
          bones: ['armU', 'armL'],
          target: k2([0, 18.5, -57.5], [0.5, 20, -59.5], [0.9, 18, -58.5], [1.3, 20, -60], [1.8, 18.5, -57.5]),
          bend: -1,
        },
      ],
    },
    /** 像翻书页一样转身：整张纸沿竖轴压扁成一条边再展开（朝向由运动层换向，片段不做镜像，免得与物理链的镜像判断冲突），翻到一半时纸面略弯 */
    'x-pageTurn': {
      duration: 1,
      loop: false,
      bones: {
        root: { scale: k2([0, 1, 1], [0.45, 0.06, 1, 'linear'], [0.55, 0.06, 1, 'linear'], [1, 1, 1]) },
        head: { rotate: k1([0, 0], [0.5, 0.25], [1, 0]) },
        armU: { rotate: k1([0, 0], [0.5, -0.8], [1, 0]) },
        armB: { rotate: k1([0, 0], [0.5, 0.8], [1, 0]) },
      },
    },
    /** 蓄力：下蹲后仰、双臂后摆，纸签顶部向后弯 */
    windup: {
      duration: 0.8,
      loop: true,
      bones: {
        hip: { translate: k2([0, 0, 0], [0.4, -1, 4], [0.8, 0, 0]), rotate: k1([0, -0.1], [0.4, -0.28], [0.8, -0.1]) },
        head: { rotate: k1([0, -0.05], [0.4, -0.22], [0.8, -0.05]) },
        armU: { rotate: k1([0, 0.6], [0.4, 1.1], [0.8, 0.6]) },
        armB: { rotate: k1([0, -0.6], [0.4, -1.1], [0.8, -0.6]) },
        legL: { rotate: k1([0, 0.2]) },
        legR: { rotate: k1([0, -0.2]) },
      },
    },
    /** 踩：抬右腿蹬下去，落脚帧发 footDown；纸身被震得一缩 */
    stomp: {
      duration: 0.6,
      loop: true,
      markers: { footDown: 0.3 },
      bones: {
        hip: { translate: k2([0, 0, -2], [0.25, 0, -3], [0.3, 0, 2, 'linear'], [0.45, 0, 1], [0.6, 0, -2]) },
        root: { scale: k2([0, 1, 1], [0.28, 1, 1], [0.33, 1.08, 0.9, 'linear'], [0.5, 1, 1]) },
        legR: { rotate: k1([0, -0.9], [0.25, -1.1], [0.3, 0, 'linear'], [0.6, -0.9]) },
        armU: { rotate: k1([0, -1.4], [0.3, -0.6], [0.6, -1.4]) },
        armB: { rotate: k1([0, 1.4], [0.3, 0.6], [0.6, 1.4]) },
      },
    },
    /** 按：前臂伸出向下按，命中帧发 handHit；身体前倾压上去 */
    press: {
      duration: 0.8,
      loop: true,
      markers: { handHit: 0.25 },
      bones: {
        hip: { rotate: k1([0, 0.1], [0.25, 0.3], [0.5, 0.25], [0.8, 0.1]), translate: k2([0, 0, 0], [0.25, 0, 2], [0.8, 0, 0]) },
        head: { rotate: k1([0, 0.05], [0.25, 0.2], [0.8, 0.05]) },
        armB: { rotate: k1([0, 0.4]) },
      },
      slots: front,
      ik: [{ bones: ['armU', 'armL'], target: k2([0, 20, -44], [0.25, 22, -30, 'linear'], [0.5, 22, -32], [0.8, 20, -44]), bend: 1 }],
    },
    /** 拉：双手抓住向后拽，身子后仰 */
    pull: {
      duration: 0.8,
      loop: true,
      markers: { grabClose: 0.2 },
      bones: {
        hip: { rotate: k1([0, -0.15], [0.4, -0.38], [0.8, -0.15]), translate: k2([0, 0, 0], [0.4, -2, 1], [0.8, 0, 0]) },
        head: { rotate: k1([0, -0.1], [0.4, -0.2], [0.8, -0.1]) },
        armU: { rotate: k1([0, -1.5], [0.4, -1.35], [0.8, -1.5]) },
        armB: { rotate: k1([0, -1.2], [0.4, -1.0], [0.8, -1.2]) },
        legL: { rotate: k1([0, -0.35]) },
        legR: { rotate: k1([0, 0.15]) },
      },
      slots: front,
    },
    /** 抓：伸手前探，握拳帧发 grabClose */
    grab: {
      duration: 1,
      loop: true,
      markers: { grabClose: 0.3 },
      bones: {
        hip: { rotate: k1([0, 0.1], [0.3, 0.25], [1, 0.1]) },
        armB: { rotate: k1([0, 0.5]) },
      },
      slots: front,
      ik: [{ bones: ['armU', 'armL'], target: k2([0, 18, -52], [0.3, 30, -58, 'linear'], [0.6, 24, -54], [1, 18, -52]), bend: 1 }],
    },
    /** 抛：双臂从下往上甩，出手帧发 release */
    toss: {
      duration: 1,
      loop: true,
      markers: { release: 0.5 },
      bones: {
        hip: { translate: k2([0, 0, 3], [0.4, 0, 0], [0.55, 0, -3], [1, 0, 3]), rotate: k1([0, 0.1], [0.5, -0.12], [1, 0.1]) },
        armU: { rotate: k1([0, 0.3], [0.5, -2.8, 'linear'], [1, 0.3]) },
        armB: { rotate: k1([0, -0.3], [0.5, 2.8, 'linear'], [1, -0.3]) },
      },
      slots: front,
    },
    /** 接：双臂举高张开，接住帧发 grabClose，身子被砸得一沉 */
    catch: {
      duration: 0.8,
      loop: true,
      markers: { grabClose: 0.4 },
      bones: {
        hip: { translate: k2([0, 0, 0], [0.4, 0, 0], [0.5, 0, 3], [0.8, 0, 0]) },
        armU: { rotate: k1([0, -2.6], [0.4, -2.4], [0.5, -2.1], [0.8, -2.6]) },
        armB: { rotate: k1([0, 2.6], [0.4, 2.4], [0.5, 2.1], [0.8, 2.6]) },
        head: { rotate: k1([0, -0.1], [0.5, 0.06], [0.8, -0.1]) },
      },
      slots: front,
    },
    /** 欢呼：双臂举成 V 字、原地小跳两下，落地时纸身一压 */
    cheer: {
      duration: 0.8,
      loop: true,
      bones: {
        hip: { translate: k2([0, 0, 0], [0.18, 0, -4], [0.36, 0, 0.6], [0.4, 0, 0], [0.58, 0, -4], [0.76, 0, 0.6], [0.8, 0, 0]) },
        root: { scale: k2([0, 1, 1], [0.36, 1.05, 0.95, 'linear'], [0.44, 1, 1], [0.76, 1.05, 0.95, 'linear'], [0.8, 1, 1]) },
        head: { rotate: k1([0, -0.06], [0.18, -0.12], [0.4, -0.04], [0.58, -0.12], [0.8, -0.06]) },
        armU: { rotate: k1([0, -1.7], [0.18, -2.0], [0.4, -1.7], [0.58, -2.0], [0.8, -1.7]) },
        armB: { rotate: k1([0, 1.7], [0.18, 2.0], [0.4, 1.7], [0.58, 2.0], [0.8, 1.7]) },
        legL: { rotate: k1([0, 0], [0.18, 0.28], [0.36, 0], [0.58, 0.28], [0.8, 0]) },
        legR: { rotate: k1([0, 0], [0.18, -0.28], [0.36, 0], [0.58, -0.28], [0.8, 0]) },
      },
    },
    /** 爬：贴着墙面（+x），两臂交替往上够，两腿交替蹬，纸身随之左右轻摆 */
    climb: {
      duration: 1,
      loop: true,
      bones: {
        hip: { translate: k2([0, 0, 0], [0.25, 0, -1.5], [0.5, 0, 0], [0.75, 0, -1.5], [1, 0, 0]), rotate: k1([0, 0.06], [0.5, -0.02], [1, 0.06]) },
        head: { rotate: k1([0, 0.04], [0.5, -0.04], [1, 0.04]) },
        armU: { rotate: k1([0, -2.5], [0.5, -1.5], [1, -2.5]) },
        armB: { rotate: k1([0, 1.5], [0.5, 2.5], [1, 1.5]) },
        legL: { rotate: k1([0, 0.1], [0.5, 0.6], [1, 0.1]), translate: k2([0, 0, 0], [0.5, 0, -2.5], [1, 0, 0]) },
        legR: { rotate: k1([0, -0.6], [0.5, -0.1], [1, -0.6]), translate: k2([0, 0, -2.5], [0.5, 0, 0], [1, 0, -2.5]) },
      },
      slots: front,
    },
    /** 挂：用头顶的回形针夹住边缘，整张纸绕夹子荡秋千，手脚垂着跟着晃 */
    hang: {
      duration: 2.4,
      loop: true,
      bones: {
        hip: {
          rotate: k1([0, 0.07], [1.2, -0.07], [2.4, 0.07]),
          translate: k2([0, -HANG_R * Math.sin(0.07), -HANG_R * (1 - Math.cos(0.07))], [1.2, HANG_R * Math.sin(0.07), -HANG_R * (1 - Math.cos(0.07))], [2.4, -HANG_R * Math.sin(0.07), -HANG_R * (1 - Math.cos(0.07))]),
        },
        armU: { rotate: k1([0, 0.12], [1.2, -0.05], [2.4, 0.12]) },
        armB: { rotate: k1([0, 0.05], [1.2, -0.12], [2.4, 0.05]) },
        legL: { rotate: k1([0, -0.1], [1.2, 0.12], [2.4, -0.1]) },
        legR: { rotate: k1([0, -0.14], [1.2, 0.08], [2.4, -0.14]) },
      },
    },
    /** 被拖：纸身斜着晃，双臂乱挥，两腿悬空乱蹬 */
    dragged: {
      duration: 0.7,
      loop: true,
      bones: {
        hip: { rotate: k1([0, 0.16], [0.35, 0.04], [0.7, 0.16]) },
        head: { rotate: k1([0, -0.1], [0.35, 0.06], [0.7, -0.1]) },
        armU: { rotate: k1([0, -1.9], [0.18, -2.5], [0.35, -1.7], [0.52, -2.4], [0.7, -1.9]) },
        armB: { rotate: k1([0, 2.4], [0.18, 1.8], [0.35, 2.5], [0.52, 1.7], [0.7, 2.4]) },
        legL: { rotate: k1([0, 0.4], [0.18, -0.1], [0.35, 0.45], [0.52, 0], [0.7, 0.4]) },
        legR: { rotate: k1([0, -0.2], [0.18, 0.35], [0.35, -0.1], [0.52, 0.4], [0.7, -0.2]) },
      },
    },
    /** 下落：双臂高举乱划、两腿岔开，纸身被风吹得往后弯 */
    fall: {
      duration: 0.5,
      loop: true,
      bones: {
        head: { rotate: k1([0, -0.16], [0.25, -0.22], [0.5, -0.16]) },
        armU: { rotate: k1([0, -2.1], [0.25, -1.75], [0.5, -2.1]) },
        armB: { rotate: k1([0, 1.75], [0.25, 2.1], [0.5, 1.75]) },
        legL: { rotate: k1([0, 0.45], [0.25, 0.3], [0.5, 0.45]) },
        legR: { rotate: k1([0, -0.3], [0.25, -0.45], [0.5, -0.3]) },
      },
    },
    /** 读：坐下，双手捧书在胸前，头一点一点（翻页时纸顶前倾） */
    read: {
      duration: 3,
      loop: true,
      bones: {
        hip: { translate: k2([0, 0, 12]), rotate: k1([0, 0.08]) },
        head: { rotate: k1([0, 0.12], [1.4, 0.18], [1.5, 0.05], [3, 0.12]) },
        armB: { rotate: k1([0, -0.9]) },
        legL: { translate: k2([0, -1, 10]), rotate: k1([0, 0.95]) },
        legR: { translate: k2([0, 1, 10]), rotate: k1([0, -0.95]) },
      },
      slots: front,
      ik: [{ bones: ['armU', 'armL'], target: k2([0, 12, -29], [1.5, 13, -31], [3, 12, -29]), bend: 1 }],
    },
    /** 挥手：前臂举高左右摆，身体随之轻晃 */
    wave: {
      duration: 0.6,
      loop: true,
      bones: {
        hip: { rotate: k1([0, 0.03], [0.3, -0.03], [0.6, 0.03]) },
        armU: { rotate: k1([0, -2.1], [0.15, -2.25], [0.3, -2.1], [0.45, -2.25], [0.6, -2.1]) },
        armL: { rotate: k1([0, 0.15], [0.15, 0.7], [0.3, 0.15], [0.45, 0.7], [0.6, 0.15]) },
        head: { rotate: k1([0, 0.06]) },
      },
      slots: front,
    },
    /** 耸肩摊手：双臂向两侧摊开，纸顶歪一下 */
    shrug: {
      duration: 1.2,
      loop: true,
      bones: {
        hip: { translate: k2([0, 0, 0], [0.3, 0, -2], [0.8, 0, -2], [1.2, 0, 0]) },
        head: { rotate: k1([0, 0], [0.3, -0.14], [0.8, -0.14], [1.2, 0]) },
        armU: { rotate: k1([0, 0], [0.3, -1.2], [0.8, -1.2], [1.2, 0]) },
        armL: { rotate: k1([0, 0], [0.3, -1.1], [0.8, -1.1], [1.2, 0]) },
        armB: { rotate: k1([0, 0], [0.3, 1.2], [0.8, 1.2], [1.2, 0]) },
      },
    },
  };
}
