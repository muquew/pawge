/**
 * The pet pages' list of tricks (`button.trick[data-skill][data-pet]`, optional `data-target` selector): pressing one
 * asks the pet to walk over and perform on the sample page; `#trick-status` narrates it.
 * Buttons are disabled in the HTML, for visitors without JavaScript. public/early-press.js enables them as soon as the
 * page is parsed and keeps what is pressed before the pet is here; from `data-tricks-ready` on, it is up to this file.
 */
import { ROOMY, whenSitePawge } from './site-pawge';

const MESSAGES = {
  zh: { start: '开始表演：', complete: '表演完成：', aborted: '表演被打断：', busy: '它正忙着，等一下再试。', away: '它正在另一个窗口里玩，等一下再试。' },
  en: { start: 'Playing: ', complete: 'Finished: ', aborted: 'Interrupted: ', busy: 'It’s busy. Try again in a moment.', away: 'It’s playing in another window. Try again in a moment.' },
} as const;

/** A smooth scroll that brings the sample page into view is over by then */
const SCROLL_SETTLE_MS = 550;
/** Turned down (its target has just scrolled in, the pet is being carried): keep asking this long before saying it's busy */
const RETRY_MS = 400;
const BUSY_MS = 2000;
/** In another window of this site: pressing here brings this window to the front, and the pet follows in two or three seconds */
const AWAY_MS = 5000;
/** Never got going by then (picked up on the way, say): the button goes out */
const GIVE_UP_MS = 8000;
/** How long a message for everyone (not only for screen readers) stays up */
const NOTICE_MS = 4000;
/** Room between the page header and the top of the sample page: the pet stands on that top, with a letter or a line above its head */
const headroomPx = (): number => (window.matchMedia(ROOMY).matches ? 170 : 130);

/** The last trick a visitor asked for, from the press to its end */
interface Trick {
  readonly button: HTMLButtonElement;
  readonly skillId: string;
  readonly name: string;
  /** waiting: not accepted yet; asked: on its way over; playing: performing */
  state: 'waiting' | 'asked' | 'playing';
  /** Pressed a second time while it was playing: performed again if that one gets cut short */
  encore: boolean;
}

/**
 * Bring what the pet performs on into view first, and say whether that took a scroll: the whole sample page if it fits
 * between the page header and the strip of tricks that sticks to the bottom of a phone's screen, otherwise the element.
 */
