/**
 * 书签精灵的六个技能（蓝图 5.9；名称与起手喊名见 2.5.3）。
 * 每个技能都是五阶段编排（approach → windup → sustain → resolve），效果经 kit-skills 的动词效果器施放，
 * 降级链由效果器按 allowedTier 自动选择：domEffects 关闭、减动效或目标不具备能力时，退到 T0 覆盖层或纯姿态，
 * 表演的节奏、姿态与台词保持完整（5.2）。
 */
import type { EntityId, InteractionVerb, PageSnapshot, PlatformSemantic, SkillDefinition, SkillExecutionContext } from '@pawge/contracts';
import { bubbleAnchor, createSkillEffects, pickTarget, type VerbEffects } from '@pawge/kit-skills';
import { BOOKMARK_CHARACTER, BOOKMARK_VOICE } from './character.js';

type Platform = PageSnapshot['platforms'][number];

/** Vermilion seal ink (the thread's colour) and the brand's highlighter yellow */
export const STAMP_INK = 'rgba(212, 65, 43, 0.88)';
export const HIGHLIGHT_INK = 'rgba(255, 225, 74, 0.5)';

const MASS = BOOKMARK_CHARACTER.heightPx / 72;

function platformOf(ctx: SkillExecutionContext, id: EntityId | null = ctx.targetPlatformId): Platform | undefined {
  return id === null ? undefined : ctx.world.getSnapshot().platforms.find((p) => p.id === id);
}

/** 喊出起手台词（气泡挂在头顶） */
function call(ctx: SkillExecutionContext, skillId: string): void {
  const a = bubbleAnchor(ctx.puppet);
  if (a) ctx.world.bubble.show(a.x, a.y, { key: `skill.${skillId}.call`, durationMs: 1600 });
}

/**
 * 走到目标：onto 站上目标（锚定规则只允许 press / mark 作用于脚下平台），
 * below 走到目标下方的某个水平位置（ratio 为目标宽度上的比例）。
 */
async function approach(ctx: SkillExecutionContext, how: 'onto' | 'below', ratio = 0.5): Promise<void> {
  const p = platformOf(ctx);
  if (!p) return;
  const ok = how === 'onto' ? ctx.locomotion.navigateToPlatform(p.id) : ctx.locomotion.moveToPoint(p.rect.x + p.rect.width * ratio);
  if (ok) await ctx.waitUntilArrived(10);
  if (how === 'onto' && !ctx.signal.aborted && ratio !== 0.5) {
    if (ctx.locomotion.moveToPoint(p.rect.x + p.rect.width * ratio)) await ctx.waitUntilArrived(6);
  }
}

/** 公共骨架：建效果器 → 每阶段之间检查中止 → finally 释放（中止时效果当帧复原） */
function stage(ctx: SkillExecutionContext): { readonly fx: VerbEffects; readonly stopped: () => boolean } {
  return { fx: createSkillEffects(ctx, { massFactor: MASS, voice: BOOKMARK_VOICE }), stopped: () => ctx.signal.aborted };
}

function semanticIs(...allowed: PlatformSemantic[]): (p: Platform) => boolean {
  return (p) => allowed.includes(p.semantic);
}

function score(verbs: ReadonlyArray<InteractionVerb>, filter: (p: Platform) => boolean, weight: number, allowAnchored = false): SkillDefinition['scoreSuitability'] {
  return (snapshot, loco) => {
    const r = pickTarget(verbs, snapshot, loco, { allowAnchored, filter });
    return { targetId: r.targetId, score: r.score * weight };
  };
}

function only(filter: (p: Platform) => boolean, reasonKey: string): NonNullable<SkillDefinition['canTarget']> {
  return (id, snapshot) => {
    const p = snapshot.platforms.find((q) => q.id === id);
    return p && filter(p) ? true : { reasonKey };
  };
}

/** 踩键回弹：跳上按钮，蓄力后一脚踩下，按钮随脚落下的那一帧下沉、松脚回弹把自己弹起来 */
function pressKey(): SkillDefinition {
  const isControl = semanticIs('control');
  return {
    meta: { id: 'press-key', nameKey: 'skill.press-key.name', cooldownSec: 25, maxTier: 'composite', trigger: 'both', signature: false, userTargeting: true },
    verbs: ['press'],
    scoreSuitability: score(['press'], isControl, 0.55, true),
    canTarget: only(isControl, 'kit.target.semantic'),
    async execute(ctx) {
      const { fx, stopped } = stage(ctx);
      try {
        ctx.setStage('approach');
        await approach(ctx, 'onto');
        if (stopped()) return;
        ctx.setStage('windup');
        call(ctx, 'press-key');
        ctx.setPoseAndExpr('windup', 'focused');
        await ctx.waitSeconds(0.45);
        if (stopped()) return;
        ctx.setStage('sustain');
        ctx.setPoseAndExpr('stomp', 'happy');
        await ctx.waitForMarker('footDown', 0.8);
        if (stopped()) return;
        await fx.press({ strength: 0.95, rebound: true });
        if (stopped()) return;
        ctx.setStage('resolve');
        ctx.setPoseAndExpr('cheer', 'joy');
        await ctx.waitSeconds(0.6);
      } finally {
        fx.dispose();
      }
    },
  };
}

