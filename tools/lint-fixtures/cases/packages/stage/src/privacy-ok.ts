// expect: none
export function fine(el: HTMLElement, it: Iterator<number>, m: Map<string, { value: number }>): number {
  el.textContent = 'pawge';
  const step = it.next();
  const entry = m.get('a');
  return (step.done === true ? 0 : step.value) + (entry?.value ?? 0);
}
