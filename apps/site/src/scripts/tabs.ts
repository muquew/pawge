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

/** One click selects all of the code (user-select: all). With the keyboard on the block, so do Enter and the space bar */
function selectByKey(e: KeyboardEvent): void {
  if ((e.key !== 'Enter' && e.key !== ' ') || !(e.target instanceof Element) || !e.target.matches('.code pre')) return;
  e.preventDefault();
  getSelection()?.selectAllChildren(e.target);
}

export function startTabs(): void {
  // For phones, which can't install the extension: the address to open on a computer
  for (const el of document.querySelectorAll('[data-here]')) el.textContent = location.host + location.pathname;
  pickFromAddress();
  window.addEventListener('hashchange', pickFromAddress);
  document.addEventListener('keydown', selectByKey);
}
