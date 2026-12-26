/** 目录比它那一栏长时，正读到的那一条和栏边至少隔这么远：上一条、下一条也看得见 */
const ROOM_PX = 44;

/** 配置参考旁边的目录：读到哪一节，荧光笔就划到哪一条。没有脚本时目录照样能点 */
export function followReader(): void {
  const links = [...document.querySelectorAll<HTMLAnchorElement>('.doc-side a')];
  const heads = links.map((a) => document.getElementById(decodeURIComponent(a.hash.slice(1))));
  const side = document.querySelector('.doc-side');
  let shown: HTMLAnchorElement | undefined;
  /** 只滚目录自己：scrollIntoView 会连网页一起滚 */
  const keepInSight = (): void => {
    if (!side || !shown) return;
    const box = side.getBoundingClientRect();
    const at = shown.getBoundingClientRect();
    if (at.top < box.top + ROOM_PX) side.scrollTop -= box.top + ROOM_PX - at.top;
    else if (at.bottom > box.bottom - ROOM_PX) side.scrollTop += at.bottom - box.bottom + ROOM_PX;
  };
  const update = (): void => {
    const line = window.innerHeight * 0.3;
    const atEnd = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
    const at = atEnd ? links.length - 1 : heads.findLastIndex((h) => h !== null && h.getBoundingClientRect().top < line);
    const now = links[at];
    if (now === shown) return;
    shown?.removeAttribute('aria-current');
    now?.setAttribute('aria-current', 'true');
    shown = now;
    keepInSight();
  };
  document.addEventListener('scroll', update, { passive: true });
  window.addEventListener('resize', () => {
    update();
    keepInSight();
  }, { passive: true });
  update();
  // On a phone the list lies over the page: choosing from it, or tapping beside it, puts it away
  const list = document.querySelector<HTMLDetailsElement>('.doc-mobile-nav');
  document.addEventListener('click', ({ target }) => {
    if (list?.open === true && target instanceof Element && (target.closest('a') || !list.contains(target))) list.open = false;
  });
}
