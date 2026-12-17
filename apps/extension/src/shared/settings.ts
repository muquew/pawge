/**
 * 扩展设置（蓝图 7.7 第 4、5 条）：存在 storage.local 的 `settings` 键下，与宠物记忆（`pawge:` 前缀）分开。
 * 站点规则只含用户在 Popup 中主动添加的主机名，从不自动记录浏览过的站点，也不进入宠物记忆（第 11.3 节）。
 */
import type { DomEffectsPolicy, SkillFrequency } from '@pawge/contracts';

export const SETTINGS_KEY = 'settings';
/** 仅本次会话关闭的主机名（storage.session，浏览器关闭即清空） */
export const SESSION_OFF_KEY = 'sessionOff';

export const OFFICIAL_PET_NAMES = ['bookmark', 'chameleon'] as const;
export type OfficialPetName = (typeof OFFICIAL_PET_NAMES)[number];

const FREQUENCIES: ReadonlyArray<SkillFrequency> = ['off', 'rare', 'normal', 'lively'];
const POLICIES: ReadonlyArray<DomEffectsPolicy> = ['full', 'composite-only', 'overlay-only', 'off'];

export interface SiteRule {
  /** 小写主机名，匹配自身与全部子域名 */
  readonly host: string;
  /** 在该站点完全不出现 */
  readonly off: boolean;
  /** 降低效果深度：只用覆盖层效果，不碰页面元素 */
  readonly reduced: boolean;
  readonly muted: boolean;
  /** 在应用型页面上也出现（扩展默认在应用型页面上不出现，第 4.4 节） */
  readonly allowAppPages: boolean;
}

export interface ExtensionSettings {
  readonly version: 1;
  /** 启用的官方宠物，按顺序进入槽位 */
  readonly pets: ReadonlyArray<OfficialPetName>;
  /** 每只宠物选定的美术方案；缺省用宠物自己的默认方案 */
  readonly variants: Readonly<Partial<Record<OfficialPetName, string>>>;
  readonly muted: boolean;
  /** 活跃度 */
  readonly skillFrequency: SkillFrequency;
  /** 效果深度 */
  readonly domEffects: DomEffectsPolicy;
  readonly siteRules: ReadonlyArray<SiteRule>;
}

export const DEFAULT_SETTINGS: ExtensionSettings = Object.freeze<ExtensionSettings>({
  version: 1,
  pets: ['bookmark'],
  variants: {},
  muted: true,
  skillFrequency: 'normal',
  domEffects: 'full',
  siteRules: [],
});

const MAX_RULES = 500;
const HOST_RE = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const VARIANT_RE = /^[a-z0-9][a-z0-9-]{0,31}$/;

