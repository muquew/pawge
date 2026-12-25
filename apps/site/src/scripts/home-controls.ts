/** Home page settings (blueprint 9.5): which pets, how much they may touch the page, mute. Saved on this device and kept across pages. */
import type { DomEffectsPolicy } from '@pawge/contracts';
import { OFFICIAL_PETS } from '@pawge/sdk/pets';
import { readPrefs, SITE_PET_NAMES, sitePawge, writePrefs, type SitePetName, type SitePrefs } from './site-pawge';

export function startControls(): void {
  const form = document.getElementById('pet-controls');
  if (!(form instanceof HTMLFormElement)) return;
  const status = document.getElementById('controls-status');
  let prefs: SitePrefs = readPrefs(['bookmark', 'chameleon']);
  const petBoxes = [...form.querySelectorAll<HTMLInputElement>('input[name="pet"]')];
  const effects = form.querySelector<HTMLSelectElement>('select[name="domEffects"]');
  const muted = form.querySelector<HTMLInputElement>('input[name="muted"]');
  for (const b of petBoxes) b.checked = prefs.pets.includes(b.value as SitePetName);
  if (effects) effects.value = prefs.domEffects;
  if (muted) muted.checked = prefs.muted;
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
        // Choosing pets here also ends a “Hide for now” from the pet menu
        inst.setVisible(true);
        const slots = inst.getStatus().slots;
        for (const s of slots) if (!chosen.includes(s.petId as SitePetName)) await inst.removePet(s.slotId);
        for (const name of chosen) {
          if (!inst.getStatus().slots.some((s) => s.petId === name)) await inst.addPet(OFFICIAL_PETS[name]).catch(() => undefined);
        }
      } else if (target.name === 'domEffects') {
        prefs = { ...prefs, domEffects: target.value as DomEffectsPolicy };
        inst.setDomEffects(prefs.domEffects);
      } else if (target.name === 'muted') {
        prefs = { ...prefs, muted: (target as HTMLInputElement).checked };
        inst.setMuted(prefs.muted);
      }
      writePrefs(prefs);
      announce(target instanceof HTMLSelectElement ? (target.selectedOptions[0]?.textContent ?? '') : (target.closest('label')?.textContent.trim() ?? ''));
    })();
  });
}
