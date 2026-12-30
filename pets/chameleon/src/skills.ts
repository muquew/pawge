/**
 * The Pixel Chameleon's six skills. It is shy and greedy: it turns the colour of what it stands on when it feels
 * seen (a pointer swiping past) or when it's been sitting on a bright card a while; it shoots its tongue at your
 * pointer if you leave it resting nearby, as if it were a bug; it hangs under a card by its tail to read along
 * when you pause after a long scroll; and now and then it tugs a button or reels in a letter with its tongue.
 * Effects go through the kit's verb effectors; the long tongue is the pet's own overlay prop (tongue.ts), so it
 * plays in full under any policy.
 */
import type { EntityId, InteractionVerb, LocomotionSnapshot, PageSnapshot, PlatformSemantic, SkillDefinition, SkillExecutionContext } from '@pawge/contracts';
import { hangSpots, withHeadroom, type HangRoom } from '@pawge/kit-motion';
import { bubbleAnchor, createSkillEffects, goToStand, paceTo, pickTarget, readAround, ReaderWatch, rectInside, sceneAround, standsIn, standsNear, type StandChoice, type VerbEffects } from '@pawge/kit-skills';
import { CAMO_WAVE_SEC, PULL_LEAN, PULL_SEC, SWING_SEC } from './art/sprite.js';
import { CHAMELEON_CHARACTER, CHAMELEON_HANG_DROP, CHAMELEON_PAINT_BOX, CHAMELEON_VOICE } from './character.js';
import { drawnScale } from './size.js';
import { mouthAt, mouthOf, retract, shoot, TONGUE_RANGE_PX, TongueProp, type Point } from './tongue.js';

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
/**
 * It strikes at the pointer from this far to the side of it (feet to pointer, px at scale 1), and from no nearer than
 * BUG_CLEAR_PX if there is room: its mouth shoots out 47 px in front of its feet, and the tongue is the whole trick, so
 * at least 60 px of it have to show
 */
const BUG_BEST_PX = 130;
const BUG_CLEAR_PX = 107;
/** The tongue still shows well enough from this much of that */
const BUG_ROOM = 0.75;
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

/** What it did last on its own it is less taken with the next time: the letter one time, the button the other, where the page has both */
const SAME_AGAIN = 0.75;
/** How many things it looks at, best first, for one its tongue can get to */
const LOOKS = 4;

/** The best thing of this kind that its tongue can get to. One it would only reach at full stretch it does when asked, not on a whim */
function score(w: Watch, id: string, verbs: ReadonlyArray<InteractionVerb>, filter: (p: Platform) => boolean, weight: number, manner: Manner): SkillDefinition['scoreSuitability'] {
  return (snapshot, loco) => {
    w.observe(snapshot, loco);
    const no = new Set<EntityId>();
    let stretched: EntityId | null = null;
    for (let i = 0; i < LOOKS; i++) {
      const r = pickTarget(verbs, snapshot, loco, { filter: (p) => !no.has(p.id) && filter(p) });
      const p = r.targetId === null ? undefined : snapshot.platforms.find((q) => q.id === r.targetId);
      if (!p) break;
      if (w.judge(snapshot, `whim ${manner} ${p.id}`, () => onAWhim(w, snapshot, p, manner))) return { targetId: p.id, score: r.score * weight * (w.lastHabit === id ? SAME_AGAIN : 1) };
      if (stretched === null && w.judge(snapshot, `reach ${manner} ${p.id}`, () => withinReach(w, snapshot, p, manner))) stretched = p.id;
      no.add(p.id);
    }
    return { targetId: stretched, score: stretched === null ? 0 : 0.01 };
  };
}

/** Only things of this kind, and of those only the ones its tongue can get to from somewhere on the page */
function only(w: Watch, filter: (p: Platform) => boolean, reasonKey: string, manner: Manner): NonNullable<SkillDefinition['canTarget']> {
  return (id, snapshot) => {
    const p = snapshot.platforms.find((q) => q.id === id);
    if (!p || !filter(p)) return { reasonKey };
    return withinReach(w, snapshot, p, manner) ? true : { reasonKey: 'reason.reach' };
  };
}

/** How it goes at a thing: `near` for the side of it nearest its mouth, `slant` too, but from farther back the higher it is (a button it tugs), `start` for the first letter of a line, `over`: not at all, it stands in front of it */
type Manner = 'near' | 'slant' | 'start' | 'over';

/** The part of a thing its tongue goes for (viewport px) */
interface Aim {
  readonly manner: Manner | 'bug';
  /** Where it is along the page, and how far it goes to either side of there */
  readonly cx: number;
  readonly half: number;
  readonly top: number;
  readonly bottom: number;
  /** Where the tongue sticks, seen from this mouth */
  readonly stick: (mouth: Point) => Point;
}

function aimFor(p: Platform, manner: Manner): Aim {
  const r = p.rect;
  if (manner !== 'start') return { manner, cx: r.x + r.width / 2, half: r.width / 2, top: r.y, bottom: r.y + r.height, stick: (m) => stickAt(p, m, 'near') };
  const at = stickAt(p, { x: r.x, y: r.y }, 'start');
  const l = p.lines?.[0] ?? r;
  return { manner, cx: at.x, half: 0, top: l.y, bottom: l.y + l.height, stick: () => at };
}

/** The pointer, taken for a bug */
function aimForBug(at: Point): Aim {
  return { manner: 'bug', cx: at.x, half: 0, top: at.y, bottom: at.y, stick: () => at };
}

/** The other pet, on the same stand or on one level with it: where it is, and how far from it a body has to stay clear */
interface InTheWay {
  readonly on: EntityId | null;
  readonly x: number;
  readonly y: number;
  readonly gap: number;
  readonly tall: number;
}

/** What it knows when it picks a place to do its trick from */
interface Lookout {
  /** How long its tongue is, and how long it may get (px) */
  readonly range: number;
  readonly tongue: number;
  /** Drawn size, and the screen's ratio */
  readonly scale: number;
  readonly dpr: number;
  /** Where it is now, and on what (null: it is not standing anywhere the visitor can see) */
  readonly from: { readonly x: number; readonly facing: 1 | -1; readonly on: EntityId | null };
  readonly others: ReadonlyArray<InTheWay>;
  /** The left and right edge of what the visitor sees */
  readonly view: readonly [number, number];
}

/** A place along a stand to do the trick from */
interface Spot {
  readonly x: number;
  /** Which side of the thing that is */
  readonly side: 1 | -1;
  /** The lower the better: how far it has to walk, and how far that is from where it would best stand */
  readonly cost: number;
  /** The tongue would come back over its own head, or it would stand on top of the other pet */
  readonly poor: boolean;
}

/** This near to where it would best stand (px at scale 1) it is there: it doesn't walk a few steps for nothing */
const THERE_PX = 60;
/** How long it looks at a bug it has just noticed, before it goes after it */
const NOTICE_BUG_SEC = 0.45;
/** The furthest it backs off without turning round (px at scale 1) */
const BACK_OFF_PX = 110;
/** A step this long (px at scale 1) turns it round */
const TURN_PX = 14;
/** What it would rather walk than do (px at scale 1): hop over the other pet; jump to another stand; shoot its tongue across the other pet; stand where the tongue comes back over its own head, or on top of the other pet */
const HOP_COST_PX = 120;
const JUMP_COST_PX = 60;
const ACROSS_COST_PX = 320;
const POOR_COST_PX = 600;
/** The first letter from the left, unless it saves some steps to come from the right; level with the line, always from the left if there is room (from the right its tongue would lie along the words) */
const RIGHT_COST_PX = 30;
const ALONG_WORDS_COST_PX = 300;

