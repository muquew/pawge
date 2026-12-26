/**
 * Turning over the notices on the pets page. Which one is on top is a radio button and CSS (components/Pager.astro,
 * pages/pets.css.ts), and changes at once; this adds the two arrows, a sheet that follows the finger, links to one pet
 * (`pets/#chameleon`), and the sight of the paper turning (scripts/turn.ts).
 */
import { dropAll, hold, mayTurn, peek, turn } from './turn';

const choices = (): HTMLInputElement[] => [...document.querySelectorAll<HTMLInputElement>('.pager input[type="radio"]')];

/** The pet whose notice is on top */
export const onTop = (): string => choices().find((r) => r.checked)?.value ?? '';

/** Tells about every notice that comes on top, whichever way it was turned */
export function whenTurned(then: (petId: string) => void): void {
  document.querySelector('.pager')?.addEventListener('change', () => then(onTop()));
}

/** So far, and more sideways than down: the finger takes the sheet along. Less is a press, or the start of a scroll */
const TAKE_PX = 10;
/** Let go beyond this much of the way, or with this much speed (sheets per ms), and it goes over */
const ENOUGH = 0.3;
const FLICK = 0.0007;
/** There is no other sheet that way: the corner comes up so far, and no further */
const LAST_ONE = 0.09;
/** Moved this far without having been followed (reduced motion, or a finger too quick for the browser): a swipe all the same */
const SWIPE_PX = 44;

interface Held {
  readonly sheet: HTMLElement;
  /** 0: it lies on the others; 1: it comes back from over the pin */
  readonly from: 0 | 1;
  /** Which one is on top once it has gone all the way; `null` when there is none that way */
  readonly to: number | null;
}

/** A finger moving sideways over the notices has hold of a sheet until it lets go; one moving up or down scrolls the page */
function followFinger(pad: HTMLElement, { take, let: letGo, swiped }: { take: (forward: boolean) => Held | null; let: (held: Held, over: boolean) => void; swiped: (forward: boolean) => void }): void {
  let from: { readonly x: number; readonly y: number } | null = null;
  let held: (Held & { readonly x: number; readonly forward: boolean }) | null = null;
  let last = { x: 0, when: 0, speed: 0 };
  /** How far along the way the finger has brought it, and where that leaves the sheet */
  const along = (h: NonNullable<typeof held>, x: number): number => Math.max(0, ((h.x - x) * (h.forward ? 1 : -1)) / (pad.clientWidth * 0.9));
  const lying = (h: NonNullable<typeof held>, way: number): number => (h.to === null ? LAST_ONE * (1 - Math.exp(-4 * way)) : h.from === 0 ? way : 1 - way);
  const drop = (): void => {
    if (held) letGo(held, false);
    held = null;
    from = null;
  };
  pad.addEventListener('touchstart', ({ touches }) => {
    drop();
    const t = touches.length === 1 ? touches[0] : undefined;
    if (t) from = { x: t.clientX, y: t.clientY };
  }, { passive: true });
  pad.addEventListener('touchmove', ({ touches: [t], timeStamp }) => {
    if (!from || !t) return;
    if (!held) {
      const [x, y] = [Math.abs(t.clientX - from.x), Math.abs(t.clientY - from.y)];
      if (Math.max(x, y) < TAKE_PX) return;
      const forward = t.clientX < from.x;
      const taken = x > 1.5 * y ? take(forward) : null;
      if (!taken) {
        if (y > x) from = null;
        return;
      }
      held = { ...taken, x: t.clientX, forward };
      last = { x: t.clientX, when: timeStamp, speed: 0 };
      return;
    }
    const gone = along(held, t.clientX) - along(held, last.x);
    if (timeStamp > last.when) last = { x: t.clientX, when: timeStamp, speed: 0.6 * (gone / (timeStamp - last.when)) + 0.4 * last.speed };
    const at = lying(held, along(held, t.clientX));
    hold(held.sheet, at, held.to === null ? 0 : held.from === 0 ? last.speed : -last.speed);
  }, { passive: true });
  pad.addEventListener('touchend', ({ changedTouches: [t] }) => {
    const [start, h] = [from, held];
    from = null;
    held = null;
    if (!start || !t) return;
    if (h) {
      letGo(h, last.speed > FLICK || (last.speed > -FLICK && along(h, t.clientX) > ENOUGH));
      return;
    }
    const x = t.clientX - start.x;
    if (Math.abs(x) > SWIPE_PX && Math.abs(x) > 2 * Math.abs(t.clientY - start.y)) swiped(x < 0);
  }, { passive: true });
  pad.addEventListener('touchcancel', drop, { passive: true });
}

