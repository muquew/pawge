/**
 * The “skip to content” link moves the keyboard focus into <main>. By itself a browser only moves the place where Tab goes
 * on from, and a screen reader may not notice. <main> can be focused for just that long: if it always could be, a click
 * anywhere in the text would focus all of it, and the next Tab would start over at the first link of the page.
 */
export function startSkip(): void {
  const main = document.getElementById('main');
  if (!main) return;
  const done = (): void => main.removeAttribute('tabindex');
  document.querySelector('.skip')?.addEventListener('click', () => {
    // The browser goes to #main by itself right after this, and now it can focus it. Focused here as well, Firefox would not let
    // Shift+Tab out of it again
    main.tabIndex = -1;
  });
  main.addEventListener('blur', done);
  // Pressed while it still has the focus: Tab goes on from what was pressed
  main.addEventListener('pointerdown', done);
}