/** How far to the side of the middle of the thing its feet would best be, and how near at the least (its mouth clear of the thing) */
function standOff(aim: Aim, side: 1 | -1, mouthY: number, { range, scale }: Lookout): { readonly best: number; readonly least: number } {
  if (aim.manner === 'bug') return { best: BUG_BEST_PX * scale, least: BUG_CLEAR_PX * scale };
  if (aim.manner === 'start') {
    // the tongue goes for the first letter: off the start of the line it never sweeps over the rest of it. From the right
    // only a little way off, for the same reason, or right under the letter it would hook back over its own head
    const left = Math.min(range * 0.55, 110);
    return { best: side < 0 ? left : Math.min(left, GLYPH_RIGHT_OFF_PX * scale), least: left * 0.6 };
  }
  if (aim.manner === 'over') return { best: 0, least: 0 };
  const least = aim.half + HALF_BODY_PX * scale;
  if (aim.manner === 'near') return { best: Math.min(range * 0.55, aim.half + 70), least };
  // the higher the button is above its mouth the farther off it stands, so that the tongue goes up at a slant (about 40°
  // off level), not straight up from right under it; still within nine tenths of its reach
  const rise = Math.max(0, mouthY - aim.bottom);
  return { best: aim.half + Math.min(Math.max(70, rise * 1.2), Math.sqrt(Math.max(0, (range * 0.9) ** 2 - rise ** 2))), least };
}

/**
 * Where along these stretches of a stand it would do its trick from. Which side of the thing, how far off and how to get
 * there are settled here, once, before it takes a step: the room there is on either side, the walk there and the other
 * pet all count. Null: its tongue gets to the thing from nowhere on them (or from nowhere that `fits`)
 */
function spotOn(on: EntityId | null, stretches: Platform['walkableSegments'], y: number, aim: Aim, look: Lookout, fits: (x: number) => boolean = () => true): Spot | null {
  const { scale, from } = look;
  const mouth = (x: number, side: 1 | -1): Point => mouthAt(x, y, side < 0 ? 1 : -1, scale, undefined, 0, false, look.dpr);
  const h = CHAMELEON_CHARACTER.heightPx * scale;
  const others = look.others.filter((o) => o.on === on || Math.abs(o.y - y) < h * 0.9);
  let best: Spot | null = null;
  const weigh = (x: number, side: 1 | -1, stay: boolean): void => {
    const m = mouth(x, side);
    const tip = aim.stick(m);
    if (Math.hypot(tip.x - m.x, tip.y - m.y) > look.tongue || !fits(x)) return;
    const { best: ideal, least } = standOff(aim, side, m.y, look);
    const off = side * (x - aim.cx);
    const between = others.filter((o) => (o.x - x) * (o.x - from.x) < 0);
    // the tongue on its way to the thing passes over the other pet
    const across = others.some((o) => (o.x - m.x) * (o.x - tip.x) < 0 && m.y + ((tip.y - m.y) * (o.x - m.x)) / (tip.x - m.x) > o.y - o.tall);
    const poor = off < least - 1 || others.some((o) => Math.abs(o.x - x) < o.gap * (stay ? 0.8 : 0.97));
    // (to the right of a line every step farther off lays more of its tongue across the words)
    const overWords = aim.manner === 'start' && side > 0;
    // (and too near the pointer every step shows that much less tongue: on a stand with no room for more, it goes to the very end)
    const miss = aim.manner === 'bug' && off < least ? (least - off) * 4 : Math.max(0, Math.abs(off - ideal) - (overWords ? THERE_PX / 3 : THERE_PX) * scale) * (overWords ? 4 : 1.5);
    const right = !overWords ? 0 : m.y > aim.top - 10 * scale && m.y < aim.bottom + 10 * scale ? ALONG_WORDS_COST_PX : RIGHT_COST_PX;
    const cost = Math.abs(x - from.x) + miss + scale * ((stay ? 0 : TURN_PX * 2) + (from.on === on ? between.length * HOP_COST_PX : 0) + (across ? ACROSS_COST_PX : 0) + (poor ? POOR_COST_PX : 0) + right);
    if (best === null || cost < best.cost) best = { x, side, cost, poor };
  };
  const feet = FEET_IN_PX * scale;
  for (const [a, b] of stretches) {
    const lo = Math.max(a, look.view[0]);
    const hi = Math.min(b, look.view[1]);
    if (hi < lo) continue;
    /** As near to x as it can stand, this far from either end */
    const near = (x: number, inset: number): number => (hi - lo <= inset * 2 ? (lo + hi) / 2 : Math.max(lo + inset, Math.min(hi - inset, x)));
    for (const side of [-1, 1] as const) {
      const ideal = aim.cx + side * standOff(aim, side, mouth(aim.cx, side).y, look).best;
      // its whole body on the stand if that will do, or else its feet
      weigh(near(ideal, HALF_BODY_PX * scale), side, false);
      weigh(near(ideal, feet), side, false);
      for (const o of others) for (const by of [-1, 1]) weigh(near(o.x + by * o.gap, feet), side, false);
      // it is there already: a step to turn round, if it has its back to the thing
      const x = from.facing === -side ? from.x : from.x - side * TURN_PX * scale;
      if (from.on === on && x >= a - 1 && x <= b + 1 && side * (x - aim.cx) > 0) weigh(x, side, true);
    }
  }
  return best;
}

/** What it has to go by, asked for a trick right now */
function lookout(ctx: SkillExecutionContext, rangePx: number, tonguePx: number): Lookout {
  const s = ctx.locomotion.getState();
  const { viewport } = ctx.world;
  const scale = drawnScale(viewport);
  const half = CHAMELEON_PAINT_BOX.halfWidth * CHAMELEON_CHARACTER.heightPx * scale;
  const others = ctx.world.getPeers().flatMap((o): InTheWay[] => {
    const at = o.landing ?? (o.anchorPlatformId === null ? null : { platformId: o.anchorPlatformId, x: o.x });
    if (!at) return [];
    return [{ on: at.platformId, x: at.x, y: o.landing ? (platformOf(ctx, at.platformId)?.rect.y ?? o.y) : o.y, gap: Math.max(PEER_APART_PX * scale, half + (o.bounds?.width ?? half * 2) / 2 + PEER_GAP_PX * scale), tall: o.bounds?.height ?? half * 2 }];
  });
  return { range: rangePx, tongue: tonguePx, scale, dpr: viewport.dpr, from: { x: s.x, facing: s.facing, on: onStage(ctx) ? s.anchorPlatformId : null }, others, view: [viewport.visible.x, viewport.visible.x + viewport.visible.width] };
}