export function startDeck(): void {
  const all = choices();
  const pad = document.querySelector<HTMLElement>('.pad');
  const notices = [...document.querySelectorAll<HTMLElement>('.pad > .notice')];
  const arrows = [...document.querySelectorAll<HTMLButtonElement>('.turn[data-turn]')];
  if (!pad || all.length === 0) return;
  const now = (): number => all.findIndex((r) => r.checked);
  /** Which one was on top when the sheets were last seen */
  let seen = now();
  /** Until the page is as it was left, or as the link says: nobody has seen another one on top yet */
  let arriving = true;

  /** The arrows say where there is nothing more; the row of names shows the one that is on top */
  const settle = (): void => {
    for (const b of arrows) b.setAttribute('aria-disabled', String(all[now() + Number(b.dataset['turn'])] === undefined));
    const name = all[now()]?.closest('label');
    const row = name?.parentElement;
    if (name && row) row.scrollTo({ left: name.offsetLeft - (row.clientWidth - name.offsetWidth) / 2, behavior: 'smooth' });
  };
  const turnTo = (i: number): void => {
    const choice = all[i];
    if (!choice || choice.checked) return;
    choice.checked = true;
    choice.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const which = (petId: unknown): number => all.findIndex((r) => r.value === petId);

  /** Under a sheet in the air another one lies open: its words are to be seen before it is the one on top */
  const open = (under: number | null): void => notices.forEach((n, i) => n.classList.toggle('open', i === under));
  /** Shows the paper turn, once another one has been chosen: the sheet that was on top goes over the pin, or the chosen one comes back down */
  const show = (): void => {
    const [was, is] = [seen, now()];
    seen = is;
    const sheet = notices[Math.min(was, is)];
    if (arriving || was === is || !sheet || !mayTurn() || document.hidden) {
      open(null);
      return;
    }
    open(is < was ? was : null);
    turn(sheet, is > was ? 1 : 0, () => {
      if (seen === is) open(null);
    });
  };
  const fromAddress = (): void => {
    const i = which(location.hash.slice(1));
    if (i < 0) return;
    turnTo(i);
    // It is the top of the page, headline and all, that shows this pet
    window.scrollTo({ top: 0, behavior: 'instant' });
  };

  whenTurned((id) => {
    settle();
    show();
    // For the pets: what they stand by on the sample page is another page now. CSS alone changes it, and they don't hear of that
    for (const page of document.querySelectorAll<HTMLElement>('.specimen')) page.classList.toggle('shown', page.dataset['of'] === id);
    history.replaceState({ notice: id }, '');
  });
  for (const b of arrows) b.addEventListener('click', () => turnTo(now() + Number(b.dataset['turn'])));
  // The arrow that turns this one over: its corner comes up when a mouse is on it
  const forward = arrows.find((b) => b.dataset['turn'] === '1');
  const point = (up: boolean) => (e: PointerEvent): void => {
    const [sheet, under] = [notices[now()], notices[now() + 1]];
    if (e.pointerType !== 'mouse' || !sheet || !under || !mayTurn()) return;
    if (up) open(now() + 1);
    peek(sheet, up, up ? undefined : () => open(null));
  };
  forward?.addEventListener('pointerenter', point(true));
  forward?.addEventListener('pointerleave', point(false));

  // At the foot of a notice on a phone, where the arrows have scrolled away: the next one, from its top; after the last, the first
  document.querySelector('[data-next]')?.addEventListener('click', () => {
    turnTo((now() + 1) % all.length);
    document.querySelector('.pager')?.scrollIntoView({ behavior: mayTurn() ? 'smooth' : 'auto' });
  });

  followFinger(pad, {
    take: (forward) => {
      const i = now();
      const to = i + (forward ? 1 : -1);
      const more = notices[to] !== undefined;
      const sheet = notices[more ? Math.min(i, to) : i];
      if (!sheet || !mayTurn()) return null;
      open(more ? Math.max(i, to) : null);
      return { sheet, from: forward || !more ? 0 : 1, to: more ? to : null };
    },
    let: ({ sheet, from, to }, over) => {
      if (over && to !== null) turnTo(to);
      // Back to where it was
      else turn(sheet, from, () => open(null));
    },
    swiped: (forward) => turnTo(now() + (forward ? 1 : -1)),
  });

  let size = window.innerWidth;
  window.addEventListener('resize', () => {
    // On a phone the address bar coming and going is one, too: only the width changes the sheets
    if (window.innerWidth === size) return;
    size = window.innerWidth;
    dropAll();
    open(null);
  });

  // Reloaded, or come Back to: whose notice was on top, and the browser puts the reader where they were. The address may
  // still name the pet they came for
  const [came] = performance.getEntriesByType('navigation');
  if (came instanceof PerformanceNavigationTiming && came.type !== 'navigate') {
    const { notice } = (history.state ?? {}) as { readonly notice?: unknown };
    turnTo(which(notice ?? location.hash.slice(1)));
  } else fromAddress();
  arriving = false;
  window.addEventListener('hashchange', fromAddress);
  // Back from another page, the browser has put back the choice made before
  window.addEventListener('pageshow', () => {
    seen = now();
    settle();
  });
  settle();
}
