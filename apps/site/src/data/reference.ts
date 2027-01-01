/**
 * 配置参考页的数据（蓝图 9.5）：PawgeOptions、data-pawge-* 地标、PawgeDirector 与实例方法、事件、诊断字段、错误码。
 * 名字与类型以 @pawge/contracts 为准；test/reference.test.ts 逐项核对本表与契约源码，契约增删字段时这里必须同步。
 */
import type { Lang } from '../i18n/ui';

export interface RefRow {
  readonly name: string;
  readonly type: string;
  readonly def?: string;
  readonly text: Readonly<Record<Lang, string>>;
}

export const OPTIONS: ReadonlyArray<RefRow> = [
  { name: 'pet', type: 'PetInput', def: '—', text: { zh: '只放一只宠物时传它：宠物模块本身，或返回宠物模块的异步函数（按需加载）。', en: 'A single pet: the pet module itself, or an async function returning it (lazy loading).' } },
  { name: 'pets', type: 'PetInput[]', def: '—', text: { zh: '同屏放多只宠物时传数组；与 `pet` 同时给出时合并。', en: 'Several pets at once; merged with `pet` if both are given.' } },
  { name: 'maxPets', type: 'number', def: '4', text: { zh: '同屏宠物上限，可调高、不设硬上限；超过 8 只时诊断给出性能告警。达到上限后 `addPet` 以 `ERR_SLOT_LIMIT` 拒绝，不会挤掉已有宠物。', en: 'Maximum pets on screen. You may raise it; there is no hard cap, but diagnostics warn above 8. Once reached, `addPet` rejects with `ERR_SLOT_LIMIT` rather than evicting a pet.' } },
  { name: 'appPages', type: "'normal' | 'edge' | 'hide'", def: "'normal'", text: { zh: '应用型页面（编辑器、表格、看板等）上的表现：照常、只在边缘活动、不出现。', en: 'Behavior on app-like pages (editors, spreadsheets, boards): as usual, stay at the edges, or hide.' } },
  { name: 'locale', type: 'string', def: 'navigator.language', text: { zh: '界面与台词语言，按回退链匹配（如 `zh-TW` → `zh` → `en`）。', en: 'Language for the UI and lines, matched through a fallback chain (e.g. `zh-TW` → `zh` → `en`).' } },
  { name: 'messages', type: 'Record<locale, Record<key, string>>', def: '—', text: { zh: '覆盖底座文案（菜单项、提示语等）。', en: 'Override built-in strings (menu items, hints and so on).' } },
  { name: 'scale', type: 'number', def: '1', text: { zh: '宠物缩放，0.5 – 2.0。', en: 'Pet scale, 0.5 – 2.0.' } },
  { name: 'zIndex', type: 'number', def: '2147483000', text: { zh: '舞台层级；弹窗出现时舞台会自动退到其后。', en: 'Stage stacking level; the stage steps behind dialogs automatically.' } },
  { name: 'shadowMode', type: "'closed' | 'open'", def: "'closed'", text: { zh: '舞台 Shadow DOM 的模式；`open` 只用于调试与自动化测试。', en: 'Mode of the stage’s shadow root; `open` is for debugging and automated tests only.' } },
  { name: 'styleNonce', type: 'string', def: '—', text: { zh: '极少数不支持 `adoptedStyleSheets` 的环境里，插入 `<style>` 时使用的 CSP nonce。', en: 'CSP nonce for the `<style>` fallback in the rare environments without `adoptedStyleSheets`.' } },
  { name: 'allowIframe', type: 'boolean', def: 'false', text: { zh: '是否允许在子框架里挂载；默认不允许，并发出 `ERR_IFRAME_SKIPPED`。', en: 'Whether to mount inside a child frame; off by default, reporting `ERR_IFRAME_SKIPPED`.' } },
  { name: 'domEffects', type: "'full' | 'composite-only' | 'overlay-only' | 'off'", def: "'full'", text: { zh: '效果深度：完整、只用合成动画、只画在覆盖层、完全不碰页面。', en: 'Effect depth: everything, compositor animations only, overlay drawing only, or never touch the page.' } },
  { name: 'presenceMode', type: "'roaming' | 'independent'", def: "'roaming'", text: { zh: '`roaming` 时同一浏览器里同源的多个标签页只有一处有宠物，它会跟着你走；`independent` 时每个标签页各有一份。', en: '`roaming` keeps one pet across same-origin tabs and lets it follow you; `independent` gives each tab its own.' } },
  { name: 'skillFrequency', type: "'off' | 'rare' | 'normal' | 'lively'", def: "'normal'", text: { zh: '宠物自己发起技能的频率；`off` 时只陪伴，仍可点播。', en: 'How often pets start skills on their own; `off` means company only, skills can still be requested.' } },
  { name: 'hotkeys', type: '{ toggleVisible?, openMenu? } | false', def: 'false', text: { zh: '全局快捷键（如 `Alt+P`）；焦点在输入区时不触发。', en: 'Global hotkeys (such as `Alt+P`); ignored while focus is in an editable field.' } },
  { name: 'muted', type: 'boolean', def: 'true', text: { zh: '默认静音；站长可显式开启，访客也可在菜单里开启。', en: 'Muted by default; the site or the visitor (from the menu) can turn sound on.' } },
  { name: 'storage', type: "'auto' | 'indexeddb' | 'localstorage' | 'memory'", def: "'auto'", text: { zh: '记忆存放位置；首选不可用时回退并发出 `ERR_STORAGE_FALLBACK`。', en: 'Where memory is kept; falls back and reports `ERR_STORAGE_FALLBACK` if unavailable.' } },
  { name: 'storageNamespace', type: 'string', def: '—', text: { zh: '记忆键前缀的附加段，用于同源多站点各自独立的记忆。只能用英文字母、数字、`.`、`_`、`-`，最多 64 个字符，否则挂载会失败。', en: 'Extra segment in memory keys, to separate memory between sites sharing an origin. Only letters, digits, `.`, `_` and `-`, up to 64 characters; anything else makes mounting fail.' } },
  { name: 'chrome', type: 'Partial<StageChromeProvider> | false', def: '—', text: { zh: '替换自带的气泡、菜单等浮层；`false` 时不显示浮层。', en: 'Replace the built-in speech bubble and menu layer; `false` hides it.' } },
  { name: 'privacy', type: '{ pausePerception?, disabledDomains? }', def: '—', text: { zh: '`pausePerception` 暂停感知（宠物安静栖息）；`disabledDomains` 用于多域共用配置的站群，匹配当前主机名时不挂载。', en: '`pausePerception` pauses perception (the pet rests quietly); `disabledDomains`, for site networks sharing one config, skips mounting on matching host names.' } },
  { name: 'debug', type: 'boolean', def: 'false', text: { zh: '只给开发 Pawge 的人用：页面效果结束后多做一次内部自检。', en: 'Only for work on Pawge itself: adds an internal check after page effects.' } },
];

