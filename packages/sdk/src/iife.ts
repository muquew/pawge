/**
 * 零配置单标签入口（蓝图 7.5）：`<script src=".../pawge.iife.js" data-pets="bookmark,chameleon" data-locale="zh" defer></script>`。
 * 只作为 IIFE 构建的入口（dist/pawge.iife.js），不在 ESM exports 中；官方宠物整包内联，不再发起任何请求。
 *
 * - 有 `data-pets` 时立即挂载；没有时只注册 `<pawge-companion>`，由页面上的元素决定何时出现。
 * - 页面级实例挂在 `window.Pawge.instance` 上，供站长调用 director、订阅事件；`window.Pawge.ready` 在挂载落定后兑现。
 */
import type { PawgeInstance } from '@pawge/contracts';
import { declarativeOptions } from './declarative.js';
import { definePawgeCompanion } from './element.js';
import { createPawge } from './create.js';
import { OFFICIAL_PETS } from './official.js';
import { acquirePawge, currentPawge } from './shared.js';

export interface PawgeGlobal {
  readonly version: string;
  /** data-pets 挂载的页面级实例；只用 <pawge-companion> 时在元素连接后才有 */
  readonly instance: PawgeInstance | null;
  readonly ready: Promise<PawgeInstance | null>;
  readonly createPawge: typeof createPawge;
  readonly officialPets: ReadonlyArray<string>;
}

declare const __PAWGE_VERSION__: string;

function boot(): void {
  const script = document.currentScript;
  const get = (name: string): string | null => (script instanceof HTMLScriptElement ? script.getAttribute(`data-${name}`) : null);
  definePawgeCompanion();
  let ready: Promise<PawgeInstance | null> = Promise.resolve(null);
  const old = get('pets') === null ? (get('pawge-pet') ?? get('pet')) : null;
  // 从 0.1.x 换过来、只改了脚本地址的页面：什么都不出现，得有人说一声
  if (old !== null) console.warn(`[Pawge] data-pawge-pet is from 0.1.x. Use data-pets="bookmark" instead: https://github.com/muquew/pawge/blob/main/docs/MIGRATING.md`);
  if (get('pets') !== null) {
    const { options } = declarativeOptions(get);
    const lease = acquirePawge(options, createPawge);
    ready = lease.instance.settled().then(() => lease.instance);
  }
  const api: PawgeGlobal = {
    version: typeof __PAWGE_VERSION__ === 'string' ? __PAWGE_VERSION__ : '0.0.0',
    get instance() {
      return currentPawge();
    },
    ready,
    createPawge,
    officialPets: Object.keys(OFFICIAL_PETS),
  };
  (window as unknown as { Pawge?: PawgeGlobal }).Pawge ??= api;
}

if (typeof document !== 'undefined') boot();
