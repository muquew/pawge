import type { PawgeOptions, StageChromeProvider } from '@pawge/contracts';
import { createDefaultChrome } from '@pawge/stage';

const CHROME_METHODS = ['mount', 'showBubble', 'hideBubble', 'openContextMenu', 'closeContextMenu', 'dispose'] as const;

/** chrome: false 时的浮层：什么都不渲染（站长自建界面，菜单项仍由内核组装，经 getStatus / 事件对接） */
export function createSilentChrome(): StageChromeProvider {
  return {
    mount: () => undefined,
    showBubble: () => undefined,
    hideBubble: () => undefined,
    openContextMenu: () => undefined,
    closeContextMenu: () => undefined,
    dispose: () => undefined,
  };
}

/**
 * 合成浮层（蓝图 3.2）：站长给出的方法逐个覆盖默认浮层，没给的沿用默认实现。
 * 默认浮层只在用到时创建，站长六个方法全给时不创建。
 */
export function composeChrome(option: PawgeOptions['chrome'], createDefault: () => StageChromeProvider = createDefaultChrome): StageChromeProvider {
  if (option === false) return createSilentChrome();
  const custom = option ?? {};
  const needsDefault = CHROME_METHODS.some((m) => custom[m] === undefined);
  const base = needsDefault ? createDefault() : null;
  const pick = <K extends (typeof CHROME_METHODS)[number]>(m: K): StageChromeProvider[K] => {
    const own = custom[m];
    if (own) return own.bind(custom) as StageChromeProvider[K];
    if (!base) throw new Error(`chrome.${m} missing`);
    return base[m].bind(base) as StageChromeProvider[K];
  };
  // 气泡跟随只在气泡也由同一方渲染时才有意义：站长自绘气泡就用站长的 moveBubble（没给则气泡不跟随）
  const move = custom.showBubble ? custom.moveBubble?.bind(custom) : base?.moveBubble?.bind(base);
  const at = custom.showBubble ? custom.bubbleAt?.bind(custom) : base?.bubbleAt?.bind(base);
  // 同理：菜单开没开着，只有画菜单的那一方知道
  const open = custom.openContextMenu ? custom.menuOpen?.bind(custom) : base?.menuOpen?.bind(base);
  return {
    mount: pick('mount'),
    showBubble: pick('showBubble'),
    hideBubble: pick('hideBubble'),
    ...(move ? { moveBubble: move } : {}),
    ...(at ? { bubbleAt: at } : {}),
    openContextMenu: pick('openContextMenu'),
    closeContextMenu: pick('closeContextMenu'),
    ...(open ? { menuOpen: open } : {}),
    dispose: pick('dispose'),
  };
}
