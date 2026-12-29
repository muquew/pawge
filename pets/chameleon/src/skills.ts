/**
 * The Pixel Chameleon's six skills. It is shy and greedy: it turns the colour of what it stands on when it feels
 * seen (a pointer swiping past) or when it's been sitting on a bright card a while; it shoots its tongue at your
 * pointer if you leave it resting nearby, as if it were a bug; it hangs under a card by its tail to read along
 * when you pause after a long scroll; and now and then it tugs a button or reels in a letter with its tongue.
 * Effects go through the kit's verb effectors; the long tongue is the pet's own overlay prop (tongue.ts), so it
 * plays in full under any policy.
 */
import type { EntityId, InteractionVerb, LocomotionSnapshot, PageSnapshot, PlatformSemantic, SkillDefinition, SkillExecutionContext } from '@pawge/contracts';
import { hangSpots } from '@pawge/kit-motion';
import { bubbleAnchor, createSkillEffects, goToStand, paceTo, pickTarget, readAround, ReaderWatch, rectInside, sceneAround, standsIn, standsNear, type StandChoice, type VerbEffects } from '@pawge/kit-skills';
import { CAMO_WAVE_SEC, PULL_LEAN, PULL_SEC, SWING_SEC } from './art/sprite.js';
import { CHAMELEON_CHARACTER, CHAMELEON_HANG_DROP, CHAMELEON_VOICE } from './character.js';
import { mouthOf, retract, shoot, TONGUE_RANGE_PX, TongueProp, type Point } from './tongue.js';

type Platform = PageSnapshot['platforms'][number];

const MASS: number = CHAMELEON_CHARACTER.heightPx / 72;
/** How long it holds still in camouflage (seconds) */
export const CAMO_HOLD_SEC = 5;
/** Wearing the card's colour it sneaks this far along it (px) */
const SNEAK_PX = 70;
/** A skill whose moment has come scores at least this (the mind's trigger threshold is 0.8). */
export const TRIGGERED = 0.95;
/** A pointer swiping past faster than this (px/s), this close, gives it a fright. */
const SWIPE_PX_PER_SEC = 1500;
const SWIPE_NEAR_PX = 220;
const FRIGHT_FRESH_MS = 1500;
/** A pointer left resting this long, this close to its mouth, looks like a bug. */
const BUG_REST_MS = 2000;
const BUG_NEAR_PX = 200;
/** Nearer than this to the pointer, sideways, its mouth is past it: the tongue would come back over its own head */
const BUG_CLEAR_PX = 60;
/** The pointer has moved this far while it took aim: a miss */
const BUG_MOVED_PX = 40;
/** After a downward scroll this long, a pause of at least this long brings it under a card to read along. */
const LONG_SCROLL_PX = 900;
const HANG_PAUSE_MS = 1500;
const HANG_PAUSE_STALE_MS = 15_000;
/** It blends in on a bright card after sitting on it this long. */
const BRIGHT_CARD_SEC = 4;
/** 叼走的东西最大面积（视口像素²，scale = 1）：只叼小徽章、小图标与小按钮 */
export const BADGE_MAX_AREA: number = 160 * 90;

/** Read afresh after every await (a plain `ctx.signal.aborted` stays narrowed to false across awaits) */
const aborted = (ctx: SkillExecutionContext): boolean => ctx.signal.aborted;

function platformOf(ctx: SkillExecutionContext, id: EntityId | null = ctx.targetPlatformId): Platform | undefined {
  return id === null ? undefined : ctx.world.getSnapshot().platforms.find((p) => p.id === id);
}

/** Still standing on the target (nowhere near to step off to): moving it now would pull the floor from under its own feet */
function standsOn(ctx: SkillExecutionContext, p: Platform): boolean {
  const s = ctx.locomotion.getState();
  return s.stance === 'grounded' && s.anchorPlatformId === p.id;
}

