/**
 * 扩展用到的浏览器 API 最小子集（蓝图 7.7）。Chromium 用 `chrome`，Firefox 与 Safari 用 `browser`，三者在 MV3 下都返回 Promise。
 *
 * 标签页类型刻意只声明 id / index / windowId / active：扩展代码不读 `url` / `title`（第 7.7 节第 1 条），
 * 类型层面就拿不到这两个字段，另有 Lint 规则 pawge/no-tab-url-title 兜底。
 */
export interface ExtEvent<F extends (...args: never[]) => unknown> {
  addListener(cb: F): void;
  removeListener(cb: F): void;
}

export interface ExtPort {
  readonly name: string;
  readonly sender?: { readonly tab?: ExtTab | undefined; readonly frameId?: number | undefined } | undefined;
  postMessage(msg: unknown): void;
  disconnect(): void;
  readonly onMessage: ExtEvent<(msg: unknown, port: ExtPort) => void>;
  readonly onDisconnect: ExtEvent<(port: ExtPort) => void>;
}

/** 只含扩展需要的字段，不含 url / title */
export interface ExtTab {
  readonly id?: number | undefined;
  readonly index: number;
  readonly windowId: number;
  readonly active: boolean;
}

export interface ExtWindow {
  readonly id?: number | undefined;
  readonly left?: number | undefined;
  readonly width?: number | undefined;
  readonly focused: boolean;
}

export interface ExtStorageArea {
  get(keys: string | ReadonlyArray<string> | null): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(keys: string | ReadonlyArray<string>): Promise<void>;
}

export interface ExtStorageChange {
  readonly oldValue?: unknown;
  readonly newValue?: unknown;
}

export interface RegisteredContentScript {
  readonly id: string;
  readonly js?: ReadonlyArray<string> | undefined;
  readonly matches?: ReadonlyArray<string> | undefined;
  readonly runAt?: 'document_idle' | 'document_end' | 'document_start' | undefined;
  readonly allFrames?: boolean | undefined;
  readonly persistAcrossSessions?: boolean | undefined;
}

export interface ExtApi {
  readonly runtime: {
    readonly id: string;
    getURL(path: string): string;
    connect(info: { readonly name: string }): ExtPort;
    sendMessage(msg: unknown): Promise<unknown>;
    readonly onConnect: ExtEvent<(port: ExtPort) => void>;
    readonly onMessage: ExtEvent<(msg: unknown, sender: { readonly tab?: ExtTab | undefined; readonly id?: string | undefined }, sendResponse: (r: unknown) => void) => boolean | undefined>;
    readonly onInstalled: ExtEvent<() => void>;
    readonly onStartup: ExtEvent<() => void>;
  };
  readonly storage: {
    readonly local: ExtStorageArea;
    readonly session?: ExtStorageArea | undefined;
    readonly onChanged: ExtEvent<(changes: Record<string, ExtStorageChange>, area: string) => void>;
  };
  readonly tabs: {
    get(tabId: number): Promise<ExtTab>;
    query(q: { readonly active?: boolean; readonly currentWindow?: boolean }): Promise<ReadonlyArray<ExtTab>>;
    sendMessage(tabId: number, msg: unknown): Promise<unknown>;
    readonly onActivated: ExtEvent<(info: { readonly tabId: number; readonly windowId: number }) => void>;
    readonly onRemoved: ExtEvent<(tabId: number) => void>;
  };
  readonly windows: {
    readonly WINDOW_ID_NONE: number;
    get(windowId: number): Promise<ExtWindow>;
    readonly onFocusChanged: ExtEvent<(windowId: number) => void>;
  };
  readonly permissions: {
    getAll(): Promise<{ readonly origins?: ReadonlyArray<string> | undefined }>;
    contains(p: { readonly origins: ReadonlyArray<string> }): Promise<boolean>;
    request(p: { readonly origins: ReadonlyArray<string> }): Promise<boolean>;
    remove(p: { readonly origins: ReadonlyArray<string> }): Promise<boolean>;
    readonly onAdded: ExtEvent<() => void>;
    readonly onRemoved: ExtEvent<() => void>;
  };
  readonly scripting: {
    executeScript(o: { readonly target: { readonly tabId: number }; readonly files: ReadonlyArray<string> }): Promise<unknown>;
    registerContentScripts(scripts: ReadonlyArray<RegisteredContentScript>): Promise<void>;
    updateContentScripts(scripts: ReadonlyArray<RegisteredContentScript>): Promise<void>;
    unregisterContentScripts(filter?: { readonly ids: ReadonlyArray<string> }): Promise<void>;
    getRegisteredContentScripts(filter?: { readonly ids: ReadonlyArray<string> }): Promise<ReadonlyArray<RegisteredContentScript>>;
  };
}

/** 取当前环境的扩展 API；不在扩展上下文中时返回 null（函数体内才读全局，模块顶层不碰浏览器全局） */
export function extApi(): ExtApi | null {
  const g = globalThis as { browser?: unknown; chrome?: unknown };
  const api = (g.browser ?? g.chrome) as Partial<ExtApi> | undefined;
  return api?.runtime?.id ? (api as ExtApi) : null;
}
