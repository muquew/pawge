// expect: pawge/no-unload
export function bad(): void {
  window.addEventListener('beforeunload', () => undefined);
  addEventListener('unload', () => undefined);
  window.onunload = null;
}