/** 喊出起手台词（气泡挂在头顶） */
function call(ctx: SkillExecutionContext, skillId: string): void {
  const a = bubbleAnchor(ctx.puppet);
  if (a) ctx.world.bubble.show(a.x, a.y, { key: `skill.${skillId}.call`, durationMs: 1600, optional: true });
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
 * slanted：舌头粘目标最近的那条边（拽按钮），目标高出嘴越多就站得越开，让舌头斜着射出去（与水平线约 40°），
 * 不站到它正下方竖着往上射；舌长仍在射程九成以内
 */
async function approachWithin(ctx: SkillExecutionContext, rangePx: number, slanted = false, aimAtStart = false): Promise<void> {
  await walkUpTo(ctx, rangePx, slanted, aimAtStart);
  // 点名时它在画外、旁边的台面又还没认出来：从屏幕边跳回来，可能正好落在目标自己身上。下来再走近一次，不就这么算了
  for (let again = 0; again < 2 && !aborted(ctx); again++) {
    const p = platformOf(ctx);
    if (!p || !standsOn(ctx, p)) return;
    await walkUpTo(ctx, rangePx, slanted, aimAtStart);
  }
}

async function walkUpTo(ctx: SkillExecutionContext, rangePx: number, slanted: boolean, aimAtStart: boolean): Promise<void> {
  const p = platformOf(ctx);
  if (!p) return;
  // aimAtStart: the tongue goes for the first letter, so it stands off the start of the line, on that side (the tongue
  // never sweeps back over the rest of the line, and it doesn't walk the whole length of a long heading to get there)
  const startX = stickPoint(ctx, p, 'start').x;
  const startOff = Math.min(rangePx * 0.55, 110);
  await getNear(ctx, p, rangePx, aimAtStart ? { x: startX - startOff, aimX: startX } : undefined);
  if (aborted(ctx)) return;
  const s = ctx.locomotion.getState();
  const cx = aimAtStart ? startX : p.rect.x + p.rect.width / 2;
  const half = aimAtStart ? 0 : p.rect.width / 2;
  const rise = Math.max(0, mouthOf(ctx).y - (p.rect.y + p.rect.height));
  const slant = Math.min(Math.max(70, rise * 1.2), Math.sqrt(Math.max(0, (rangePx * 0.9) ** 2 - rise ** 2)));
  // no room to the left of the line (it starts at the very edge of the stand): from the right then, a little way off,
  // or it would end up right under the letter with its tongue hooked back over its own head
  const flip = aimAtStart && !roomLeftOf(ctx, startX, startOff * 0.6);
  const off = slanted ? half + slant : aimAtStart ? (flip ? Math.min(startOff, GLYPH_RIGHT_OFF_PX * ctx.world.viewport.scale) : startOff) : Math.min(rangePx * 0.55, half + 70);
  const side = aimAtStart ? (flip ? 1 : -1) : roomierSide(ctx, cx, off, half + HALF_BODY_PX * ctx.world.viewport.scale);
  const want = cx + side * off;
  const toward = -side;
  // (left behind by a jump of the page, its x may fit by chance: that is no place to perform from)
  if (s.facing === toward && Math.abs(s.x - want) < 60 && s.offscreenDurationSec === 0) return;
  if (Math.abs(s.x - cx) <= Math.abs(want - cx) + 12) {
    // 离得太近或背对着：先退开一点，再朝目标走回来
    if (ctx.locomotion.moveToPoint(want + side * 48, { speed: paceTo(ctx, want + side * 48) })) await ctx.waitUntilArrived(6);
    if (aborted(ctx)) return;
  }
  if (ctx.locomotion.moveToPoint(want, { speed: paceTo(ctx, want) })) await ctx.waitUntilArrived(10);
  if (aborted(ctx)) return;
  // the stand ended before it got there, on its way back from backing off: turn round, a step toward the target
  const now = ctx.locomotion.getState();
  const side2 = now.x <= cx ? 1 : -1;
  if (now.facing !== side2 && ctx.locomotion.moveToPoint(now.x + side2 * 14)) await ctx.waitUntilArrived(1);
}

/** The tongue can't get there from where it ended up (the thing is in the next column, say, and it found no stand beside it) */
function outOfReach(ctx: SkillExecutionContext, at: Point, rangePx: number): boolean {
  const m = mouthOf(ctx);
  return Math.hypot(at.x - m.x, at.y - m.y) > rangePx * (ctx.origin === 'user' ? USER_STRETCH : 1);
}

/** How far right of a line's first letter it stands when there is no room on the left (px at scale 1): its mouth clear of the letter */
const GLYPH_RIGHT_OFF_PX = 84;

/** Whether the stretch it stands on goes at least `need` px to the left of x (its whole body on it) */
function roomLeftOf(ctx: SkillExecutionContext, x: number, need: number): boolean {
  const s = ctx.locomotion.getState();
  const stand = ctx.world.getSnapshot().platforms.find((q) => q.id === s.anchorPlatformId);
  const seg = stand?.walkableSegments.find(([a, b]) => s.x >= a - 1 && s.x <= b + 1);
  if (s.stance !== 'grounded' || !seg) return true;
  return x - (Math.max(seg[0], ctx.world.viewport.visible.x) + HALF_BODY_PX * ctx.world.viewport.scale) >= need;
}

/**
 * 站到目标的哪一边：它本来在的那边；那边的台面短得退不开（按钮靠着卡片的右边），就换到宽敞的另一边去。
 * 硬留在窄的那边，它会贴着按钮、背对着它吐舌头
 */
function roomierSide(ctx: SkillExecutionContext, cx: number, off: number, clear: number): -1 | 1 {
  const s = ctx.locomotion.getState();
  const near = s.x <= cx ? -1 : 1;
  const stand = ctx.world.getSnapshot().platforms.find((q) => q.id === s.anchorPlatformId);
  const seg = stand?.walkableSegments.find(([a, b]) => s.x >= a - 1 && s.x <= b + 1);
  if (s.stance !== 'grounded' || !seg) return near;
  const half = HALF_BODY_PX * ctx.world.viewport.scale;
  const room = (side: -1 | 1): number => Math.min(off, side < 0 ? cx - (seg[0] + half) : seg[1] - half - cx);
  const far = near < 0 ? 1 : -1;
  return room(near) >= clear || room(far) <= room(near) ? near : far;
}

/** On its feet where the visitor can see it */
function onStage(ctx: SkillExecutionContext): boolean {
  const s = ctx.locomotion.getState();
  const vis = ctx.world.viewport.visible;
  return s.stance === 'grounded' && s.offscreenDurationSec === 0 && s.y > vis.y && s.y < vis.y + vis.height;
}

/** What it blends into: the thing it was asked for if its body is in front of it, or else what it stands on */
function backdrop(ctx: SkillExecutionContext): Platform | undefined {
  const s = ctx.locomotion.getState();
  const h = CHAMELEON_CHARACTER.heightPx * ctx.world.viewport.scale;
  const r = platformOf(ctx)?.rect;
  const shared = r && s.x > r.x && s.x < r.x + r.width ? Math.min(s.y, r.y + r.height) - Math.max(s.y - h, r.y) : 0;
  if (shared > h / 2) return platformOf(ctx);
  const stand = s.anchorPlatformId === null ? undefined : platformOf(ctx, s.anchorPlatformId);
  // the bottom edge of the window has no colour of its own: the innermost box behind its body, a dark section say
  return !stand || stand.semantic === 'edge' ? (innermostAt(ctx.world.getSnapshot(), { x: s.x, y: s.y - h / 2 }) ?? stand) : stand;
}

/** The smallest box around a point */
function innermostAt(snap: PageSnapshot, at: Point): Platform | undefined {
  let best: Platform | undefined;
  for (const p of snap.platforms) {
    const r = p.rect;
    if (p.semantic === 'edge' || at.x < r.x || at.x > r.x + r.width || at.y < r.y || at.y > r.y + r.height) continue;
    if (!best || r.width * r.height < best.rect.width * best.rect.height) best = p;
  }
  return best;
}

/** Asked for by the visitor: how far (in tongue lengths) from the target it may stand when nothing is nearer */
const USER_STRETCH = 1.4;

/**
 * Somewhere to stand within `reach` of the thing, nearest first: wider than its body (not on top of the next badge along),
 * near the target's height. A stand up to a full reach above it counts: a badge sitting under a note is fetched from the
 * note, not from the card two rows up with a tongue as long as the page
 */
function standsWithin(ctx: SkillExecutionContext, p: Platform, reach: number): Platform[] {
  const r = p.rect;
  const wide = HALF_BODY_PX * 2.4 * ctx.world.viewport.scale;
  return ctx.world
    .getSnapshot()
    .platforms.filter((q) => q.id !== p.id && q.semantic !== 'edge' && q.perch !== 'never' && q.rect.width >= wide && q.rect.y >= r.y - reach && q.rect.y <= r.y + r.height + reach && q.rect.x < r.x + r.width + reach && q.rect.x + q.rect.width > r.x - reach)
    .map((q) => ({ q, d: Math.abs(q.rect.y - (r.y + r.height)) + Math.max(0, q.rect.x - (r.x + r.width), r.x - (q.rect.x + q.rect.width)) }))
    .sort((a, b) => a.d - b.d)
    .map(({ q }) => q);
}

/**
 * 先到目标那一层：站在画外、或者离目标上下差得比舌头够得着的一半还多时，走（跳）到目标旁边能站的台面上
 * （目标脚下那条线、同一行的卡片），离目标最近的先试。不然舌头从屏幕外、从老远的地方射过去，看着像舌头自己长出来的
 */
async function getNear(ctx: SkillExecutionContext, target: Platform, rangePx: number, stand?: { readonly x: number; readonly aimX: number }): Promise<void> {
  const now = (): Platform => platformOf(ctx, target.id) ?? target;
  // the page has just jumped here: what there is to stand on turns up in a moment. Words nearby don't count, nor does a
  // box whose top is out of sight: it can't stand on those
  await readAround(ctx, () => standsWithin(ctx, now(), rangePx * USER_STRETCH).some((q) => q.walkableSegments.length > 0));
  // asked for by the visitor on a button with nothing beside it to stand on: from the next thing along, tongue at full
  // stretch, rather than not at all
  for (const reach of ctx.origin === 'user' ? [rangePx * 0.6, rangePx * USER_STRETCH] : [rangePx * 0.6]) {
    if (ctx.signal.aborted) return;
    // looked at afresh each time: while it tried the nearer ones the page may have scrolled on, or been read further
    const p = now();
    const s = ctx.locomotion.getState();
    const r = p.rect;
    const mouth = mouthOf(ctx);
    const snap = ctx.world.getSnapshot();
    // the card (demo scene) the target is in: it performs from inside it, never from the card next door across the gap
    const scene = sceneAround(snap, r);
    const inScene = (q: Platform): boolean => scene === null || (q.id !== scene.id && rectInside(scene.rect, q.rect));
    // standing on the thing itself (a badge on the floor) is no place to shoot a tongue at it from: off it first
    // and what it stands on has to go far enough: level with the target but in the next column, it is no nearer than before
    const seg = snap.platforms.find((q) => q.id === s.anchorPlatformId)?.walkableSegments.find(([a, b]) => s.x >= a - 1 && s.x <= b + 1);
    const best = seg ? Math.max(seg[0], Math.min(seg[1], stand?.x ?? r.x + r.width / 2)) : s.x;
    const aimX = stand?.aimX ?? Math.max(r.x, Math.min(r.x + r.width, best));
    const aimY = Math.max(r.y, Math.min(r.y + r.height, mouth.y));
    const near = Math.hypot(aimX - best, aimY - mouth.y) <= rangePx * 0.9 && Math.abs(mouth.y - (r.y + r.height / 2)) < rangePx * 0.5 && onStage(ctx) && s.anchorPlatformId !== p.id;
    if (near && standsIn(snap, scene, s.anchorPlatformId)) return;
    // where to land on the stand it picks: under the middle of the target, or where the caller wants to stand
    const cx = stand?.x ?? r.x + r.width / 2;
    const at = (q: Platform): StandChoice => ({ id: q.id, anchorRatio: Math.min(0.9, Math.max(0.1, (cx - q.rect.x) / Math.max(1, q.rect.width))) });
    const all = standsWithin(ctx, p, reach);
    const mine = all.filter(inScene);
    if (mine.length === 0) {
      if (await goToStand(ctx, all.map(at), 10)) return;
      continue;
    }
    if (await goToStand(ctx, mine.map(at), 10, false)) return;
    // what is in the card with it is often only its words, and those are no floor. Right above or below the thing, and
    // near enough: from where it is. Otherwise from the top edge of the card
    if (near && seg !== undefined && seg[0] < r.x + r.width && seg[1] > r.x) return;
    if (await goToStand(ctx, [...mine, ...all.filter((q) => q.id === scene?.id)].map(at), 10)) return;
  }
}

/** 目标上舌头粘住的点：离嘴最近的那条边往里一点、不在角上；start 是第一个字（标题的框里字两边可能都是空的） */
function stickPoint(ctx: SkillExecutionContext, p: Platform, prefer: 'near' | 'start' = 'near'): Point {
  if (prefer === 'start') {
    const l = p.lines?.[0] ?? p.rect;
    return { x: l.x + Math.min(l.height * 0.38, l.width / 2), y: l.y + l.height / 2 };
  }
  const r = p.rect;
  const m = mouthOf(ctx);
  const dx = Math.min(10, r.width / 4);
  const dy = r.height * 0.2;
  return { x: Math.max(r.x + dx, Math.min(r.x + r.width - dx, m.x)), y: Math.max(r.y + dy, Math.min(r.y + r.height - dy, m.y)) };
}

/** 指针就在这块东西跟前（视口像素） */
function pointerAt(ctx: SkillExecutionContext, r: Platform['rect'], within: number): boolean {
  const q = ctx.world.getSnapshot().signals.pointer;
  return q.insideViewport && q.x > r.x - within && q.x < r.x + r.width + within && q.y > r.y - within && q.y < r.y + r.height + within;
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

/** How vivid a colour is (0 grey … 1 fully saturated). */
function saturation(r: number, g: number, b: number): number {
  const hi = Math.max(r, g, b);
  const lo = Math.min(r, g, b);
  return hi === 0 ? 0 : (hi - lo) / hi;
}

/** Where its mouth roughly is, from the locomotion state alone (for scoring; skills use mouthOf). */
function roughMouth(loco: LocomotionSnapshot): { readonly x: number; readonly y: number } {
  return { x: loco.x + loco.facing * 22, y: loco.y - 40 };
}

/** What has been happening around it that it reacts to: pointer frights and pointer rests. */
class Watch {
  readonly reader = new ReaderWatch();
  frightAt: number | null = null;
  /** The input run in which it last snapped at the pointer: once per rest. */
  caughtRun = -1;
  /** The scroll run after which it last went to hang: once per pause. */
  hungRun = -1;
  #frame = -1;
  #anchor: EntityId | null = null;
  #anchorSince = 0;

  observe(snap: PageSnapshot, loco: LocomotionSnapshot): void {
    this.reader.observe(snap);
    if (snap.frameId === this.#frame) return;
    this.#frame = snap.frameId;
    const now = snap.timestamp;
    const ptr = snap.signals.pointer;
    const m = roughMouth(loco);
    if (ptr.insideViewport && ptr.speed > SWIPE_PX_PER_SEC && Math.hypot(ptr.x - m.x, ptr.y - m.y) < SWIPE_NEAR_PX) this.frightAt = now;
    if (loco.anchorPlatformId !== this.#anchor || loco.stance !== 'grounded') {
      this.#anchor = loco.stance === 'grounded' ? loco.anchorPlatformId : null;
      this.#anchorSince = now;
    }
  }

  /** How long it has been sitting on the same platform (seconds). */
  restedSec(now: number): number {
    return this.#anchor === null ? 0 : (now - this.#anchorSince) / 1000;
  }
}

/**
 * Camouflage (signature): turns the colour of what it stands on, in waves from head to tail, eyes left open and
 * following you, then pops back to green. Startled by a pointer swiping past, it does it at once; on a bright card
 * it does it after sitting there a while.
 */
function camouflage(w: Watch): SkillDefinition {
  return {
    meta: { id: 'camouflage', nameKey: 'skill.camouflage.name', cooldownSec: 40, maxTier: 'overlay', trigger: 'both', signature: true, userTargeting: false },
    verbs: ['mark'],
    scoreSuitability: (snapshot, loco) => {
      w.observe(snapshot, loco);
      const p = snapshot.platforms.find((q) => q.id === loco.anchorPlatformId);
      // a fright: no target (it hides right where it is, whatever the pointer is near)
      if (w.frightAt !== null && snapshot.timestamp - w.frightAt <= FRIGHT_FRESH_MS && loco.stance === 'grounded') return { targetId: null, score: TRIGGERED };
      // leaping, in behind a card say: asked for now, it does it once it has landed. Not on a whim (HABIT_SCORE)
      if (!p) return { targetId: null, score: loco.stance === 'airborne' && loco.offscreenDurationSec === 0 ? 0.01 : 0 };
      const [r, g, b, a] = p.surfaceColor;
      // a bright card it has sat on a while: worth blending into (a habit, under the trigger line)
      const vivid = a >= 128 ? saturation(r, g, b) : 0;
      const settled = Math.min(1, w.restedSec(snapshot.timestamp) / BRIGHT_CARD_SEC);
      return { targetId: p.id, score: 0.2 + 0.52 * Math.min(1, vivid * 1.4) * settled };
    },
    canTarget: (id, snapshot) => (snapshot.platforms.some((p) => p.id === id) ? true : { reasonKey: 'reason.camouflage.anchor' }),
    async execute(ctx) {
      const frightened = ctx.origin === 'auto' && w.frightAt !== null;
      w.frightAt = null;
      const { fx, stopped } = stage(ctx);
      try {
        ctx.setStage('approach');
        const anchor = ctx.locomotion.getState().anchorPlatformId;
        if (ctx.targetPlatformId !== null && anchor !== ctx.targetPlatformId) {
          if (!(await goToStand(ctx, [{ id: ctx.targetPlatformId }], 10))) {
            // no room to stand on it (its top too close under the page header, say): change colour right where it is,
            // into what is under its feet, not in front of the very thing it couldn't stand on; only from out of sight,
            // where the visitor who asked for it can't see it, does it come over
            const p = platformOf(ctx);
            if (p && !onStage(ctx)) await getNear(ctx, p, TONGUE_RANGE_PX);
          }
        }
        if (stopped()) return;
        ctx.setStage('windup');
        call(ctx, 'camouflage');
        // a fright skips the looking about: it freezes on the spot
        ctx.setPoseAndExpr(frightened ? 'interrupted' : 'x-eyeSwivel', frightened ? 'surprised' : 'curious');
        await ctx.waitSeconds(frightened ? 0.3 : 0.9);
        if (stopped()) return;
        ctx.setStage('sustain');
        const [r, g, b, a] = backdrop(ctx)?.surfaceColor ?? [0, 0, 0, 0];
        // a see-through platform, or the bottom edge of the window, takes the page's background
        const rgb: readonly [number, number, number] = a > 0.2 ? [r, g, b] : ctx.world.viewport.theme === 'dark' ? [32, 33, 36] : [246, 246, 244];
        fx.sound('chirp', 0.35);
        ctx.setPoseAndExpr('x-camoFreeze', 'x-sneaky');
        // two waves from head to tail: half way there, then all the way (the second starts once the first has reached the tail)
        const half = (a: number, b: number): number => Math.round((a + b) / 2);
        ctx.setPaletteOverride([half(48, rgb[0]), half(177, rgb[1]), half(115, rgb[2])]);
        await ctx.waitSeconds(CAMO_WAVE_SEC + 0.1);
        if (stopped()) return;
        ctx.setPaletteOverride(rgb);
        const s = ctx.locomotion.getState();
        // sure that nobody sees it, it sneaks a few steps, and freezes again; a fright keeps it where it is
        const to = frightened || ctx.world.viewport.reducedMotion ? null : strollSpot(ctx, s.facing, SNEAK_PX * ctx.world.viewport.scale);
        await ctx.waitSeconds(to === null ? CAMO_HOLD_SEC : CAMO_WAVE_SEC + 1.2);
        if (stopped()) return;
        if (to !== null) {
          if (ctx.locomotion.moveToPoint(to, { speed: 'walk' })) {
            ctx.setPoseAndExpr('walk', 'x-sneaky');
            await ctx.waitUntilArrived(3);
            if (stopped()) return;
          }
          ctx.setPoseAndExpr('x-camoFreeze', 'x-sneaky');
          await ctx.waitSeconds(CAMO_HOLD_SEC - CAMO_WAVE_SEC - 1.2);
          if (stopped()) return;
        }
        ctx.setStage('resolve');
        // its own colour comes back from head to tail, the way it went
        ctx.setPaletteOverride(null);
        ctx.setPoseAndExpr('shrug', frightened ? 'shy' : 'happy');
        await ctx.waitSeconds(CAMO_WAVE_SEC + 0.1);
        if (stopped() || frightened) return;
        // here I am
        ctx.setPoseAndExpr('cheer', 'joy');
        await ctx.waitSeconds(0.96);
      } finally {
        fx.dispose();
      }
    },
  };
}

/** The pointer coming this close to the button it is tugging: the visitor wants to press it, so it lets go (px) */
const WANTED_PX = 24;
/** How hard each heave on the button is, of all it has */
const HEAVES: ReadonlyArray<number> = [0.45, 0.7, 1];

/** 吐舌拽按钮：站在舌头够得着的地方，嗖地射出舌头粘住按钮，一下比一下使劲往回拽；第三下舌头一滑，按钮弹回去晃两晃，它自己也晃了晃神 */
function tonguePull(): SkillDefinition {
  const isControl = semanticIs('control');
  return {
    meta: { id: 'tongue-pull', nameKey: 'skill.tongue-pull.name', cooldownSec: 30, maxTier: 'composite', trigger: 'both', signature: false, userTargeting: true },
    verbs: ['tilt'],
    scoreSuitability: score(['tilt'], isControl, 0.55),
    canTarget: only(isControl, 'kit.target.semantic'),
    leavesTarget: true,
    async execute(ctx) {
      const { fx, stopped } = stage(ctx);
      try {
        ctx.setStage('approach');
        await approachWithin(ctx, TONGUE_RANGE_PX * ctx.world.viewport.scale, true);
        if (stopped()) return;
        const p = platformOf(ctx);
        // (still 'approach' when it gives up here: the runner says that it can't get there)
        if (!p || standsOn(ctx, p) || outOfReach(ctx, stickPoint(ctx, p), TONGUE_RANGE_PX * ctx.world.viewport.scale)) return;
        ctx.setStage('windup');
        call(ctx, 'tongue-pull');
        // spots it, and squares up to it
        ctx.setPoseAndExpr('look', 'focused');
        await ctx.waitSeconds(0.8);
        if (stopped()) return;
        ctx.setPoseAndExpr('windup', 'focused');
        await ctx.waitSeconds(0.45);
        if (stopped()) return;
        ctx.setStage('sustain');
        const at = stickPoint(ctx, p);
        // the tip: stuck to the button, going with it as it gives
        const tip = { x: at.x, y: at.y };
        const tongue = tongueFor(ctx, fx, () => tip);
        ctx.setPoseAndExpr('x-tongueShot', 'focused');
        await ctx.waitForMarker('tongueReach', 1.2);
        if (stopped()) return;
        fx.sound('tongue', 0.55);
        await shoot(ctx, tongue);
        if (stopped()) return;
        await ctx.waitSeconds(0.3);
        if (stopped()) return;
        // it heaves with its whole body (the clip's own frames), and the button gives just as far as it leans
        ctx.setPoseAndExpr('pull', 'focused');
        const most = Math.max(...PULL_LEAN);
        let hard = 0;
        let slipped = false;
        const leaning = (): number => {
          const f = ctx.puppet.getPoseFrame?.() ?? null;
          return f?.pose === 'pull' ? (PULL_LEAN[f.frame] ?? 0) / most : 0;
        };
        const tug = fx.tilt({
          strength: 1,
          contact: at,
          toward: mouthOf(ctx),
          hold: () => (slipped ? null : hard * leaning()),
          onMove: (q) => {
            tip.x = q.x;
            tip.y = q.y;
          },
        });
        // the visitor picked the button by pointing at it: only a pointer that comes back to it counts as wanting to press it
        let left = !pointerAt(ctx, p.rect, WANTED_PX);
        for (const [i, h] of HEAVES.entries()) {
          hard = h;
          fx.sound('step', 0.25 + 0.15 * i);
          // the last one stops at its hardest: the tongue slips off
          const until = ctx.world.clock.now() + (i < HEAVES.length - 1 ? PULL_SEC : PULL_SEC * 0.82) * 1000;
          let wanted = false;
          while (ctx.world.clock.now() < until && !wanted) {
            await ctx.waitSeconds(0);
            if (stopped()) return;
            const at2 = pointerAt(ctx, p.rect, WANTED_PX);
            wanted = left && at2;
            left ||= !at2;
          }
          if (wanted) break;
        }
        slipped = true;
        fx.sound('tongue', 0.5);
        ctx.setPoseAndExpr('interrupted', 'surprised');
        await retract(ctx, tongue, 0.1);
        if (stopped()) return;
        ctx.setStage('resolve');
        await ctx.waitSeconds(0.25);
        if (stopped()) return;
        ctx.setPoseAndExpr('dizzy', 'dizzy');
        await ctx.waitSeconds(0.9);
        await tug;
        if (stopped()) return;
        ctx.setPoseAndExpr('lick', 'happy');
        await ctx.waitSeconds(0.76);
        if (stopped()) return;
        ctx.setPoseAndExpr('idle', 'x-sneaky');
        await ctx.waitSeconds(0.8);
      } finally {
        fx.dispose();
      }
    },
  };
}

/** 舌卷一个字：舌头射到标题上，卷回一个字含在嘴边颠两下，玩够了原样放回 */
/** 舌头卷着字拽回嘴边用的秒数 */
const GLYPH_REEL_SEC = 0.32;

function tongueGlyph(): SkillDefinition {
  const isHeading = semanticIs('heading');
  return {
    meta: { id: 'tongue-glyph', nameKey: 'skill.tongue-glyph.name', cooldownSec: 70, maxTier: 'proxy', trigger: 'both', signature: false, userTargeting: true },
    verbs: ['pluck'],
    scoreSuitability: score(['pluck'], isHeading, 0.45),
    canTarget: only(isHeading, 'kit.target.semantic'),
    leavesTarget: true,
    async execute(ctx) {
      const { fx, stopped } = stage(ctx);
      try {
        ctx.setStage('approach');
        await approachWithin(ctx, TONGUE_RANGE_PX * ctx.world.viewport.scale, false, true);
        if (stopped()) return;
        const p = platformOf(ctx);
        if (!p || standsOn(ctx, p) || outOfReach(ctx, stickPoint(ctx, p, 'start'), TONGUE_RANGE_PX * ctx.world.viewport.scale)) return;
        ctx.setStage('windup');
        call(ctx, 'tongue-glyph');
        // rolls its eye round, and up to the letter
        ctx.setPoseAndExpr('x-eyeSwivel', 'curious');
        await ctx.waitSeconds(0.95);
        if (stopped()) return;
        ctx.setStage('sustain');
        const at = stickPoint(ctx, p, 'start');
        // 舌尖：粘住字以后跟着字走（字被舌头拽回嘴边，不是自己飘过去）
        const tip = { x: at.x, y: at.y };
        const tongue = tongueFor(ctx, fx, () => tip);
        ctx.setPoseAndExpr('x-tongueShot', 'focused');
        await ctx.waitForMarker('tongueReach', 1.2);
        if (stopped()) return;
        fx.sound('tongue', 0.55);
        await shoot(ctx, tongue);
        if (stopped()) return;
        // 字先卷到嘴边，再抛到头冠上颠：搁在嘴上的字有半个脑袋大，会挡住眼睛
        let reeledAt: number | null = null;
        const catchAt = (): Point => {
          const m = mouthOf(ctx);
          const crest = fx.head();
          const k = reeledAt === null ? 0 : Math.min(1, (ctx.world.clock.now() - reeledAt) / 300);
          const y = m.y - 6 * ctx.world.viewport.scale;
          return { x: m.x + (crest.x - m.x) * k, y: y + (crest.y + 3 * ctx.world.viewport.scale - y) * k };
        };
        ctx.setPoseAndExpr('catch', 'joy');
        const play = fx.pluck({
          juggles: 5,
          toss: 0.5,
          prefer: 'start',
          catchAt,
          // its head goes up to meet the letter each time
          onCatch: (n) => ctx.setPoseAndExpr(n % 2 === 1 ? 'catch' : 'toss', 'joy'),
          // and then it keeps it up there, dead still, and looks round to see who is watching
          restSec: 1.6,
          onRest: () => ctx.setPoseAndExpr('look', 'curious'),
          pullSec: GLYPH_REEL_SEC,
          onPull: (q) => {
            tip.x = q.x;
            tip.y = q.y;
          },
          // 颠完：舌头再伸出去，粘着字把它送回原位（不是字自己飘回去）
          onReturn: (q) => {
            tip.x = q.x;
            tip.y = q.y;
            tongue.extension = 1;
          },
        });
        // 字到了嘴边，舌头剩下的一小截一下收进去
        await ctx.waitSeconds(GLYPH_REEL_SEC);
        reeledAt = ctx.world.clock.now();
        await retract(ctx, tongue, 0.08);
        if (stopped()) return;
        fx.sound('tongue', 0.4);
        ctx.setPoseAndExpr('toss', 'x-blep');
        await play;
        if (stopped()) return;
        // 字放回去了：舌头收回来
        if (tongue.extension > 0) await retract(ctx, tongue, 0.16);
        if (stopped()) return;
        ctx.setStage('resolve');
        ctx.setPoseAndExpr('lick', 'happy');
        await ctx.waitSeconds(0.76);
        if (stopped()) return;
        ctx.setPoseAndExpr('idle', 'x-blep');
        await ctx.waitSeconds(0.8);
      } finally {
        fx.dispose();
      }
    },
  };
}

/** Half the drawn body's width at scale 1 (CSS px): a walk stops this far short of the end of what it stands on */
const HALF_BODY_PX = CHAMELEON_CHARACTER.heightPx * 0.6;

/** How far from the other pet it stays while it carries something about (px) */
const PEER_ROOM_PX = 130;

/**
 * Where a short stroll of distPx in direction dir ends on the stretch it stands on, its whole body still on it (not
 * hanging over the end of a small scene's floor). Tries the other way if that way has no room; null: no room either way
 */
function strollSpot(ctx: SkillExecutionContext, dir: 1 | -1, distPx: number): number | null {
  const s = ctx.locomotion.getState();
  const p = ctx.world.getSnapshot().platforms.find((q) => q.id === s.anchorPlatformId);
  const seg = p?.walkableSegments.find(([a, b]) => s.x >= a - 1 && s.x <= b + 1);
  if (!seg) return null;
  const vis = ctx.world.viewport.visible;
  const half = HALF_BODY_PX * ctx.world.viewport.scale;
  let lo = Math.max(seg[0], vis.x) + half;
  let hi = Math.min(seg[1], vis.x + vis.width) - half;
  // not into the other pet: what it carries would be all over its face
  for (const o of ctx.world.getPeers()) {
    if (o.anchorPlatformId !== s.anchorPlatformId) continue;
    if (o.x < s.x) lo = Math.max(lo, o.x + PEER_ROOM_PX * ctx.world.viewport.scale);
    else hi = Math.min(hi, o.x - PEER_ROOM_PX * ctx.world.viewport.scale);
  }
  if (lo > hi) return null;
  for (const d of [dir, -dir]) {
    const x = Math.max(lo, Math.min(hi, s.x + d * distPx));
    if (Math.abs(x - s.x) >= distPx * 0.45) return x;
  }
  return null;
}

/**
 * Where on the stand under it to put something back from: as near to the thing as the stand goes, body clear of it,
 * on the side it is on now (null: it is on no stand)
 */
function besideSpot(ctx: SkillExecutionContext, p: Platform): number | null {
  const s = ctx.locomotion.getState();
  const stand = ctx.world.getSnapshot().platforms.find((q) => q.id === s.anchorPlatformId);
  const seg = stand?.walkableSegments.find(([a, b]) => s.x >= a - 1 && s.x <= b + 1);
  if (!seg) return null;
  const vis = ctx.world.viewport.visible;
  const half = HALF_BODY_PX * ctx.world.viewport.scale;
  const lo = Math.max(seg[0], vis.x) + half;
  const hi = Math.min(seg[1], vis.x + vis.width) - half;
  if (hi < lo) return null;
  const cx = p.rect.x + p.rect.width / 2;
  const side = s.x <= cx ? -1 : 1;
  // under the stand (a badge below the note it stands on): just so far off that the badge, held out in front of its
  // mouth, goes straight down from there and not back across its face; level with it: beside it, a body's half-width off its edge
  const below = p.rect.y >= s.y - 4;
  const mouth = Math.abs(mouthOf(ctx).x - s.x);
  const want = below ? cx + side * (mouth + heldAhead(ctx, p)) : cx + side * (p.rect.width / 2 + half + 4);
  return Math.max(lo, Math.min(hi, want));
}

/**
 * 叼走小徽章：舌头粘住一个小徽章或小图标卷到嘴边，叼着溜达一小段，再走到它旁边原样放回去
 * （从舌头够得着的老远放，徽章像自己弹回去的）
 */
/** The longest it walks off with the badge in its mouth before it stops to look about (s) */
const CARRY_SEC = 2.4;
/** The longest it holds the badge, walk back included (s): it puts it back wherever it is by then */
const CARRY_MAX_SEC = 9;
/** Half way it stops to look about: nobody has noticed? (s) */
const CARRY_PAUSE_SEC = 1.3;
/**
 * The badge in its mouth, as a share of its size on the page: a little smaller (held up front, not a disc on its head),
 * not shrunk to half (things don't shrink when you pick them up)
 */
const HELD_SCALE = 0.85;

/** How far in front of its mouth the middle of the badge it carries is: it has it by the edge */
function heldAhead(ctx: SkillExecutionContext, p: Platform): number {
  const scale = ctx.world.viewport.scale;
  return Math.max(4 * scale, (p.rect.width * HELD_SCALE) / 2 - 5 * scale);
}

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
    leavesTarget: true,
    async execute(ctx) {
      const { fx, stopped } = stage(ctx);
      try {
        ctx.setStage('approach');
        await approachWithin(ctx, TONGUE_RANGE_PX * ctx.world.viewport.scale);
        if (stopped()) return;
        const p = platformOf(ctx);
        if (!p || standsOn(ctx, p) || outOfReach(ctx, stickPoint(ctx, p), TONGUE_RANGE_PX * ctx.world.viewport.scale)) return;
        ctx.setStage('windup');
        call(ctx, 'badge-carry');
        ctx.setPoseAndExpr('x-eyeSwivel', 'x-sneaky');
        await ctx.waitSeconds(0.95);
        if (stopped()) return;
        ctx.setStage('sustain');
        const at = stickPoint(ctx, p);
        // the tip: stuck to the badge, so the tongue is what drags it to its mouth and pushes it back home
        const tip = { x: at.x, y: at.y };
        const tongue = tongueFor(ctx, fx, () => tip);
        ctx.setPoseAndExpr('x-tongueShot', 'focused');
        await ctx.waitForMarker('tongueReach', 1.2);
        if (stopped()) return;
        fx.sound('tongue', 0.55);
        await shoot(ctx, tongue);
        if (stopped()) return;
        // 叼着近的那条边：嘴咬在徽章边上，徽章在嘴前面，不盖住眼睛，也不盖住咬着它的嘴
        const grip = { x: at.x - (p.rect.x + p.rect.width / 2), y: at.y - (p.rect.y + p.rect.height / 2) };
        const hold = (): Point => {
          const m = mouthOf(ctx);
          const scale = ctx.world.viewport.scale;
          const ahead = ctx.puppet.getPoseFrame?.()?.mirror ?? ctx.locomotion.getState().facing;
          return { x: m.x + ahead * heldAhead(ctx, p), y: m.y + 2 * scale };
        };
        ctx.setPoseAndExpr('peek', 'x-sneaky');
        let putDown = false;
        const got = { held: false };
        const carry = fx.lift({
          carrySec: CARRY_MAX_SEC,
          anchor: hold,
          hold: 'at',
          heldScale: HELD_SCALE,
          putWhen: () => putDown,
          onMove: (q, phase) => {
            tip.x = q.x + grip.x;
            tip.y = q.y + grip.y;
            if (phase === 'hold' && !got.held) {
              // in its mouth: the last bit of tongue goes in
              got.held = true;
              void retract(ctx, tongue, 0.1);
            } else if (phase === 'put' && got.held) {
              // putting it back: the tongue comes out with it and pushes it home
              got.held = false;
              tongue.extension = 1;
            }
          },
        });
        // it stands still until the badge is in its mouth
        for (const until = ctx.world.clock.now() + 700; !got.held && ctx.world.clock.now() < until; ) {
          await ctx.waitSeconds(0);
          if (stopped()) return;
        }
        if (!got.held) {
          // it won't come off (a real button: the page doesn't lend those): it lets go and leaves it at that,
          // rather than sneak off and back with nothing in its mouth
          await retract(ctx, tongue, 0.2);
          if (stopped()) return;
          ctx.setStage('resolve');
          ctx.setPoseAndExpr('shrug', 'shy');
          await ctx.waitSeconds(1.2);
          if (stopped()) return;
          ctx.setPoseAndExpr('idle', 'neutral');
          await ctx.waitSeconds(0.6);
          return;
        }
        // pleased with itself
        ctx.setPoseAndExpr('sit', 'happy');
        await ctx.waitSeconds(0.6);
        if (stopped()) return;
        /** walks there with it in its mouth, and stops */
        const sneakTo = async (x: number | null, sec: number): Promise<void> => {
          if (x === null || !ctx.locomotion.moveToPoint(x)) return;
          ctx.setPoseAndExpr('carry', 'x-sneaky');
          await ctx.waitUntilArrived(sec);
          if (!stopped()) ctx.setPoseAndExpr('peek', 'x-sneaky');
        };
        // 叼着溜开一小段（身子留在脚下这块台面上，不走到小场景的边外），再溜回来放下
        const s = ctx.locomotion.getState();
        await sneakTo(strollSpot(ctx, s.facing === 1 ? -1 : 1, 90 * ctx.world.viewport.scale), CARRY_SEC);
        if (stopped()) return;
        await ctx.waitSeconds(0.25);
        if (stopped()) return;
        ctx.setPoseAndExpr('x-eyeSwivel', 'x-sneaky');
        await ctx.waitSeconds(CARRY_PAUSE_SEC);
        if (stopped()) return;
        // back to the badge: as close as this stand goes, facing it, and it sets it down from there
        await sneakTo(besideSpot(ctx, p), 3);
        if (stopped()) return;
        // the badge comes out of its mouth: turn to face where it goes (a step that way turns it round)
        const by = ctx.locomotion.getState();
        const dir = p.rect.x + p.rect.width / 2 >= by.x ? 1 : -1;
        if (by.facing !== dir) await sneakTo(by.x + dir * 14, 1);
        if (stopped()) return;
        ctx.setPoseAndExpr('x-tongueShot', 'happy');
        await ctx.waitForMarker('tongueReach', 1.2);
        if (stopped()) return;
        putDown = true;
        await carry;
        if (stopped()) return;
        await retract(ctx, tongue, 0.2);
        if (stopped()) return;
        ctx.setStage('resolve');
        ctx.setPoseAndExpr('lick', 'happy');
        await ctx.waitSeconds(0.76);
        if (stopped()) return;
        ctx.setPoseAndExpr('idle', 'happy');
        await ctx.waitSeconds(0.7);
      } finally {
        fx.dispose();
      }
    },
  };
}

/** The pointer, resting near its mouth (null: nowhere near, moving, or outside the page). */
/** How much farther than its usual tongue it reaches for a pointer the visitor asked it to catch */
const USER_CATCH_REACH = 3;

/** How far short of x (px) the stand under its feet leaves it, walked to the end */
function shortOf(ctx: SkillExecutionContext, x: number): number {
  const s = ctx.locomotion.getState();
  const seg = platformOf(ctx, s.anchorPlatformId)?.walkableSegments.find(([a, b]) => s.x >= a - 1 && s.x <= b + 1);
  return seg ? Math.max(0, seg[0] - x, x - seg[1]) : 0;
}

/** The smallest thing on the page under a point (a button the pointer rests on, else the card round it); null: bare page */
function platformUnder(snap: PageSnapshot, at: Point): Platform | null {
  let best: Platform | null = null;
  for (const q of snap.platforms) {
    const r = q.rect;
    if (q.semantic === 'edge' || at.x < r.x - 4 || at.x > r.x + r.width + 4 || at.y < r.y - 4 || at.y > r.y + r.height + 4) continue;
    if (best === null || r.width * r.height < best.rect.width * best.rect.height) best = q;
  }
  return best;
}

function restingPointer(snap: PageSnapshot, loco: LocomotionSnapshot): { readonly x: number; readonly y: number } | null {
  const ptr = snap.signals.pointer;
  if (!ptr.insideViewport || snap.signals.idleMs < BUG_REST_MS) return null;
  const m = roughMouth(loco);
  const d = Math.hypot(ptr.x - m.x, ptr.y - m.y);
  // not right on top of it (you may be about to pick it up), and within reach of its tongue
  const onIt = Math.abs(ptr.x - loco.x) < 26 && ptr.y > loco.y - 70 && ptr.y < loco.y + 4;
  return d <= BUG_NEAR_PX && !onIt ? { x: ptr.x, y: ptr.y } : null;
}

/**
 * Cursor catch: leave the pointer resting near it and it takes it for a bug: both eyes lock on, it rocks twice to
 * aim, the tongue flicks out and taps the pointer, and it chews. Asked to show it on a particular element (a demo
 * with a pointer drawn on the page, where a phone has no pointer at all), that element's centre is the bug: it comes
 * within reach of it, faces it and catches it there.
 */
function cursorCatch(w: Watch): SkillDefinition {
  return {
    meta: { id: 'cursor-catch', nameKey: 'skill.cursor-catch.name', cooldownSec: 20, maxTier: 'overlay', trigger: 'both', signature: false, userTargeting: false, needsPointer: true },
    verbs: [],
    scoreSuitability: (snapshot, loco) => {
      w.observe(snapshot, loco);
      const bug = loco.stance === 'grounded' && w.caughtRun !== w.reader.inputRuns ? restingPointer(snapshot, loco) : null;
      return { targetId: null, score: bug ? TRIGGERED : 0.1 };
    },
    async execute(ctx) {
      w.caughtRun = w.reader.inputRuns;
      const { fx, stopped } = stage(ctx);
      const scale = ctx.world.viewport.scale;
      const pointer = (): Point | null => {
        const p = ctx.world.getSnapshot().signals.pointer;
        return p.insideViewport ? { x: p.x, y: p.y } : null;
      };
      const shown = platformOf(ctx);
      const spot = (): Point | null => {
        const p = platformOf(ctx);
        return p ? { x: p.rect.x + p.rect.width / 2, y: p.rect.y + p.rect.height / 2 } : null;
      };
      try {
        ctx.setStage('approach');
        // turn to face it (a step toward it), and come within reach
        let bug = shown ? null : pointer();
        if (!shown && bug === null && ctx.origin === 'user') {
          // asked by the very click that brought the pointer onto the page: the page scan hears of it a moment later
          await ctx.waitSeconds(0.15);
          if (stopped()) return;
          bug = pointer();
        }
        if (shown) await approachWithin(ctx, TONGUE_RANGE_PX * scale);
        else if (bug) {
          // a pointer up or down the page from it (resting on a button it was just asked from): first to a stand at
          // that height, beside the thing under the pointer; a tongue cut short in mid air catches nothing
          // (the same when this stand ends far short of it: a short note at the other end of the page)
          const level = Math.abs(bug.y - mouthOf(ctx).y) <= TONGUE_RANGE_PX * scale * 0.6;
          const short = shortOf(ctx, bug.x) > TONGUE_RANGE_PX * scale;
          if (!level || short) {
            const at = bug;
            await readAround(ctx, () => standsNear(ctx.world.getSnapshot(), ctx.world.viewport.visible, at).length > 0);
            if (stopped()) return;
            const snap = ctx.world.getSnapshot();
            const under = platformUnder(snap, bug);
            // (a little to its own side of the pointer, not right under it: the tongue would go over its own head)
            const side = ctx.locomotion.getState().x <= bug.x ? -1 : 1;
            if (!short && under !== null) await getNear(ctx, under, TONGUE_RANGE_PX * scale, { x: bug.x + side * BUG_CLEAR_PX * scale, aimX: bug.x });
            else {
              // the far end of the page, or nothing under it to stand beside (a strip of buttons kept clear of pets): the
              // stand nearest it that it can get to, of those nearer than its own
              const all = standsNear(snap, ctx.world.viewport.visible, bug);
              const own = all.findIndex((c) => c.id === ctx.locomotion.getState().anchorPlatformId);
              await goToStand(ctx, own < 0 ? all : all.slice(0, own), 10);
            }
            if (stopped()) return;
          }
          let s = ctx.locomotion.getState();
          const dir = bug.x >= s.x ? 1 : -1;
          // the pointer is over its body: back off first, as far as this stand goes
          const close = BUG_CLEAR_PX * scale - Math.abs(bug.x - s.x);
          if (close > 0 && ctx.locomotion.moveToPoint(s.x - dir * close)) {
            await ctx.waitUntilArrived(2);
            if (stopped()) return;
            s = ctx.locomotion.getState();
          }
          const far = Math.abs(bug.x - s.x) - BUG_NEAR_PX * 0.6 * scale;
          const to = far > 0 ? s.x + dir * far : s.facing !== dir ? s.x + dir * 14 : null;
          if (to !== null && ctx.locomotion.moveToPoint(to)) await ctx.waitUntilArrived(4);
        } else if (!onStage(ctx)) {
          // no pointer to go to, and it stands on the window's bottom edge, where it never stays: up to the nearest stand first
          const s = ctx.locomotion.getState();
          const stands = (): StandChoice[] => standsNear(ctx.world.getSnapshot(), ctx.world.viewport.visible, s);
          await readAround(ctx, () => stands().length > 0);
          await goToStand(ctx, stands(), 10);
        }
        if (stopped()) return;
        ctx.setStage('windup');
        call(ctx, 'cursor-catch');
        // eyes locked on; it sinks down low, once, and then not a muscle moves
        ctx.setPoseAndExpr('look', 'curious');
        await ctx.waitSeconds(0.7);
        if (stopped()) return;
        ctx.setPoseAndExpr('peek', 'focused');
        await ctx.waitSeconds(1.2);
        if (stopped()) return;
        // draws its head back: now
        ctx.setPoseAndExpr('windup', 'focused');
        await ctx.waitSeconds(0.45);
        if (stopped()) return;
        ctx.setStage('sustain');
        const m = mouthOf(ctx);
        const facing = ctx.locomotion.getState().facing;
        const target = (shown ? spot() : pointer()) ?? { x: m.x + facing * 110 * scale, y: m.y - 30 * scale };
        // only as far as the tongue reaches; asked to show it (a pointer left on the button it was asked from, with no
        // stand anywhere near), the tongue goes the whole way: it shoots out a long one rather than stop short in mid air
        const dx = target.x - m.x;
        const dy = target.y - m.y;
        const d = Math.hypot(dx, dy);
        const reach = TONGUE_RANGE_PX * scale * (ctx.origin === 'user' && !shown ? USER_CATCH_REACH : 1);
        const at: Point = d > reach ? { x: m.x + (dx / d) * reach, y: m.y + (dy / d) * reach } : target;
        const tongue = tongueFor(ctx, fx, () => at);
        ctx.setPoseAndExpr('x-tongueShot', 'focused');
        await ctx.waitForMarker('tongueReach', 1.2);
        if (stopped()) return;
        fx.sound('tongue', 0.6);
        // the bug flew off while it was aiming: it shoots at where it was
        const gone = !shown && ctx.origin === 'auto' ? pointer() : null;
        const missed = gone !== null && Math.hypot(gone.x - target.x, gone.y - target.y) > BUG_MOVED_PX * scale;
        await shoot(ctx, tongue, 0.1);
        if (stopped()) return;
        // the tip stays on the bug long enough to be seen
        await ctx.waitSeconds(0.32);
        if (stopped()) return;
        await retract(ctx, tongue, 0.2);
        if (stopped()) return;
        ctx.setStage('resolve');
        if (missed) {
          ctx.setPoseAndExpr('sit', 'surprised');
          await ctx.waitSeconds(0.8);
          if (stopped()) return;
          ctx.setPoseAndExpr('shrug', 'x-blep');
          await ctx.waitSeconds(0.8);
          return;
        }
        // chews on it … and there is nothing in its mouth: puts its tongue out to make sure
        ctx.setPoseAndExpr('grab', 'focused');
        await ctx.waitSeconds(0.5);
        if (stopped()) return;
        ctx.setPoseAndExpr('sit', 'focused');
        await ctx.waitSeconds(0.7);
        if (stopped()) return;
        ctx.setPoseAndExpr('sit', 'curious');
        await ctx.waitSeconds(0.9);
        if (stopped()) return;
        ctx.setPoseAndExpr('lick', 'happy');
        await ctx.waitSeconds(0.76);
        if (stopped()) return;
        ctx.setPoseAndExpr('shrug', 'happy');
        await ctx.waitSeconds(0.7);
      } finally {
        fx.dispose();
      }
    },
  };
}

/** A card it can hang under: a real block, wide enough, its top and bottom both on screen. */
/** Half its width as drawn hanging, tail and tongue included, as a share of its height */
const HANG_HALF_WIDTH = 0.6;
/** Room it needs under a card to hang there in view (CSS px) */
const HANG_ROOM_PX = 120;
/** Thinner than this it is a line, not a card with a bottom edge */
const HANG_MIN_HEIGHT_PX = 24;

/**
 * A card it can hang under. Picking one by itself it wants the card's bottom in the upper three quarters of the view;
 * asked for a particular card, room for its body under it is enough.
 */
function hangable(p: Platform, vh: number, asked = false): boolean {
  const bottom = p.rect.y + p.rect.height;
  // a card's bottom, not a rule: a thin line (a floor under a picture) has nothing drawn underneath to hang from.
  // And a card, not a paragraph: it climbs down the side to get under, and words with no box round them have no
  // side to climb and no edge underneath (perception makes only boxed things climbable)
  return (
    p.semantic !== 'edge' &&
    p.semantic !== 'control' &&
    (p.climbLeft || p.climbRight) &&
    !p.isFixed &&
    p.rect.width >= 140 &&
    p.rect.height >= HANG_MIN_HEIGHT_PX &&
    p.rect.y > 60 &&
    bottom < (asked ? vh - HANG_ROOM_PX : vh * 0.75)
  );
}

/** Where along the card's bottom it can hang without covering what is written underneath */
function clearSpots(snapshot: PageSnapshot, p: Platform, scale: number): number[] {
  const h = CHAMELEON_CHARACTER.heightPx * scale;
  return hangSpots(snapshot, p, h, h * HANG_HALF_WIDTH, CHAMELEON_HANG_DROP);
}

/** The clear spot nearest to x */
function nearestSpot(spots: ReadonlyArray<number>, x: number): number | null {
  return spots.reduce<number | null>((best, q) => (best === null || Math.abs(q - x) < Math.abs(best - x) ? q : best), null);
}

/**
 * Tail hang: when you stop after a long scroll down, it climbs onto a card and down its side and hangs under it by
 * its tail, upside down, reading along; then it climbs back up.
 */
function tailHang(w: Watch): SkillDefinition {
  return {
    meta: { id: 'tail-hang', nameKey: 'skill.tail-hang.name', cooldownSec: 60, maxTier: 'overlay', trigger: 'both', signature: false, userTargeting: true },
    verbs: [],
    scoreSuitability: (snapshot, loco) => {
      w.observe(snapshot, loco);
      const vh = snapshot.viewport.bottom ?? snapshot.viewport.height;
      let best: Platform | null = null;
      let bestD = Infinity;
      for (const p of snapshot.platforms) {
        if (!hangable(p, vh)) continue;
        const d = Math.abs(p.rect.x + p.rect.width / 2 - loco.x) + Math.abs(p.rect.y - loco.y);
        // and nothing written right under it, at one end at least: it would hang in front of the words
        if (d < bestD && clearSpots(snapshot, p, 1).length > 0) {
          best = p;
          bestD = d;
        }
      }
      if (!best) return { targetId: null, score: 0 };
      const r = w.reader;
      const since = snapshot.signals.msSinceScroll;
      const paused = r.runPx >= LONG_SCROLL_PX && since >= HANG_PAUSE_MS && since < HANG_PAUSE_STALE_MS && w.hungRun !== r.scrollRuns;
      return { targetId: best.id, score: paused ? TRIGGERED : 0.12 };
    },
    canTarget: (id, snapshot) => {
      const p = snapshot.platforms.find((q) => q.id === id);
      return p && hangable(p, snapshot.viewport.bottom ?? snapshot.viewport.height, true) ? true : { reasonKey: 'reason.hang.target' };
    },
    async execute(ctx) {
      w.hungRun = w.reader.scrollRuns;
      const { fx, stopped } = stage(ctx);
      const loco = ctx.locomotion;
      try {
        ctx.setStage('approach');
        const p = platformOf(ctx);
        const scale = ctx.world.viewport.scale;
        const spotOn = (card: Platform): number | null => nearestSpot(clearSpots(ctx.world.getSnapshot(), card, scale), loco.getState().x);
        if (p && loco.getState().anchorPlatformId !== p.id) {
          const at = spotOn(p);
          await goToStand(ctx, [{ id: p.id, ...(at === null ? {} : { anchorRatio: (at - p.rect.x) / p.rect.width }) }], 12);
        }
        // couldn't get onto the card: no hanging upside down from whatever it is standing on instead
        if (stopped() || (p !== undefined && loco.getState().anchorPlatformId !== p.id)) return;
        const st = loco.getState();
        let here = platformOf(ctx, st.anchorPlatformId);
        // just round the corner it climbs down (the side nearer to it): the stretch it crawls along underneath is
        // drawn upright, and a long crawl like that looks like it is standing on thin air. The corner with nothing
        // written under it; asked for by a visitor, the nearer one if both have
        const sideOf = (card: Platform, x: number): number => (x < card.rect.x + card.rect.width / 2 ? card.rect.x : card.rect.x + card.rect.width);
        const cornerSpot = (card: Platform, x: number): number | null => {
          const spots = clearSpots(ctx.world.getSnapshot(), card, scale);
          const own = spots.filter((q) => sideOf(card, q) === sideOf(card, x));
          return own.length > 0 ? nearestSpot(own, sideOf(card, x)) : nearestSpot(spots, sideOf(card, spots[0] ?? x));
        };
        let spot = here ? cornerSpot(here, st.x) : null;
        if (here && spot !== null && sideOf(here, spot) !== sideOf(here, st.x)) {
          // the other end: over there first, along the top
          if (loco.moveToPoint(spot, { speed: paceTo(ctx, spot) })) await ctx.waitUntilArrived(5);
          if (stopped()) return;
          here = platformOf(ctx, loco.getState().anchorPlatformId);
          spot = here ? cornerSpot(here, loco.getState().x) : null;
        }
        if (spot === null && ctx.origin !== 'user') return;
        // up to the very corner on its own feet, then a look over the edge, then down
        if (here) {
          const x = loco.getState().x;
          const edge = sideOf(here, x);
          const inset = Math.min(HALF_BODY_PX * scale * 0.6, here.rect.width / 2);
          const corner = edge === here.rect.x ? edge + inset : edge - inset;
          if (Math.abs(x - corner) > inset && loco.moveToPoint(corner, { speed: paceTo(ctx, corner) })) await ctx.waitUntilArrived(5);
          if (stopped()) return;
        }
        ctx.setStage('windup');
        ctx.setPoseAndExpr('x-eyeSwivel', 'curious');
        await ctx.waitSeconds(0.7);
        if (stopped()) return;
        ctx.setStage('sustain');
        here = platformOf(ctx, loco.getState().anchorPlatformId);
        const hanging = here !== undefined && typeof loco.hangUnder === 'function' && loco.hangUnder(here.id, spot ?? sideOf(here, loco.getState().x));
        // no edge to hang from here (too close to the bottom of the screen, say): the upside-down pose would hang in the air
        if (!hanging && typeof loco.hangUnder === 'function') return;
        const cardId = here?.id ?? null;
        /** round the corner and under the card: from there on it goes along by its tail, not on its feet */
        const under = (): boolean => {
          const now = loco.getState();
          const r = platformOf(ctx, cardId)?.rect;
          return r !== undefined && now.stance === 'climbing' && now.y >= r.y + r.height - 1 && now.x > r.x + 1 && now.x < r.x + r.width - 1;
        };
        if (hanging) {
          // down the side and round underneath, until it hangs still: the body climbs or walks as the way there takes it
          for (let t = 0; t < 4; t += 0.05) {
            ctx.setPoseAndExpr(under() ? 'x-tailHang' : 'idle', 'focused');
            await ctx.waitSeconds(0.05);
            if (stopped()) return;
            const now = loco.getState();
            if (!now.inTransit && now.stance === 'climbing') break;
          }
        }
        if (stopped()) return;
        call(ctx, 'tail-hang');
        fx.sound('chirp', 0.25);
        // lets itself swing, hangs still to read a while, and swings again
        for (const [pose, expr, sec] of [['x-tailHang', 'joy', SWING_SEC], ['hang', 'curious', 2.7], ['x-tailHang', 'happy', SWING_SEC]] as const) {
          ctx.setPoseAndExpr(pose, expr);
          await ctx.waitSeconds(sec);
          if (stopped()) return;
        }
        ctx.setStage('resolve');
        if (hanging) {
          // climbs back up the way it came: along by its tail as far as the corner, then up the side on its feet
          if (loco.moveToPoint(loco.getState().x))
            for (let t = 0; t < 6 && (t < 0.1 || loco.getState().inTransit); t += 0.05) {
              ctx.setPoseAndExpr(under() ? 'x-tailHang' : 'idle', 'happy');
              await ctx.waitSeconds(0.05);
              if (stopped()) return;
            }
        }
        ctx.setPoseAndExpr('idle', 'happy');
        await ctx.waitSeconds(0.5);
      } finally {
        fx.dispose();
      }
    },
  };
}

/** Fresh skill definitions every call; the skills of one call share what they watch. */
export function createChameleonSkills(): SkillDefinition[] {
  const w = new Watch();
  return [camouflage(w), cursorCatch(w), tonguePull(), tongueGlyph(), badgeCarry(), tailHang(w)];
}

/** Skills it casts the moment something gives it a reason (a fright, a resting pointer, a pause after scrolling). */
export const CHAMELEON_REACTIONS: ReadonlyArray<string> = ['camouflage', 'cursor-catch', 'tail-hang'];
/** Tongue tricks it does now and then on its own. */
export const CHAMELEON_HABITS: ReadonlyArray<string> = ['tongue-pull', 'tongue-glyph'];
