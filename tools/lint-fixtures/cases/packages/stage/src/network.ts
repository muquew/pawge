// expect: pawge/no-network
export async function bad(): Promise<void> {
  await fetch('/x');
  new XMLHttpRequest();
  new WebSocket('wss://x');
  navigator.sendBeacon('/x');
  void document.cookie;
  void navigator.clipboard;
  await window.fetch('/y');
}
