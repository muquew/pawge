/**
 * The home page's one orchestrated moment: on the first visit of a session the Bookmark Sprite glides onto the card as
 * a paper plane. Only the one: the chameleon used to hide on the yellow note a moment later, and two tricks in the
 * first seconds (with the chameleon marching over to where the bookmark stood) read as noise, not as an entrance.
 * Nothing happens if the visitor asked for reduced motion, if the sample page is out of view, if the pet is busy
 * (it simply carries on with what it was doing), or if the visitor has already asked it for a trick.
 */
import { whenSitePawge } from './site-pawge';

const SEEN_KEY = 'pawge-site:intro';
/** When the pet is asked, after the pets are ready (they say hello first), and how often to retry if it is busy */
const CUES = [
  { pet: 'bookmark', skill: 'paper-plane', target: 't-card', atMs: 1600 },
] as const;
/** Opening tricks under way, as `pet:skill`: a visitor who presses that very button gets a flight of their own after it (tricks.ts) */
export const introRunning = new Set<string>();
const RETRY_MS = 1200;
const ATTEMPTS = 4;
/** Pets a visitor has already asked for a trick: the opening is off, or it would cut that trick short */
const calledOff = new Set<string>();

/** A visitor pressed a trick button for this pet: that is the trick to see, not the opening one */
export function callOffIntro(petId: string): void {
  calledOff.add(petId);
}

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
    inst.on('skill', (e) => {
      const key = `${e.petId}:${e.skillId}`;
      if (e.stage !== 'start') introRunning.delete(key);
      // Already performing something else, asked for from its own menu, say
      else if (!introRunning.has(key)) calledOff.add(e.petId);
    });
    const inView = (el: Element): boolean => {
      const r = el.getBoundingClientRect();
      return r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
    };
    for (const cue of CUES) {
      const attempt = (left: number): void => {
        if (calledOff.has(cue.pet)) return;
        const slotId = inst.getStatus().slots.find((s) => s.petId === cue.pet)?.slotId;
        const target = document.getElementById(cue.target);
        if (slotId === undefined || !target || !inView(target)) return;
        const key = `${cue.pet}:${cue.skill}`;
        introRunning.add(key);
        if (inst.director.castSkill(cue.skill, { slotId, target })) return;
        introRunning.delete(key);
        if (left > 1) setTimeout(() => attempt(left - 1), RETRY_MS);
      };
      setTimeout(() => attempt(ATTEMPTS), cue.atMs);
    }
  });
}
