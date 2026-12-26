/** 配置参考旁边的目录：读到哪一节，荧光笔就划到哪一条。没有脚本时目录照样能点 */
export function followReader(): void {
  const links = [...document.querySelectorAll<HTMLAnchorElement>('.doc-side a')];
  const heads = links.map((a) => document.getElementById(decodeURIComponent(a.hash.slice(1))));
  let shown: HTMLAnchorElement | undefined;
  const update = (): void => {
    const line = window.innerHeight * 0.3;
    const atEnd = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
    const at = atEnd ? links.length - 1 : heads.findLastIndex((h) => h !== null && h.getBoundingClientRect().top < line);
    const now = links[at];
    if (now === shown) return;
    shown?.removeAttribute('aria-current');
    now?.setAttribute('aria-current', 'true');
    shown = now;
  };
  document.addEventListener('scroll', update, { passive: true });
  window.addEventListener('resize', update, { passive: true });
  update();
  // On a phone the list lies over the page: choosing from it, or tapping beside it, puts it away
  const list = document.querySelector<HTMLDetailsElement>('.doc-mobile-nav');
  document.addEventListener('click', ({ target }) => {
    if (list?.open === true && target instanceof Element && (target.closest('a') || !list.contains(target))) list.open = false;
  });
}
