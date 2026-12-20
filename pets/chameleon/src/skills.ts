/**
 * 像素变色龙的六个技能（蓝图 5.9；名称与起手喊名见 2.5.3）。
 * 与书签精灵一样走五阶段编排（approach → windup → sustain → resolve），宿主效果经 kit-skills 的动词效果器施放，
 * 降级链由效果器按 allowedTier 自动选择；长舌头是本宠物自己的 T0 道具（tongue.ts），任何策略下都能完整表演。
 */
import type { EntityId, InteractionVerb, PageSnapshot, PlatformSemantic, SkillDefinition, SkillExecutionContext } from '@pawge/contracts';
import { bubbleAnchor, createSkillEffects, pickTarget, type VerbEffects } from '@pawge/kit-skills';
import { CHAMELEON_CHARACTER, CHAMELEON_VOICE } from './character.js';
import { mouthOf, retract, shoot, TONGUE_RANGE_PX, TongueProp, type Point } from './tongue.js';

type Platform = PageSnapshot['platforms'][number];

const MASS: number = CHAMELEON_CHARACTER.heightPx / 72;
/** 拟态定格的时长（秒） */
export const CAMO_HOLD_SEC = 5;
/** 蜕下的皮：原设定的身体绿，半透明 */
export const SHED_SKIN = 'rgba(63, 158, 86, 0.62)';
/** 叼走的东西最大面积（视口像素²，scale = 1）：只叼小徽章、小图标与小按钮 */
export const BADGE_MAX_AREA: number = 160 * 90;

function platformOf(ctx: SkillExecutionContext, id: EntityId | null = ctx.targetPlatformId): Platform | undefined {
  return id === null ? undefined : ctx.world.getSnapshot().platforms.find((p) => p.id === id);
}

/** 喊出起手台词（气泡挂在头顶） */
function call(ctx: SkillExecutionContext, skillId: string): void {
  const a = bubbleAnchor(ctx.puppet);
  if (a) ctx.world.bubble.show(a.x, a.y, { key: `skill.${skillId}.call`, durationMs: 1600 });
}

