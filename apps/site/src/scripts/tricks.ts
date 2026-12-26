/**
 * The words on the pets page that make a pet perform (`button.trick[data-skill][data-pet]`, optional `data-target`
 * selector): pressing one asks that pet to walk over and do it on its sample page; `#trick-status` narrates it.
 * They are disabled in the HTML, for visitors without JavaScript. public/early-press.js enables them as soon as the
 * page is parsed and keeps what is pressed before the pets are here; from `data-tricks-ready` on, it is up to this file.
 */
import { callPet, whenSitePawge } from './site-pawge';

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
/** Broken off: the pet gets this long to find its feet before it is asked once more */
const ENCORE_MS = 600;
/** Never got going by then (picked up on the way, say): the button goes out */
const GIVE_UP_MS = 8000;
/** How long a message for everyone (not only for screen readers) stays up */
const NOTICE_MS = 4000;
/** Room between the page header and the top of the pet's sample page: it stands on that top, with a letter or a line above its head */
const HEADROOM_PX = 120;

/** The last trick a visitor asked for, from the press to its end */
interface Trick {
  readonly button: HTMLButtonElement;
  readonly petId: string;
  readonly skillId: string;
  readonly name: string;
  /** waiting: not accepted yet; asked: on its way over; playing: performing */
  state: 'waiting' | 'asked' | 'playing';
  /** Cut short, it is performed once more: the pet was still landing after the page moved, say. And once more again if
   *  pressed a second time while it was playing */
  encore: boolean;
  /** The visitor picked the pet up: what that broke off stays broken off */
  grabbed: boolean;
}

/**
 * Bring what the pet performs on into view first, and say whether that took a scroll: that pet's whole sample page if it
 * fits under the page header, otherwise the element.
 */
