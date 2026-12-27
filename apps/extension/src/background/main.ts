/**
 * 扩展后台（Chromium 为 Service Worker，Firefox 为事件页，Safari 同 Chromium）：
 * 灵魂漫游调度、Popup 指令路由、引导脚本注册。后台随时可能被浏览器回收，状态都可由各页重新报到重建。
 */
import type { ExtApi, ExtPort } from '../shared/ext-api.js';
import { extApi } from '../shared/ext-api.js';
import { PORT_NAME, parseContentMessage, parsePopupRequest, type BackgroundMessage, type Edge, type PopupRequest, type TabStatusReply } from '../shared/protocol.js';
import { hostMatches, normalizeHost, SESSION_OFF_KEY } from '../shared/settings.js';
import { PresenceCoordinator } from './coordinator.js';
import { injectBoot, syncBootRegistration } from './registration.js';
import { CommandRouter } from './router.js';

async function edgeFor(api: ExtApi, from: { readonly tabId: number; readonly windowId: number }, to: { readonly tabId: number; readonly windowId: number }): Promise<Edge> {
  if (from.windowId !== to.windowId) {
    const [a, b] = await Promise.all([api.windows.get(from.windowId), api.windows.get(to.windowId)]);
    const ac = (a.left ?? 0) + (a.width ?? 0) / 2;
    const bc = (b.left ?? 0) + (b.width ?? 0) / 2;
    return bc < ac ? 'left' : 'right';
  }
  const [a, b] = await Promise.all([api.tabs.get(from.tabId), api.tabs.get(to.tabId)]);
  return b.index < a.index ? 'left' : 'right';
}

export function startBackground(api: ExtApi): void {
  const coordinator = new PresenceCoordinator({
    now: () => Date.now(),
    setTimer: (fn, ms) => setTimeout(fn, ms),
    clearTimer: (h) => {
      clearTimeout(h as ReturnType<typeof setTimeout>);
    },
    edgeFor: (from, to) => edgeFor(api, from, to),
  });
  const router = new CommandRouter(coordinator);
  const ports = new Map<number, ExtPort>();
  let sessionOff: string[] = [];
  const sessionArea = api.storage.session;
  const sessionReady = (sessionArea ? sessionArea.get(SESSION_OFF_KEY) : Promise.resolve({} as Record<string, unknown>))
    .then((r) => {
      const v = r[SESSION_OFF_KEY];
      if (Array.isArray(v)) sessionOff = v.filter((h): h is string => typeof h === 'string' && normalizeHost(h) === h);
    })
    .catch(() => undefined);

  const broadcast = (msg: BackgroundMessage): void => {
    for (const p of ports.values()) {
      try {
        p.postMessage(msg);
      } catch {
        // 端口刚断开
      }
    }
  };

  api.runtime.onConnect.addListener((port) => {
    const tab = port.sender?.tab;
    if (port.name !== PORT_NAME || tab?.id === undefined || port.sender?.frameId !== 0) {
      port.disconnect();
      return;
    }
    const tabId = tab.id;
    ports.get(tabId)?.disconnect();
    ports.set(tabId, port);
    coordinator.connect({
      tabId,
      windowId: tab.windowId,
      post: (msg) => {
        try {
          port.postMessage(msg);
        } catch {
          // 端口已断开，由 onDisconnect 收尾
        }
      },
    });
    if (tab.active) coordinator.tabActivated(tabId, tab.windowId);
    void sessionReady.then(() => {
      port.postMessage({ t: 'welcome', sessionOff } satisfies BackgroundMessage);
    });
    port.onMessage.addListener((raw) => {
      const msg = parseContentMessage(raw);
      if (!msg || ports.get(tabId) !== port) return;
      if (msg.t === 'reply') router.resolve(tabId, msg.id, msg.ok, msg.data);
      else coordinator.onMessage(tabId, msg);
    });
    port.onDisconnect.addListener(() => {
      if (ports.get(tabId) !== port) return;
      ports.delete(tabId);
      router.dropTab(tabId);
      coordinator.disconnect(tabId);
    });
  });

  api.tabs.onActivated.addListener(({ tabId, windowId }) => {
    coordinator.tabActivated(tabId, windowId);
  });
  api.tabs.onRemoved.addListener((tabId) => {
    coordinator.tabRemoved(tabId);
  });
  api.windows.onFocusChanged.addListener((windowId) => {
    coordinator.windowFocused(windowId === api.windows.WINDOW_ID_NONE ? null : windowId);
  });

  const handlePopup = async (req: PopupRequest): Promise<unknown> => {
    switch (req.op) {
      case 'tab-status': {
        const connected = coordinator.isConnected(req.tabId);
        const primary = coordinator.primaryTabId;
        const page = connected ? await router.ask(req.tabId, { c: 'status' }).catch(() => null) : null;
        return { connected, primary: primary === req.tabId, elsewhere: primary !== null && primary !== req.tabId, page: (page?.ok ? page.data : null) as TabStatusReply['page'] } satisfies TabStatusReply;
      }
      case 'command':
        return router.command(req.tabId, req.cmd);
      case 'summon': {
        if (!coordinator.isConnected(req.tabId)) {
          const ok = await injectBoot(api, req.tabId);
          return { ok, injected: true };
        }
        return { ok: coordinator.moveTo(req.tabId, 'request'), injected: false };
      }
      case 'session-off': {
        const host = normalizeHost(req.host);
        if (host === null) return { ok: false };
        await sessionReady;
        sessionOff = req.off ? [...new Set([...sessionOff, host])] : sessionOff.filter((h) => !hostMatches(host, h));
        await sessionArea?.set({ [SESSION_OFF_KEY]: sessionOff }).catch(() => undefined);
        broadcast({ t: 'welcome', sessionOff });
        return { ok: true };
      }
    }
  };

  api.runtime.onMessage.addListener((raw, sender, sendResponse) => {
    // 只接受本扩展自身发出的消息（网页的消息只能到 onMessageExternal，这里收不到）；内容脚本走端口，不发这类请求
    if (sender.id !== api.runtime.id) return undefined;
    const req = parsePopupRequest(raw);
    if (!req) return undefined;
    handlePopup(req).then(sendResponse, () => {
      sendResponse(null);
    });
    return true;
  });

  const resync = async (injectOpenTabs: boolean): Promise<void> => {
    const matches = await syncBootRegistration(api).catch(() => [] as string[]);
    if (!injectOpenTabs || matches.length === 0) return;
    // 刚授予主机权限：已打开的标签页补注入引导脚本（引导脚本自身去重）
    const tabs = await api.tabs.query({}).catch(() => []);
    for (const t of tabs) if (t.id !== undefined && !coordinator.isConnected(t.id)) void injectBoot(api, t.id);
  };
  api.permissions.onAdded.addListener(() => {
    void resync(true);
  });
  api.permissions.onRemoved.addListener(() => {
    void resync(false);
  });
  api.runtime.onInstalled.addListener(() => {
    void resync(false);
  });
  api.runtime.onStartup.addListener(() => {
    void resync(false);
  });
  void resync(false);
}

function boot(): void {
  const api = extApi();
  if (api) startBackground(api);
}

boot();
