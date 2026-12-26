/**
 * The phone menu is a plain <details>; this only adds closing it by tapping elsewhere, choosing a link in it, pressing Esc
 * or going on to the rest of the page with the keyboard
 */
export function startMenu(): void {
  const menu = document.querySelector<HTMLDetailsElement>('.mobile-menu');
  if (!menu) return;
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
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !menu.open) return;
    // The link in focus is about to disappear: back to the button that opened it
    if (menu.contains(document.activeElement)) menu.querySelector('summary')?.focus();
    menu.open = false;
  });
}
