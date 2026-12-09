/**
 * 宠物资产包 #1：书签精灵（Bookmark Spirit）—— Muse 版
 * 部件美术 = 按 li 批准的设计稿描摹的 33 个独立矢量部件（parts/ 目录，源自 parts.svg），
 * 不是代码现画的图形。坐标系 = 设计稿画板 400 x 520（原点左上，y 向下），
 * 脚底基线 y=480，身体中线 x=170。
 */
(function () {
  'use strict';

  var PIVOTS = {
    root: [170, 480],
    lower: [170, 285],      // 折痕铰链
    upper: [170, 285],
    legFar: [132.5, 392],
    legNear: [207.5, 390],
    armFar: [100, 282],
    armNear: [227, 282],
    clip: [210, 106],
    face: [170, 218],
    eyeL: [127.5, 218],
    eyeR: [205.5, 218],
    ribbon1: [254, 139],
    ribbon2: [279, 234],
    ribbon3: [319, 319],
    ribbon4: [309, 389],
    knot: [262, 142],
    mouth: [165.5, 250.5]
  };

  // 8 种表情（数据驱动，引擎按字段合成部件：嘴型部件 / 眼睑下压 / 眼睛缩放 / 腮红 / 眉毛）
  var EXPRESSIONS = [
    { name: 'neutral',   label: '平静', mouth: 'mouth_smile',      eyeScale: 1.0,  lidDrop: 0,  blush: 0.0,  brow: null },
    { name: 'happy',     label: '开心', mouth: 'mouth_open_smile', eyeScale: 1.06, lidDrop: 0,  blush: 0.35, brow: null },
    { name: 'sad',       label: '难过', mouth: 'mouth_frown',      eyeScale: 0.97, lidDrop: 9,  blush: 0.0,  brow: { y: 3,  rot: -24 } },
    { name: 'sleepy',    label: '困/惬意', mouth: 'mouth_small',   eyeScale: 1.0,  lidDrop: 0,  blush: 0.15, brow: null, closed: true },
    { name: 'surprised', label: '惊讶', mouth: 'mouth_o',          eyeScale: 1.16, lidDrop: 0,  blush: 0.0,  brow: { y: -4, rot: 0 } },
    { name: 'angry',     label: '生气', mouth: 'mouth_flat',       eyeScale: 0.96, lidDrop: 6,  blush: 0.25, brow: { y: 3,  rot: 24 } },
    { name: 'shy',       label: '害羞', mouth: 'mouth_content',    eyeScale: 1.0,  lidDrop: 0,  blush: 0.85, brow: null, closed: true },
    { name: 'dizzy',     label: '晕眩', mouth: 'mouth_o',          eyeScale: 1.0,  lidDrop: 0,  blush: 0.2,  brow: null, dizzy: true }
  ];

  window.__BOOKMARK_PACK__ = {
    id: 'bookmark',
    name: '书签精灵',
    width: 400,
    height: 520,
    groundY: 480,
    pivots: PIVOTS,
    expressions: EXPRESSIONS,
    parts: window.__BOOKMARK_PARTS__ // 由 parts-data 注入（构建时内联）
  };
})();
