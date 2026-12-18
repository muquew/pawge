/** 宠物图鉴页（蓝图 9.5）：技能演示卡片可直接点播、效果深度可切换对比、美术方案可换 */
import type { DomEffectsPolicy } from '@pawge/contracts';
import { readPrefs, SITE_PET_NAMES, whenSitePawge, writePrefs } from './site-pawge';

const MESSAGES = {
  zh: { start: '开始表演：', complete: '表演完成：', aborted: '表演被打断：', busy: '宠物正忙，稍后再试', variant: '已换成：' },
  en: { start: 'Playing: ', complete: 'Finished: ', aborted: 'Interrupted: ', busy: 'The pet is busy; try again in a moment', variant: 'Switched to: ' },
} as const;

export function startPetPage(): void {
  const lang = document.body.dataset['lang'] === 'zh' ? 'zh' : 'en';
  const m = MESSAGES[lang];
  const status = document.getElementById('skill-status');
  const say = (text: string): void => {
    if (status) status.textContent = text;
  };
  for (const el of document.querySelectorAll<HTMLElement>('.js-only')) el.hidden = false;

  void whenSitePawge().then((inst) => {
    const slotOf = (petId: string): string | undefined => inst.getStatus().slots.find((s) => s.petId === petId)?.slotId;
    const nameOf = (skillId: string): string => document.getElementById(`skill-${skillId}`)?.firstChild?.textContent?.trim() ?? skillId;
    inst.on('skill', (e) => {
      if (e.stage === 'start') say(m.start + nameOf(e.skillId));
      else say((e.stage === 'complete' ? m.complete : m.aborted) + nameOf(e.skillId));
    });
    const syncVariantButtons = (): void => {
      for (const b of document.querySelectorAll<HTMLButtonElement>('button[data-variant]')) {
        const slot = inst.getStatus().slots.find((s) => s.petId === b.dataset['pet']);
        const on = slot?.variant === b.dataset['variant'];
        b.setAttribute('aria-pressed', String(on));
        b.closest('.variant')?.classList.toggle('is-active', on);
      }
    };
    syncVariantButtons();
    inst.on('variantChange', syncVariantButtons);

    document.addEventListener('click', (e) => {
      const btn = (e.target as Element | null)?.closest('button');
      if (!btn) return;
      const skill = btn.dataset['skill'];
      const pet = btn.dataset['pet'];
      if (skill && pet) {
        const slotId = slotOf(pet);
        const target = btn.dataset['target'] ? document.querySelector(btn.dataset['target']) ?? undefined : undefined;
        const ok = slotId !== undefined && inst.director.castSkill(skill, { slotId, ...(target ? { target } : {}) });
        if (!ok) say(m.busy);
        return;
      }
      const variant = btn.dataset['variant'];
      if (variant && pet) {
        const slotId = slotOf(pet);
        if (slotId === undefined) return;
        void inst.setVariant(slotId, variant).then(() => {
          // 只记美术方案；首页与文档页住哪几只宠物仍按访客原来的选择（缺省两只都在）
          const prefs = readPrefs(SITE_PET_NAMES);
          writePrefs({ ...prefs, variants: { ...prefs.variants, [pet]: variant } });
          say(m.variant + (btn.closest('.variant')?.querySelector('h3')?.firstChild?.textContent?.trim() ?? variant));
        });
      }
    });

    document.getElementById('depth-form')?.addEventListener('change', (e) => {
      const v = (e.target as HTMLInputElement).value as DomEffectsPolicy;
      inst.setDomEffects(v);
    });
  });
}
