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

/** One click selects all of the code (user-select: all). So does the button over it, which the keyboard can reach */
function selectByButton(): void {
  for (const button of document.querySelectorAll<HTMLButtonElement>('.select-all')) {
    button.disabled = false;
    button.addEventListener('click', () => {
      const code = button.closest('.code')?.querySelector('pre');
      if (code) getSelection()?.selectAllChildren(code);
    });
  }
}

/** Code that runs off the side of a narrow window scrolls with the arrow keys; where all of it shows, Tab passes it by */
function stopWhereItScrolls(): void {
  // Also told when its panel is opened: until then it has no size
  const sizes = new ResizeObserver((all) => {
    for (const { target } of all) {
      if (target.scrollWidth > target.clientWidth) target.setAttribute('tabindex', '0');
      else target.removeAttribute('tabindex');
    }
  });
  for (const code of document.querySelectorAll('.code pre')) sizes.observe(code);
}

export function startTabs(): void {
  // For phones, which can't install the extension: the address to open on a computer
  for (const el of document.querySelectorAll('[data-here]')) el.textContent = location.host + location.pathname;
  chooseFirst();
  pickFromAddress();
  window.addEventListener('hashchange', pickFromAddress);
  selectByButton();
  stopWhereItScrolls();
}
