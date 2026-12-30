/**
 * 剪辑表。每一刀 { from, to, crop? }：时刻写秒数，或 [做到哪一步, 差几秒]（takes.mjs 的 marks）；
 * crop 是 [左, 上, 宽]，按网页的像素算，高度跟着画面比例走。推近就是只拍半页宽（CLOSE_UP），
 * 拍摄的像素比按它定，特写正好一个像素对一个像素，全景再缩小。
 */
export const CLOSE_UP = 415;
const LEFT = [15, 195, CLOSE_UP];
const RIGHT = [415, 214, CLOSE_UP];
/** “收藏”那张卡片和下面黄色那张都在画面里 */
const RIGHT_TALL = [280, 66, 550];

/** 一页小故事 */
const STORY = [
  { from: 0, to: ['gone', 0.12] }, // 一只手把变色龙甩出窗口
  { from: ['gone', 0.2], to: ['gone', 1.0], crop: LEFT }, // 书签精灵朝它飞走的方向挥挥手
  { from: ['rises', 0.35], to: ['rises', 1.9], crop: LEFT }, // 趁它不在，盖个章
  { from: ['peek', 0.5], to: ['peek', 1.6], crop: RIGHT }, // 边上探出半张气得发紫的脸
  { from: ['back', -0.35], to: ['back', 0.95] }, // 跳回来，坐下生闷气
  { from: ['back', 1.2], to: ['back', 4.8], crop: RIGHT }, // 摸一摸，变回绿色
];

/** out：webp 进 .github/assets，mp4 进 apps/studio/dist/film。still 是给“减少动态效果”的人看的那一张 */
export const CUTS = {
  /** README 开头 */
  story: { take: 'story', out: 'webp', size: [1660, 934], quality: 74, still: ['rises', 1.6], shots: STORY },
  stamp: { take: 'stamp', out: 'webp', size: [830, 580], quality: 72, fade: 8, still: ['go', 5], shots: [{ from: ['go', 0.1], to: ['go', 5.6] }] },
  tongue: { take: 'tongue', out: 'webp', size: [830, 580], quality: 80, fade: 8, still: ['go', 2.1], shots: [{ from: ['go', 0.6], to: ['go', 5.5] }] },
  /** 发到别处去的短片：同一个故事，后面多两段，再加片尾 */
  film: {
    take: 'story', out: 'mp4', size: [1920, 1080],
    shots: [
      ...STORY,
      { take: 'tug', from: ['go', 1.2], to: ['go', 3.5], crop: RIGHT_TALL },
      { take: 'plane', from: ['go', 2.1], to: ['go', 4.9] },
      { take: 'ending', from: 0.8, to: 4.8 },
    ],
  },
};
