/** 首页控制栏（蓝图 9.5）：切换宠物、美术方案、效果深度与静音；选择存在本机，换页后沿用 */
import type { DomEffectsPolicy } from '@pawge/contracts';
import { OFFICIAL_PETS } from '@pawge/sdk/pets';
import { applyVariants, readPrefs, SITE_PET_NAMES, sitePawge, writePrefs, type SitePetName, type SitePrefs } from './site-pawge';

export function startControls(): void {
  const form = document.getElementById('pet-controls');
  if (!(form instanceof HTMLFormElement)) return;
  const status = document.getElementById('controls-status');
  let prefs: SitePrefs = readPrefs(['bookmark', 'chameleon']);
  const petBoxes = [...form.querySelectorAll<HTMLInputElement>('input[name="pet"]')];
  const variant = form.querySelector<HTMLSelectElement>('select[name="variant-bookmark"]');
  const effects = form.querySelector<HTMLSelectElement>('select[name="domEffects"]');
  const muted = form.querySelector<HTMLInputElement>('input[name="muted"]');
  for (const b of petBoxes) b.checked = prefs.pets.includes(b.value as SitePetName);
  if (variant) variant.value = prefs.variants.bookmark ?? 'rig';
  if (effects) effects.value = prefs.domEffects;
  if (muted) muted.checked = prefs.muted;
  form.hidden = false;
  form.addEventListener('submit', (e) => {
    e.preventDefault();
  });

  const announce = (text: string): void => {
    if (status) status.textContent = text;
  };

  form.addEventListener('change', (e) => {
    const target = e.target as HTMLInputElement | HTMLSelectElement;
    void (async () => {
      const inst = await sitePawge();
      if (!inst) return;
      if (target.name === 'pet') {
        const chosen = petBoxes.filter((b) => b.checked).map((b) => b.value as SitePetName);
        if (chosen.length === 0) {
          (target as HTMLInputElement).checked = true; // 至少留一只
          return;
        }
        prefs = { ...prefs, pets: SITE_PET_NAMES.filter((n) => chosen.includes(n)) };
        const slots = inst.getStatus().slots;
        for (const s of slots) if (!chosen.includes(s.petId as SitePetName)) await inst.removePet(s.slotId);
        for (const name of chosen) {
          const load = OFFICIAL_PETS[name];
          if (load && !inst.getStatus().slots.some((s) => s.petId === name)) await inst.addPet(load).catch(() => undefined);
        }
        await applyVariants(inst, prefs);
      } else if (target.name === 'variant-bookmark') {
        prefs = { ...prefs, variants: { ...prefs.variants, bookmark: target.value } };
        await applyVariants(inst, prefs);
      } else if (target.name === 'domEffects') {
        prefs = { ...prefs, domEffects: target.value as DomEffectsPolicy };
        inst.setDomEffects(prefs.domEffects);
      } else if (target.name === 'muted') {
        prefs = { ...prefs, muted: (target as HTMLInputElement).checked };
        inst.setMuted(prefs.muted);
      }
      writePrefs(prefs);
      announce(target.closest('label')?.textContent.trim() ?? '');
    })();
  });
}