function showStage(target: Element | null): boolean {
  const stage = document.getElementById('t-window');
  if (!stage) return false;
  const top = (document.querySelector('.site-header')?.getBoundingClientRect().height ?? 0) + headroomPx();
  const strip = document.querySelector('.tricks');
  const bottom = window.innerHeight - (strip && getComputedStyle(strip).position === 'sticky' ? strip.getBoundingClientRect().height : 0);
  const s = stage.getBoundingClientRect();
  const fits = s.height <= bottom - top;
  const r = fits ? s : (target ?? stage).getBoundingClientRect();
  // A pixel to spare: scrolling stops at whole pixels, and a leftover fraction made every later press wait for a scroll
  if (r.top >= top - 1 && r.bottom <= bottom + 1) return false;
  const by = !fits ? (r.top + r.bottom) / 2 - (top + bottom) / 2 : r.top < top ? r.top - top : r.bottom - bottom;
  window.scrollBy({ top: by, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  return true;
}

export function startTricks(): void {
  const m = MESSAGES[document.body.dataset['lang'] === 'zh' ? 'zh' : 'en'];
  const status = document.getElementById('trick-status');
  let notice = 0;
  /** Progress is for screen readers, everyone else can see it happen; why nothing happens (`shown`) is for everyone */
  const say = (text: string, shown = false): void => {
    if (!status) return;
    status.textContent = text;
    status.toggleAttribute('data-shown', shown);
    window.clearTimeout(notice);
    if (shown) notice = window.setTimeout(() => status.removeAttribute('data-shown'), NOTICE_MS);
  };
  const buttons = [...document.querySelectorAll<HTMLButtonElement>('button.trick')];
  const petId = buttons[0]?.dataset['pet'];
  if (petId === undefined) return;

  void whenSitePawge().then((inst) => {
    let current: Trick | null = null;
    const slotOf = (): string | undefined => inst.getStatus().slots.find((s) => s.petId === petId)?.slotId;
    const sync = (): void => {
      for (const b of buttons) b.disabled = slotOf() === undefined;
    };
    const light = (on: HTMLButtonElement | null): void => {
      for (const b of buttons) {
        if (b === on) b.setAttribute('aria-busy', 'true');
        else b.removeAttribute('aria-busy');
      }
    };

    /** Walk over and perform; turned down, ask again. Whatever is pressed meanwhile takes its place */
    const ask = (trick: Trick, target: Element | null, since = performance.now()): void => {
      const slotId = slotOf();
      if (current !== trick || slotId === undefined) return;
      // Marked just before asking: the start event may come while castSkill is still running. Not any sooner: the pet may
      // be at the same trick by itself, and that one ends as ours begins
      trick.state = 'asked';
      // While another window has the pets, this page's own copy would accept the trick and never move
      const here = inst.getStatus().presencePrimary;
      if (here && inst.director.castSkill(trick.skillId, { slotId, ...(target ? { target } : {}) })) {
        window.setTimeout(() => {
          if (current !== trick || trick.state !== 'asked') return;
          light(null);
          say(m.busy, true);
        }, GIVE_UP_MS);
      } else if (performance.now() - since < (here ? BUSY_MS : AWAY_MS)) {
        trick.state = 'waiting';
        window.setTimeout(() => ask(trick, target, since), RETRY_MS);
      } else {
        current = null;
        light(null);
        say(here ? m.busy : m.away, true);
      }
    };

    const press = (button: HTMLButtonElement): void => {
      // Sent away with “Hide for now” in the pet menu: asking it to perform calls it back
      if (!inst.getStatus().visible) inst.setVisible(true);
      const target = button.dataset['target'] === undefined ? null : document.querySelector(button.dataset['target']);
      light(button);
      // Already at it for this button: it carries on. Breaking off and starting over looked like the press had stopped it.
      // The reader may have scrolled the show off the screen: bring it back, and if that has cut it short, once more
      if (current?.button === button && current.state === 'playing') {
        current.encore = true;
        showStage(target);
        return;
      }
      const trick: Trick = { button, skillId: button.dataset['skill'] ?? '', name: button.dataset['name'] ?? '', state: 'waiting', encore: false };
      current = trick;
      if (showStage(target)) window.setTimeout(() => ask(trick, target), SCROLL_SETTLE_MS);
      else ask(trick, target);
    };

    sync();
    inst.on('petLoaded', sync);
    inst.on('petRemoved', sync);
    // Only what was asked for here is narrated and lights a button, not what the pet does on its own
    inst.on('skill', (e) => {
      const trick = current;
      if (trick === null || e.petId !== petId || e.skillId !== trick.skillId) return;
      if (e.stage === 'start') {
        if (trick.state !== 'asked') return;
        trick.state = 'playing';
        light(trick.button);
        say(m.start + trick.name);
      } else if (trick.state === 'playing') {
        current = null;
        if (e.stage !== 'complete' && trick.encore) {
          // Not from inside the event: the pet is still putting the old trick away
          window.setTimeout(() => press(trick.button));
          return;
        }
        light(null);
        say((e.stage === 'complete' ? m.complete : m.aborted) + trick.name);
      }
    });
    for (const b of buttons) b.addEventListener('click', () => press(b));

    // Pressed while the pet was still loading: that one now, unless the reader has moved on (it would pull the page back)
    document.documentElement.setAttribute('data-tricks-ready', '');
    const early = buttons.find((b) => b.hasAttribute('data-pressed'));
    for (const b of buttons) b.removeAttribute('data-pressed');
    light(null);
    if (early) {
      const r = early.getBoundingClientRect();
      if (r.bottom > 0 && r.top < window.innerHeight) press(early);
    }
  });
}