/** Two bodies side by side: at least this far apart, and this much air between them (px at scale 1, as in kit-motion) */
const PEER_APART_PX = 72;
const PEER_GAP_PX = 10;

/**
 * 隔着一段距离站到目标旁边（舌头够得着、但不站上去），正面朝着它。站哪一边、离多远，动身之前就想好（spotOn），一趟走到，
 * 到了背对着它才迈一小步转过身
 */
async function approachWithin(ctx: SkillExecutionContext, rangePx: number, aim: (p: Platform) => Aim): Promise<void> {
  if (!(await walkUpTo(ctx, rangePx, aim))) return;
  // 点名时它在画外、旁边的台面又还没认出来：从屏幕边跳回来，可能正好落在目标自己身上。下来再走近一次，不就这么算了
  for (let again = 0; again < 2 && !aborted(ctx); again++) {
    const p = platformOf(ctx);
    if (!p || !standsOn(ctx, p)) return;
    if (!(await walkUpTo(ctx, rangePx, aim))) return;
  }
}

/** False: nowhere on the page it could do it from, so it has stayed where it was */
async function walkUpTo(ctx: SkillExecutionContext, rangePx: number, aim: (p: Platform) => Aim): Promise<boolean> {
  const p = platformOf(ctx);
  if (!p) return false;
  if (!(await getNear(ctx, p, rangePx, aim))) return false;
  if (!aborted(ctx)) await stepUp(ctx, rangePx, () => aim(platformOf(ctx) ?? p));
  return true;
}

/** On the right stand: along it to the place it does the trick from, and round to face the thing */
async function stepUp(ctx: SkillExecutionContext, rangePx: number, aim: () => Aim, farPx: number = tongueLimit(ctx, rangePx)): Promise<void> {
  const spot = ownSpot(ctx, aim(), rangePx, rangePx) ?? ownSpot(ctx, aim(), rangePx, farPx);
  const there = (x: number): boolean => Math.abs(x - ctx.locomotion.getState().x) <= TURN_PX * drawnScale(ctx.world.viewport) + 1;
  if (spot && !there(spot.x)) {
    const s = ctx.locomotion.getState();
    const off = spot.x - s.x;
    // too near: it backs off with its eyes on the thing, it doesn't turn its back on what it is after and walk away
    const backwards = Math.sign(off) !== s.facing && Math.sign(aim().cx - s.x) === s.facing && Math.abs(off) <= BACK_OFF_PX * drawnScale(ctx.world.viewport);
    if (ctx.locomotion.moveToPoint(spot.x, { speed: backwards ? 'walk' : paceTo(ctx, spot.x), backwards })) await ctx.waitUntilArrived(10);
  }
  if (aborted(ctx)) return;
  // walked past it, or backed off from it: round to face it
  const s = ctx.locomotion.getState();
  const toward = aim().cx >= s.x ? 1 : -1;
  if (s.facing !== toward && ctx.locomotion.moveToPoint(s.x + toward * TURN_PX * drawnScale(ctx.world.viewport))) await ctx.waitUntilArrived(1);
}

/** Where it would do it from on the stretch it is standing on */
function ownSpot(ctx: SkillExecutionContext, aim: Aim, rangePx: number, tonguePx: number): Spot | null {
  const s = ctx.locomotion.getState();
  const look = lookout(ctx, rangePx, tonguePx);
  // (on a floor that is no part of the page it can walk the whole width of the window)
  return spotOn(s.anchorPlatformId, [ownStretch(ctx) ?? look.view], s.y, aim, look);
}

/** How long its tongue may get: asked for by the visitor, it stretches rather than do nothing */
function tongueLimit(ctx: SkillExecutionContext, rangePx: number): number {
  return rangePx * (ctx.origin === 'user' ? USER_STRETCH : 1);
}

/** The tongue can't get there from where it ended up (the thing is in the next column, say, and it found no stand beside it) */
function outOfReach(ctx: SkillExecutionContext, at: Point, rangePx: number): boolean {
  const m = mouthOf(ctx);
  return Math.hypot(at.x - m.x, at.y - m.y) > tongueLimit(ctx, rangePx) + TURN_PX * drawnScale(ctx.world.viewport);
}

/** How far right of a line's first letter it stands, if it stands on that side (px at scale 1): its mouth clear of the letter */
const GLYPH_RIGHT_OFF_PX = 84;

/** On its feet where the visitor can see it */
function onStage(ctx: SkillExecutionContext): boolean {
  const s = ctx.locomotion.getState();
  const vis = ctx.world.viewport.visible;
  return s.stance === 'grounded' && s.offscreenDurationSec === 0 && s.y > vis.y && s.y < vis.y + vis.height;
}

