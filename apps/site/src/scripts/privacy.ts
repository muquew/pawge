/** A link that says “What pets see and remember” leads to the list itself, so it is open on arrival (components/Privacy.astro) */
export function openPrivacyList(): void {
  const list = document.querySelector<HTMLDetailsElement>('#privacy-list');
  const show = (): void => {
    if (!list || location.hash !== '#privacy-list') return;
    list.open = true;
    // It was the last thing on the page: only now that it is long can it go to the top of the window
    const { finished } = list.getAnimations({ subtree: true })[0] ?? {};
    void Promise.resolve(finished).catch(() => undefined).then(() => list.scrollIntoView());
  };
  show();
  addEventListener('hashchange', show);
}
