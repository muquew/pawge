import type { DomEffectsPolicy, PawgeOptions, SkillFrequency } from '@pawge/contracts';

/**
 * 声明式接入共用的属性解析（蓝图 7.5）：`<script data-pets="bookmark,chameleon" data-locale="zh" defer>` 与
 * `<pawge-companion pets="bookmark" muted="false">` 读同一套名字。取值不合法时交给 resolveOptions 回到默认值，从不抛错。
 *
 * | 属性 | 含义 |
 * | --- | --- |
 * | `pets` | 官方宠物名，逗号分隔（`bookmark`、`chameleon`、`sheepdog`） |
 * | `locale` / `scale` / `max-pets` / `z-index` | 同名选项 |
 * | `muted` / `debug` / `allow-iframe` | 布尔：`""`、`true`、`1` 为真，`false`、`0` 为假 |
 * | `dom-effects` / `skill-frequency` / `presence` / `app-pages` / `storage` / `storage-namespace` | 同名选项 |
 * | `hotkeys` | `切换显示键,打开菜单键`，如 `Alt+P,Alt+M`；任一侧可留空 |
 */
export interface DeclarativeConfig {
  readonly petNames: ReadonlyArray<string>;
  readonly options: PawgeOptions;
}

export type AttributeReader = (name: string) => string | null;

function bool(v: string | null): boolean | undefined {
  if (v === null) return undefined;
  const s = v.trim().toLowerCase();
  if (s === '' || s === 'true' || s === '1') return true;
  if (s === 'false' || s === '0') return false;
  return undefined;
}

function num(v: string | null): number | undefined {
  if (v === null || v.trim() === '') return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

function str(v: string | null): string | undefined {
  return v === null || v.trim() === '' ? undefined : v.trim();
}

/** 逗号或空白分隔的宠物名，去重、保序、转小写 */
export function parsePetNames(v: string | null): string[] {
  if (v === null) return [];
  const out: string[] = [];
  for (const raw of v.split(/[\s,]+/)) {
    const name = raw.trim().toLowerCase();
    if (name !== '' && !out.includes(name)) out.push(name);
  }
  return out;
}

export function readDeclarativeConfig(get: AttributeReader): DeclarativeConfig {
  const options: { -readonly [K in keyof PawgeOptions]: PawgeOptions[K] } = {};
  const set = <K extends keyof PawgeOptions>(k: K, v: PawgeOptions[K] | undefined): void => {
    if (v !== undefined) options[k] = v;
  };
  set('locale', str(get('locale')));
  set('scale', num(get('scale')));
  set('maxPets', num(get('max-pets')));
  set('zIndex', num(get('z-index')));
  set('muted', bool(get('muted')));
  set('debug', bool(get('debug')));
  set('allowIframe', bool(get('allow-iframe')));
  set('domEffects', str(get('dom-effects')) as DomEffectsPolicy | undefined);
  set('skillFrequency', str(get('skill-frequency')) as SkillFrequency | undefined);
  set('presenceMode', str(get('presence')) as PawgeOptions['presenceMode']);
  set('appPages', str(get('app-pages')) as PawgeOptions['appPages']);
  set('storage', str(get('storage')) as PawgeOptions['storage']);
  set('storageNamespace', str(get('storage-namespace')));
  const hk = get('hotkeys');
  if (hk !== null) {
    const [toggle, menu] = hk.split(',').map((s) => s.trim());
    set('hotkeys', toggle || menu ? { toggleVisible: toggle || undefined, openMenu: menu || undefined } : false);
  }
  return { petNames: parsePetNames(get('pets')), options };
}
