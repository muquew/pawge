/**
 * Turning over the notices on the pets page. Which one is on top is a radio button and CSS (components/Pager.astro,
 * pages/pets.css.ts); this adds the two arrows, a swipe, and links to one pet (`pets/#chameleon`).
 */

const choices = (): HTMLInputElement[] => [...document.querySelectorAll<HTMLInputElement>('.pager input[type="radio"]')];

/** The pet whose notice is on top */
export const onTop = (): string => choices().find((r) => r.checked)?.value ?? '';

/** Tells about every notice that comes on top, whichever way it was turned */
export function whenTurned(then: (petId: string) => void): void {
  document.querySelector('.pager')?.addEventListener('change', () => then(onTop()));
}

/** Further than this, and more sideways than down: a swipe, not a scroll or a press */
const SWIPE_PX = 44;

export function startDeck(): void {
  const all = choices();
  const pad = document.querySelector<HTMLElement>('.pad');
  const arrows = [...document.querySelectorAll<HTMLButtonElement>('.turn[data-turn]')];
  if (!pad || all.length === 0) return;
  const now = (): number => all.findIndex((r) => r.checked);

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
  const fromAddress = (): void => {
    const i = which(location.hash.slice(1));
    if (i < 0) return;
    turnTo(i);
    // It is the top of the page, headline and all, that shows this pet
    window.scrollTo({ top: 0, behavior: 'instant' });
  };

  whenTurned((id) => {
    settle();
    // For the pets: what they stand by on the sample page is another page now. CSS alone changes it, and they don't hear of that
    for (const page of document.querySelectorAll<HTMLElement>('.specimen')) page.classList.toggle('shown', page.dataset['of'] === id);
    history.replaceState({ notice: id }, '');
  });
  for (const b of arrows) b.addEventListener('click', () => turnTo(now() + Number(b.dataset['turn'])));

  // At the foot of a notice on a phone, where the arrows have scrolled away: the next one, from its top; after the last, the first
  document.querySelector('[data-next]')?.addEventListener('click', () => {
    turnTo((now() + 1) % all.length);
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    document.querySelector('.pager')?.scrollIntoView({ behavior: still ? 'auto' : 'smooth' });
  });

  let from: { readonly x: number; readonly y: number } | null = null;
  pad.addEventListener('touchstart', ({ touches }) => {
    const t = touches.length === 1 ? touches[0] : undefined;
    from = t ? { x: t.clientX, y: t.clientY } : null;
  }, { passive: true });
  pad.addEventListener('touchend', ({ changedTouches: [t] }) => {
    if (!from || !t) return;
    const x = t.clientX - from.x;
    const y = t.clientY - from.y;
    from = null;
    if (Math.abs(x) > SWIPE_PX && Math.abs(x) > 2 * Math.abs(y)) turnTo(now() + (x < 0 ? 1 : -1));
  }, { passive: true });

  // Reloaded, or come Back to: whose notice was on top, and the browser puts the reader where they were. The address may
  // still name the pet they came for
  const [came] = performance.getEntriesByType('navigation');
  if (came instanceof PerformanceNavigationTiming && came.type !== 'navigate') {
    const { notice } = (history.state ?? {}) as { readonly notice?: unknown };
    turnTo(which(notice ?? location.hash.slice(1)));
  } else fromAddress();
  window.addEventListener('hashchange', fromAddress);
  // Back from another page, the browser has put back the choice made before
  window.addEventListener('pageshow', settle);
  settle();
}
