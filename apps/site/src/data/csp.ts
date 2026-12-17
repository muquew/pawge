/**
 * 全站内容安全策略（蓝图 9.5）：以 meta 下发（静态托管无法设置响应头），预览服务器另以响应头下发同一策略。
 * 站点以此证明 Pawge 能在最严格的环境下运行：不允许任何内联脚本与样式、只信任同源资源、强制 Trusted Types 且不创建任何策略。
 */
export const SITE_CSP = [
  "default-src 'self'",
  "img-src 'self'",
  "style-src 'self'",
  "script-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "require-trusted-types-for 'script'",
  "trusted-types 'none'",
].join('; ');
