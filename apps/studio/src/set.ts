import { createStudioRuntime } from './runtime.js';
import type { StudioPetKind } from './studio-pet.js';

/**
 * 空布景（set.html）：网页由 scripts/readme/pages.mjs 写进来，宠物用真实运行时，
 * scripts/render-readme.mjs 经 window.__set 编排它们，一帧一帧截下来。
 */
declare global {
  interface Window {
    __set?: {
      readonly runtime: ReturnType<typeof createStudioRuntime>;
      readonly start: (o: { pets: ReadonlyArray<StudioPetKind>; lang: string; scale: number }) => Promise<ReadonlyArray<string>>;
    };
  }
}

function open(): void {
  const runtime = createStudioRuntime();
  window.__set = {
    runtime,
    async start({ pets, lang, scale }) {
      await runtime.pawge.mount();
      await runtime.pawge.setLocale(lang);
      runtime.pawge.setScale(scale);
      // 自己不起意，只演点名的，每次拍出来才差不多
      runtime.pawge.setSkillFrequency('off');
      const slots: string[] = [];
      for (const kind of pets) {
        const slot = await runtime.addDummy(kind);
        if (slot !== null) slots.push(slot);
      }
      return slots;
    },
  };
}

open();
