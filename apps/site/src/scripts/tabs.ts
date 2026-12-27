/**
 * Links can point at one choice (`install/#site`) or at one inside it (`install/#npm`): each panel's id is the value of
 * the radio button that shows it. Everything else about the choices is CSS.
 */
function pickFromAddress(): void {
  const panel = document.getElementById(location.hash.slice(1));
  if (!panel?.classList.contains('panel')) return;
  const radios = [...document.querySelectorAll<HTMLInputElement>('.pick input[type="radio"]')];
  for (let p: Element | null | undefined = panel; p; p = p.parentElement?.closest('.panel')) {
    const { id } = p;
    const radio = radios.find((r) => r.value === id);
    if (radio) radio.checked = true;
  }
  // It was hidden when the browser looked for it
  panel.scrollIntoView();
}

/**
 * In the HTML no choice is made, so that without JavaScript what the address points at can show until one is (see .panel in
 * styles/site.css). With it, the first of each is chosen, unless the browser has put back what was chosen before.
 */
function chooseFirst(): void {
  for (const choices of document.querySelectorAll('.pick > fieldset')) {
    const before = choices.querySelector<HTMLInputElement>('input:checked');
    const first = choices.querySelector('input');
    if (first) first.defaultChecked = true;
    if (before) before.checked = true;
  }
}

/** With less than this of what was chosen in the window, nothing seems to have happened */
const ENOUGH_PX = 140;

/** On a small phone what was chosen starts below the window: bring its beginning up, and no more: what was tapped is still there */
function showChosen(): void {
  document.querySelector<HTMLElement>('.places')?.addEventListener('click', (e) => {
    // With the arrow keys (detail 0) one goes past the choices: the page stays
    if (!(e.target instanceof HTMLInputElement) || e.detail === 0) return;
    const panel = document.getElementById(e.target.value);
    // Whole pixels: some browsers scroll by nothing less, and would stop short
    const missing = Math.ceil((panel?.getBoundingClientRect().top ?? 0) + ENOUGH_PX - window.innerHeight);
    if (missing > 0) window.scrollBy({ top: missing, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  });
}

export function startTabs(): void {
  // For phones, which can't install the extension: the address to open on a computer
  for (const el of document.querySelectorAll('[data-here]')) el.textContent = location.host + location.pathname;
  chooseFirst();
  pickFromAddress();
  window.addEventListener('hashchange', pickFromAddress);
  showChosen();
}
