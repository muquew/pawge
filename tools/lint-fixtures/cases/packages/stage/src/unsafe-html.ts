// expect: pawge/no-unsafe-html
export function bad(el: HTMLElement): void {
  el.innerHTML = '<b>x</b>';
  el.insertAdjacentHTML('beforeend', '<i>y</i>');
  document.write('z');
  // eslint-disable-next-line @typescript-eslint/no-implied-eval
  setTimeout('alert(1)', 0);
  // eslint-disable-next-line @typescript-eslint/no-implied-eval
  new Function('return 1');
}
