// expect: pawge/no-host-content-read
export function bad(input: HTMLInputElement, el: Element, node: Node, r: Range, s: Selection): string {
  return input.value + (el.textContent ?? '') + (el as HTMLElement).innerText + el.innerHTML + String(node.nodeValue) + r.toString() + s.toString();
}
