/**
 * @pawge/dom-sandbox —— 事务化深度 DOM 交互沙箱域（蓝图第 5 章）：只改“看到的”，不改“存在的”。
 * 效果会话与打扰配额、T1 WAAPI 合成租约、T2 文字与整块代理租约、禁碰名单、用户抢占与零残留回滚。只依赖 contracts 与 vocab。
 */
export { DomSandbox, createDomSandbox, type DomSandboxOptions } from './sandbox.js';
export { CompositeLeaseImpl } from './composite.js';
export { supportsCompositeAdd } from './waapi.js';
export { GlyphLeaseImpl, typographyOf, type Typography } from './glyph.js';
export { RegionLeaseImpl, parseLinearGradient, type RegionStrategy } from './region.js';
export { FlashGuard, luminanceOf, smoothKeyframes } from './flash.js';
export { composeTransform, parseOrigin } from './transform.js';
export { isForbiddenTarget } from './forbidden.js';
export { highlightSupported } from './highlight.js';
export * from './constants.js';
