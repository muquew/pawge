/**
 * The home page's one orchestrated moment: on the first visit of a session the pets arrive on the sample page with
 * their signature entrances — the Bookmark Sprite glides onto the card as a paper plane, the chameleon hides on the
 * yellow note. Nothing happens if the visitor asked for reduced motion, if the sample page is out of view, or if a pet
 * is busy (it simply carries on with what it was doing).
 */
import { whenSitePawge } from './site-pawge';

const SEEN_KEY = 'pawge-site:intro';
/** When each pet is asked, after the pets are ready (they say hello first), and how often to retry if it is busy */
const CUES = [
  { pet: 'bookmark', skill: 'paper-plane', target: 't-card', atMs: 1600 },
  { pet: 'chameleon', skill: 'camouflage', target: 't-note', atMs: 3200 },
] as const;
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

export function startIntro(): void {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || !firstVisit()) return;
  void whenSitePawge().then((inst) => {
    const inView = (el: Element): boolean => {
      const r = el.getBoundingClientRect();
      return r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
    };
    for (const cue of CUES) {
      const attempt = (left: number): void => {
        const slotId = inst.getStatus().slots.find((s) => s.petId === cue.pet)?.slotId;
        const target = document.getElementById(cue.target);
        if (slotId === undefined || !target || !inView(target)) return;
        if (!inst.director.castSkill(cue.skill, { slotId, target }) && left > 1) setTimeout(() => attempt(left - 1), RETRY_MS);
      };
      setTimeout(() => attempt(ATTEMPTS), cue.atMs);
    }
  });
}