export const LANDMARKS: ReadonlyArray<RefRow> = [
  { name: 'data-pawge-perch', type: "'preferred' | 'never'", text: { zh: '可选。宠物偏爱栖息在该元素上，或永远不站上去、不顺着它的两侧爬。不用拿它来避开看不见的盒子：宠物本来就只站在看得见边的地方。', en: 'Optional. Pets prefer to perch on this element, or never stand on it or climb its sides. You don’t need it to keep pets off invisible boxes: they only ever stand on edges people can see.' } },
  { name: 'data-pawge-cue', type: '<cueId>', text: { zh: '给宠物一个提示词，它认得就照做。写 `peek`：会这一招的宠物打开网页时要是落在这个元素上，就先从它的上沿后面探出头来，再跳上来站好。', en: 'A hint a pet follows if it knows it. With `peek`, a pet that turns up on this element as the page opens looks out from behind its top edge first, then hops up, if it has that move.' } },
  { name: 'data-pawge-sensitive', type: '—', text: { zh: '敏感区：聚焦时宠物不看这里（背过身、捂住眼睛，或者趴下）并离开，子树内禁止一切页面效果。', en: 'Sensitive area: when focused, pets look away (they turn round, cover their eyes or lie down) and leave; no page effects ever apply inside.' } },
  { name: 'data-pawge-no-fx', type: '—', text: { zh: '可以站立、可以在覆盖层上画效果，但不对这棵子树做任何改动。', en: 'Pets may stand here and draw on the overlay, but never alter this subtree.' } },
  { name: 'data-pawge-avoid', type: '—', text: { zh: '留白区：宠物自己不在这里出生、停留或闲逛；访客亲手放上去，还是站得住。它伸到窗口底边时，宠物也不会沿底边走到它前面。适合大标题、工具栏、卡片网格。', en: 'Keep-clear area: pets never spawn, rest or wander here on their own. If a visitor puts one here, it still stands. When it reaches the bottom of the window, pets don’t walk along the bottom edge in front of it either. Good for big headlines, toolbars and card grids.' } },
  { name: 'data-pawge-ignore', type: '—', text: { zh: '感知完全忽略这棵子树：不当平台、不当遮挡、不当目标。', en: 'Perception ignores this subtree entirely: not a platform, an occluder or a target.' } },
  { name: 'data-pawge-occluder', type: "'front'", text: { zh: '强制作为前景遮挡物（自定义吸顶栏等未被自动识别时）。', en: 'Force this element to be treated as a foreground occluder (for custom sticky bars that are not detected).' } },
  { name: 'data-pawge-material', type: "'paper' | 'code' | 'glass' | 'media' | 'control' | 'ground'", text: { zh: '覆盖自动推断的材质，让技能挑对反应。', en: 'Override the inferred material so skills pick the right reaction.' } },
];

