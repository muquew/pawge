/** 由 content/<lang>/<slug>.md 渲染的文档页：slug → 标题与摘要（两种语言） */
import type { Lang } from '../i18n/ui';

export const DOC_PAGES = {
  start: {
    path: 'docs/start/',
    title: { zh: '快速开始', en: 'Get started' },
    description: {
      zh: '一行 script、npm，或 React、Vue、Svelte、Web Component 组件。五分钟让宠物住进你的网站。',
      en: 'One script tag, npm, or a React, Vue, Svelte or Web Component wrapper. Five minutes to move a pet into your site.',
    },
  },
  create: {
    path: 'docs/create/',
    title: { zh: '宠物创作', en: 'Create a pet' },
    description: {
      zh: '从脚手架起步，写下角色设定，用工具包拼出身体和技能，在 Studio 里打磨，最后发布到 npm。',
      en: 'Start from the scaffold, write the character spec, assemble a body and skills from the kits, polish it in Studio, then publish to npm.',
    },
  },
  extension: {
    path: 'extension/',
    title: { zh: '浏览器扩展', en: 'Browser extension' },
    description: {
      zh: '不用改网站，带着你自己的宠物逛遍每一个网站。',
      en: 'Bring your own pet to every site you visit, without changing a single one.',
    },
  },
  privacy: {
    path: 'privacy/',
    title: { zh: '隐私与安全', en: 'Privacy & security' },
    description: {
      zh: '宠物看得见页面，但它只看该看的，从不往外说。下面是它读什么、不读什么、存什么。',
      en: 'A pet can see the page, but it only looks at what it needs and never tells anyone. Here is what it reads, what it never reads and what it keeps.',
    },
  },
  changelog: {
    path: 'changelog/',
    title: { zh: '更新日志', en: 'Changelog' },
    description: { zh: '每一个版本改了什么。', en: 'What changed in each release.' },
  },
} as const satisfies Record<string, { path: string; title: Record<Lang, string>; description: Record<Lang, string> }>;

export type DocSlug = keyof typeof DOC_PAGES;