/** 规范化用户输入的主机名：去协议、路径、端口与前导 www.，转小写；不合法时返回 null */
export function normalizeHost(input: string): string | null {
  let h = input.trim().toLowerCase();
  h = h.replace(/^[a-z][a-z0-9+.-]*:\/\//, '');
  h = h.split(/[/?#]/)[0] ?? '';
  h = h.replace(/:\d+$/, '').replace(/\.$/, '');
  if (h.startsWith('www.')) h = h.slice(4);
  return HOST_RE.test(h) ? h : null;
}

function isPetName(v: unknown): v is OfficialPetName {
  return typeof v === 'string' && (OFFICIAL_PET_NAMES as readonly string[]).includes(v);
}

function sanitizeRule(raw: unknown): SiteRule | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const host = typeof r['host'] === 'string' ? normalizeHost(r['host']) : null;
  if (host === null) return null;
  return { host, off: r['off'] === true, reduced: r['reduced'] === true, muted: r['muted'] === true, allowAppPages: r['allowAppPages'] === true };
}

/** 从存储读出的任意值重建一份干净的设置；任何字段不合法都回到默认值 */
export function sanitizeSettings(raw: unknown): ExtensionSettings {
  if (typeof raw !== 'object' || raw === null) return DEFAULT_SETTINGS;
  const r = raw as Record<string, unknown>;
  const pets = Array.isArray(r['pets']) ? [...new Set((r['pets'] as unknown[]).filter(isPetName))] : [...DEFAULT_SETTINGS.pets];
  const variants: Partial<Record<OfficialPetName, string>> = {};
  const rv = r['variants'];
  if (typeof rv === 'object' && rv !== null) {
    for (const [k, v] of Object.entries(rv)) if (isPetName(k) && typeof v === 'string' && VARIANT_RE.test(v)) variants[k] = v;
  }
  const rules = new Map<string, SiteRule>();
  if (Array.isArray(r['siteRules'])) {
    for (const item of (r['siteRules'] as unknown[]).slice(0, MAX_RULES)) {
      const rule = sanitizeRule(item);
      if (rule) rules.set(rule.host, rule);
    }
  }
  return {
    version: 1,
    pets,
    variants,
    muted: typeof r['muted'] === 'boolean' ? r['muted'] : DEFAULT_SETTINGS.muted,
    skillFrequency: FREQUENCIES.includes(r['skillFrequency'] as SkillFrequency) ? (r['skillFrequency'] as SkillFrequency) : DEFAULT_SETTINGS.skillFrequency,
    domEffects: POLICIES.includes(r['domEffects'] as DomEffectsPolicy) ? (r['domEffects'] as DomEffectsPolicy) : DEFAULT_SETTINGS.domEffects,
    siteRules: [...rules.values()],
  };
}

/** 主机名是否落在规则之下（自身或子域名） */
export function hostMatches(host: string, ruleHost: string): boolean {
  const h = host.toLowerCase().replace(/^www\./, '');
  return h === ruleHost || h.endsWith(`.${ruleHost}`);
}

/** 最具体（主机名最长）的那条规则 */
export function ruleFor(settings: ExtensionSettings, host: string): SiteRule | null {
  let best: SiteRule | null = null;
  for (const r of settings.siteRules) if (hostMatches(host, r.host) && (!best || r.host.length > best.host.length)) best = r;
  return best;
}

export function withRule(settings: ExtensionSettings, rule: SiteRule): ExtensionSettings {
  const empty = !rule.off && !rule.reduced && !rule.muted && !rule.allowAppPages;
  const rest = settings.siteRules.filter((r) => r.host !== rule.host);
  return { ...settings, siteRules: empty ? rest : [...rest, rule] };
}

/** 本页的生效结论：用户规则、仅本次关闭与站点 meta 同时生效，取更保守者（第 7.7 节第 5 条） */
export interface SiteVerdict {
  readonly enabled: boolean;
  readonly reason: 'ok' | 'site-rule' | 'session-off' | 'meta-off' | 'frame';
  readonly muted: boolean;
  readonly domEffects: DomEffectsPolicy;
  readonly appPages: 'normal' | 'hide';
}

export interface PageFacts {
  readonly host: string;
  readonly topFrame: boolean;
  /** `<meta name="pawge" content="off">` */
  readonly metaOff: boolean;
  readonly sessionOff: ReadonlyArray<string>;
}

function stricter(a: DomEffectsPolicy, b: DomEffectsPolicy): DomEffectsPolicy {
  return POLICIES.indexOf(a) >= POLICIES.indexOf(b) ? a : b;
}

export function siteVerdict(settings: ExtensionSettings, page: PageFacts): SiteVerdict {
  const rule = ruleFor(settings, page.host);
  const muted = settings.muted || rule?.muted === true;
  const domEffects = rule?.reduced ? stricter(settings.domEffects, 'overlay-only') : settings.domEffects;
  const appPages = rule?.allowAppPages ? 'normal' : 'hide';
  const base = { muted, domEffects, appPages } as const;
  if (!page.topFrame) return { ...base, enabled: false, reason: 'frame' };
  if (page.metaOff) return { ...base, enabled: false, reason: 'meta-off' };
  if (rule?.off) return { ...base, enabled: false, reason: 'site-rule' };
  if (page.sessionOff.some((h) => hostMatches(page.host, h))) return { ...base, enabled: false, reason: 'session-off' };
  return { ...base, enabled: true, reason: 'ok' };
}
