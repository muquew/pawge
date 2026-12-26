/**
 * The phone menu is a plain <details>; this only adds closing it by tapping elsewhere, choosing a link in it, pressing Esc
 * or going on to the rest of the page with the keyboard
 */
export function startMenu(): void {
  const menu = document.querySelector<HTMLDetailsElement>('.mobile-menu');
  if (!menu) return;
  // The pets stand in front of everything on the page except what pops up: as a popover the menu is never behind one
  const nav = menu.querySelector<HTMLElement>('.mobile-nav');
  if (nav && 'togglePopover' in nav) {
    nav.popover = 'manual';
    nav.togglePopover(menu.open);
    menu.addEventListener('toggle', () => nav.togglePopover(menu.open));
  }
  // On the way in, and before the pets are here: a press on one of them never comes out again
  window.addEventListener('pointerdown', (e) => {
    if (menu.open && !(e.target instanceof Node && menu.contains(e.target))) menu.open = false;
  }, { capture: true });
  // Privacy is further down the home page: no new page loads to put the menu away
  menu.addEventListener('click', (e) => {
    if (e.target instanceof Element && e.target.closest('a')) menu.open = false;
  });
  // Open, it would lie over what is in focus now. No new place at all: the window lost the focus, not the menu
  menu.addEventListener('focusout', (e) => {
    if (e.relatedTarget instanceof Node && !menu.contains(e.relatedTarget)) menu.open = false;
  });
  // In a window lower than the menu, Firefox scrolls it only until most of the link shows. With the keyboard only: under a
  // finger the link would move away before it lets go, and nothing opens
  menu.addEventListener('focusin', (e) => {
    if (e.target instanceof Element && e.target.closest('.mobile-nav') && e.target.matches(':focus-visible')) e.target.scrollIntoView({ block: 'nearest', behavior: 'instant' });
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !menu.open) return;
    // The link in focus is about to disappear: back to the button that opened it
    if (menu.contains(document.activeElement)) menu.querySelector('summary')?.focus();
    menu.open = false;
  });
}
