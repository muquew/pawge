/**
 * @pawge/perception —— 空间感知域（蓝图第 4 章）：只读、8ms 预算的空闲批处理扫描，
 * 嵌套滚动树 O(k) 增量、sticky 两态、Open Shadow 穿透、媒体与 SPA 路由探测、材质推断（G5）与 DOM 效果能力预检。
 * 绝不写 DOM、绝不读取表单值与页面文字。只依赖 contracts 与 vocab。
 */
export { DomPerception, createPerception, groundSegments, type PerceptionDeps, type PerceptionEnv, type PerceptionTuning } from './perception.js';
export { avoidReasonOf, domCapabilitiesOf, materialOf, semanticOf, surfaceColorOf, themeOf, type StyleView } from './classify.js';
export { luminance, parseColor, type RGBA } from './color.js';
export { detectModal, rootStackingZ, type ModalState } from './modal.js';
export { walkableSegments } from './model.js';
export * from './constants.js';