function stage(ctx: SkillExecutionContext): { readonly fx: VerbEffects; readonly stopped: () => boolean } {
  return { fx: createSkillEffects(ctx, { massFactor: MASS, voice: CHAMELEON_VOICE }), stopped: () => ctx.signal.aborted };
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

/**
 * 隔着一段距离站到目标旁边（舌头够得着、但不站上去），最后一段一定是朝目标走的，所以停下时正面朝向目标。
 */
async function approachWithin(ctx: SkillExecutionContext, rangePx: number): Promise<void> {
  const p = platformOf(ctx);
  if (!p) return;
  const s = ctx.locomotion.getState();
  const cx = p.rect.x + p.rect.width / 2;
  const side = s.x <= cx ? -1 : 1;
  const want = cx + side * Math.min(rangePx * 0.55, p.rect.width / 2 + 70);
  const toward = -side;
  if (s.facing === toward && Math.abs(s.x - want) < 60) return;
  if (Math.abs(s.x - cx) <= Math.abs(want - cx) + 12) {
    // 离得太近或背对着：先退开一点，再朝目标走回来
    if (ctx.locomotion.moveToPoint(want + side * 48)) await ctx.waitUntilArrived(6);
    if (ctx.signal.aborted) return;
  }
  if (ctx.locomotion.moveToPoint(want)) await ctx.waitUntilArrived(10);
}

/** 目标上舌头粘住的点：离嘴最近的那条边的中点附近 */
function stickPoint(ctx: SkillExecutionContext, p: Platform, prefer: 'near' | 'start' = 'near'): Point {
  const r = p.rect;
  if (prefer === 'start') return { x: r.x + Math.min(10, r.width / 2), y: r.y + r.height / 2 };
  const m = mouthOf(ctx);
  return { x: Math.max(r.x + 4, Math.min(r.x + r.width - 4, m.x)), y: Math.max(r.y + 4, Math.min(r.y + r.height - 4, m.y)) };
}

/** 弹射吐舌的起手：伸缩舌头道具注册在 fxOver 层，结束时由效果作用域统一收回 */
function tongueFor(ctx: SkillExecutionContext, fx: VerbEffects, to: () => Point): TongueProp {
  const tongue = new TongueProp(
    () => mouthOf(ctx),
    to,
    () => ctx.world.viewport.scale,
    () => ctx.world.viewport.theme,
  );
  fx.layer(tongue);
  return tongue;
}

/** 拟态变色（招牌）：两只眼各看一边打量脚下，色浪从头扫到尾变成平台的颜色，伪装定格偷笑一会儿，再变回来 */
function camouflage(): SkillDefinition {
  return {
    meta: { id: 'camouflage', nameKey: 'skill.camouflage.name', cooldownSec: 40, maxTier: 'overlay', trigger: 'both', signature: true, userTargeting: false },
    verbs: ['mark'],
    scoreSuitability: (snapshot, loco) => {
      const p = snapshot.platforms.find((q) => q.id === loco.anchorPlatformId);
      if (!p) return { targetId: null, score: 0 };
      // 颜色越不一样，变色越好玩
      const [r, g, b] = p.surfaceColor;
      const d = Math.hypot(r - 63, g - 158, b - 86) / 255;
      return { targetId: p.id, score: 0.45 + Math.min(0.45, d * 0.6) };
    },
    canTarget: (id, snapshot) => (snapshot.platforms.some((p) => p.id === id) ? true : { reasonKey: 'reason.camouflage.anchor' }),
    async execute(ctx) {
      const { fx, stopped } = stage(ctx);
      try {
        ctx.setStage('approach');
        const anchor = ctx.locomotion.getState().anchorPlatformId;
        if (ctx.targetPlatformId !== null && anchor !== ctx.targetPlatformId) {
          if (ctx.locomotion.navigateToPlatform(ctx.targetPlatformId)) await ctx.waitUntilArrived(10);
        }
        if (stopped()) return;
        ctx.setStage('windup');
        call(ctx, 'camouflage');
        ctx.setPoseAndExpr('x-eyeSwivel', 'curious');
        await ctx.waitSeconds(0.9);
        if (stopped()) return;
        ctx.setStage('sustain');
        const p = platformOf(ctx, ctx.locomotion.getState().anchorPlatformId ?? ctx.targetPlatformId);
        const [r, g, b, a] = p?.surfaceColor ?? [0, 0, 0, 0];
        // 透明平台取页面底色
        const rgb: readonly [number, number, number] = a > 0.2 ? [r, g, b] : ctx.world.viewport.theme === 'dark' ? [32, 33, 36] : [246, 246, 244];
        fx.sound('chirp', 0.35);
        ctx.setPaletteOverride(rgb);
        ctx.setPoseAndExpr('x-camoFreeze', 'x-sneaky');
        await ctx.waitSeconds(CAMO_HOLD_SEC);
        if (stopped()) return;
        ctx.setStage('resolve');
        ctx.setPaletteOverride(null);
        ctx.setPoseAndExpr('shrug', 'happy');
        await ctx.waitSeconds(0.9);
      } finally {
        fx.dispose();
      }
    },
  };
}

/** 吐舌拽按钮：站在舌头够得着的地方，嗖地射出舌头粘住按钮，往回一拽，按钮朝自己歪过来再弹回去 */
function tonguePull(): SkillDefinition {
  const isControl = semanticIs('control');
  return {
    meta: { id: 'tongue-pull', nameKey: 'skill.tongue-pull.name', cooldownSec: 30, maxTier: 'composite', trigger: 'both', signature: false, userTargeting: true },
    verbs: ['tilt'],
    scoreSuitability: score(['tilt'], isControl, 0.55),
    canTarget: only(isControl, 'kit.target.semantic'),
    async execute(ctx) {
      const { fx, stopped } = stage(ctx);
      try {
        ctx.setStage('approach');
        await approachWithin(ctx, TONGUE_RANGE_PX * ctx.world.viewport.scale);
        if (stopped()) return;
        const p = platformOf(ctx);
        if (!p) return;
        ctx.setStage('windup');
        call(ctx, 'tongue-pull');
        ctx.setPoseAndExpr('x-eyeSwivel', 'focused');
        await ctx.waitSeconds(0.6);
        if (stopped()) return;
        ctx.setStage('sustain');
        const at = stickPoint(ctx, p);
        const tongue = tongueFor(ctx, fx, () => at);
        ctx.setPoseAndExpr('x-tongueShot', 'focused');
        await ctx.waitForMarker('tongueReach', 1.2);
        if (stopped()) return;
        fx.sound('tongue', 0.55);
        await shoot(ctx, tongue);
        if (stopped()) return;
        ctx.setPoseAndExpr('pull', 'focused');
        const dir: 1 | -1 = mouthOf(ctx).x < at.x ? -1 : 1;
        await fx.tilt({ strength: 0.9, direction: dir, contact: at });
        if (stopped()) return;
        fx.sound('tongue', 0.45);
        await retract(ctx, tongue);
        if (stopped()) return;
        ctx.setStage('resolve');
        ctx.setPoseAndExpr('idle', 'x-sneaky');
        await ctx.waitSeconds(0.8);
      } finally {
        fx.dispose();
      }
    },
  };
}

/** 舌卷一个字：舌头射到标题上，卷回一个字含在嘴边颠两下，玩够了原样放回 */
function tongueGlyph(): SkillDefinition {
  const isHeading = semanticIs('heading');
  return {
    meta: { id: 'tongue-glyph', nameKey: 'skill.tongue-glyph.name', cooldownSec: 70, maxTier: 'proxy', trigger: 'both', signature: false, userTargeting: true },
    verbs: ['pluck'],
    scoreSuitability: score(['pluck'], isHeading, 0.45),
    canTarget: only(isHeading, 'kit.target.semantic'),
    async execute(ctx) {
      const { fx, stopped } = stage(ctx);
      try {
        ctx.setStage('approach');
        await approachWithin(ctx, TONGUE_RANGE_PX * ctx.world.viewport.scale);
        if (stopped()) return;
        const p = platformOf(ctx);
        if (!p) return;
        ctx.setStage('windup');
        call(ctx, 'tongue-glyph');
        ctx.setPoseAndExpr('x-eyeSwivel', 'curious');
        await ctx.waitSeconds(0.6);
        if (stopped()) return;
        ctx.setStage('sustain');
        const at = stickPoint(ctx, p, 'start');
        const tongue = tongueFor(ctx, fx, () => at);
        ctx.setPoseAndExpr('x-tongueShot', 'focused');
        await ctx.waitForMarker('tongueReach', 1.2);
        if (stopped()) return;
        fx.sound('tongue', 0.55);
        await shoot(ctx, tongue);
        if (stopped()) return;
        // 字被卷下来时舌头一起收回，字落到嘴边；颠字由效果器按 catchAt 接住
        const catchAt = (): Point => {
          const m = mouthOf(ctx);
          return { x: m.x, y: m.y - 6 * ctx.world.viewport.scale };
        };
        const reel = retract(ctx, tongue, 0.3);
        ctx.setPoseAndExpr('catch', 'joy');
        const play = fx.pluck({ juggles: 2, prefer: 'start', catchAt });
        await reel;
        if (stopped()) return;
        fx.sound('tongue', 0.4);
        ctx.setPoseAndExpr('toss', 'x-blep');
        await play;
        if (stopped()) return;
        ctx.setStage('resolve');
        ctx.setPoseAndExpr('idle', 'x-blep');
        await ctx.waitSeconds(0.8);
      } finally {
        fx.dispose();
      }
    },
  };
}

/** 叼走小徽章：舌头粘住一个小徽章或小图标卷到嘴边，叼着溜达一小段，再原样放回去 */
function badgeCarry(): SkillDefinition {
  const ok = (p: Platform): boolean => (p.semantic === 'media' || p.semantic === 'control') && p.rect.width * p.rect.height <= BADGE_MAX_AREA;
  return {
    meta: { id: 'badge-carry', nameKey: 'skill.badge-carry.name', cooldownSec: 60, maxTier: 'proxy', trigger: 'user', signature: false, userTargeting: true },
    verbs: ['lift'],
    scoreSuitability: score(['lift'], ok, 0.4),
    canTarget: (id, snapshot) => {
      const p = snapshot.platforms.find((q) => q.id === id);
      if (!p || (p.semantic !== 'media' && p.semantic !== 'control')) return { reasonKey: 'kit.target.semantic' };
      return p.rect.width * p.rect.height <= BADGE_MAX_AREA ? true : { reasonKey: 'reason.badge.size' };
    },
    async execute(ctx) {
      const { fx, stopped } = stage(ctx);
      try {
        ctx.setStage('approach');
        await approachWithin(ctx, TONGUE_RANGE_PX * ctx.world.viewport.scale);
        if (stopped()) return;
        const p = platformOf(ctx);
        if (!p) return;
        ctx.setStage('windup');
        call(ctx, 'badge-carry');
        ctx.setPoseAndExpr('x-eyeSwivel', 'x-sneaky');
        await ctx.waitSeconds(0.6);
        if (stopped()) return;
        ctx.setStage('sustain');
        const at = stickPoint(ctx, p);
        const tongue = tongueFor(ctx, fx, () => at);
        ctx.setPoseAndExpr('x-tongueShot', 'focused');
        await ctx.waitForMarker('tongueReach', 1.2);
        if (stopped()) return;
        fx.sound('tongue', 0.55);
        await shoot(ctx, tongue);
        if (stopped()) return;
        const hold = (): Point => {
          const m = mouthOf(ctx);
          const s = ctx.locomotion.getState();
          return { x: m.x + s.facing * 8 * ctx.world.viewport.scale, y: m.y };
        };
        void retract(ctx, tongue, 0.35);
        ctx.setPoseAndExpr('carry', 'x-sneaky');
        // 叼着往回溜一小段
        const s = ctx.locomotion.getState();
        ctx.locomotion.moveToPoint(s.x - s.facing * 90 * ctx.world.viewport.scale);
        await fx.lift({ carrySec: 1.8, anchor: hold });
        if (stopped()) return;
        ctx.setStage('resolve');
        ctx.setPoseAndExpr('idle', 'happy');
        await ctx.waitSeconds(0.7);
      } finally {
        fx.dispose();
      }
    },
  };
}

/** 跳踩卡片：蹲低蓄力，蹦上纸面卡片一脚踩下，卡片随脚下沉再回弹 */
function cardHop(): SkillDefinition {
  const isCard = (p: Platform): boolean => p.material === 'paper' && p.semantic !== 'heading';
  return {
    meta: { id: 'card-hop', nameKey: 'skill.card-hop.name', cooldownSec: 30, maxTier: 'composite', trigger: 'auto', signature: false, userTargeting: false },
    verbs: ['press'],
    scoreSuitability: score(['press'], isCard, 0.5, true),
    canTarget: only(isCard, 'kit.target.material'),
    async execute(ctx) {
      const { fx, stopped } = stage(ctx);
      try {
        ctx.setStage('approach');
        if (ctx.targetPlatformId !== null && ctx.locomotion.getState().anchorPlatformId !== ctx.targetPlatformId) {
          if (ctx.locomotion.navigateToPlatform(ctx.targetPlatformId)) await ctx.waitUntilArrived(10);
        }
        if (stopped()) return;
        ctx.setStage('windup');
        call(ctx, 'card-hop');
        ctx.setPoseAndExpr('windup', 'focused');
        await ctx.waitSeconds(0.5);
        if (stopped()) return;
        ctx.setStage('sustain');
        fx.sound('hop', 0.4);
        ctx.setPoseAndExpr('stomp', 'joy');
        await ctx.waitForMarker('footDown', 0.8);
        if (stopped()) return;
        await fx.press({ strength: 0.75, rebound: true });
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

/** 蜕皮：扭一扭、伸个懒腰，一层像素皮屑落在脚下平台上，慢慢淡去；换了“新衣服”得意一下 */
function shed(): SkillDefinition {
  return {
    meta: { id: 'shed', nameKey: 'skill.shed.name', cooldownSec: 90, maxTier: 'overlay', trigger: 'auto', signature: false, userTargeting: false },
    verbs: ['mark'],
    scoreSuitability: (snapshot, loco) => {
      const p = snapshot.platforms.find((q) => q.id === loco.anchorPlatformId);
      return p ? { targetId: p.id, score: 0.35 } : { targetId: null, score: 0 };
    },
    async execute(ctx) {
      const { fx, stopped } = stage(ctx);
      try {
        ctx.setStage('approach');
        ctx.setStage('windup');
        call(ctx, 'shed');
        ctx.setPoseAndExpr('shrug', 'focused');
        await ctx.waitSeconds(0.7);
        if (stopped()) return;
        ctx.setStage('sustain');
        ctx.setPoseAndExpr('stretch', 'happy');
        fx.sound('rustle', 0.35);
        const s = ctx.locomotion.getState();
        await fx.mark({ kind: 'shed', targetId: s.anchorPlatformId ?? ctx.targetPlatformId, at: { x: s.x, y: s.y - 2 }, drawSec: 0.6, ttlSec: 14, color: SHED_SKIN });
        if (stopped()) return;
        ctx.setStage('resolve');
        ctx.setPoseAndExpr('cheer', 'joy');
        await ctx.waitSeconds(0.8);
      } finally {
        fx.dispose();
      }
    },
  };
}

/** 每次调用返回全新的技能定义 */
export function createChameleonSkills(): SkillDefinition[] {
  return [camouflage(), tonguePull(), tongueGlyph(), badgeCarry(), cardHop(), shed()];
}
