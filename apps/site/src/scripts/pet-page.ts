/** Pet pages: every skill card can be played on the spot, and the depth switch compares how much it touches the page */
import type { DomEffectsPolicy } from '@pawge/contracts';
import { whenSitePawge } from './site-pawge';
import { startTricks } from './tricks';

export function startPetPage(): void {
  startTricks();
  void whenSitePawge().then((inst) => {
    document.getElementById('depth-form')?.addEventListener('change', (e) => {
      inst.setDomEffects((e.target as HTMLInputElement).value as DomEffectsPolicy);
    });
  });
}
