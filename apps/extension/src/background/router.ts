/**
 * Popup 指令路由：后台把指令经端口转给标签页并等待回复。
 * 记忆与诊断类指令交给持有主权（运行时在跑）的标签页；本页状态类指令交给 Popup 所在的标签页。
 */
import type { TabCommand } from '../shared/protocol.js';
import type { PresenceCoordinator } from './coordinator.js';

export const COMMAND_TIMEOUT_MS = 5000;
/** 改记忆以前，等别的标签页卸掉旧记忆的上限：睡着的标签页答不上话，指令留在它的端口里，醒来先照办 */
const UNLOAD_TIMEOUT_MS = 1000;

export interface CommandResult {
  readonly ok: boolean;
  readonly data: unknown;
  /** 实际执行指令的标签页；没有可执行的标签页时为 null（Popup 自行处理，如直接读写扩展存储） */
  readonly tabId: number | null;
}

interface Pending {
  readonly tabId: number;
  readonly resolve: (r: { readonly ok: boolean; readonly data: unknown }) => void;
  readonly timer: ReturnType<typeof setTimeout>;
}

export class CommandRouter {
  readonly #coordinator: PresenceCoordinator;
  readonly #pending = new Map<number, Pending>();
  #nextId = 1;

  constructor(coordinator: PresenceCoordinator) {
    this.#coordinator = coordinator;
  }

  ask(tabId: number, cmd: TabCommand, timeoutMs = COMMAND_TIMEOUT_MS): Promise<{ readonly ok: boolean; readonly data: unknown }> {
    const ep = this.#coordinator.endpointOf(tabId);
    if (!ep) return Promise.reject(new Error('tab not connected'));
    const id = this.#nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#pending.delete(id);
        reject(new Error('timeout'));
      }, timeoutMs);
      this.#pending.set(id, { tabId, resolve, timer });
      ep.post({ t: 'cmd', id, cmd });
    });
  }

  /** 记忆只交给主权页（宠物正在那里生活），没有就还给 Popup 自己改存储；诊断没有主权页时问 Popup 所在页；状态和“出来”只问 Popup 所在页 */
  async command(tabId: number, cmd: TabCommand): Promise<CommandResult> {
    const rewrites = cmd.c === 'import' || cmd.c === 'clear';
    if (rewrites) await this.#unloadOthers();
    const primary = this.#coordinator.primaryTabId;
    const here = this.#coordinator.isConnected(tabId) ? tabId : null;
    const target = cmd.c === 'status' || cmd.c === 'show' ? tabId : cmd.c === 'diagnostics' ? primary ?? here : primary;
    if (target === null) return { ok: false, data: 'no-runtime', tabId: null };
    try {
      const r = await this.ask(target, cmd);
      // 那一页连着，但是没有宠物在跑（在这个网站关掉了、网站有自己的宠物）：什么都没做，交还给 Popup 自己处理
      return { ...r, tabId: !r.ok && r.data === 'no-runtime' ? null : target };
    } catch {
      // 那一页半天没答话，但是宠物还在那儿：Popup 这时自己去改存储，等它缓过来又会被旧的盖掉
      return rewrites ? { ok: false, data: 'timeout', tabId: target } : { ok: false, data: 'no-runtime', tabId: null };
    }
  }

  /** 宠物刚离开的标签页还停放着一份，记得的是旧记忆，宠物一回去就会把刚改好的盖掉：先让它们卸掉，回去时重新读 */
  async #unloadOthers(): Promise<void> {
    // 等的时候宠物可能换了一页：刚离开的那一页也得卸，再来一遍
    for (let round = 0; round < 3; round++) {
      const keep = this.#coordinator.primaryTabId;
      await Promise.allSettled(this.#coordinator.connectedTabIds.filter((id) => id !== keep).map((id) => this.ask(id, { c: 'unload' }, UNLOAD_TIMEOUT_MS)));
      if (this.#coordinator.primaryTabId === keep) return;
    }
  }

  resolve(tabId: number, id: number, ok: boolean, data: unknown): void {
    const p = this.#pending.get(id);
    if (p?.tabId !== tabId) return;
    clearTimeout(p.timer);
    this.#pending.delete(id);
    p.resolve({ ok, data });
  }

  dropTab(tabId: number): void {
    for (const [id, p] of this.#pending) {
      if (p.tabId !== tabId) continue;
      clearTimeout(p.timer);
      this.#pending.delete(id);
      p.resolve({ ok: false, data: 'disconnected' });
    }
  }
}
