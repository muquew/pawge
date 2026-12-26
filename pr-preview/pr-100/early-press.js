/**
 * The words on the pets page that make a pet perform work from the first moment the page can be seen. On a phone
 * connection the pets take a few seconds to load after that, and a press in between used to vanish. This small script
 * comes in with the stylesheet: it keeps the last press and lights those words up; scripts/tricks.ts performs it once the
 * pets are here and takes over from then on (`data-tricks-ready` on <html>). A file of its own because the site's CSP
 * allows no inline scripts.
 */
/* global document, Element */
(() => {
  const buttons = [...document.querySelectorAll('button.trick')];
  for (const b of buttons) b.disabled = false;

  document.addEventListener('click', (e) => {
    const pressed = e.target instanceof Element ? e.target.closest('button.trick') : null;
    if (!pressed || document.documentElement.hasAttribute('data-tricks-ready')) return;
    for (const b of buttons) {
      b.toggleAttribute('data-pressed', b === pressed);
      if (b === pressed) b.setAttribute('aria-busy', 'true');
      else b.removeAttribute('aria-busy');
    }
  });
})();
