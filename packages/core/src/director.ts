import type { PawgeDirector } from '@pawge/contracts';
import type { PawgeKernel } from './kernel.js';

/**
 * 宿主协同（蓝图 7.4）：站长的编排一律经内核校验后转成 PetDirectorCommand，宠物返回是否接受。
 * castSkill 按用户点播（origin: 'user'）处理：不受频率与静默时机限制；技能冷却只隔开几秒（排队演），仍受配额与安全约束。
 */
export function createDirector(kernel: PawgeKernel): PawgeDirector {
  return {
    goToElement(selectorOrEl, opts) {
      const slot = kernel.slotFor(opts?.slotId);
      if (!slot) return false;
      const id = kernel.registerTarget(selectorOrEl);
      if (id === null) return false;
      return kernel.command(slot, { type: 'goToPlatform', targetId: id });
    },
    castSkill(skillId, opts) {
      const slot = kernel.slotFor(opts?.slotId);
      if (!slot) return false;
      if (slot.verdict?.allowSkills === false) return false;
      const skills = kernel.skillsOf(slot).filter((s) => s.trigger !== 'auto');
      const meta = skillId === undefined ? skills.find((s) => s.signature === true) ?? skills[0] : skills.find((s) => s.id === skillId);
      if (!meta) return false;
      let targetId = null;
      if (opts?.target !== undefined) {
        targetId = kernel.registerTarget(opts.target);
        if (targetId === null) return false;
      }
      return kernel.command(slot, { type: 'castSkill', skillId: meta.id, targetId: targetId ?? undefined, origin: 'user' });
    },
    say(textOrKey, opts) {
      const slot = kernel.slotFor(opts?.slotId);
      if (!slot) return;
      const accepted = kernel.command(slot, { type: 'say', textOrKey, durationMs: opts?.durationMs, expression: opts?.expression });
      const text = kernel.translateForSlot(slot, textOrKey);
      if (!accepted) {
        // 宠物不处理时由内核在它头顶显示气泡，保证站长的话一定被看到
        const b = slot.bounds;
        kernel.showBubble(slot, b ? b.x + b.width / 2 : slot.state.x, b ? b.y : slot.state.y, text, undefined, opts?.durationMs ?? 3200);
      }
      if (opts?.announce === true) kernel.announce(text);
    },
    emitCue(cueId, target) {
      const targetId = target === undefined ? null : kernel.registerTarget(target);
      for (const slot of kernel.liveSlots()) kernel.command(slot, { type: 'hostCue', cueId, targetId });
    },
  };
}