export const DIRECTOR: ReadonlyArray<RefRow> = [
  { name: 'goToElement', type: '(selectorOrEl, { slotId? }) => boolean', text: { zh: '让宠物走到某个元素（可以是刚渲染出来的节点）；隐藏或敏感元素返回 `false`。', en: 'Send a pet to an element (even one just rendered); returns `false` for hidden or sensitive elements.' } },
  { name: 'castSkill', type: '(skillId?, { slotId?, target? }) => boolean', text: { zh: '按“用户点播”施放技能：不受频率限制，但仍受冷却、配额与安全裁决约束。没有技能的宠物（如 `sheepdog`）总是返回 `false`。', en: 'Cast a skill as a user request: frequency limits do not apply, but cooldowns, quotas and safety do. Always `false` for a pet without skills, such as `sheepdog`.' } },
  { name: 'say', type: '(textOrKey, { slotId?, durationMs?, expression?, announce? }) => void', text: { zh: '让宠物说一句话（可以是词典键）；`announce` 时同步给屏幕阅读器。', en: 'Make a pet say a line (or a dictionary key); `announce` also sends it to screen readers.' } },
  { name: 'emitCue', type: '(cueId, target?) => void', text: { zh: '发出一个站长彩蛋，宠物的大脑会对它作出反应。', en: 'Emit a site cue for the pets’ minds to react to.' } },
];