function showStage(petId: string, target: Element | null): boolean {
  const stage = document.getElementById(`${petId}-scene`);
  if (!stage) return false;
  const top = (document.querySelector('.site-header')?.getBoundingClientRect().height ?? 0) + HEADROOM_PX;
  const bottom = window.innerHeight;
  const s = stage.getBoundingClientRect();
  const fits = s.height <= bottom - top;
  const r = fits ? s : (target ?? stage).getBoundingClientRect();
  // A pixel to spare: scrolling stops at whole pixels, and a leftover fraction made every later press wait for a scroll
  if (r.top >= top - 1 && r.bottom <= bottom + 1) return false;
  const by = !fits ? (r.top + r.bottom) / 2 - (top + bottom) / 2 : r.top < top ? r.top - top : r.bottom - bottom;
  window.scrollBy({ top: by, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  return true;
}

/** Whether the reader still has it before them: its middle is in the window */
function inSight(el: Element | null): boolean {
  if (!el) return false;
  const r = el.getBoundingClientRect();
  const middle = (r.top + r.bottom) / 2;
  return middle > 0 && middle < window.innerHeight;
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
  // Playing with the pointer needs a pointer: on a touch screen those words are only words
  if (window.matchMedia('(hover: none)').matches) for (const b of document.querySelectorAll('button.trick[data-pointer]')) b.replaceWith(...b.childNodes);
  const buttons = [...document.querySelectorAll<HTMLButtonElement>('button.trick')];

  void whenSitePawge().then((inst) => {
    let current: Trick | null = null;
    const slotOf = (petId: string): string | undefined => inst.getStatus().slots.find((s) => s.petId === petId)?.slotId;
    // There may be more pets on these pages than live on this one at a time: the one whose sample page the reader has
    // reached comes over, and one nobody is looking at makes room
    const inView = new Set<string>();
    const wanted = (petId: string): boolean => inView.has(petId) || current?.petId === petId;
    const call = (petId: string): void => void callPet(inst, petId, wanted).catch(() => undefined);
    const reached = new IntersectionObserver(
      (entries) => {
        for (const { isIntersecting, target } of entries) {
          const petId = target.id.replace(/-scene$/, '');
          if (isIntersecting) inView.add(petId);
          else inView.delete(petId);
          if (isIntersecting) call(petId);
        }
      },
      { threshold: 0.7 },
    );
    for (const scene of document.querySelectorAll('.notice .window[id]')) reached.observe(scene);

    const light = (on: HTMLButtonElement | null): void => {
      for (const b of buttons) {
        if (b === on) b.setAttribute('aria-busy', 'true');
        else b.removeAttribute('aria-busy');
      }
      for (const bar of document.querySelectorAll('.now')) bar.textContent = on !== null && bar.closest('.notice')?.contains(on) ? on.textContent : '';
    };

    /** Walk over and perform; turned down, ask again. Whatever is pressed meanwhile takes its place */
    const ask = (trick: Trick, target: Element | null, since = performance.now()): void => {
      if (current !== trick) return;
      const slotId = slotOf(trick.petId);
      // Marked just before asking: the start event may come while castSkill is still running. Not any sooner: the pet may
      // be at the same trick by itself, and that one ends as ours begins
      trick.state = 'asked';
      // While another window has the pets, this page's own copy would accept the trick and never move
      const here = slotId !== undefined && inst.getStatus().presencePrimary;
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
        say(here || slotId === undefined ? m.busy : m.away, true);
      }
    };

    const targetOf = (button: HTMLButtonElement): Element | null => (button.dataset['target'] === undefined ? null : document.querySelector(button.dataset['target']));
    const begin = (button: HTMLButtonElement, encore: boolean): Trick => {
      light(button);
      return (current = { button, petId: button.dataset['pet'] ?? '', skillId: button.dataset['skill'] ?? '', name: button.dataset['name'] ?? '', state: 'waiting', encore, grabbed: false });
    };

    const press = (button: HTMLButtonElement): void => {
      // Sent away with “Hide for now” in the pet menu: asking it to perform calls it back
      if (!inst.getStatus().visible) inst.setVisible(true);
      const target = targetOf(button);
      // Already at it for this button: it carries on. Breaking off and starting over looked like the press had stopped it.
      // The reader may have scrolled the show off the screen: bring it back, and if that has cut it short, once more
      if (current?.button === button && current.state === 'playing') {
        current.encore = true;
        showStage(current.petId, target);
        return;
      }
      const trick = begin(button, true);
      call(trick.petId);
      if (showStage(trick.petId, target)) window.setTimeout(() => ask(trick, target), SCROLL_SETTLE_MS);
      else ask(trick, target);
    };

    // Only what was asked for here is narrated and lights a button, not what the pet does on its own
    inst.on('skill', (e) => {
      const trick = current;
      if (trick === null || e.petId !== trick.petId || e.skillId !== trick.skillId) return;
      if (e.stage === 'start') {
        if (trick.state !== 'asked') return;
        trick.state = 'playing';
        light(trick.button);
        say(m.start + trick.name);
      } else if (trick.state === 'playing') {
        if (e.stage === 'complete') {
          current = null;
          light(null);
          // The marker stays on what has been seen: the rest is still to try
          trick.button.setAttribute('data-done', '');
          say(m.complete + trick.name);
          return;
        }
        trick.state = 'waiting';
        // Not from inside the event: the pet is still putting the old trick away, and what broke it off is still to be told
        window.setTimeout(() => {
          if (current !== trick) return;
          current = null;
          const target = targetOf(trick.button);
          // Picked up, sent away, or the reader has read on: then that was that. Only a press may move the page
          const byVisitor = trick.grabbed || !inst.getStatus().visible || document.hidden || !inSight(target ?? document.getElementById(`${trick.petId}-scene`));
          if (trick.encore && !byVisitor) {
            ask(begin(trick.button, false), target);
            return;
          }
          light(null);
          if (byVisitor) say(m.aborted + trick.name);
          else say(m.busy, true);
        }, ENCORE_MS);
      }
    });
    inst.on('interaction', ({ event }) => {
      if (current && event.type === 'grabStart') current.grabbed = true;
    });
    for (const b of buttons) {
      b.disabled = false;
      b.addEventListener('click', () => press(b));
    }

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
