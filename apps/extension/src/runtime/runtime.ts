/**
 * 扩展完整运行时（蓝图 7.7 第 2 条）：只在本标签页取得主权时由引导脚本经 `import(runtime.getURL(...))` 动态加载。
 * 失去主权后宠物停放（零开销）；持续一分钟没有拿回主权就整体卸载，十个标签页里只有一个承担完整运行时。
 */
import type { PawgeOptions, RoamingHandoffBundle } from '@pawge/contracts';
import { createPawgeWith, readHostEnv, type PawgeSdkInstance } from '@pawge/sdk';
import { OFFICIAL_PETS } from '@pawge/sdk/pets';
import { HANDSHAKE_EVENT } from '@pawge/stage';
import { KEY_PREFIX } from '@pawge/storage';
import type { ExtStorageArea } from '../shared/ext-api.js';
import type { PageStatus, TabCommand } from '../shared/protocol.js';
import type { ExtensionSettings, SiteVerdict } from '../shared/settings.js';
import { ExtensionStorageBackend } from '../shared/storage-backend.js';
import { createExtensionModules, type ExtensionModules } from './modules.js';
import type { PresenceLink } from './presence.js';
import { SharedVisitorSettings } from './visitor-settings.js';

/** 失去主权后多久卸载运行时 */
export const IDLE_UNLOAD_MS = 60_000;

export interface RuntimeContext {
  readonly storageArea: ExtStorageArea;
  /** 本页主机名：菜单里改设置时，要看本站另有没有规则 */
  readonly host: string;
  readonly link: PresenceLink;
  /** 站长舞台请扩展让位：引导脚本据此在本页静默让位 */
  readonly onEvicted: () => void;
}

export interface RuntimeController {
  readonly mounted: boolean;
  readonly primary: boolean;
  grant(bundle: RoamingHandoffBundle | null, settings: ExtensionSettings, verdict: SiteVerdict): Promise<void>;
  revoke(): void;
  transferOut(edge: 'left' | 'right'): Promise<RoamingHandoffBundle | null>;
  apply(settings: ExtensionSettings, verdict: SiteVerdict): Promise<void>;
  status(): Pick<PageStatus, 'muted' | 'domEffects' | 'slots'> & { readonly mounted: boolean; readonly primary: boolean; readonly onScreen: boolean; readonly hiddenBy: 'visitor' | 'app-page' | null };
  command(cmd: TabCommand): Promise<{ readonly ok: boolean; readonly data: unknown }>;
  stop(): Promise<void>;
}

/** 访客自己的设置（静音、活跃度、效果深度）不走这里，走 SharedVisitorSettings；这里只给本站的上限 */
function optionsFor(settings: ExtensionSettings, verdict: SiteVerdict): PawgeOptions {
  return {
    pets: settings.pets.map((n) => OFFICIAL_PETS[n]),
    domEffects: verdict.effectsCap,
    appPages: verdict.appPages,
    presenceMode: 'roaming',
    storage: 'auto',
    shadowMode: 'closed',
    allowIframe: false,
  };
}

/** 需要重建实例才能生效的设置（宠物组成与应用型页面处理） */
function structureKey(settings: ExtensionSettings, verdict: SiteVerdict): string {
  return `${settings.pets.join(',')}|${verdict.appPages}`;
}

class ExtensionRuntime implements RuntimeController {
  readonly #ctx: RuntimeContext;
  #instance: PawgeSdkInstance | null = null;
  #modules: ExtensionModules | null = null;
  #visitor: SharedVisitorSettings | null = null;
  #structure = '';
  /** 正在照新设置重建：建好以前，状态照重建前的说 */
  #before: ReturnType<RuntimeController['status']> | null = null;
  #primary = false;
  #idleTimer: ReturnType<typeof setTimeout> | null = null;
  #ac: AbortController | null = null;
  #chain: Promise<void> = Promise.resolve();

  constructor(ctx: RuntimeContext) {
    this.#ctx = ctx;
  }

  get mounted(): boolean {
    return this.#instance !== null;
  }

  get primary(): boolean {
    return this.#primary;
  }