/** 折个书签角：走到纸面卡片右上角，伸手把角折下来，停一会儿再抚平；折痕处留一枚淡淡的压痕（T1 + T0） */
function foldCorner(): SkillDefinition {
  const isPaper = (p: Platform): boolean => p.material === 'paper' && p.semantic !== 'heading';
  return {
    meta: { id: 'fold-corner', nameKey: 'skill.fold-corner.name', cooldownSec: 45, maxTier: 'composite', trigger: 'both', signature: false, userTargeting: true },
    verbs: ['fold', 'mark'],
    scoreSuitability: score(['fold'], isPaper, 0.5),
    canTarget: only(isPaper, 'kit.target.material'),
    async execute(ctx) {
      const { fx, stopped } = stage(ctx);
      try {
        ctx.setStage('approach');
        await approach(ctx, 'onto', 0.88);
        if (stopped()) return;
        ctx.setStage('windup');
        call(ctx, 'fold-corner');
        ctx.setPoseAndExpr('x-adjustClip', 'focused');
        await ctx.waitSeconds(0.5);
        if (stopped()) return;
        ctx.setStage('sustain');
        ctx.setPoseAndExpr('pull', 'focused');
        await ctx.waitForMarker('grabClose', 0.6);
        if (stopped()) return;
        await fx.fold({ corner: 'top-right', holdSec: 1.4 });
        if (stopped()) return;
        const p = platformOf(ctx);
        if (p) await fx.mark({ kind: 'shine', at: { x: p.rect.x + p.rect.width - 14, y: p.rect.y + 14 }, drawSec: 0.3, ttlSec: 6 });
        if (stopped()) return;
        ctx.setStage('resolve');
        ctx.setPoseAndExpr('x-standInCard', 'happy');
        await ctx.waitSeconds(1.2);
      } finally {
        fx.dispose();
      }
    },
  };
}

/** 抠字颠球：从标题里抠出一个字，抛起、接住、再抛，玩够了原样放回 */
function pluckGlyph(): SkillDefinition {
  const isHeading = semanticIs('heading');
  return {
    meta: { id: 'pluck-glyph', nameKey: 'skill.pluck-glyph.name', cooldownSec: 70, maxTier: 'proxy', trigger: 'both', signature: false, userTargeting: true },
    verbs: ['pluck'],
    scoreSuitability: score(['pluck'], isHeading, 0.45),
    canTarget: only(isHeading, 'kit.target.semantic'),
    async execute(ctx) {
      const { fx, stopped } = stage(ctx);
      try {
        ctx.setStage('approach');
        await approach(ctx, 'below', 0.2);
        if (stopped()) return;
        ctx.setStage('windup');
        call(ctx, 'pluck-glyph');
        ctx.setPoseAndExpr('grab', 'curious');
        await ctx.waitForMarker('grabClose', 0.8);
        if (stopped()) return;
        ctx.setStage('sustain');
        // 颠球：抛（release）与接（grabClose）交替，节奏交给姿态片段
        ctx.setPoseAndExpr('toss', 'joy');
        const juggle = { done: false };
        let catching = false;
        const swap = (async (): Promise<void> => {
          while (!juggle.done && !stopped()) {
            await ctx.waitSeconds(0.5);
            catching = !catching;
            ctx.setPoseAndExpr(catching ? 'catch' : 'toss', 'joy');
          }
        })();
        await fx.pluck({ juggles: 3, prefer: 'start' });
        juggle.done = true;
        await swap;
        if (stopped()) return;
        ctx.setStage('resolve');
        ctx.setPoseAndExpr('cheer', 'happy');
        await ctx.waitSeconds(0.6);
      } finally {
        fx.dispose();
      }
    },
  };
}

