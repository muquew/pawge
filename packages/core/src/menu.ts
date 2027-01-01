import type { ContextMenuAction, DomEffectsPolicy, PetModule, PetSkillMeta, SkillFrequency } from '@pawge/contracts';
import { SKILL_FREQUENCIES } from '@pawge/vocab';
import type { BaseMessageKey } from './i18n.js';
import type { Slot } from './slot.js';

type SkillState = ReturnType<NonNullable<PetModule['getSkillStates']>>[number];

/** 标准菜单（蓝图 3.2 表）所需的全部数据与动作；菜单本身不持有状态 */
export interface MenuContext {
  t(key: BaseMessageKey, params?: Readonly<Record<string, string | number>>): string;
  petText(slot: Slot, key: string): string | null;
  petName(slot: Slot): string;
  skills(slot: Slot): ReadonlyArray<PetSkillMeta>;
  skillStates(slot: Slot): ReadonlyArray<SkillState>;
  allowSkills(slot: Slot): boolean;
  readonly frequency: SkillFrequency;
  readonly effects: DomEffectsPolicy;
  readonly effectOptions: ReadonlyArray<DomEffectsPolicy>;
  readonly muted: boolean;
  readonly skillBubble: boolean;
  /** 场上有没有会技能的宠物：活跃度、效果深度、技能名都只管技能，一只都不会时不列 */
  readonly anySkills: boolean;
  /** 已跳闸且仍可重新召唤的槽位 */
  readonly resummonable: ReadonlyArray<Slot>;
  readonly visible: boolean;
  readonly elsewhere: boolean;
  readonly act: {
    pet(slot: Slot): void;
    call(slot: Slot): void;
    castSkill(slot: Slot, skillId: string): void;
    rest(slot: Slot, asleep: boolean): void;
    setVariant(slot: Slot, variantId: string): void;
    setFrequency(f: SkillFrequency): void;
    setEffects(p: DomEffectsPolicy): void;
    setMuted(m: boolean): void;
    setSkillBubble(on: boolean): void;
    hide(): void;
    /** “叫它过来”：请求把主权移交到本标签页（第 6.2 节） */
    callHere(): void;
    show(): void;
    exportMemory(slot: Slot): void;
    importMemory(slot: Slot): void;
    clearMemory(slot: Slot): void;
    resummon(slot: Slot): void;
    skillsMenuSeen(slot: Slot): void;
  };
}

function skillItem(ctx: MenuContext, slot: Slot, meta: PetSkillMeta, state: SkillState | undefined): ContextMenuAction {
  const name = ctx.petText(slot, meta.nameKey) ?? meta.id;
  const simplified = state?.degradedTo !== null && state?.degradedTo !== undefined;
  const label = simplified ? ctx.t('menu.skill.simplified', { name }) : name;
  let disabledReason: string | undefined;
  if (!ctx.allowSkills(slot)) disabledReason = ctx.t('menu.skill.blocked');
  else if (state && !state.ready) {
    const own = state.disabledReasonKey === null ? null : ctx.petText(slot, state.disabledReasonKey);
    disabledReason = own ?? (state.cooldownRemainingSec > 0 ? ctx.t('menu.skill.cooldown') : ctx.t('menu.skill.blocked'));
  }
  const cooldown = meta.cooldownSec ?? 0;
  const progress = state && cooldown > 0 && state.cooldownRemainingSec > 0 ? Math.min(1, Math.max(0, 1 - state.cooldownRemainingSec / cooldown)) : undefined;
  return {
    id: `skill:${meta.id}`,
    label,
    icon: meta.icon,
    disabled: disabledReason !== undefined,
    disabledReason,
    progress,
    onSelect: () => ctx.act.castSkill(slot, meta.id),
  };
}

function settingsItem(ctx: MenuContext): ContextMenuAction {
  const muted: ContextMenuAction = { id: 'muted', label: ctx.t('menu.settings.muted'), checked: ctx.muted, onSelect: () => ctx.act.setMuted(!ctx.muted) };
  return {
    id: 'settings',
    label: ctx.t('menu.settings'),
    children: !ctx.anySkills ? [muted] : [
      {
        id: 'frequency',
        label: ctx.t('menu.settings.frequency'),
        children: SKILL_FREQUENCIES.map((f) => ({ id: `frequency:${f}`, label: ctx.t(`freq.${f}`), checked: ctx.frequency === f, onSelect: () => ctx.act.setFrequency(f) })),
      },
      {
        id: 'effects',
        label: ctx.t('menu.settings.effects'),
        children: ctx.effectOptions.map((p) => ({ id: `effects:${p}`, label: ctx.t(`effects.${p}`), checked: ctx.effects === p, onSelect: () => ctx.act.setEffects(p) })),
      },
      muted,
      { id: 'skillBubble', label: ctx.t('menu.settings.skillBubble'), checked: ctx.skillBubble, onSelect: () => ctx.act.setSkillBubble(!ctx.skillBubble) },
    ],
  };
}

