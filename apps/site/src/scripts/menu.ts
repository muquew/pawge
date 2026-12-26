/** The phone menu is a plain <details>; this only adds closing it by tapping elsewhere, choosing a link in it or pressing Esc */
export function startMenu(): void {
  const menu = document.querySelector<HTMLDetailsElement>('.mobile-menu');
  if (!menu) return;
  document.addEventListener('pointerdown', (e) => {
    if (menu.open && !(e.target instanceof Node && menu.contains(e.target))) menu.open = false;
  });
  // Privacy is further down the home page: no new page loads to put the menu away
  menu.addEventListener('click', (e) => {
    if (e.target instanceof Element && e.target.closest('a')) menu.open = false;
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !menu.open) return;
    // The link in focus is about to disappear: back to the button that opened it
    if (menu.contains(document.activeElement)) menu.querySelector('summary')?.focus();
    menu.open = false;
  });
}
