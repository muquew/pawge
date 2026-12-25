/**
 * The home page's one orchestrated moment: on the first visit of a session the Bookmark Sprite glides onto the sample
 * page as a paper plane. Only the one: a second trick a moment later read as noise, not as an entrance.
 * Nothing happens if the visitor asked for reduced motion, if the sample page is out of view, or if the pet is busy
 * (it simply carries on with what it was doing, asked for from its own menu, say).
 */
import { whenSitePawge } from './site-pawge';

const SEEN_KEY = 'pawge-site:intro';
const PET = 'bookmark';
const SKILL = 'paper-plane';
/** When the pet is asked, after the pets are ready (they say hello first), and how often to retry if it is busy */
const START_MS = 1600;
const RETRY_MS = 1200;
const ATTEMPTS = 4;

function firstVisit(): boolean {
  try {
    if (sessionStorage.getItem(SEEN_KEY)) return false;
    sessionStorage.setItem(SEEN_KEY, '1');
  } catch {
    // Storage is disabled: play it every time rather than never
  }
  return true;
}

function inView(el: Element): boolean {
  const r = el.getBoundingClientRect();
  return r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
}

export function startIntro(): void {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || !firstVisit()) return;
  void whenSitePawge().then((inst) => {
    let done = false;
    // It has started something already, ours or not: that is what the visitor is looking at now
    const off = inst.on('skill', (e) => {
      if (e.petId === PET && e.stage === 'start') done = true;
    });
    const attempt = (left: number): void => {
      const slotId = inst.getStatus().slots.find((s) => s.petId === PET)?.slotId;
      const target = document.getElementById('t-window');
      const playable = !done && slotId !== undefined && target !== null && inView(target);
      if (playable && left > 0 && !inst.director.castSkill(SKILL, { slotId, target })) setTimeout(() => attempt(left - 1), RETRY_MS);
      else off();
    };
    setTimeout(() => attempt(ATTEMPTS), START_MS);
  });
}
