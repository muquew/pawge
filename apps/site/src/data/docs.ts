/** 由 content/<lang>/<slug>.md 渲染的文档页：slug → 标题与摘要（两种语言） */
import type { Lang } from '../i18n/ui';

export const DOC_PAGES = {
  start: {
    path: 'docs/start/',
    title: { zh: '快速开始', en: 'Get started' },
    description: {
      zh: '单标签脚本、npm、React / Vue / Svelte / Web Component 接入，服务端渲染注意事项与常见问题。',
      en: 'Add Pawge with one script tag, npm, React / Vue / Svelte or a web component; server-side rendering notes and FAQ.',
    },
  },
  create: {
    path: 'docs/create/',
    title: { zh: '宠物创作', en: 'Create a pet' },
    description: {
      zh: '用脚手架起步，写角色规格，用工具包组装，在 Studio 里打磨，跑一致性测试，发布到 npm。',
      en: 'Start from the scaffold, write a character spec, assemble with the kits, polish in Studio, run the conformance tests and publish to npm.',
    },
  },
  extension: {
    path: 'extension/',
    title: { zh: '浏览器扩展', en: 'Browser extension' },
    description: {
      zh: '下载构建包并以开发者模式安装；权限逐项说明、按站点规则、与站长宠物共存。',
      en: 'Download a build and install it in developer mode; every permission explained, site rules and living alongside a site’s own pets.',
    },
  },
  privacy: {
    path: 'privacy/',
    title: { zh: '隐私与安全', en: 'Privacy & security' },
    description: {
      zh: 'Pawge 读什么、从不读什么、存什么；零网络外发；CSP 与 Trusted Types；记忆导出与清零。',
      en: 'What Pawge reads, never reads and stores; zero network traffic; CSP and Trusted Types; exporting and erasing memory.',
    },
  },
  changelog: {
    path: 'changelog/',
    title: { zh: '更新日志', en: 'Changelog' },
    description: { zh: 'Pawge 的版本记录。', en: 'Release notes for Pawge.' },
  },
} as const satisfies Record<string, { path: string; title: Record<Lang, string>; description: Record<Lang, string> }>;

export type DocSlug = keyof typeof DOC_PAGES;
