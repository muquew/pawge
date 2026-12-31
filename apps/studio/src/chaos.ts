/**
 * 混沌故障注入器（蓝图 9.2 第 5 条、实施计划 P2.4 阶段 2 准出）：
 * 在 React 每秒 20 次重渲染的标题上连续施放深度抠字，同时随机点击、Ctrl+C 复制、拎起打断，可选注入帧异常。
 * 统计每次复制的完整性、框架报错与沙箱自检问题。
 */
import type { FaultablePet, SkillLogEntry, StudioRuntime } from './runtime.js';
import { CHAOS_SKILL_ID } from './studio-pet.js';

export interface ChaosOptions {
  readonly runs: number;
  readonly slotId?: string | undefined;
  readonly targetSelector?: string | undefined;
  /** 点播的技能（缺省为灰盒的混沌抠字技能；浸泡时换成旗舰宠物自己的深度技能） */
  readonly skillId?: string | undefined;
  /** 每次技能期间随机动作的间隔（毫秒） */
  readonly actionEveryMs?: number | undefined;
  /** 每 N 次技能注入一次帧异常（0 表示不注入）；同一 3s 窗口内不超过两次，避免熔断卸载 */
  readonly faultEvery?: number | undefined;
  readonly signal?: AbortSignal | undefined;
  readonly onProgress?: ((s: ChaosStats) => void) | undefined;
}

export interface ChaosStats {
  runs: number;
  started: number;
  completed: number;
  aborted: number;
  timeouts: number;
  copies: number;
  copyMismatches: number;
  clicks: number;
  interrupts: number;
  faults: number;
  /** 页面级错误（含 React 报错）与未处理的 Promise 拒绝 */
  frameworkErrors: string[];
  sandboxIssues: string[];
}

export const CHAOS_TARGET = '#pg-chaos-title';

function rand(n: number): number {
  return Math.floor(Math.random() * n);
}

/** 选中标题全部文字并以复制命令复制：复制事件里读到的文字必须与原文逐字相同 */
function copyCheck(el: Element): boolean {
  const sel = document.getSelection();
  if (!sel) return true;
  const range = document.createRange();
  range.selectNodeContents(el);
  sel.removeAllRanges();
  sel.addRange(range);
  const expected = el.textContent;
  const box: { copied: string | null } = { copied: null };
  const onCopy = (): void => {
    box.copied = document.getSelection()?.toString() ?? null;
  };
  document.addEventListener('copy', onCopy, { once: true });
  // eslint-disable-next-line @typescript-eslint/no-deprecated -- 页面脚本没有别的方式同步触发复制
  document.execCommand('copy');
  document.removeEventListener('copy', onCopy);
  sel.removeAllRanges();
  // 个别引擎在无用户激活时不派发 copy：退回比较选区文字
  return (box.copied ?? range.toString()) === expected;
}

/** 在一个可见的卡片上派发一次指针按下 + 点击（与真实用户点击走同一条抢占路径） */
function randomClick(): void {
  const cards = [...document.querySelectorAll<HTMLElement>('.pg-card, .pg-chaos-zone p')];
  const el = cards[rand(cards.length)];
  if (!el) return;
  const r = el.getBoundingClientRect();
  const x = r.x + r.width * Math.random();
  const y = r.y + r.height * Math.random();
  const init = { bubbles: true, composed: true, clientX: x, clientY: y };
  el.dispatchEvent(new PointerEvent('pointerdown', { ...init, pointerId: 7, isPrimary: true }));
  el.dispatchEvent(new PointerEvent('pointerup', { ...init, pointerId: 7, isPrimary: true }));
  el.dispatchEvent(new MouseEvent('click', init));
}

/** 脚正踩在这个元素的上沿上 */
function standsOn(pet: FaultablePet | undefined, el: Element): boolean {
  const b = pet?.getBounds?.();
  if (!b) return false;
  const r = el.getBoundingClientRect();
  const x = b.x + b.width / 2;
  return Math.abs(b.y + b.height - r.top) < 4 && x > r.left && x < r.right;
}

