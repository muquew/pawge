// expect: none
export const hasDom = typeof document !== 'undefined';
export function later(): number {
  return window.innerWidth;
}
export class Lazy {
  readonly w = document.body.clientWidth;
  measure(el: HTMLElement): number {
    return el.getBoundingClientRect().width;
  }
}
