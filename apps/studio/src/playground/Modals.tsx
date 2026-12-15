import type { JSX } from 'react';
import { useRef, useState } from 'react';

/** 原生 <dialog>（#top-layer）与自定义高 z-index 弹窗（蓝图 3.4 第 1 条） */
export function Modals(): JSX.Element {
  const dialog = useRef<HTMLDialogElement>(null);
  const [custom, setCustom] = useState(false);
  return (
    <section id="pg-modals" className="pg-section">
      <h2>两类弹窗</h2>
      <div className="row">
        <button type="button" id="pg-open-dialog" onClick={() => dialog.current?.showModal()}>
          打开原生 dialog
        </button>
        <button type="button" id="pg-open-custom" onClick={() => setCustom(true)}>
          打开自定义弹窗
        </button>
      </div>
      <dialog ref={dialog} id="pg-dialog">
        <p>原生模态位于 #top-layer，压在一切 z-index 之上。</p>
        <button type="button" id="pg-close-dialog" onClick={() => dialog.current?.close()}>
          关闭
        </button>
      </dialog>
      {custom && (
        <div className="pg-custom-root" id="pg-custom-root">
          <div className="pg-custom-mask">
            <div role="dialog" aria-modal="true" className="pg-custom-dialog" id="pg-custom-dialog">
              <p>自定义弹窗：根层叠上下文 z-index 1000，舞台应退到它的黑幕后面。</p>
              <button type="button" id="pg-close-custom" onClick={() => setCustom(false)}>
                关闭
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