  /** 挂载、卸载与设置应用串行执行，互不交错 */
  #serial(fn: () => Promise<void>): Promise<void> {
    const run = this.#chain.then(fn, fn);
    this.#chain = run.catch(() => undefined);
    return run;
  }

  grant(bundle: RoamingHandoffBundle | null, settings: ExtensionSettings, verdict: SiteVerdict): Promise<void> {
    this.#primary = true;
    this.#clearIdle();
    return this.#serial(async () => {
      if (!this.#instance) {
        await this.#start(settings, verdict, bundle);
        return;
      }
      this.#modules?.presence()?.grant(bundle);
    });
  }

  revoke(): void {
    this.#primary = false;
    this.#modules?.presence()?.revoke();
    this.#clearIdle();
    this.#idleTimer = setTimeout(() => {
      this.#idleTimer = null;
      if (!this.#primary) void this.stop();
    }, IDLE_UNLOAD_MS);
  }

  async transferOut(edge: 'left' | 'right'): Promise<RoamingHandoffBundle | null> {
    await this.#chain;
    return (await this.#modules?.presence()?.transferOut(edge)) ?? null;
  }

  apply(settings: ExtensionSettings, verdict: SiteVerdict): Promise<void> {
    return this.#serial(async () => {
      const inst = this.#instance;
      if (!inst) return;
      if (structureKey(settings, verdict) !== this.#structure) {
        // 宠物组成变了：以当前主权状态重建（宠物在原页面重新出生，记忆照常从扩展存储读回）
        // 访客点过“暂时隐藏”的，重建以后还藏着
        const { mounted, visible } = inst.getStatus();
        this.#before = this.status();
        try {
          await this.#teardown();
          await this.#start(settings, verdict, null, mounted && !visible);
        } finally {
          this.#before = null;
        }
        return;
      }
      inst.setDomEffects(verdict.effectsCap);
      this.#visitor?.update(settings, verdict);
      await this.#applyVariants(inst, settings);
    });
  }

  status(): ReturnType<RuntimeController['status']> {
    const inst = this.#instance;
    if (this.#before) return { ...this.#before, primary: this.#primary };
    if (!inst) return { mounted: false, primary: this.#primary, onScreen: false, hiddenBy: null, muted: null, domEffects: null, slots: [] };
    const s = inst.getStatus();
    return {
      mounted: s.mounted,
      primary: this.#primary,
      onScreen: s.slots.some((x) => x.onScreen),
      hiddenBy: !s.visible ? 'visitor' : s.appHidden ? 'app-page' : null,
      muted: s.muted,
      domEffects: s.domEffects,
      slots: s.slots.map((x) => ({ slotId: x.slotId, petId: x.petId, variant: x.variant, variants: x.variants })),
    };
  }

  async command(cmd: TabCommand): Promise<{ readonly ok: boolean; readonly data: unknown }> {
    if (cmd.c === 'unload') {
      if (!this.#primary) await this.stop();
      return { ok: true, data: null };
    }
    const inst = this.#instance;
    if (!inst) return { ok: false, data: 'no-runtime' };
    switch (cmd.c) {
      case 'status':
        return { ok: true, data: this.status() };
      case 'diagnostics':
        return { ok: true, data: inst.getDiagnostics() };
      case 'export':
        return { ok: true, data: await inst.exportMemory(cmd.petId) };
      case 'import':
        return { ok: await inst.importMemory(cmd.petId, cmd.json), data: null };
      case 'clear':
        await inst.clearMemory(cmd.petId ?? undefined);
        return { ok: true, data: null };
      case 'show':
        inst.setVisible(true);
        return { ok: true, data: null };
    }
  }

  stop(): Promise<void> {
    this.#primary = false;
    this.#clearIdle();
    return this.#serial(() => this.#teardown());
  }

  #clearIdle(): void {
    if (this.#idleTimer !== null) clearTimeout(this.#idleTimer);
    this.#idleTimer = null;
  }

  async #start(settings: ExtensionSettings, verdict: SiteVerdict, bundle: RoamingHandoffBundle | null, hidden = false): Promise<void> {
    const store = new ExtensionStorageBackend(this.#ctx.storageArea);
    const saved = await Promise.all(settings.pets.map(async (petId) => [petId, (await store.get(`${KEY_PREFIX}${petId}:state`).catch(() => null))?.updatedAt ?? 0] as const));
    const visitor = new SharedVisitorSettings(this.#ctx.storageArea, this.#ctx.host, settings, verdict);
    const modules = createExtensionModules({ storageArea: this.#ctx.storageArea, link: this.#ctx.link, primary: () => this.#primary, enterBundle: bundle, savedAt: new Map(saved), visitorSettings: visitor });
    const inst = createPawgeWith(modules, optionsFor(settings, verdict), readHostEnv());
    this.#modules = modules;
    this.#visitor = visitor;
    this.#instance = inst;
    this.#structure = structureKey(settings, verdict);
    this.#listenEvict(modules);
    const ready = new Promise<void>((resolve) => {
      const off = inst.on('ready', () => {
        off();
        resolve();
      });
    });
    await inst.mount();
    if (!inst.getStatus().mounted) {
      // 页面上已有站长舞台（在引导脚本握手之后才出现）：本页让位
      this.#instance = null;
      this.#modules = null;
      this.#visitor = null;
      this.#ac?.abort();
      this.#primary = false;
      this.#ctx.onEvicted();
      return;
    }
    if (hidden) inst.setVisible(false);
    await Promise.race([ready, new Promise((r) => setTimeout(r, 5000))]);
    await this.#applyVariants(inst, settings);
  }

  async #applyVariants(inst: PawgeSdkInstance, settings: ExtensionSettings): Promise<void> {
    for (const slot of inst.getStatus().slots) {
      const want = settings.variants[slot.petId as keyof ExtensionSettings['variants']];
      if (want && want !== slot.variant && slot.variants.includes(want)) {
        try {
          await inst.setVariant(slot.slotId, want);
        } catch {
          // 方案在本机不可用（如无 WebGL2）：内核已回退并记入诊断
        }
      }
    }
  }

  /** 站长舞台请扩展让位（第 7.6 节第 2 条）：同一次事件分发里撤下舞台，之后再异步卸载 */
  #listenEvict(modules: ExtensionModules): void {
    this.#ac?.abort();
    const ac = new AbortController();
    this.#ac = ac;
    document.addEventListener(HANDSHAKE_EVENT, (e) => {
      const detail = (e as CustomEvent<unknown>).detail;
      if (typeof detail !== 'string' || !detail.includes('"evict"')) return;
      let type: unknown;
      try {
        type = (JSON.parse(detail) as { type?: unknown }).type;
      } catch {
        return;
      }
      if (type !== 'evict') return;
      modules.stage()?.dispose();
      ac.abort();
      this.#primary = false;
      void this.stop();
      this.#ctx.onEvicted();
    }, { signal: ac.signal });
  }

  async #teardown(): Promise<void> {
    const inst = this.#instance;
    this.#instance = null;
    this.#modules = null;
    this.#visitor = null;
    this.#ac?.abort();
    this.#ac = null;
    if (inst) await inst.unmount();
  }
}

export function createRuntime(ctx: RuntimeContext): RuntimeController {
  return new ExtensionRuntime(ctx);
}