/** 标题旁边空着的地方：哪边宽去哪边 */
function besideX(el: Element): number {
  const r = el.getBoundingClientRect();
  return window.innerWidth - r.right > r.left ? (r.right + window.innerWidth) / 2 : r.left / 2;
}

export async function runChaos(runtime: StudioRuntime, opts: ChaosOptions): Promise<ChaosStats> {
  const stats: ChaosStats = { runs: 0, started: 0, completed: 0, aborted: 0, timeouts: 0, copies: 0, copyMismatches: 0, clicks: 0, interrupts: 0, faults: 0, frameworkErrors: [], sandboxIssues: [] };
  const onError = (e: ErrorEvent): void => {
    stats.frameworkErrors.push(`error: ${e.message}`);
  };
  const onRejection = (e: PromiseRejectionEvent): void => {
    stats.frameworkErrors.push(`rejection: ${String(e.reason)}`);
  };
  window.addEventListener('error', onError);
  window.addEventListener('unhandledrejection', onRejection);
  const slotId = opts.slotId ?? [...runtime.pets.keys()][0];
  const every = opts.actionEveryMs ?? 220;
  const skillId = opts.skillId ?? CHAOS_SKILL_ID;
  const issuesBefore = runtime.sandbox()?.issues.length ?? 0;
  let lastFaults: number[] = [];
  try {
    for (let i = 0; i < opts.runs && slotId !== undefined && opts.signal?.aborted !== true; i++) {
      stats.runs++;
      const el = document.querySelector(opts.targetSelector ?? CHAOS_TARGET);
      if (!el) break;
      const startsBefore = runtime.skillLog.filter((e) => e.stage === 'start').length;
      // 刚被拎起或正在落地时点播会被拒（宠物不在地上）：稍等再试，不计入本次
      let end: Promise<SkillLogEntry | null> | null = null;
      for (let tries = 0; tries < 40 && end === null; tries++) {
        const pending = runtime.nextSkillEnd(slotId, 20_000, skillId);
        if (runtime.castSkill(slotId, skillId, el)) end = pending;
        else {
          // 宠物自己溜达到标题上站着了：脚下的东西不能拿来演（kit.target.anchored）。和访客一样，先把它拎到旁边去
          if (standsOn(runtime.pets.get(slotId), el)) runtime.pets.get(slotId)?.dropAt(besideX(el), el.getBoundingClientRect().top - 8);
          await new Promise((r) => window.setTimeout(r, 100));
        }
      }
      if (end === null) {
        stats.timeouts++;
        continue;
      }
      if (opts.faultEvery !== undefined && opts.faultEvery > 0 && i % opts.faultEvery === opts.faultEvery - 1) {
        const now = performance.now();
        lastFaults = lastFaults.filter((t) => now - t < 3500);
        if (lastFaults.length < 2) {
          runtime.injectFaults(1, slotId);
          lastFaults.push(now);
          stats.faults++;
        }
      }
      // 技能进行中按节奏随机打扰
      const timer = window.setInterval(() => {
        const roll = Math.random();
        if (roll < 0.3) {
          stats.copies++;
          if (!copyCheck(el)) stats.copyMismatches++;
        } else if (roll < 0.5) {
          stats.clicks++;
          randomClick();
        } else if (roll < 0.6) {
          stats.interrupts++;
          runtime.grabInterrupt(slotId);
        }
      }, every);
      const result = await end;
      window.clearInterval(timer);
      if (runtime.skillLog.filter((e) => e.stage === 'start').length > startsBefore) stats.started++;
      if (result === null) stats.timeouts++;
      else if (result.stage === 'complete') stats.completed++;
      else stats.aborted++;
      // 每次之后再复制一次：原文必须完整可复制
      stats.copies++;
      if (!copyCheck(el)) stats.copyMismatches++;
      opts.onProgress?.({ ...stats });
      // 给被拎起的宠物落地的时间
      await new Promise((r) => window.setTimeout(r, 60));
    }
  } finally {
    window.removeEventListener('error', onError);
    window.removeEventListener('unhandledrejection', onRejection);
    stats.sandboxIssues = (runtime.sandbox()?.issues ?? []).slice(issuesBefore);
  }
  return stats;
}
