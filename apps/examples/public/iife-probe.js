/* global window */
// 冒烟用探针：单标签页面不经过任何构建，只把 window.Pawge 暴露给端到端用例（站长页面上不需要这个文件）
window.__example = {
  instance: () => (window.Pawge ? window.Pawge.instance : null),
};
