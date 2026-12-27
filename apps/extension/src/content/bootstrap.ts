/**
 * 引导脚本（蓝图 7.6、7.7 第 2 条）：每个标签页只注入这一个极小的脚本——判断站点规则、与站长舞台握手、
 * 经端口接收漫游主权；本页拿到主权时才动态加载完整运行时。
 *
 * 只用内容脚本可用的 runtime 与 storage 两组 API；不读标签页对象，本页主机名直接取自 location.hostname。
 */
import type { RoamingHandoffBundle } from '@pawge/contracts';
import { extApi, type ExtApi, type ExtPort } from '../shared/ext-api.js';
import { PORT_NAME, parseBackgroundMessage, type BackgroundMessage, type ContentMessage, type Edge, type PageStatus, type TabCommand } from '../shared/protocol.js';
import { sanitizeSettings, SETTINGS_KEY, siteVerdict, type ExtensionSettings, type SiteVerdict } from '../shared/settings.js';
import type * as RuntimeNs from '../runtime/runtime.js';
import type { RuntimeController } from '../runtime/runtime.js';
import { askExistingStage, hasExistingStage, metaOff } from './page.js';

export const RUNTIME_FILE = 'runtime/runtime.js';
/** 后台重启时重新连接的退避上限 */
const RECONNECT_MAX_MS = 5000;

type RuntimeModule = typeof RuntimeNs;

interface BootState {
  settings: ExtensionSettings;
  sessionOff: ReadonlyArray<string>;
  verdict: SiteVerdict;
  /** 让位给站长宠物（页面已有站长舞台，或站长舞台后到并请扩展让位） */
  yielded: boolean;
  /** 本页正参与漫游（已向后台报到） */
  joined: boolean;
  runtime: RuntimeController | null;
  loading: Promise<RuntimeController | null> | null;
  /** 刚拿到主权、运行时还在加载：随它来的交接包。加载好以前主权又走了，就原样转交出去，这一次不算数 */
  arriving: { readonly bundle: RoamingHandoffBundle | null } | null;
  port: ExtPort | null;
  reconnectDelay: number;
}

class Bootstrap {
  readonly #api: ExtApi;
  readonly #s: BootState;

  constructor(api: ExtApi, settings: ExtensionSettings) {
    this.#api = api;
    this.#s = { settings, sessionOff: [], verdict: this.#verdictFor(settings, []), yielded: false, joined: false, runtime: null, loading: null, arriving: null, port: null, reconnectDelay: 100 };
  }

