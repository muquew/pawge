// @ts-check
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import boundaries from 'eslint-plugin-boundaries';
import globals from 'globals';
import pawge from '@pawge/eslint-plugin';
import { ELEMENTS, TEST_EXTRA_ALLOW, TEST_FILE_GLOBS } from './tools/dag/dag.mjs';

/** 运行时代码：库包、宠物与应用（Studio 与站点的构建脚本除外） */
const RUNTIME_TS = ['packages/**/*.{ts,tsx}', 'pets/**/*.{ts,tsx}', 'apps/**/*.{ts,tsx}', 'tools/lint-fixtures/cases/**/*.{ts,tsx}'];
/** 隐私规则唯一豁免（蓝图 9.1：经 Range.toString() 读取一个字符，需代码审查） */
const PRIVACY_ALLOWLIST = ['packages/dom-sandbox/src/glyph-read.ts'];

/** testkit 只用于测试，从不进入运行时产物；它需要逐字比较宿主 DOM 以断言零残留 */
const TEST_ONLY_PACKAGES = ['packages/testkit/**'];

/** Studio 本身就是宿主页（试验场与工作台）：它读的是自己的表单控件与夹具文字（混沌注入器校验复制完整性），不进入任何 Pawge 产物 */
const HOST_APPS = ['apps/studio/**'];

const boundaryElements = ELEMENTS.map((e) => ({ type: e.type, pattern: e.pattern }));
const BOUNDARY_SETTINGS = {
  'boundaries/elements': boundaryElements,
  'boundaries/include': ['packages/**', 'pets/**', 'apps/**', 'tools/**'],
  'import/resolver': { typescript: { alwaysTryTypes: true, conditionNames: ['@pawge/source', 'types', 'import', 'default'] } },
};
const boundaryPolicies = ELEMENTS.map((e) => ({
  from: { element: { type: e.type } },
  allow: { to: { element: { types: e.allow } } },
}));

export default tseslint.config(
  {
    ignores: ['**/node_modules/**', '**/dist/**', '**/coverage/**', '**/.astro/**', 'tools/lint-fixtures/cases/**', 'tools/create-pawge-pet/template/**', 'tools/create-pawge-pet/.generated/**'],
  },
  js.configs.recommended,
  {
    files: ['**/*.{js,mjs,cjs}'],
    languageOptions: { globals: { ...globals.node } },
  },
  {
    files: ['**/*.{ts,tsx}'],
    extends: [...tseslint.configs.strictTypeChecked],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
      '@typescript-eslint/no-confusing-void-expression': ['error', { ignoreArrowShorthand: true }],
    },
  },
  {
    files: RUNTIME_TS,
    plugins: { pawge, boundaries },
    settings: BOUNDARY_SETTINGS,
    rules: {
      'pawge/no-host-content-read': 'error',
      'pawge/no-network': 'error',
      'pawge/no-unsafe-html': 'error',
      'pawge/no-unload': 'error',
      'pawge/no-toplevel-browser-globals': 'error',
      'boundaries/dependencies': ['error', { default: 'disallow', policies: boundaryPolicies }],
    },
  },
  {
    // 蓝图 11.1：核心底座与全部 2D 工具包零 Three.js 依赖，只有 3D 工具包（及选用它的宠物与应用）可以引入
    files: ['packages/**/*.{ts,tsx}', 'tools/lint-fixtures/cases/packages/**/*.{ts,tsx}'],
    ignores: ['packages/kit-render-3d/**', 'tools/lint-fixtures/cases/packages/kit-render-3d/**'],
    rules: {
      'no-restricted-imports': ['error', { patterns: [{ regex: '^three($|/)', message: '只有 @pawge/kit-render-3d 可以依赖 three（蓝图 11.1）。' }] }],
    },
  },
  {
    files: TEST_FILE_GLOBS,
    plugins: { pawge, boundaries },
    settings: BOUNDARY_SETTINGS,
    rules: {
      'boundaries/dependencies': ['error', {
        default: 'disallow',
        policies: ELEMENTS.map((e) => ({
          from: { element: { type: e.type } },
          allow: { to: { element: { types: [...e.allow, ...TEST_EXTRA_ALLOW] } } },
        })),
      }],
      // 测试可以在模块顶层准备 DOM 夹具；测试代码不进入任何产物，可以读取夹具内容做断言
      'pawge/no-toplevel-browser-globals': 'off',
      'pawge/no-host-content-read': 'off',
      'pawge/no-unsafe-html': 'off',
    },
  },
  {
    // 契约签名逐字取自蓝图（如 ScopedStorage.readState<T>()），由调用方指定 T，属于有意设计
    files: ['packages/contracts/src/**/*.ts'],
    rules: { '@typescript-eslint/no-unnecessary-type-parameters': 'off' },
  },
  {
    files: [...TEST_ONLY_PACKAGES, ...HOST_APPS],
    rules: { 'pawge/no-host-content-read': 'off' },
  },
  {
    files: PRIVACY_ALLOWLIST,
    rules: { 'pawge/no-host-content-read': 'off' },
  },
  {
    // 蓝图 7.7 第 1 条：扩展代码静态禁止读取标签页的 url / title
    files: ['apps/extension/src/**/*.ts', 'tools/lint-fixtures/cases/apps/extension/**/*.ts'],
    rules: { 'pawge/no-tab-url-title': 'error' },
  },
  {
    // Popup 是扩展自己的页面：读的是自己的表单控件（主机名输入框、文件选择），不是宿主页
    files: ['apps/extension/src/popup/**/*.ts'],
    rules: { 'pawge/no-host-content-read': 'off' },
  },
  {
    // 官方站点的页面脚本操作的是站点自己的控件（控制栏、图鉴按钮），站点就是宿主本身；宠物运行时仍受全部隐私规则约束
    files: ['apps/site/src/scripts/**/*.ts'],
    rules: { 'pawge/no-host-content-read': 'off' },
  },
  {
    // 官网代码块的“复制”按钮：访客自己点了才写剪贴板，从不读。宠物运行时不放行
    files: ['apps/site/src/scripts/copy.ts', 'tools/lint-fixtures/cases/apps/site/src/scripts/copy*.ts'],
    rules: { 'pawge/no-network': ['error', { clipboardWrite: true }] },
  },
);
