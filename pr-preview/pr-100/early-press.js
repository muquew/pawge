/**
 * The words on the pets page that make a pet perform work from the first moment the page can be seen. On a phone
 * connection the pets take a few seconds to load after that, and a press in between used to vanish. This small script
 * comes in with the stylesheet: it keeps the last press and lights those words up; scripts/tricks.ts performs it once the
 * pets are here and takes over from then on (`data-tricks-ready` on <html>). Should they never come (the connection broke
 * off: `pawge-site:lost`, from layouts/Base.astro), it says so. A file of its own because the site's CSP allows no inline
 * scripts.
 */
/* global document, Element */
(() => {
  const buttons = [...document.querySelectorAll('button.trick')];
  for (const b of buttons) b.disabled = false;

  let lost = false;
  const sayLost = () => {
    const status = document.getElementById('trick-status');
    if (!status) return;
    status.textContent = document.body.dataset.lang === 'zh' ? '宠物没能过来，刷新网页再试一次。' : 'The pets couldn’t get here. Reload the page to try again.';
    status.setAttribute('data-shown', '');
  };
  document.addEventListener('pawge-site:lost', () => {
    lost = true;
    if (buttons.some((b) => b.hasAttribute('data-pressed'))) sayLost();
    for (const b of buttons) b.removeAttribute('aria-busy');
  });

  document.addEventListener('click', (e) => {
    const pressed = e.target instanceof Element ? e.target.closest('button.trick') : null;
    if (!pressed || document.documentElement.hasAttribute('data-tricks-ready')) return;
    if (lost) return sayLost();
    for (const b of buttons) {
      b.toggleAttribute('data-pressed', b === pressed);
      if (b === pressed) b.setAttribute('aria-busy', 'true');
      else b.removeAttribute('aria-busy');
    }
  });
})();