function resummonItems(ctx: MenuContext): ContextMenuAction[] {
  return ctx.resummonable.map((s) => ({ id: `resummon:${s.id}`, label: ctx.t('menu.resummon', { name: ctx.petName(s) }), onSelect: () => ctx.act.resummon(s) }));
}

/**
 * 组装标准菜单（蓝图 3.2）：抚摸 / 叫过来、技能、睡觉 / 叫醒、外观、设置、隐藏、记忆。
 * “隐藏”与“静音”永远存在，站长替换外观也不能删去。slot 为 null 时给出不针对具体宠物的菜单。
 */
export function buildMenu(ctx: MenuContext, slot: Slot | null): ContextMenuAction[] {
  const items: ContextMenuAction[] = [];
  if (slot?.live === true) {
    items.push({ id: 'pet', label: ctx.t('menu.pet'), onSelect: () => ctx.act.pet(slot) });
    items.push({ id: 'call', label: ctx.t('menu.call'), onSelect: () => ctx.act.call(slot) });

    const known = ctx.skills(slot);
    const skills = known.filter((s) => s.trigger !== 'auto');
    const states = ctx.skillStates(slot);
    const badge = slot.badge && skills.length > 0;
    // 天生没有技能的宠物（牧羊犬）不列这一项
    if (known.length > 0) {
      items.push({
        id: 'skills',
        label: ctx.t('menu.skills'),
        badge,
        children: skills.length > 0
          ? skills.map((m) => skillItem(ctx, slot, m, states.find((s) => s.id === m.id)))
          : [{ id: 'skills:empty', label: ctx.t('menu.skills.empty'), disabled: true }],
      });
    }
    if (badge) ctx.act.skillsMenuSeen(slot);

    const asleep = slot.state.stance === 'sleeping';
    items.push({ id: 'rest', label: ctx.t(asleep ? 'menu.wake' : 'menu.sleep'), onSelect: () => ctx.act.rest(slot, !asleep) });

    const variants = slot.pet?.variants ?? [];
    if (variants.length > 1) {
      const active = slot.pet?.activeVariant ?? variants[0]?.id;
      items.push({
        id: 'appearance',
        label: ctx.t('menu.appearance'),
        children: variants.map((v) => ({ id: `variant:${v.id}`, label: ctx.petText(slot, v.nameKey) ?? v.id, checked: v.id === active, onSelect: () => ctx.act.setVariant(slot, v.id) })),
      });
    }
  } else if (ctx.elsewhere) {
    items.push({ id: 'elsewhere', label: ctx.t('menu.elsewhere'), disabled: true });
    items.push({ id: 'callHere', label: ctx.t('menu.callHere'), onSelect: () => ctx.act.callHere() });
  }

  items.push(...resummonItems(ctx));
  items.push(settingsItem(ctx));
  items.push(ctx.visible ? { id: 'hide', label: ctx.t('menu.hide'), onSelect: () => ctx.act.hide() } : { id: 'show', label: ctx.t('menu.show'), onSelect: () => ctx.act.show() });

  if (slot?.live === true) {
    items.push({
      id: 'memory',
      label: ctx.t('menu.memory'),
      children: [
        { id: 'memory:export', label: ctx.t('menu.memory.export'), onSelect: () => ctx.act.exportMemory(slot) },
        { id: 'memory:import', label: ctx.t('menu.memory.import'), onSelect: () => ctx.act.importMemory(slot) },
        {
          id: 'memory:clear',
          label: ctx.t('menu.memory.clear'),
          // 二次确认（蓝图 3.2）：清零必须再点一次子项
          children: [
            { id: 'memory:clear:confirm', label: ctx.t('menu.memory.clear.confirm'), onSelect: () => ctx.act.clearMemory(slot) },
            { id: 'memory:clear:cancel', label: ctx.t('menu.memory.clear.cancel'), onSelect: () => undefined },
          ],
        },
      ],
    });
  }
  return items;
}