/** What it blends into: the thing it was asked for if its body is in front of it, or else what it stands on */
function backdrop(ctx: SkillExecutionContext): Platform | undefined {
  const s = ctx.locomotion.getState();
  const h = CHAMELEON_CHARACTER.heightPx * drawnScale(ctx.world.viewport);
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
/** A stand this near the thing (in tongue lengths) is tried before any farther one; on its own it goes to no farther one */
const NEAR_REACH = 0.6;
/** Its feet stay this far from the end of a stretch (px at scale 1; a quarter of its body, as in kit-motion) */
const FEET_IN_PX = 12;
/** So much of its crest may be out of the top of the window before it counts as having no head (px, as in kit-motion) */
const HEAD_CUT_PX = 6;
/** A visitor's trick gives a box that has only just come on screen this long to turn out to be a place to stand (s) */
const UNREAD_WAIT_SEC = 2;

/** A place to stand for a trick on something: the stand, and where along it (viewport px) */
interface Place {
  readonly q: Platform;
  readonly x: number;
  readonly d: number;
  readonly poor: boolean;
}

/**
 * The places its tongue gets to the thing from, nearest first: wider than its body (not on top of the next badge along),
 * near the target's height (`near`, px). A stand up to a full reach above it counts: a badge sitting under a note is fetched
 * from the note, not from the card two rows up with a tongue as long as the page. It goes by the stretches of a stand that
 * are free: a page header is as wide as the window, but where the thing is its top may be under the menu, and the one free
 * stretch at the other end of the page
 */
function placesFor(platforms: ReadonlyArray<Platform>, p: Platform, aim: Aim, near: number, look: Lookout): Place[] {
  const r = p.rect;
  const wide = HALF_BODY_PX * 2.4 * look.scale;
  const found: Place[] = [];
  for (const q of platforms) {
    if (q.id === p.id || q.semantic === 'edge' || q.perch === 'never' || q.rect.width < wide || q.rect.y < r.y - near || q.rect.y > r.y + r.height + near) continue;
    // the best spot on it of those near enough: from farther along the same edge it walks up to one, rather than leave the
    // edge for a stand in the middle of the words
    const gap = (x: number): number => Math.max(0, r.x - x, x - (r.x + r.width));
    const spot = spotOn(q.id, q.walkableSegments, q.rect.y, aim, look, (x) => gap(x) <= near);
    if (!spot) continue;
    found.push({ q, x: spot.x, poor: spot.poor, d: Math.abs(q.rect.y - (r.y + r.height)) + gap(spot.x) + look.scale * (q.id === look.from.on ? 0 : JUMP_COST_PX) + (spot.poor ? POOR_COST_PX * look.scale : 0) });
  }
  return found.sort((a, b) => a.d - b.d);
}

/** Standing there, its face would be out of the top of the window or under the page header */
function headHidden(snap: PageSnapshot, x: number, y: number, h: number): boolean {
  const top = snap.viewport.top ?? 0;
  const under = snap.occluders.filter(({ alwaysFront, rect }) => alwaysFront && rect.y <= top + 1 && x >= rect.x && x <= rect.x + rect.width).map(({ rect }) => rect.y + rect.height);
  return y - h + HEAD_CUT_PX < Math.max(top, ...under);
}

/** A box nobody has looked at yet: it may turn out to be a place to stand */
function unread(q: Platform): boolean {
  return q.perch !== 'never' && (q.framed ?? (q.climbLeft || q.climbRight)) && q.walkableSegments.length === 0;
}

/** What the picker and its own ideas go by: there is no telling where the other pet will be by then */
function lookFrom(w: Watch, snap: PageSnapshot, tonguePx: number): Lookout {
  return { range: TONGUE_RANGE_PX * w.scale, tongue: tonguePx, scale: w.scale, dpr: 1, from: { x: w.x, facing: w.facing, on: w.anchor }, others: [], view: [0, snap.viewport.width] };
}

/**
 * Whether its tongue gets to the thing from anywhere on the page, for the picker (what it can't do it doesn't offer).
 * Only a guess where the page is not all read, or not all on screen: there it says yes, and finds out when it goes
 */
function withinReach(w: Watch, snap: PageSnapshot, p: Platform, manner: Manner): boolean {
  if (snap.signals.stillReading === true || !wholeInView(snap, p)) return true;
  const far = TONGUE_RANGE_PX * w.scale * USER_STRETCH;
  const h = CHAMELEON_CHARACTER.heightPx * w.scale;
  const look = lookFrom(w, snap, far);
  const aim = aimFor(p, manner);
  if (placesFor(snap.platforms, p, aim, far, look).some(({ q, x }) => !headHidden(snap, x, q.rect.y, h))) return true;
  // from the window's bottom edge only if it is standing there now: it goes nowhere to stand there
  const own = snap.platforms.find((q) => q.id === w.anchor && q.semantic === 'edge');
  if (own && spotOn(own.id, own.walkableSegments, own.rect.y, aim, look) !== null) return true;
  return snap.platforms.some((q) => unread(q) && q.id !== p.id && q.rect.y >= p.rect.y - far && q.rect.y <= p.rect.y + p.rect.height + far && q.rect.x < p.rect.x + p.rect.width + far && q.rect.x + q.rect.width > p.rect.x - far);
}

/**
 * Whether it could do it on its own: from a place where it covers no words, its tongue no longer than it is, and only
 * what is all in view. The same places it will choose from when it sets off (getNear), so it doesn't walk there and give up
 */
function onAWhim(w: Watch, snap: PageSnapshot, p: Platform, manner: Manner): boolean {
  if (!wholeInView(snap, p)) return false;
  const h = CHAMELEON_CHARACTER.heightPx * w.scale;
  const { platforms } = withHeadroom(snap, h * CHAMELEON_PAINT_BOX.above, h * CHAMELEON_PAINT_BOX.halfWidth);
  const range = TONGUE_RANGE_PX * w.scale;
  const look = lookFrom(w, snap, range);
  const aim = aimFor(p, manner);
  if (placesFor(platforms, p, aim, range * NEAR_REACH, look).some(({ poor }) => !poor)) return true;
  const own = platforms.find((q) => q.id === w.anchor && q.id !== p.id);
  const seg = own?.walkableSegments.find(([a, b]) => w.x >= a - 1 && w.x <= b + 1);
  return own !== undefined && seg !== undefined && spotOn(own.id, [seg], own.rect.y, aim, look)?.poor === false;
}

/** Top to bottom on screen */
function wholeInView(snap: PageSnapshot, p: Platform): boolean {
  const { top = 0, bottom = snap.viewport.height } = snap.viewport;
  return p.rect.y >= top && p.rect.y + p.rect.height <= bottom;
}

/** The page as it can stand on it: of each stand only the stretches where its body covers no words */
function clearOf(ctx: SkillExecutionContext): PageSnapshot {
  return ctx.locomotion.clearGround?.() ?? ctx.world.getSnapshot();
}

/** The stretch it is standing on (of those that cover no words; one that does, if that is where it stands) */
function ownStretch(ctx: SkillExecutionContext): readonly [number, number] | undefined {
  const s = ctx.locomotion.getState();
  const on = (snap: PageSnapshot): readonly [number, number] | undefined => snap.platforms.find((q) => q.id === s.anchorPlatformId)?.walkableSegments.find(([a, b]) => s.x >= a - 1 && s.x <= b + 1);
  return on(clearOf(ctx)) ?? on(ctx.world.getSnapshot());
}

/**
 * 先到目标那一层：站在画外、或者离目标上下差得比舌头够得着的一半还多时，走（跳）到目标旁边能站的台面上
 * （目标脚下那条线、同一行的卡片），离目标最近的先试。不然舌头从屏幕外、从老远的地方射过去，看着像舌头自己长出来的。
 * 动身之前就看好从哪儿够得着：哪儿都够不着就留在原地（返回 false），不朝着别处跑开再说够不着
 */
async function getNear(ctx: SkillExecutionContext, target: Platform, rangePx: number, aim: (p: Platform) => Aim): Promise<boolean> {
  const now = (): Platform => platformOf(ctx, target.id) ?? target;
  const asked = ctx.origin === 'user';
  const scale = drawnScale(ctx.world.viewport);
  const far = tongueLimit(ctx, rangePx);
  const places = (snap: PageSnapshot, near: number): Place[] => placesFor(snap.platforms, now(), aim(now()), near, lookout(ctx, rangePx, far));
  /** Where it would cover some words for a moment: only for a visitor, who would rather see that than nothing */
  const crowded = (near: number): Place[] => {
    const snap = ctx.world.getSnapshot();
    return asked ? places(snap, near).filter(({ q, x }) => !headHidden(snap, x, q.rect.y, CHAMELEON_CHARACTER.heightPx * scale)) : [];
  };
  // the page has just jumped here: what there is to stand on turns up in a moment. Words nearby don't count, nor does a
  // box whose top is out of sight: it can't stand on those
  const known = (): boolean => crowded(rangePx * USER_STRETCH).length > 0;
  await readAround(ctx, known);
  // a box that has only just been scrolled in gets a moment to be looked at
  const boxed = (): boolean => ctx.world.getSnapshot().platforms.some((q) => q.id !== target.id && unread(q) && q.rect.width >= HALF_BODY_PX * 2.4 * scale && Math.abs(q.rect.y - now().rect.y) <= rangePx * USER_STRETCH);
  for (let t = 0; asked && t < UNREAD_WAIT_SEC && !aborted(ctx) && !known() && boxed(); t += 0.1) await ctx.waitSeconds(0.1);
  // asked for by the visitor on a button with nothing beside it to stand on: from the next thing along, tongue at full
  // stretch, rather than not at all
  for (const reach of asked ? [rangePx * NEAR_REACH, rangePx * USER_STRETCH] : [rangePx * NEAR_REACH]) {
    if (aborted(ctx)) return true;
    // looked at afresh each time: while it tried the nearer ones the page may have scrolled on, or been read further
    const p = now();
    const s = ctx.locomotion.getState();
    const r = p.rect;
    const snap = ctx.world.getSnapshot();
    // the card (demo scene) the target is in: it performs from inside it, never from the card next door across the gap
    const scene = sceneAround(snap, r);
    const inScene = ({ q }: Place): boolean => scene === null || (q.id !== scene.id && rectInside(scene.rect, q.rect));
    // standing on the thing itself (a badge on the floor) is no place to shoot a tongue at it from: off it first
    // and what it stands on has to go far enough: level with the target but in the next column, it is no nearer than before
    const seg = ownStretch(ctx);
    const own = ownSpot(ctx, aim(p), rangePx, rangePx * 0.9);
    const near = own !== null && !own.poor && Math.abs(mouthOf(ctx).y - (r.y + r.height / 2)) < rangePx * 0.5 && onStage(ctx) && s.anchorPlatformId !== p.id;
    if (near && standsIn(snap, scene, s.anchorPlatformId)) return true;
    const go = async (to: ReadonlyArray<Place>, how: false | 'only'): Promise<boolean> => to.length > 0 && goToStand(ctx, to.map(({ q, x }): StandChoice => ({ id: q.id, x, anchorRatio: (x - q.rect.x) / Math.max(1, q.rect.width) })), 10, how);
    const clear = places(clearOf(ctx), reach);
    const crowd = crowded(reach);
    const mine = clear.filter(inScene);
    if (mine.length === 0 && !crowd.some(inScene)) {
      if ((await go(clear, false)) || (await go(crowd, 'only'))) return true;
      continue;
    }
    if (await go(mine, false)) return true;
    // what is in the card with it is often only its words, and those are no floor. Right above or below the thing, and
    // near enough: from where it is. Otherwise from the top edge of the card
    if (near && seg !== undefined && seg[0] < r.x + r.width && seg[1] > r.x) return true;
    const onCard = ({ q }: Place): boolean => q.id === scene?.id;
    if ((await go(clear.filter(onCard), false)) || (await go([...crowd.filter(inScene), ...crowd.filter(onCard)], 'only'))) return true;
  }
  // nowhere nearer: from right here, if its tongue is long enough
  return aborted(ctx) || (onStage(ctx) && ctx.locomotion.getState().anchorPlatformId !== target.id && ownSpot(ctx, aim(now()), rangePx, far) !== null);
}

/** 目标上舌头粘住的点：离嘴最近的那条边往里一点、不在角上；start 是第一个字（标题的框里字两边可能都是空的） */
function stickPoint(ctx: SkillExecutionContext, p: Platform, prefer: 'near' | 'start' = 'near'): Point {
  return stickAt(p, mouthOf(ctx), prefer);
}

function stickAt(p: Platform, m: Point, prefer: 'near' | 'start'): Point {
  if (prefer === 'start') {
    const l = p.lines?.[0] ?? p.rect;
    return { x: l.x + Math.min(l.height * 0.38, l.width / 2), y: l.y + l.height / 2 };
  }
  const r = p.rect;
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
  /** Which of its habits it last did of its own accord */
  lastHabit: string | null = null;
  /** The scroll run after which it last went to hang: once per pause. */
  hungRun = -1;
  #frame = -1;
  #anchor: EntityId | null = null;
  #anchorSince = 0;
  #judged: { readonly page: PageSnapshot['platforms'] | null; readonly from: string; readonly said: Map<string, boolean> } = { page: null, from: '', said: new Map() };

  /** How big it is drawn, where it is and what it stands on, as last seen */
  scale = 1;
  x = 0;
  facing: 1 | -1 = 1;
  anchor: EntityId | null = null;

  observe(snap: PageSnapshot, loco: LocomotionSnapshot): void {
    this.scale = loco.scale ?? 1;
    this.x = loco.x;
    this.facing = loco.facing;
    this.anchor = loco.stance === 'grounded' ? loco.anchorPlatformId : null;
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

  /** Works out something about the page once, not again every frame while the page lies still and it stays where it is */
  judge(snap: PageSnapshot, what: string, how: () => boolean): boolean {
    const from = `${String(this.anchor)} ${String(Math.round(this.x / TURN_PX))} ${String(this.scale)} ${String(snap.signals.stillReading)} ${String(snap.viewport.top)} ${String(snap.viewport.bottom ?? snap.viewport.height)}`;
    if (this.#judged.page !== snap.platforms || this.#judged.from !== from) this.#judged = { page: snap.platforms, from, said: new Map() };
    const known = this.#judged.said.get(what) ?? how();
    this.#judged.said.set(what, known);
    return known;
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
      // leaping, in behind a card say, or up a wall, or hanging by its tail: asked for now, it does it once it stands
      // again. Not on a whim (HABIT_SCORE)
      if (!p) return { targetId: null, score: (loco.stance === 'airborne' || loco.stance === 'climbing') && loco.offscreenDurationSec === 0 ? 0.01 : 0 };
      const [r, g, b, a] = p.surfaceColor;
      // a bright card it has sat on a while: worth blending into (a habit, under the trigger line)
      const vivid = a >= 128 ? saturation(r, g, b) : 0;
      const settled = Math.min(1, w.restedSec(snapshot.timestamp) / BRIGHT_CARD_SEC);
      return { targetId: p.id, score: 0.2 + 0.52 * Math.min(1, vivid * 1.4) * settled };
    },
    canTarget: (id, snapshot) => (snapshot.platforms.some((p) => p.id === id) ? true : { reasonKey: 'reason.camouflage.anchor' }),
    async execute(ctx) {
      // hiding because it is scared: no showing off when it is over
      const frightened = ctx.origin === 'auto' && (w.frightAt !== null || ctx.mood === 'shy');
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
            if (p && !onStage(ctx)) await getNear(ctx, p, TONGUE_RANGE_PX, (q) => aimFor(q, 'over'));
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
        const to = frightened || ctx.world.viewport.reducedMotion ? null : strollSpot(ctx, s.facing, SNEAK_PX * drawnScale(ctx.world.viewport));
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
function tonguePull(w: Watch): SkillDefinition {
  const isControl = semanticIs('control');
  return {
    meta: { id: 'tongue-pull', nameKey: 'skill.tongue-pull.name', cooldownSec: 30, maxTier: 'composite', trigger: 'both', signature: false, userTargeting: true },
    verbs: ['tilt'],
    scoreSuitability: score(w, 'tongue-pull', ['tilt'], isControl, 0.55, 'slant'),
    canTarget: only(w, isControl, 'kit.target.semantic', 'slant'),
    leavesTarget: true,
    async execute(ctx) {
      if (ctx.origin === 'auto') w.lastHabit = 'tongue-pull';
      const { fx, stopped } = stage(ctx);
      try {
        ctx.setStage('approach');
        await approachWithin(ctx, TONGUE_RANGE_PX * drawnScale(ctx.world.viewport), (q) => aimFor(q, 'slant'));
        if (stopped()) return;
        const p = platformOf(ctx);
        // (still 'approach' when it gives up here: the runner says that it can't get there)
        if (!p || standsOn(ctx, p) || outOfReach(ctx, stickPoint(ctx, p), TONGUE_RANGE_PX * drawnScale(ctx.world.viewport))) return;
        ctx.setStage('windup');
        call(ctx, 'tongue-pull');
        // spots it, and squares up to it
        ctx.setPoseAndExpr('look', 'focused');
        await ctx.waitSeconds(0.8);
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

function tongueGlyph(w: Watch): SkillDefinition {
  const isHeading = semanticIs('heading');
  return {
    meta: { id: 'tongue-glyph', nameKey: 'skill.tongue-glyph.name', cooldownSec: 70, maxTier: 'proxy', trigger: 'both', signature: false, userTargeting: true },
    verbs: ['pluck'],
    scoreSuitability: score(w, 'tongue-glyph', ['pluck'], isHeading, 0.55, 'start'),
    canTarget: only(w, isHeading, 'kit.target.semantic', 'start'),
    leavesTarget: true,
    async execute(ctx) {
      if (ctx.origin === 'auto') w.lastHabit = 'tongue-glyph';
      const { fx, stopped } = stage(ctx);
      try {
        ctx.setStage('approach');
        await approachWithin(ctx, TONGUE_RANGE_PX * drawnScale(ctx.world.viewport), (q) => aimFor(q, 'start'));
        if (stopped()) return;
        const p = platformOf(ctx);
        if (!p || standsOn(ctx, p) || outOfReach(ctx, stickPoint(ctx, p, 'start'), TONGUE_RANGE_PX * drawnScale(ctx.world.viewport))) return;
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
          const y = m.y - 6 * drawnScale(ctx.world.viewport);
          return { x: m.x + (crest.x - m.x) * k, y: y + (crest.y + 3 * drawnScale(ctx.world.viewport) - y) * k };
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
        ctx.setPoseAndExpr('toss', 'joy');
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
  const half = HALF_BODY_PX * drawnScale(ctx.world.viewport);
  let lo = Math.max(seg[0], vis.x) + half;
  let hi = Math.min(seg[1], vis.x + vis.width) - half;
  // not into the other pet: what it carries would be all over its face
  for (const o of ctx.world.getPeers()) {
    if (o.anchorPlatformId !== s.anchorPlatformId) continue;
    if (o.x < s.x) lo = Math.max(lo, o.x + PEER_ROOM_PX * drawnScale(ctx.world.viewport));
    else hi = Math.min(hi, o.x - PEER_ROOM_PX * drawnScale(ctx.world.viewport));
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
  const half = HALF_BODY_PX * drawnScale(ctx.world.viewport);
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
  const scale = drawnScale(ctx.world.viewport);
  return Math.max(4 * scale, (p.rect.width * HELD_SCALE) / 2 - 5 * scale);
}

function badgeCarry(w: Watch): SkillDefinition {
  const ok = (p: Platform): boolean => (p.semantic === 'media' || p.semantic === 'control') && p.rect.width * p.rect.height <= BADGE_MAX_AREA;
  return {
    meta: { id: 'badge-carry', nameKey: 'skill.badge-carry.name', cooldownSec: 60, maxTier: 'proxy', trigger: 'user', signature: false, userTargeting: true },
    verbs: ['lift'],
    scoreSuitability: score(w, 'badge-carry', ['lift'], ok, 0.4, 'near'),
    canTarget: (id, snapshot) => {
      const p = snapshot.platforms.find((q) => q.id === id);
      if (!p || (p.semantic !== 'media' && p.semantic !== 'control')) return { reasonKey: 'kit.target.semantic' };
      if (p.rect.width * p.rect.height > BADGE_MAX_AREA) return { reasonKey: 'reason.badge.size' };
      return withinReach(w, snapshot, p, 'near') ? true : { reasonKey: 'reason.reach' };
    },
    leavesTarget: true,
    async execute(ctx) {
      const { fx, stopped } = stage(ctx);
      try {
        ctx.setStage('approach');
        await approachWithin(ctx, TONGUE_RANGE_PX * drawnScale(ctx.world.viewport), (q) => aimFor(q, 'near'));
        if (stopped()) return;
        const p = platformOf(ctx);
        if (!p || standsOn(ctx, p) || outOfReach(ctx, stickPoint(ctx, p), TONGUE_RANGE_PX * drawnScale(ctx.world.viewport))) return;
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
          const scale = drawnScale(ctx.world.viewport);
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
        await sneakTo(strollSpot(ctx, s.facing === 1 ? -1 : 1, 90 * drawnScale(ctx.world.viewport)), CARRY_SEC);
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
      const scale = drawnScale(ctx.world.viewport);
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
        const reach = TONGUE_RANGE_PX * scale * (ctx.origin === 'user' && !shown ? USER_CATCH_REACH : 1);
        /** Along the stand to where it can strike at it from, and round to face it */
        const squareUp = async (at: Point): Promise<void> => {
          if (ctx.origin === 'auto') {
            // of its own accord it has only just noticed the bug: round to face it and a look, before it moves an inch;
            // and if it can strike from where it is, it doesn't walk off with its back to the bug to find a better place
            const s = ctx.locomotion.getState();
            const side = at.x >= s.x ? 1 : -1;
            if (s.facing !== side && ctx.locomotion.moveToPoint(s.x + side * TURN_PX * scale)) await ctx.waitUntilArrived(1);
            if (stopped()) return;
            ctx.setPoseAndExpr('look', 'curious');
            await ctx.waitSeconds(NOTICE_BUG_SEC);
            if (stopped()) return;
            const m = mouthOf(ctx);
            if (Math.abs(at.x - ctx.locomotion.getState().x) >= BUG_CLEAR_PX * scale * BUG_ROOM && Math.hypot(at.x - m.x, at.y - m.y) <= reach) return;
          }
          await stepUp(ctx, TONGUE_RANGE_PX * scale, () => aimForBug(at), reach);
        };
        if (shown) await approachWithin(ctx, TONGUE_RANGE_PX * scale, (q) => aimForBug({ x: q.rect.x + q.rect.width / 2, y: q.rect.y + q.rect.height / 2 }));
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
            if (!short && under !== null) await getNear(ctx, under, TONGUE_RANGE_PX * scale, () => aimForBug(at));
            else {
              // the far end of the page, or nothing under it to stand beside (a strip of buttons kept clear of pets): the
              // stand nearest it that it can get to, of those nearer than its own
              const all = standsNear(snap, ctx.world.viewport.visible, bug);
              const own = all.findIndex((c) => c.id === ctx.locomotion.getState().anchorPlatformId);
              await goToStand(ctx, own < 0 ? all : all.slice(0, own), 10);
            }
            if (stopped()) return;
          }
          await squareUp(bug);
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
        /** In front of it, far enough off for the tongue to show */
        const ahead = (q: Point): boolean => (q.x - ctx.locomotion.getState().x) * ctx.locomotion.getState().facing >= BUG_CLEAR_PX * scale * BUG_ROOM;
        // the bug has crawled round behind it, or right under its nose: after it, once, and down low again
        const moved = shown ? null : pointer();
        if (moved && bug && !ahead(moved) && Math.hypot(moved.x - bug.x, moved.y - bug.y) > BUG_MOVED_PX * scale) {
          bug = moved;
          await squareUp(bug);
          if (stopped()) return;
          ctx.setPoseAndExpr('peek', 'focused');
          await ctx.waitSeconds(0.5);
          if (stopped()) return;
        }
        // now (the shot draws its head back itself: a wind-up pose before it would throw it back twice)
        ctx.setStage('sustain');
        const m = mouthOf(ctx);
        const facing = ctx.locomotion.getState().facing;
        // (behind it by now all the same: it shoots at where it had it in front of it, never back over its own head)
        const live = shown ? spot() : pointer();
        const target = (live !== null && bug !== null && !ahead(live) ? bug : live) ?? { x: m.x + facing * 110 * scale, y: m.y - 30 * scale };
        // only as far as the tongue reaches; asked to show it (a pointer left on the button it was asked from, with no
        // stand anywhere near), the tongue goes the whole way: it shoots out a long one rather than stop short in mid air
        const dx = target.x - m.x;
        const dy = target.y - m.y;
        const d = Math.hypot(dx, dy);
        const at: Point = d > reach ? { x: m.x + (dx / d) * reach, y: m.y + (dy / d) * reach } : target;
        const tongue = tongueFor(ctx, fx, () => at);
        ctx.setPoseAndExpr('x-tongueShot', 'focused');
        await ctx.waitForMarker('tongueReach', 1.2);
        if (stopped()) return;
        fx.sound('tongue', 0.6);
        // the bug flew off while it was aiming: it shoots at where it was
        const gone = !shown && (ctx.origin === 'auto' || target === bug) ? pointer() : null;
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

/** One a visitor may pick: and it can stand on top of it first, its head not under the page header */
function hangableWhenAsked(snapshot: PageSnapshot, p: Platform, scale: number): boolean {
  return hangable(p, snapshot.viewport.bottom ?? snapshot.viewport.height, true) && !headHidden(snapshot, p.rect.x + p.rect.width / 2, p.rect.y, CHAMELEON_CHARACTER.heightPx * scale);
}

/** Where along the card's bottom it can hang without covering what is written underneath */
function clearSpots(snapshot: PageSnapshot, p: Platform, scale: number, room?: HangRoom): number[] {
  const h = CHAMELEON_CHARACTER.heightPx * scale;
  return hangSpots(snapshot, p, h, h * HANG_HALF_WIDTH, CHAMELEON_HANG_DROP, room);
}

/**
 * How far it goes for a visitor who asks, in this order: an end with room all round; a narrow window, where it keeps
 * close in to the card's side; in front of a line of loose text, at the end that hides least of it; in front of the last
 * word or two of the lines in the card right below (a grid of cards has no other place). Never in front of a heading or
 * the start of a line in another card, or of a button. On its own it takes only the first.
 */
const HANG_ROOMS: ReadonlyArray<HangRoom> = [{}, { tight: true }, { tight: true, loose: true }, { tight: true, loose: true, ends: true }];
/** What each of those steps costs, against squeezing past the other pet to get to the corner (a moment) and the way there */
const HANG_ROOM_COST = [0, 1, 4, 5] as const;
const HANG_SQUEEZE_COST = 2;
/** Hanging right in front of the other pet all the while: only if the other end is no good */
const HANG_OVER_PEER_COST = 3;
/** Up to the corner in front of what is written right above the card (a heading): a visitor's trick only */
const HANG_PAST_WORDS_COST = 2;
/** Over a heading to the other stretch of the card's top, rather than along the one it is on */
const HANG_JUMP_COST = 1;
/** With the other pet in its way at the corner, it squeezes past from at most this far off (× its height) */
const HANG_REACH = 4;

/** One end of a card, and the clear spot under it nearest that corner */
interface HangEnd {
  readonly edge: number;
  readonly spot: number;
  readonly cost: number;
  /** the other pet stands at that corner, with no room to get past it */
  readonly taken: boolean;
  /** it is not on the stretch of the card's top that goes up to that corner: a jump gets it there */
  readonly jump: boolean;
  /** and there is none where it would cover no words: it gets there in front of them */
  readonly words: boolean;
}

/** What the other pet does to one end of a card: it is in the way at the corner, or right behind where the body would hang */
type PeerAt = (edge: number, spot: number) => { readonly taken: boolean; readonly behind: boolean };

/**
 * The end of the card it goes to, coming from `at`; null: nowhere under this card to hang, or no way to the corner. The
 * picker and the trick itself both go by this. What is written right above a card cuts its top up: it goes down only by a
 * corner its feet get to, along the top or by a jump onto the stretch next to it
 */
function hangEnd(snapshot: PageSnapshot, p: Platform, scale: number, asked: boolean, at: { readonly x: number; readonly on: EntityId | null }, peer?: PeerAt): HangEnd | null {
  const h = CHAMELEON_CHARACTER.heightPx * scale;
  const top = withHeadroom(snapshot, h * CHAMELEON_PAINT_BOX.above, h * CHAMELEON_PAINT_BOX.halfWidth).platforms.find((q) => q.id === p.id)?.walkableSegments ?? [];
  const mid = p.rect.x + p.rect.width / 2;
  let best: HangEnd | null = null;
  for (const [i, room] of (asked ? HANG_ROOMS : HANG_ROOMS.slice(0, 1)).entries()) {
    const spots = clearSpots(snapshot, p, scale, room);
    for (const edge of [p.rect.x, p.rect.x + p.rect.width]) {
      const own = spots.filter((q) => q < mid === edge < mid);
      const spot = own.sort((a, b) => Math.abs(a - edge) - Math.abs(b - edge))[0];
      if (spot === undefined) continue;
      const reaches = ([a, b]: readonly [number, number]): boolean => Math.max(a - edge, edge - b) <= h;
      const ways = top.filter(reaches);
      // (a card nobody has looked at closely yet may still turn out to be clear)
      const words = ways.length === 0 && p.walkableSegments.length > 0;
      if (words && !p.walkableSegments.some(reaches)) continue;
      const jump = at.on !== p.id || !ways.some(([a, b]) => at.x >= a - 1 && at.x <= b + 1);
      const { taken, behind } = peer?.(edge, spot) ?? { taken: false, behind: false };
      if (!asked && (taken || behind || words)) continue;
      const cost = (HANG_ROOM_COST[i] ?? 0) + (taken ? HANG_SQUEEZE_COST : 0) + (behind ? HANG_OVER_PEER_COST : 0) + (words ? HANG_PAST_WORDS_COST : jump && at.on === p.id ? HANG_JUMP_COST : 0) + Math.abs(edge - at.x) / 1e5;
      if (best === null || cost < best.cost) best = { edge, spot, cost, taken, jump, words };
    }
  }
  return best;
}

/** The other pet sits right behind where the body would hang (px of overlap that count, at scale 1) */
const BEHIND_PX = 8;

function hangsOver(ctx: SkillExecutionContext, card: Platform, spot: number, scale: number): boolean {
  const h = CHAMELEON_CHARACTER.heightPx * scale;
  const by = BEHIND_PX * scale;
  const [half, y] = [h * HANG_HALF_WIDTH - by, card.rect.y + card.rect.height];
  return ctx.world.getPeers().some(({ bounds: b }) => b != null && b.x < spot + half && b.x + b.width > spot - half && b.y < y + h * (1 + CHAMELEON_HANG_DROP) - by && b.y + b.height > y + by);
}

/** The other pet at that corner of the card, and no room left between it and the edge: only by squeezing past it */
function cornerTaken(ctx: SkillExecutionContext, card: Platform, edge: number, scale: number): boolean {
  const s = ctx.locomotion.getState();
  const half = CHAMELEON_CHARACTER.heightPx * scale * HANG_HALF_WIDTH;
  return ctx.world.getPeers().some((q) => {
    if (q.anchorPlatformId !== card.id || (s.anchorPlatformId === card.id && (q.x - s.x) * (edge - s.x) <= 0)) return false;
    // (a little more than the hop itself wants: the other pet's outline comes and goes as it fidgets)
    return Math.abs(q.x - edge) < Math.max(half, q.bounds ? q.bounds.width / 2 : 0) + half * 1.5 + 8 * scale;
  });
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
        if (d < bestD && clearSpots(snapshot, p, loco.scale ?? 1).length > 0) {
          best = p;
          bestD = d;
        }
      }
      if (!best) {
        // on a narrow window no card has room beside it: it goes there when asked, not on a whim
        const far = (p: Platform): number => Math.abs(p.rect.x + p.rect.width / 2 - loco.x) + Math.abs(p.rect.y - loco.y);
        const able = (p: Platform): boolean => w.judge(snapshot, `hang ${p.id}`, () => (hangEnd(snapshot, p, w.scale, true, { x: w.x, on: w.anchor })?.cost ?? Infinity) < HANG_ROOM_COST[2]);
        const tight = snapshot.platforms.filter((p) => hangableWhenAsked(snapshot, p, w.scale)).sort((a, b) => far(a) - far(b)).find(able);
        return { targetId: tight?.id ?? null, score: tight ? 0.01 : 0 };
      }
      const r = w.reader;
      const since = snapshot.signals.msSinceScroll;
      const paused = r.runPx >= LONG_SCROLL_PX && since >= HANG_PAUSE_MS && since < HANG_PAUSE_STALE_MS && w.hungRun !== r.scrollRuns;
      return { targetId: best.id, score: paused ? TRIGGERED : 0.12 };
    },
    canTarget: (id, snapshot) => {
      const p = snapshot.platforms.find((q) => q.id === id);
      if (!p || !hangableWhenAsked(snapshot, p, w.scale)) return { reasonKey: 'reason.hang.target' };
      return hangEnd(snapshot, p, w.scale, true, { x: w.x, on: w.anchor }) ? true : { reasonKey: 'reason.hang.words' };
    },
    async execute(ctx) {
      w.hungRun = w.reader.scrollRuns;
      const { fx, stopped } = stage(ctx);
      const loco = ctx.locomotion;
      try {
        ctx.setStage('approach');
        const p = platformOf(ctx);
        const scale = drawnScale(ctx.world.viewport);
        const asked = ctx.origin === 'user';
        const at = (): { x: number; on: EntityId | null } => ({ x: loco.getState().x, on: loco.getState().anchorPlatformId });
        const endOf = (card: Platform): HangEnd | null => hangEnd(ctx.world.getSnapshot(), card, scale, asked, at(), (edge, spot) => ({ taken: cornerTaken(ctx, card, edge, scale), behind: hangsOver(ctx, card, spot, scale) }));
        /** Onto the card, or over to the stretch of it that goes up to that corner */
        const jumpTo = (card: Platform, { spot, words }: HangEnd): Promise<boolean> => goToStand(ctx, [{ id: card.id, x: spot, anchorRatio: (spot - card.rect.x) / card.rect.width }], 12, words ? 'only' : undefined);
        if (p && at().on !== p.id) {
          // (still 'approach' whenever it gives up on the way: the runner says that it can't)
          const first = endOf(p);
          if (!first) return;
          await jumpTo(p, first);
        }
        // couldn't get onto the card: no hanging upside down from whatever it is standing on instead
        if (stopped() || (p !== undefined && at().on !== p.id)) return;
        // up to the very corner on its own feet, over the other pet's head if that is in between. The corner it climbs
        // down by: the stretch it crawls along underneath is best kept short. Should the other pet walk up to that
        // corner in the meantime, there is the other end
        let here = platformOf(ctx, at().on);
        let end: HangEnd | null = null;
        for (let i = 0; here && i < (asked ? 3 : 1); i++) {
          end = endOf(here);
          if (!end) return;
          const inset = Math.min(HALF_BODY_PX * scale * 0.6, here.rect.width / 2);
          const corner = end.edge === here.rect.x ? end.edge + inset : end.edge - inset;
          const there = (): boolean => Math.abs(at().x - corner) <= inset;
          if (there()) break;
          if (end.jump) await jumpTo(here, end);
          else if (loco.moveToPoint(corner, { speed: paceTo(ctx, corner) })) await ctx.waitUntilArrived(10);
          if (stopped()) return;
          here = platformOf(ctx, at().on);
          if (there() || end.taken) break;
        }
        // stopped on the way there by something in between
        if (here && end && Math.abs(loco.getState().x - end.edge) > CHAMELEON_CHARACTER.heightPx * scale * (asked ? HANG_REACH : 1)) return;
        // a look over the edge, then down
        ctx.setStage('windup');
        ctx.setPoseAndExpr('x-eyeSwivel', 'curious');
        await ctx.waitSeconds(0.7);
        if (stopped()) return;
        ctx.setStage('sustain');
        here = platformOf(ctx, loco.getState().anchorPlatformId);
        const hanging = here !== undefined && end !== null && typeof loco.hangUnder === 'function' && loco.hangUnder(here.id, end.spot);
        // no edge to hang from here after all: the upside-down pose would hang in the air
        if (!hanging && typeof loco.hangUnder === 'function') {
          ctx.setStage('approach');
          return;
        }
        // the body climbs, or holds on by its tail, as the way there and back takes it (kit-skills reads `hanging` off the locomotion)
        if (hanging) {
          // down the side and round underneath, until it hangs still
          ctx.setPoseAndExpr('idle', 'focused');
          for (let t = 0; t < 4; t += 0.05) {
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
          ctx.setPoseAndExpr('idle', 'happy');
          if (loco.moveToPoint(loco.getState().x))
            for (let t = 0; t < 6 && (t < 0.1 || loco.getState().inTransit); t += 0.05) {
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
  return [camouflage(w), cursorCatch(w), tonguePull(w), tongueGlyph(w), badgeCarry(w), tailHang(w)];
}

/** Skills it casts the moment something gives it a reason (a fright, a resting pointer, a pause after scrolling). */
export const CHAMELEON_REACTIONS: ReadonlyArray<string> = ['camouflage', 'cursor-catch', 'tail-hang'];
/** Tongue tricks it does now and then on its own. */
export const CHAMELEON_HABITS: ReadonlyArray<string> = ['tongue-pull', 'tongue-glyph'];
