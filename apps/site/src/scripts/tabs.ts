/** Links can point at one tab (`docs/start/#npm`): the panel's id is the radio button's value. Everything else about the tabs is CSS */
function pickFromAddress(): void {
  const id = decodeURIComponent(location.hash.slice(1));
  const radio = [...document.querySelectorAll<HTMLInputElement>('.tabs input')].find((r) => r.value === id);
  if (radio) radio.checked = true;
}

export function startTabs(): void {
  pickFromAddress();
  window.addEventListener('hashchange', pickFromAddress);
}