/** 荧光划线：走到一段正文旁，用丝带沿着一行扫过去，留下一道暖黄荧光（T0 印记） */
function highlight(): SkillDefinition {
  const isText = semanticIs('text');
  return {
    meta: { id: 'highlight', nameKey: 'skill.highlight.name', cooldownSec: 35, maxTier: 'overlay', trigger: 'auto', signature: false, userTargeting: false },
    verbs: ['mark'],
    scoreSuitability: score(['mark'], isText, 0.5, true),
    canTarget: only(isText, 'reason.highlight.target'),
    async execute(ctx) {
      const { fx, stopped } = stage(ctx);
      try {
        ctx.setStage('approach');
        await approach(ctx, 'below', 0.1);
        if (stopped()) return;
        ctx.setStage('windup');
        call(ctx, 'highlight');
        ctx.setPoseAndExpr('look', 'x-squint');
        await ctx.waitSeconds(0.6);
        if (stopped()) return;
        ctx.setStage('sustain');
        ctx.setPoseAndExpr('wave', 'focused');
        const p = platformOf(ctx);
        // 一边划一边沿着这行往右走
        if (p) ctx.locomotion.moveToPoint(p.rect.x + p.rect.width * 0.9);
        await fx.mark({ kind: 'highlight', drawSec: 1.4, ttlSec: 10, color: HIGHLIGHT_INK });
        if (stopped()) return;
        ctx.setStage('resolve');
        ctx.setPoseAndExpr('read', 'happy');
        await ctx.waitSeconds(1.2);
      } finally {
        fx.dispose();
      }
    },
  };
}

/** 读完盖章（招牌）：读完一段，蹦到标题或段落末尾，“啪”地盖下一枚朱红小印章，得意一下 */
function stamp(): SkillDefinition {
  const ok = semanticIs('heading', 'text');
  return {
    meta: { id: 'stamp', nameKey: 'skill.stamp.name', cooldownSec: 50, maxTier: 'overlay', trigger: 'both', signature: true, userTargeting: true },
    verbs: ['mark'],
    scoreSuitability: score(['mark'], ok, 0.6, true),
    canTarget: only(ok, 'reason.stamp.target'),
    async execute(ctx) {
      const { fx, stopped } = stage(ctx);
      try {
        ctx.setStage('approach');
        await approach(ctx, 'below', 0.9);
        if (stopped()) return;
        ctx.setStage('windup');
        ctx.setPoseAndExpr('read', 'focused');
        await ctx.waitSeconds(0.8);
        if (stopped()) return;
        call(ctx, 'stamp');
        ctx.setPoseAndExpr('windup', 'focused');
        await ctx.waitSeconds(0.4);
        if (stopped()) return;
        ctx.setStage('sustain');
        ctx.setPoseAndExpr('stomp', 'joy');
        await ctx.waitForMarker('footDown', 0.8);
        if (stopped()) return;
        const p = platformOf(ctx);
        const at = p ? { x: p.rect.x + p.rect.width - Math.min(28, p.rect.width * 0.15), y: p.rect.y + p.rect.height / 2 } : undefined;
        await fx.mark({ kind: 'stamp', drawSec: 0.35, ttlSec: 12, color: STAMP_INK, ...(at ? { at } : {}) });
        if (stopped()) return;
        ctx.setStage('resolve');
        ctx.setPoseAndExpr('cheer', 'x-proud');
        await ctx.waitSeconds(1.2);
      } finally {
        fx.dispose();
      }
    },
  };
}

/** 放大镜：把头顶的回形针弯成镜环，凑近慢慢扫过一段正文或代码，镜下文字放大 */
function magnifier(): SkillDefinition {
  const ok = semanticIs('text', 'code');
  return {
    meta: { id: 'magnifier', nameKey: 'skill.magnifier.name', cooldownSec: 40, maxTier: 'composite', trigger: 'user', signature: false, userTargeting: true },
    verbs: ['lens'],
    scoreSuitability: score(['lens'], ok, 0.4),
    canTarget: only(ok, 'kit.target.semantic'),
    async execute(ctx) {
      const { fx, stopped } = stage(ctx);
      try {
        ctx.setStage('approach');
        await approach(ctx, 'below', 0.3);
        if (stopped()) return;
        ctx.setStage('windup');
        call(ctx, 'magnifier');
        ctx.setPoseAndExpr('x-adjustClip', 'curious');
        await ctx.waitSeconds(0.7);
        if (stopped()) return;
        ctx.setStage('sustain');
        ctx.setPoseAndExpr('read', 'x-squint');
        await fx.magnify({ durationSec: 3.2, zoom: 1.8, path: (u) => ({ x: 0.1 + 0.8 * u, y: 0.5 + Math.sin(u * Math.PI * 2) * 0.12 }) });
        if (stopped()) return;
        ctx.setStage('resolve');
        ctx.setPoseAndExpr('look', 'happy');
        await ctx.waitSeconds(0.8);
      } finally {
        fx.dispose();
      }
    },
  };
}

/** 每次调用返回全新的技能定义 */
export function createBookmarkSkills(): SkillDefinition[] {
  return [pressKey(), foldCorner(), pluckGlyph(), highlight(), stamp(), magnifier()];
}