export const INSTANCE: ReadonlyArray<RefRow> = [
  { name: 'director', type: 'PawgeDirector', text: { zh: '编排 API，见上表。', en: 'The orchestration API above.' } },
  { name: 'mount', type: '() => Promise<void>', text: { zh: '挂载舞台与宠物；已经挂载时再调用，什么也不做。', en: 'Mount the stage and pets; once mounted, calling it again does nothing.' } },
  { name: 'unmount', type: '() => Promise<void>', text: { zh: '卸载，复原页面，零残留。', en: 'Unmount and restore the page with zero residue.' } },
  { name: 'loadPet', type: '(pet, slotId?) => Promise<string>', text: { zh: '把宠物放进某个槽位（原子热切换），返回槽位 id。', en: 'Put a pet into a slot (atomic hot swap); returns the slot id.' } },
  { name: 'addPet', type: '(pet) => Promise<string>', text: { zh: '新增一只宠物；达到 `maxPets` 时拒绝。', en: 'Add another pet; rejected once `maxPets` is reached.' } },
  { name: 'removePet', type: '(slotId) => Promise<void>', text: { zh: '移除一只宠物。', en: 'Remove a pet.' } },
  { name: 'pause', type: '() => void', text: { zh: '暂停全部宠物。', en: 'Pause every pet.' } },
  { name: 'resume', type: '() => void', text: { zh: '恢复。', en: 'Resume.' } },
  { name: 'setVisible', type: '(visible) => void', text: { zh: '显示或隐藏。', en: 'Show or hide.' } },
  { name: 'setMuted', type: '(muted) => void', text: { zh: '静音开关。', en: 'Toggle sound.' } },
  { name: 'setLocale', type: '(locale) => Promise<void>', text: { zh: '切换语言。', en: 'Change language.' } },
  { name: 'setScale', type: '(scale) => void', text: { zh: '调整缩放。', en: 'Change the scale.' } },
  { name: 'setDomEffects', type: '(policy) => void', text: { zh: '调整效果深度。', en: 'Change the effect depth.' } },
  { name: 'setSkillFrequency', type: '(freq) => void', text: { zh: '调整活跃度。', en: 'Change how active pets are.' } },
  { name: 'setVariant', type: '(slotId, variantId) => Promise<void>', text: { zh: '切换美术方案。', en: 'Switch art style.' } },
  { name: 'updatePrivacy', type: '(partial) => void', text: { zh: '更新 `privacy` 选项。', en: 'Update the `privacy` options.' } },
  { name: 'clearMemory', type: '(petId?) => Promise<void>', text: { zh: '清零记忆；不传 id 时清空全部宠物。', en: 'Erase memory; without an id, every pet’s.' } },
  { name: 'exportMemory', type: '(petId) => Promise<string>', text: { zh: '导出记忆 JSON。', en: 'Export memory as JSON.' } },
  { name: 'importMemory', type: '(petId, json) => Promise<boolean>', text: { zh: '导入记忆；校验失败返回 `false` 并发出 `ERR_MEMORY_IMPORT_INVALID`。', en: 'Import memory; returns `false` and reports `ERR_MEMORY_IMPORT_INVALID` on failure.' } },
  { name: 'getDiagnostics', type: '() => PawgeDiagnostics', text: { zh: '诊断快照，见下表；不向控制台打印任何东西。', en: 'A diagnostics snapshot (below); never prints to the console.' } },
  { name: 'getStatus', type: '() => Status', text: { zh: '当前状态：是否挂载、暂停、可见、静音，是否因为应用型页面而藏了起来，用的是哪种效果深度，是否持有漫游主权，以及每个槽位的宠物、动作、表情、技能与美术方案。', en: 'Current state: mounted, paused, visible, hidden on an app-like page, muted, effect depth, roaming ownership, and each slot’s pet, action, expression, skills and art style.' } },
  { name: 'on', type: '(event, handler) => () => void', text: { zh: '订阅事件，返回取消订阅函数。', en: 'Subscribe to an event; returns an unsubscribe function.' } },
];

export const EVENTS: ReadonlyArray<RefRow> = [
  { name: 'ready', type: '{ slotIds }', text: { zh: '首批宠物全部就位。', en: 'The first pets are all in place.' } },
  { name: 'petLoaded', type: '{ slotId, petId }', text: { zh: '一只宠物进入槽位。', en: 'A pet entered a slot.' } },
  { name: 'petRemoved', type: '{ slotId, petId }', text: { zh: '一只宠物离开槽位。', en: 'A pet left a slot.' } },
  { name: 'interaction', type: '{ slotId, petId, event }', text: { zh: '访客与宠物互动：悬停、点按、双击、抚摸、拎起、拖动、抛出等。', en: 'A visitor interacted: hover, tap, double tap, petting, grab, drag, throw and so on.' } },
  { name: 'skill', type: "{ slotId, petId, skillId, stage: 'start' | 'complete' | 'aborted' }", text: { zh: '技能开始、完成或被中止。', en: 'A skill started, completed or was aborted.' } },
  { name: 'stateChange', type: '{ slotId, petId, action, expression }', text: { zh: '宠物的动作或表情变化。', en: 'A pet’s action or expression changed.' } },
  { name: 'variantChange', type: '{ slotId, petId, variant }', text: { zh: '美术方案已切换。', en: 'The art style changed.' } },
  { name: 'presence', type: '{ primary }', text: { zh: '本标签页取得或交出漫游主权。', en: 'This tab gained or released roaming ownership.' } },
  { name: 'error', type: 'PawgeError', text: { zh: '`{ code, recoverable, slotId?, petId?, message }`，错误码见下表。', en: '`{ code, recoverable, slotId?, petId?, message }`; codes below.' } },
];

