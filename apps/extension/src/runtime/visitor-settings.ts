/**
 * 宠物菜单里的“设置”和小窗是同一份（蓝图 7.7 第 4 条）：在菜单里改的写回扩展设置，小窗跟着变；
 * 在小窗里改的经引导脚本送到这里，内核当场换上。谁最后改的，就听谁的。
 */
import type { PawgeRuntimeModules, VisitorSettings } from '@pawge/contracts';
import type { ExtStorageArea } from '../shared/ext-api.js';
import { sanitizeSettings, SETTINGS_KEY, withVisitorChange, type ExtensionSettings, type SiteVerdict } from '../shared/settings.js';

type VisitorSettingsModule = NonNullable<PawgeRuntimeModules['visitorSettings']>;

function visitorOf(settings: ExtensionSettings, verdict: SiteVerdict): VisitorSettings {
  return { muted: verdict.muted, skillFrequency: settings.skillFrequency, domEffects: settings.domEffects, skillNameBubble: settings.skillNameBubble };
}

export class SharedVisitorSettings implements VisitorSettingsModule {
  readonly #area: ExtStorageArea;
  readonly #host: string;
  readonly #listeners = new Set<(settings: VisitorSettings) => void>();
  #current: VisitorSettings;
  #chain: Promise<void> = Promise.resolve();

  constructor(area: ExtStorageArea, host: string, settings: ExtensionSettings, verdict: SiteVerdict) {
    this.#area = area;
    this.#host = host;
    this.#current = visitorOf(settings, verdict);
  }

  load(): Promise<VisitorSettings> {
    return Promise.resolve(this.#current);
  }

  /** 读出现存的那份，只改菜单里动过的几项；接连改几下时排着队写，后一下不会盖掉前一下 */
  save(change: VisitorSettings): Promise<void> {
    this.#current = { ...this.#current, ...change };
    const run = this.#chain.then(async () => {
      const stored = sanitizeSettings((await this.#area.get(SETTINGS_KEY))[SETTINGS_KEY]);
      await this.#area.set({ [SETTINGS_KEY]: withVisitorChange(stored, this.#host, change) });
    });
    this.#chain = run.catch(() => undefined);
    return run;
  }

  subscribe(onChange: (settings: VisitorSettings) => void): () => void {
    this.#listeners.add(onChange);
    return () => {
      this.#listeners.delete(onChange);
    };
  }

  /** 扩展设置变了（小窗里改的，或者菜单里改的写进去以后又传回来） */
  update(settings: ExtensionSettings, verdict: SiteVerdict): void {
    this.#current = visitorOf(settings, verdict);
    for (const fn of this.#listeners) fn(this.#current);
  }
}
