import type { DomEffectsPolicy, ScopedStorage, SkillFrequency } from '@pawge/contracts';
import { DOM_EFFECTS_POLICIES, SKILL_FREQUENCIES } from '@pawge/vocab';

/** 访客经菜单做的覆盖（蓝图 5.8 第四部分），存本地；未设置的项沿用站长默认 */
export interface VisitorPrefs {
  readonly skillFrequency?: SkillFrequency | undefined;
  readonly domEffects?: DomEffectsPolicy | undefined;
  readonly muted?: boolean | undefined;
  readonly skillNameBubble?: boolean | undefined;
}

const KEY = 'visitor-prefs';

function sanitize(raw: unknown): VisitorPrefs {
  if (typeof raw !== 'object' || raw === null) return {};
  const r = raw as Record<string, unknown>;
  const out: { -readonly [K in keyof VisitorPrefs]: VisitorPrefs[K] } = {};
  if (typeof r['skillFrequency'] === 'string' && (SKILL_FREQUENCIES as readonly string[]).includes(r['skillFrequency'])) out.skillFrequency = r['skillFrequency'] as SkillFrequency;
  if (typeof r['domEffects'] === 'string' && (DOM_EFFECTS_POLICIES as readonly string[]).includes(r['domEffects'])) out.domEffects = r['domEffects'] as DomEffectsPolicy;
  if (typeof r['muted'] === 'boolean') out.muted = r['muted'];
  if (typeof r['skillNameBubble'] === 'boolean') out.skillNameBubble = r['skillNameBubble'];
  return out;
}

export async function loadPrefs(storage: ScopedStorage): Promise<VisitorPrefs> {
  try {
    return sanitize(await storage.getItem<unknown>(KEY));
  } catch {
    return {};
  }
}

export async function savePrefs(storage: ScopedStorage, prefs: VisitorPrefs): Promise<void> {
  try {
    await storage.setItem(KEY, prefs);
  } catch {
    // 落盘失败不影响本次会话的生效值
  }
}

/** 取两种效果深度中更严格的一个（策略列表由宽到严） */
export function stricterPolicy(a: DomEffectsPolicy, b: DomEffectsPolicy): DomEffectsPolicy {
  return DOM_EFFECTS_POLICIES.indexOf(a) >= DOM_EFFECTS_POLICIES.indexOf(b) ? a : b;
}

/** 站长上限之内可供访客选择的效果深度 */
export function policiesWithin(cap: DomEffectsPolicy): DomEffectsPolicy[] {
  return DOM_EFFECTS_POLICIES.slice(DOM_EFFECTS_POLICIES.indexOf(cap));
}

/** 取两种频率中更低的一个 */
export function lowerFrequency(a: SkillFrequency, b: SkillFrequency): SkillFrequency {
  return SKILL_FREQUENCIES.indexOf(a) <= SKILL_FREQUENCIES.indexOf(b) ? a : b;
}
