/**
 * 六大网页互动组件（蓝图 8.5）与统一入口：技能里 `const fx = createSkillEffects(ctx)`，
 * 再按动词调用 fx.press / fx.fold / fx.pluck …；每个调用按 allowedTier 与目标能力自动走到能表现的那一级。
 */
import type { SkillExecutionContext } from '@pawge/contracts';
import { SkillEffects, type EffectOutcome, type SkillEffectsOptions } from './core.js';
import { PlatformDecalProjector, type MarkOptions } from './decal-projector.js';
import { DomElasticReactor, type ElasticOptions } from './elastic.js';
import { PaperCornerFolder, type FoldOptions } from './fold.js';
import { PhysicalGlyphToy, type PluckOptions } from './glyph-toy.js';
import { LensMagnifier, type LensOptions } from './lens.js';
import { RegionLiftActor, type LiftOptions } from './region-lift.js';

/** 技能常常先开演、走几步再来等它：半路收场就没人等了，那时出的错不能成了宿主页面上没人接的 promise。等着的照样收得到 */
function begun(run: Promise<EffectOutcome>): Promise<EffectOutcome> {
  run.catch(() => undefined);
  return run;
}

/** 带八个动词快捷方法的效果作用域 */
export class VerbEffects extends SkillEffects {
  readonly elastic: DomElasticReactor = new DomElasticReactor(this);
  readonly folder: PaperCornerFolder = new PaperCornerFolder(this);
  readonly glyphToy: PhysicalGlyphToy = new PhysicalGlyphToy(this);
  readonly lifter: RegionLiftActor = new RegionLiftActor(this);
  readonly lens: LensMagnifier = new LensMagnifier(this);
  readonly decals: PlatformDecalProjector = new PlatformDecalProjector(this);

  press(o: Omit<ElasticOptions, 'verb'> = {}): Promise<EffectOutcome> {
    return begun(this.elastic.play({ ...o, verb: 'press' }));
  }

  tilt(o: Omit<ElasticOptions, 'verb'> = {}): Promise<EffectOutcome> {
    return begun(this.elastic.play({ ...o, verb: 'tilt' }));
  }

  bump(o: Omit<ElasticOptions, 'verb'> = {}): Promise<EffectOutcome> {
    return begun(this.elastic.play({ ...o, verb: 'bump' }));
  }

  fold(o: FoldOptions = {}): Promise<EffectOutcome> {
    return begun(this.folder.play(o));
  }

  pluck(o: PluckOptions = {}): Promise<EffectOutcome> {
    return begun(this.glyphToy.play(o));
  }

  lift(o: LiftOptions = {}): Promise<EffectOutcome> {
    return begun(this.lifter.play(o));
  }

  magnify(o: LensOptions = {}): Promise<EffectOutcome> {
    return begun(this.lens.play(o));
  }

  mark(o: MarkOptions = {}): Promise<EffectOutcome> {
    return begun(this.decals.play(o));
  }
}

export function createSkillEffects(ctx: SkillExecutionContext, opts: SkillEffectsOptions = {}): VerbEffects {
  return new VerbEffects(ctx, opts);
}

export { SkillEffects, Spring, MAX_EFFECT_DT_SEC, MAX_EFFECT_SEC, type EffectOutcome, type Point2D, type SkillEffectsOptions, type VerbTier } from './core.js';
export { DomElasticReactor, drawImpact, drawShine, elasticStyle, type ElasticOptions, type ElasticVerb } from './elastic.js';
export { PaperCornerFolder, FOLD_BLEED_PX, FOLD_MAX_PX, FOLD_MAX_RATIO, drawFoldFlap, foldClipPath, foldGeometry, type FoldCorner, type FoldOptions } from './fold.js';
export { PhysicalGlyphToy, GLYPH_GRAVITY, GLYPH_POP_VY, drawSparkles, type PluckOptions } from './glyph-toy.js';
export { RegionLiftActor, drawLiftHalo, type LiftOptions } from './region-lift.js';
export { LENS_GRIP, LensMagnifier, lensRadius, MAGNIFY, drawLensFrame, type LensOptions } from './lens.js';
export { PlatformDecalProjector, drawDecal, LABEL_SEAL_LANDING, labelSealWidth, strokeAt, type DecalKind, type MarkOptions } from './decal-projector.js';