  #verdictFor(settings: ExtensionSettings, sessionOff: ReadonlyArray<string>): SiteVerdict {
    return siteVerdict(settings, { host: location.hostname, topFrame: true, metaOff: metaOff(document), sessionOff });
  }

  async start(): Promise<void> {
    // 站长 SDK 优先（第 7.6 节第 2 条）：页面已有站长舞台时询问它；1.0 的站长舞台不接收访客宠物，扩展在本页静默让位
    if (hasExistingStage(document)) {
      const reply = await askExistingStage(document, 300);
      if (reply?.guestPets !== true) this.#s.yielded = true;
    }
    this.#api.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local' || !(SETTINGS_KEY in changes)) return;
      this.#s.settings = sanitizeSettings(changes[SETTINGS_KEY].newValue);
      this.#reevaluate();
    });
    const report = (): void => {
      this.#send({ t: 'visibility', visible: document.visibilityState === 'visible', focused: document.hasFocus() });
    };
    document.addEventListener('visibilitychange', report);
    window.addEventListener('focus', report);
    window.addEventListener('blur', report);
    // 往返缓存友好：打开的扩展端口会让页面失去往返缓存资格，pagehide 时断开，pageshow 时重连
    window.addEventListener('pagehide', () => {
      this.#disconnect();
    });
    window.addEventListener('pageshow', (e) => {
      // 停在缓存里的宠物记得的是离开时的事，这期间记忆可能清零、导入过：先卸掉，和新打开的网页一样报到
      if (e.persisted) void this.#forget().then(() => {
        this.#connect();
      });
    });
    this.#connect();
  }

  #connect(): void {
    if (this.#s.port) return;
    let port: ExtPort;
    try {
      port = this.#api.runtime.connect({ name: PORT_NAME });
    } catch {
      return; // 扩展已被停用或更新：旧页面上的引导脚本就此停止
    }
    this.#s.port = port;
    this.#s.joined = false;
    port.onMessage.addListener((raw) => {
      const msg = parseBackgroundMessage(raw);
      if (msg) void this.#onMessage(msg);
    });
    port.onDisconnect.addListener(() => {
      if (this.#s.port !== port) return;
      this.#s.port = null;
      this.#s.joined = false;
      // 断开期间收不到后台的“卸掉旧记忆”：宠物不在本页的，停放着的那份现在就卸
      if (!this.#s.runtime?.primary) void this.#forget();
      // 后台被浏览器回收：退避后重连，主权页带着认领标记报到
      const delay = this.#s.reconnectDelay;
      this.#s.reconnectDelay = Math.min(RECONNECT_MAX_MS, delay * 2);
      setTimeout(() => {
        if (document.visibilityState !== 'hidden' || this.#s.runtime?.primary) this.#connect();
        else document.addEventListener('visibilitychange', () => { this.#connect(); }, { once: true });
      }, delay);
    });
  }

  #disconnect(): void {
    const port = this.#s.port;
    this.#s.port = null;
    this.#s.joined = false;
    port?.disconnect();
  }

  /** 卸掉本页的运行时，不写回它记得的东西 */
  async #forget(): Promise<void> {
    this.#s.arriving = null;
    this.#s.runtime?.revoke();
    await this.#s.runtime?.stop();
  }

  #send(msg: ContentMessage): void {
    try {
      this.#s.port?.postMessage(msg);
    } catch {
      // 端口刚断开，onDisconnect 负责重连
    }
  }

  get #participating(): boolean {
    return this.#s.verdict.enabled && !this.#s.yielded;
  }

  #reevaluate(): void {
    this.#s.verdict = this.#verdictFor(this.#s.settings, this.#s.sessionOff);
    if (this.#participating) {
      if (!this.#s.joined) {
        this.#s.joined = true;
        this.#send({ t: 'hello', visible: document.visibilityState === 'visible', focused: document.hasFocus(), claim: this.#s.runtime?.primary === true });
      }
      void this.#s.runtime?.apply(this.#s.settings, this.#s.verdict);
      return;
    }
    if (this.#s.joined) {
      this.#s.joined = false;
      this.#send({ t: 'leave' });
    }
    this.#s.arriving = null;
    void this.#s.runtime?.stop();
  }

  async #onMessage(msg: BackgroundMessage): Promise<void> {
    switch (msg.t) {
      case 'welcome':
        this.#s.reconnectDelay = 100;
        this.#s.sessionOff = msg.sessionOff;
        this.#reevaluate();
        return;
      case 'grant': {
        if (!this.#participating) return;
        const arriving = { bundle: msg.bundle };
        this.#s.arriving = arriving;
        const rt = await this.#loadRuntime();
        if (this.#s.arriving !== arriving) return;
        this.#s.arriving = null;
        await rt?.grant(msg.bundle, this.#s.settings, this.#s.verdict);
        return;
      }
      case 'revoke':
        this.#s.arriving = null;
        this.#s.runtime?.revoke();
        return;
      case 'transfer-out': {
        if (this.#s.arriving) {
          const passing = this.#s.arriving.bundle;
          this.#s.arriving = null;
          this.#send({ t: 'out-done', id: msg.id, bundle: passing && turnAround(passing, msg.edge) });
          return;
        }
        const bundle: RoamingHandoffBundle | null = (await this.#s.runtime?.transferOut(msg.edge)) ?? null;
        this.#send({ t: 'out-done', id: msg.id, bundle });
        return;
      }
      case 'cmd': {
        const r = await this.#command(msg.cmd).catch(() => ({ ok: false, data: 'failed' }));
        this.#send({ t: 'reply', id: msg.id, ok: r.ok, data: r.data });
        return;
      }
    }
  }

  async #command(cmd: TabCommand): Promise<{ readonly ok: boolean; readonly data: unknown }> {
    if (cmd.c === 'status') return { ok: true, data: this.#pageStatus() };
    const rt = this.#s.runtime;
    if (!rt || (!rt.mounted && cmd.c !== 'unload')) return { ok: false, data: 'no-runtime' };
    return rt.command(cmd);
  }

  #pageStatus(): PageStatus {
    const rt = this.#s.runtime?.status();
    const v = this.#s.verdict;
    const hiddenBy = rt?.mounted && rt.primary ? rt.hiddenBy : null;
    const state: PageStatus['state'] = this.#s.yielded ? 'yielded' : !v.enabled ? 'off' : !rt?.mounted ? 'idle' : !rt.primary ? 'elsewhere' : hiddenBy ? 'hidden' : rt.onScreen ? 'running' : 'offscreen';
    return { host: location.hostname, state, reason: this.#s.yielded ? 'site-pet' : hiddenBy ?? v.reason, muted: rt?.muted ?? null, domEffects: rt?.domEffects ?? null, slots: rt?.slots ?? [] };
  }

  #loadRuntime(): Promise<RuntimeController | null> {
    if (this.#s.runtime) return Promise.resolve(this.#s.runtime);
    this.#s.loading ??= (import(/* @vite-ignore */ this.#api.runtime.getURL(RUNTIME_FILE)) as Promise<RuntimeModule>)
      .then((mod) => {
        const rt = mod.createRuntime({
          storageArea: this.#api.storage.local,
          host: location.hostname,
          link: {
            request: () => {
              this.#send({ t: 'request' });
            },
          },
          onEvicted: () => {
            this.#s.yielded = true;
            this.#reevaluate();
          },
        });
        this.#s.runtime = rt;
        return rt;
      })
      .catch(() => {
        this.#s.loading = null;
        return null;
      });
    return this.#s.loading;
  }
}

/** 宠物没来得及露面就又要去别处：从哪边离开本页，就从对面那边进下一页 */
function turnAround(bundle: RoamingHandoffBundle, out: Edge): RoamingHandoffBundle {
  const enterEdge = out === 'left' ? 'right' : 'left';
  return { ...bundle, slots: bundle.slots.map((s) => ({ ...s, enterEdge, vxSign: enterEdge === 'left' ? 1 : -1 })) };
}

async function boot(): Promise<void> {
  const g = globalThis as { __pawgeExtensionBoot?: true };
  if (g.__pawgeExtensionBoot) return; // 注册的脚本与 Popup 单次注入可能先后到达
  g.__pawgeExtensionBoot = true;
  if (window.top !== window) return; // iframe 内不重复（第 7.6 节第 3 条）
  const api = extApi();
  if (!api) return;
  const got = await api.storage.local.get(SETTINGS_KEY).catch((): Record<string, unknown> => ({}));
  await new Bootstrap(api, sanitizeSettings(got[SETTINGS_KEY])).start();
}

void boot();
