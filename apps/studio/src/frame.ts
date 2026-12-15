import './frame.css';

/** 子框架只统计自己收到的指针事件，供端到端用例断言“拖拽穿越时子框架收不到事件” */
function start(): void {
  const out = document.getElementById('frame-count');
  let n = 0;
  const bump = (): void => {
    n++;
    if (out) out.textContent = String(n);
  };
  for (const type of ['pointerdown', 'pointermove', 'pointerup'] as const) document.addEventListener(type, bump, { passive: true });
}

start();