export const DIAGNOSTICS: ReadonlyArray<RefRow> = [
  { name: 'fpsTier', type: "'active' | 'idle' | 'sleep' | 'hidden'", text: { zh: '当前节能档位。', en: 'Current power tier.' } },
  { name: 'measuredFps', type: 'number', text: { zh: '实测帧率。', en: 'Measured frame rate.' } },
  { name: 'perceptionScanMsP50', type: 'number', text: { zh: '感知扫描耗时中位数（毫秒）。', en: 'Median perception scan time (ms).' } },
  { name: 'perceptionScanMsP95', type: 'number', text: { zh: '感知扫描耗时 95 分位（毫秒）。', en: '95th-percentile perception scan time (ms).' } },
  { name: 'platformCount', type: 'number', text: { zh: '当前识别出的可站立平台数。', en: 'Platforms currently detected.' } },
  { name: 'activeDomLeases', type: 'number', text: { zh: '正在生效的页面效果租约数。', en: 'Page-effect leases currently active.' } },
  { name: 'presencePrimary', type: 'boolean', text: { zh: '本标签页是否持有漫游主权。', en: 'Whether this tab holds roaming ownership.' } },
  { name: 'recentEvents', type: "{ ts, level: 'info' | 'warn' | 'fault', code, detail }[]", text: { zh: '最近最多 50 条诊断事件（环形缓冲）。', en: 'Up to the last 50 diagnostic events (a ring buffer).' } },
];

export const ERRORS: ReadonlyArray<RefRow> = [
  { name: 'ERR_IFRAME_SKIPPED', type: 'recoverable', text: { zh: '在子框架里且未开启 `allowIframe`，没有挂载。', en: 'Inside a child frame without `allowIframe`; not mounted.' } },
  { name: 'ERR_PET_LOAD_FAILED', type: 'recoverable', text: { zh: '宠物模块加载、预载或挂载失败，或在加载完成前已卸载；原槽位保持不变。', en: 'A pet module failed to load, preload or mount, or Pawge unmounted first; the slot keeps its previous pet.' } },
  { name: 'ERR_PET_INCOMPATIBLE', type: 'recoverable', text: { zh: '宠物缺少元数据、id 不合法或 `apiVersion` 不兼容。', en: 'The pet lacks metadata, has an invalid id or an incompatible `apiVersion`.' } },
  { name: 'ERR_STAGE_CONFLICT', type: 'recoverable', text: { zh: '页面上已有另一个 Pawge 舞台（如另一份 SDK），本实例不挂载。', en: 'Another Pawge stage is already on the page (another SDK copy, say); this instance does not mount.' } },
  { name: 'ERR_PET_RUNTIME_FAULT', type: 'recoverable / fatal', text: { zh: '宠物运行中反复出错，被熔断卸载；多次跳闸后不再自动召回。', en: 'A pet kept failing and was unloaded by the circuit breaker; after repeated trips it is not brought back.' } },
  { name: 'ERR_SURFACE_UNAVAILABLE', type: 'recoverable', text: { zh: '宠物或它的某套美术方案需要的绘制上下文（如 WebGL2）拿不到：有 2D 方案的宠物自动改用 2D，没有时不加载，原槽位保持不变。', en: 'A drawing context the pet or one of its art styles needs (such as WebGL2) is unavailable. Pets with a 2D style switch to it; otherwise the pet is not loaded and the slot keeps its previous pet.' } },
  { name: 'ERR_DOM_LEASE_DENIED', type: 'reserved', text: { zh: '预留码。技能对页面的改动请求被拒（敏感区、禁碰元素或效果深度限制）属于正常降级：技能改用更轻的表现，1.0 不为此发出错误。', en: 'Reserved. A skill’s request to touch the page being refused (sensitive area, off-limits element or effect depth) is a normal fallback: the skill uses a lighter form and 1.0 does not report an error for it.' } },
  { name: 'ERR_STORAGE_FALLBACK', type: 'recoverable', text: { zh: '首选存储不可用，已回退到其他后端（最后是内存）。', en: 'The preferred storage was unavailable; another backend (ultimately memory) is used.' } },
  { name: 'ERR_SLOT_LIMIT', type: 'recoverable', text: { zh: '已达 `maxPets`，`addPet` 被拒，已有宠物不受影响。', en: '`maxPets` reached; `addPet` was refused and existing pets are untouched.' } },
  { name: 'ERR_MEMORY_IMPORT_INVALID', type: 'recoverable', text: { zh: '导入的记忆不是这只宠物的，或格式不对。', en: 'The imported memory belongs to another pet or is malformed.' } },
];
