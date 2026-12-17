// @ts-check
/**
 * 依赖有向无环图的唯一来源（蓝图 1.3、9.1）。
 * ESLint 边界规则与 package.json 依赖检查都从这里读取，二者不会各说各话。
 *
 * 每个元素类型由仓库内的目录模式确定；allow 列出它可以 import 的元素类型。
 * 未列出的一律禁止。`self` 表示同一包内部的相对引用，始终允许。
 */

/** @typedef {{ type: string; pattern: string; capture?: string[]; allow: string[]; note: string }} DagElement */

/** 五个同级底座子域（蓝图 1.3 禁令 1：彼此严禁横向 import） */
export const DOMAIN_PACKAGES = /** @type {const} */ (['perception', 'stage', 'dom-sandbox', 'storage', 'audio']);
/** 五个工具包（蓝图 1.3 禁令 2：彼此严禁互引） */
export const KIT_PACKAGES = /** @type {const} */ (['kit-render-2d', 'kit-render-3d', 'kit-motion', 'kit-brain', 'kit-skills']);

/** @type {DagElement[]} */
export const ELEMENTS = [
  { type: 'contracts', pattern: 'packages/contracts', allow: [], note: '纯类型契约，0 运行时代码，不依赖任何包' },
  { type: 'vocab', pattern: 'packages/vocab', allow: ['contracts'], note: '契约词表的运行时常量（实施计划 G7）' },
  { type: 'domain', pattern: `packages/(${DOMAIN_PACKAGES.join('|')})`, capture: ['name'], allow: ['contracts', 'vocab'], note: '底座子域：只依赖契约，彼此不互引' },
  { type: 'core', pattern: 'packages/core', allow: ['contracts', 'vocab'], note: '微内核：只依赖契约，经 PawgeRuntimeModules 注入实现' },
  { type: 'kit', pattern: `packages/(${KIT_PACKAGES.join('|')})`, capture: ['name'], allow: ['contracts', 'vocab'], note: '工具包：只依赖契约，彼此不互引' },
  { type: 'testkit', pattern: 'packages/testkit', allow: ['contracts', 'vocab'], note: '一致性套件与测试替身' },
  { type: 'sdk', pattern: 'packages/sdk', allow: ['contracts', 'vocab', 'domain', 'core', 'kit', 'pet'], note: '组装根：选择实现注入 core，并携带官方宠物' },
  { type: 'pet', pattern: 'pets/*', allow: ['contracts', 'vocab', 'kit'], note: '宠物包：只依赖契约与所选工具包' },
  { type: 'studio', pattern: 'apps/studio', allow: ['contracts', 'vocab', 'domain', 'core', 'kit', 'testkit', 'sdk', 'pet'], note: 'Pet Studio' },
  { type: 'site', pattern: 'apps/site', allow: ['contracts', 'sdk', 'pet'], note: '官方站点：只经 SDK 使用 Pawge' },
  { type: 'example', pattern: 'apps/examples', allow: ['contracts', 'sdk'], note: '接入形态示例与冒烟：只经 SDK 使用 Pawge' },
  { type: 'extension', pattern: 'apps/extension', allow: ['contracts', 'vocab', 'domain', 'core', 'kit', 'sdk', 'pet'], note: '扩展：第二个组装根' },
  { type: 'scaffold', pattern: 'tools/create-pawge-pet', allow: ['contracts', 'vocab', 'kit', 'testkit'], note: '宠物脚手架：生成的宠物与宠物包同样只依赖契约与工具包（测试时用工作区包验证模板）' },
  { type: 'tool', pattern: 'tools/*', allow: ['contracts', 'vocab', 'testkit', 'pet'], note: '仓库工具' },
];

/**
 * 第三方依赖禁令（实施计划 P3.5）：底座、2D 包与其余工具包零 three 依赖；
 * 3D 平面化渲染自带最小 WebGL2 渲染器，同样不引入 three，因此禁令对全部工作区包生效。
 * @type {ReadonlyArray<{ dep: string; allowIn: readonly string[]; reason: string }>}
 */
export const FORBIDDEN_THIRD_PARTY = [{ dep: 'three', allowIn: [], reason: '底座与渲染工具包不依赖 three（kit-render-3d 自带最小 WebGL2 渲染器）' }];

/**
 * 工具包之间不互引，少量纯函数助手以同源副本形式存在。正文（去掉开头注释行与 import 行）必须逐字一致。
 * @type {ReadonlyArray<{ source: string; copy: string }>}
 */
export const SHARED_COPIES = [
  ...['gaze', 'expression', 'palette'].map((n) => ({ source: `packages/kit-render-2d/src/${n}.ts`, copy: `packages/kit-render-3d/src/shared/${n}.ts` })),
  // 脚手架模板的灰盒躯体与管线就是 dummy-box 的那两件（蓝图 7.8 第 5 条）
  ...['puppet', 'pipeline'].map((n) => ({ source: `pets/dummy-box/src/${n}.ts`, copy: `tools/create-pawge-pet/template/src/gray/${n}.ts` })),
  // 感知预检与 DOM 沙箱签发用同一条 WAAPI 能力检测（蓝图 11.5）
  { source: 'packages/dom-sandbox/src/waapi.ts', copy: 'packages/perception/src/shared/waapi.ts' },
];

/** 测试文件可以额外依赖 testkit（一致性套件与替身），但生产代码不行 */
export const TEST_FILE_GLOBS = ['**/*.test.ts', '**/*.test.tsx', '**/test/**', '**/e2e/**', '**/__tests__/**'];
export const TEST_EXTRA_ALLOW = ['testkit'];

/**
 * 把包目录名映射到元素类型（供依赖检查使用）。
 * @param {string} relDir 相对仓库根的包目录，如 `packages/stage`
 * @returns {DagElement | undefined}
 */
export function elementForDir(relDir) {
  const [top, name] = relDir.split('/');
  if (top === 'pets') return ELEMENTS.find((e) => e.type === 'pet');
  if (top === 'tools') return ELEMENTS.find((e) => e.type === (name === 'create-pawge-pet' ? 'scaffold' : 'tool'));
  if (top === 'packages' && name !== undefined) {
    if (/** @type {readonly string[]} */ (DOMAIN_PACKAGES).includes(name)) return ELEMENTS.find((e) => e.type === 'domain');
    if (/** @type {readonly string[]} */ (KIT_PACKAGES).includes(name)) return ELEMENTS.find((e) => e.type === 'kit');
  }
  return ELEMENTS.find((e) => e.pattern === relDir);
}
