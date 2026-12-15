// expect: pawge/no-toplevel-browser-globals
export const width = window.innerWidth;
export class Host extends HTMLElement {}
