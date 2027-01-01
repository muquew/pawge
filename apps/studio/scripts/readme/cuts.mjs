/**
 * 剪辑表。每一刀 { take?, from, to }：时刻写秒数，或 [做到哪一步, 差几秒]（takes.mjs 的 marks）。
 * out：webp 会动，png 只有一张，都进 .github/assets；mp4 进 apps/studio/dist/film。
 * still 是停住的那一张：会动的另存一份 -still，给“减少动态效果”的人看。border 是四周的墨线。shared 是中英文共用一张，file 是另起的文件名，wide 是加边铺满 16:9。
 * 首尾怎么接上：宠物没怎么动的，用 fade 直接化过去；换了地方的用 blank，先化到没有宠物的空网页再化回开头，不然会看见两只叠在一起。
 */
export const CUTS = {
  /** README 开头：一页小故事，一镜到底 */
  story: { out: 'webp', size: [1680, 1200], border: 6, quality: 72, blank: 6, still: ['back', 0.7], shots: [{ from: 0, to: ['back', 4.7] }] },
  /** 介绍书签精灵和变色龙的；牧羊犬用立绘（render-portraits.mjs） */
  plane: { out: 'webp', size: [830, 580], quality: 78, blank: 6, still: ['go', 2.7], shots: [{ from: ['go', 0.2], to: ['lands', 2.3] }] },
  tongue: { out: 'webp', size: [830, 580], quality: 80, fade: 8, still: ['go', 2.1], shots: [{ from: ['go', 0.6], to: ['go', 5.5] }] },
  /** 讲隐私的那段 */
  password: { out: 'webp', size: [1680, 600], quality: 76, fade: 8, still: 4, shots: [{ from: 0, to: 4.4 }] },
  /** 两个入口 */
  browser: { out: 'png', shared: true, size: [830, 500], still: 0.5 },
  code: { out: 'png', shared: true, size: [830, 500], still: 0.5 },
  /** 收尾 */
  night: { out: 'webp', shared: true, size: [1680, 498], quality: 80, fade: 8, still: 4, shots: [{ from: 2.2, to: 6.2 }] },
  /** 转发链接时带出来的图 */
  share: { out: 'png', file: (lang) => `social-preview${lang === 'zh' ? '-zh' : ''}`, size: [1280, 640], still: ['go', 2.6] },
  /** 发到别处去的短片：同一个故事，后面各来一小段，最后睡着 */
  film: {
    out: 'mp4', wide: true, size: [1920, 1080],
    shots: [
      { take: 'story', from: 0, to: ['back', 4.4] },
      { take: 'tongue', from: ['go', 0.6], to: ['go', 4] },
      { take: 'plane', from: ['go', 1], to: ['lands', 1.9] },
      { take: 'password', from: 0.3, to: 4 },
      { take: 'night', from: 0.6, to: 4.6 },
    ],
  },
};
