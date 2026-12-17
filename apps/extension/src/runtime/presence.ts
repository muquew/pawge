/**
 * 扩展跨站漫游后端（蓝图 6.2 第 2 条）：主权由后台统一调度，本适配器只是标签页这一端的执行者。
 * 后台经引导脚本的端口下发 grant / revoke / transfer-out，适配器据此通知内核；交接包逐字段重建后才交给内核。
 * 只依赖 runtime.Port（由引导脚本持有），Chromium、Firefox 与 Safari 三端一致。
 */
import type { PresenceAdapter, RoamingHandoffBundle, RoamingSlotHandoff } from '@pawge/contracts';
import { sanitizeSlot } from '@pawge/storage';

/** 菜单“叫它过来”的最小间隔（与网页后端一致；后台另有同样的间隔） */
export const REQUEST_INTERVAL_MS = 3000;
/** 移交回调（宠物走出边缘）的最长等待 */
const TRANSFER_OUT_TIMEOUT_MS = 3000;

export interface PresenceLink {
  /** 请后台把主权移到本页 */
  request(): void;
}

export function sanitizeBundle(raw: RoamingHandoffBundle | null): RoamingHandoffBundle | null {
  if (!raw) return null;
  const slots = (Array.isArray(raw.slots) ? raw.slots : []).map(sanitizeSlot).filter((s): s is RoamingSlotHandoff => s !== null);
  return slots.length > 0 ? { emittedAt: typeof raw.emittedAt === 'number' ? raw.emittedAt : Date.now(), slots } : null;
}

export class ExtensionRuntimePresenceAdapter implements PresenceAdapter {
  readonly #link: PresenceLink;
  readonly #now: () => number;
  readonly #change = new Set<(primary: boolean) => void>();
  readonly #out = new Set<(edge: 'left' | 'right') => Promise<RoamingHandoffBundle | null>>();
  readonly #in = new Set<(bundle: RoamingHandoffBundle) => void>();
  #primary: boolean;
  #lastRequestAt = -Infinity;
  #disposed = false;

  constructor(link: PresenceLink, opts: { readonly primary?: boolean | undefined; readonly now?: (() => number) | undefined } = {}) {
    this.#link = link;
    this.#primary = opts.primary ?? false;
    this.#now = opts.now ?? ((): number => performance.now());
  }

  get isPrimaryActive(): boolean {
    return this.#primary && !this.#disposed;
  }

  onPrimaryChange(cb: (primary: boolean) => void): () => void {
    this.#change.add(cb);
    return () => {
      this.#change.delete(cb);
    };
  }

  requestPrimary(): boolean {
    if (this.#disposed || this.#primary) return false;
    const now = this.#now();
    if (now - this.#lastRequestAt < REQUEST_INTERVAL_MS) return false;
    this.#lastRequestAt = now;
    this.#link.request();
    return true;
  }

  onTransferOut(cb: (edge: 'left' | 'right') => Promise<RoamingHandoffBundle | null>): () => void {
    this.#out.add(cb);
    return () => {
      this.#out.delete(cb);
    };
  }

  onTransferIn(cb: (bundle: RoamingHandoffBundle) => void): () => void {
    this.#in.add(cb);
    return () => {
      this.#in.delete(cb);
    };
  }

  /** 后台把主权交给本页（可附交接包）。已是主权页时同样通知一次：移交未成行，走出去的宠物原路走回 */
  grant(bundle: RoamingHandoffBundle | null): void {
    if (this.#disposed) return;
    this.#primary = true;
    for (const cb of [...this.#change]) cb(true);
    const clean = sanitizeBundle(bundle);
    if (clean) for (const cb of [...this.#in]) cb(clean);
  }

  revoke(): void {
    if (this.#disposed || !this.#primary) return;
    this.#primary = false;
    for (const cb of [...this.#change]) cb(false);
  }

  /** 后台请本页让宠物走出 edge 一侧并交回交接包；主权在 revoke 到达前仍在本页 */
  async transferOut(edge: 'left' | 'right'): Promise<RoamingHandoffBundle | null> {
    const cb = [...this.#out][0];
    if (this.#disposed || !this.#primary || !cb) return null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<null>((resolve) => {
      timer = setTimeout(() => {
        resolve(null);
      }, TRANSFER_OUT_TIMEOUT_MS);
    });
    try {
      return sanitizeBundle(await Promise.race([cb(edge).catch(() => null), timeout]));
    } finally {
      clearTimeout(timer);
    }
  }

  dispose(): void {
    this.#disposed = true;
    this.#change.clear();
    this.#out.clear();
    this.#in.clear();
  }
}
