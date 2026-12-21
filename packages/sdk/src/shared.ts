import type { PawgeInstance, PawgeOptions } from '@pawge/contracts';
import type { PawgeSdkInstance } from './handle.js';

/**
 * 框架封装与声明式接入共用的页面级实例（蓝图 7.5 挂载幂等、7.6 同页单舞台）。
 *
 * 同一页面上的所有 `usePawge` / `<PawgeCompanion>` / `use:pawge` / `<pawge-companion>` 共享一个实例：
 * 第一个取用者的选项生效，之后的取用者只增加引用计数；最后一个引用离开时真正卸载，
 * 卸载完成后再取用会按新的选项重新创建。React StrictMode 的“挂载 → 卸载 → 再挂载”只会得到一个舞台。
 */
export interface PawgeLease {
  readonly instance: PawgeSdkInstance;
  /** 归还引用；重复调用无副作用 */
  release(): void;
}

export type PawgeFactory = (options: PawgeOptions) => PawgeSdkInstance;

let current: PawgeSdkInstance | null = null;

export function acquirePawge(options: PawgeOptions, factory: PawgeFactory): PawgeLease {
  const instance = current ?? factory(options);
  current = instance;
  const giveBack = instance.retain();
  let released = false;
  return {
    instance,
    release() {
      if (released) return;
      released = true;
      giveBack();
      // 卸载落定后仍无人引用才忘掉它：StrictMode 的再挂载发生在落定之前，会沿用同一个实例
      void instance.settled().then(() => {
        if (current === instance && instance.refCount === 0) current = null;
      });
    },
  };
}

/** 当前页面级实例（没有任何取用者时为 null） */
export function currentPawge(): PawgeSdkInstance | null {
  return current;
}

/**
 * Options that can change on a live instance: the framework wrappers pass them through when their props change.
 * Everything else (pets, storage, stage settings) is read once, when the page-level instance is created.
 */
export type LiveOptions = Pick<PawgeOptions, 'muted' | 'domEffects' | 'scale' | 'skillFrequency' | 'locale'>;

/** Applies the live options that are set; returns nothing to await (setLocale settles on its own) */
export function applyLiveOptions(instance: PawgeInstance, options: LiveOptions | undefined): void {
  if (!options) return;
  if (options.muted !== undefined) instance.setMuted(options.muted);
  if (options.domEffects !== undefined) instance.setDomEffects(options.domEffects);
  if (options.scale !== undefined) instance.setScale(options.scale);
  if (options.skillFrequency !== undefined) instance.setSkillFrequency(options.skillFrequency);
  if (options.locale !== undefined) void instance.setLocale(options.locale).catch(() => undefined);
}

/** A stable key for the live options, so wrappers re-apply them only when one of them actually changed */
export function liveOptionsKey(options: LiveOptions | undefined): string {
  return options ? [options.muted, options.domEffects, options.scale, options.skillFrequency, options.locale].map(String).join('|') : '';
}
