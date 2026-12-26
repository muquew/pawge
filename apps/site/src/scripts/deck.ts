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
  const fromAddress = (): void => {
    const i = all.findIndex((r) => r.value === location.hash.slice(1));
    if (i < 0) return;
    turnTo(i);
    // It is the top of the page, headline and all, that shows this pet
    window.scrollTo({ top: 0, behavior: 'instant' });
  };

  whenTurned(settle);
  for (const b of arrows) b.addEventListener('click', () => turnTo(now() + Number(b.dataset['turn'])));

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

  fromAddress();
  window.addEventListener('hashchange', fromAddress);
  // Back from another page, the browser has put back the choice made before
  window.addEventListener('pageshow', settle);
  settle();
}
