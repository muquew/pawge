/**
 * Trick buttons work from the first moment the page can be seen. On a phone connection the pets take a few seconds to
 * load after that, and a press in between used to vanish. This small script comes in with the stylesheet: it keeps the
 * last press for each pet and lights its button up; scripts/tricks.ts performs it once the pet is here and takes over
 * from then on (`data-tricks-ready` on <html>). A file of its own because the site's CSP allows no inline scripts.
 */
/* global document, Element */
(() => {
  const root = document.documentElement;
  for (const b of document.querySelectorAll('button[data-skill][data-pet]')) b.disabled = false;

  document.addEventListener('click', (e) => {
    const b = e.target instanceof Element ? e.target.closest('button') : null;
    if (!b) return;
    // Home page: three tricks per pet up front, the rest open in place behind “More”
    if (b.hasAttribute('data-more')) {
      const open = b.getAttribute('aria-expanded') !== 'true';
      b.setAttribute('aria-expanded', String(open));
      for (const li of b.closest('ul').querySelectorAll('li[data-extra]')) li.hidden = !open;
      const label = b.textContent;
      b.textContent = b.dataset.less;
      b.dataset.less = label;
      return;
    }
    if (!b.matches('[data-skill][data-pet]') || root.hasAttribute('data-tricks-ready')) return;
    for (const other of document.querySelectorAll(`button[data-pressed][data-pet="${b.dataset.pet}"]`)) {
      other.removeAttribute('data-pressed');
      other.removeAttribute('aria-busy');
    }
    b.setAttribute('data-pressed', '');
    b.setAttribute('aria-busy', 'true');
  });
})();
