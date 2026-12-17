/** 试验场（蓝图 9.5）：原生 <dialog> 与自定义高 z-index 弹窗的开合；无 JS 时两个按钮保持隐藏 */
export function startPlayground(): void {
  // 静音视频允许自动播放；个别浏览器设置会拦下 autoplay 属性，这里再请求一次，被拒就保留播放按钮给访客
  const video = document.getElementById('pg-video');
  if (video instanceof HTMLVideoElement && video.paused) void video.play().catch(() => undefined);
  const openDialog = document.getElementById('open-dialog');
  const dialog = document.getElementById('pg-dialog');
  const openModal = document.getElementById('open-modal');
  const modal = document.getElementById('pg-modal');
  if (openDialog instanceof HTMLButtonElement && dialog instanceof HTMLDialogElement) {
    openDialog.hidden = false;
    openDialog.addEventListener('click', () => {
      dialog.showModal();
    });
    dialog.querySelector('[data-close]')?.addEventListener('click', () => {
      dialog.close();
    });
  }
  if (openModal instanceof HTMLButtonElement && modal instanceof HTMLElement) {
    openModal.hidden = false;
    const close = (): void => {
      modal.hidden = true;
      openModal.focus();
    };
    openModal.addEventListener('click', () => {
      modal.hidden = false;
      modal.querySelector<HTMLElement>('[data-close]')?.focus();
    });
    modal.querySelector('[data-close]')?.addEventListener('click', close);
    modal.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') close();
      if (e.key === 'Tab') {
        // 弹窗里只有一个可聚焦元素：焦点留在弹窗内
        e.preventDefault();
        modal.querySelector<HTMLElement>('[data-close]')?.focus();
      }
    });
  }
}
