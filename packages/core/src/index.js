/**
 * Pawge Core 入口模块（页面感知 + 平台物理行走 + 统一自主行为大脑 + 可视化与气泡）
 */
import { PagePerception, scanPage } from './perception.js';
import { PageWalker } from './walker.js';
import { PixelWalker } from './pixel-walker.js';
import { BehaviourBrain } from './brain.js';
import { PerceptionOverlay } from './overlay.js';
import { SpeechBubble } from './bubble.js';
import { inferMaterial, registerMaterial, registerSignal } from './materials.js';
import { resolveReaction } from './reactions.js';
import { project, applyEffects, hasBodyEffect } from './effects.js';
import { GENERIC_SKILLS } from './brain.js';
import { playPageSkill, pageSkillSuitability, skillInteraction, skillTiming, PAGE_INTERACTIONS } from './page-skills.js';
import { PixelSkillPerformer, PIXEL_SKILL_ALIASES } from './pixel-skills.js';
import { sampleElementColor, rgbCss, mixColor, rgbHsl, hslRgb, hexRgb } from './color-sample.js';
import { pawgeI18n } from '../../i18n/src/index.js';

export { PagePerception, scanPage } from './perception.js';
export { PageWalker } from './walker.js';
export { PixelWalker } from './pixel-walker.js';
export { BehaviourBrain } from './brain.js';
export { PerceptionOverlay } from './overlay.js';
export { SpeechBubble } from './bubble.js';
export { inferMaterial, registerMaterial, registerSignal } from './materials.js';
export { resolveReaction } from './reactions.js';
export { project, applyEffects, hasBodyEffect } from './effects.js';
export { GENERIC_SKILLS } from './brain.js';
export { playPageSkill, pageSkillSuitability, skillInteraction, skillTiming, PAGE_INTERACTIONS } from './page-skills.js';
export { PixelSkillPerformer, PIXEL_SKILL_ALIASES } from './pixel-skills.js';
export { sampleElementColor, rgbCss, mixColor, rgbHsl, hslRgb, hexRgb } from './color-sample.js';

export const WORLD_STRATEGIES = Object.freeze({
  'page-world': Object.freeze({ strategy: 'page-world', renderer: 'svg' }),
  'pixel-native': Object.freeze({ strategy: 'pixel-native', renderer: 'pixel' }),
});

export function resolveWorldStrategy(petPack, options = {}) {
  const rendererMode = (options.rendererMode || (petPack && petPack.renderer) || 'svg') === 'pixel'
    ? 'pixel'
    : 'svg';
  const behaviorStrategy = options.behaviorStrategy
    || (rendererMode === 'pixel' ? 'pixel-native' : 'page-world');
  return { rendererMode, behaviorStrategy };
}

function buildWorldHandle({
  kind,
  rendererMode,
  behaviorStrategy,
  perception,
  walker,
  brain,
  overlay,
  bubble,
  pet,
  skillPerformer = null,
}) {
  return {
    kind,
    rendererMode,
    behaviorStrategy,
    perception,
    walker,
    brain,
    overlay,
    bubble,
    pet,
    getState() {
      const snap = walker ? walker.getSnapshot() : {};
      return {
        ...snap,
        brainState: brain ? brain.state : null,
        brainDetail: brain ? brain.stateDetail : null,
        drives: brain ? brain.getDrives() : null,
      };
    },
    getDrives() {
      return brain ? brain.getDrives() : null;
    },
    castSkill(id = null, target = null) {
      return brain ? brain.castSkill(id, target) : false;
    },
    goToElement(target, opts = {}) {
      return walker ? walker.goToPlatform(target, opts) : false;
    },
    setDayNight(mode) {
      if (brain) brain.setLocalHourOverride(mode === 'night' ? 23 : mode === 'day' ? 12 : null);
      if (pet) {
        if (mode === 'night' && brain && brain.state !== 'yielding_form' && brain.state !== 'yielding_modal') {
          if (typeof pet.sleep === 'function') pet.sleep();
        } else if (mode === 'day') {
          if (typeof pet.wake === 'function') pet.wake();
        }
      }
    },
    destroy() {
      if (skillPerformer) skillPerformer.cancel();
      if (brain) brain.destroy();
      if (walker) walker.destroy();
      if (overlay) overlay.destroy();
      if (bubble) bubble.destroy();
      if (perception) perception.destroy();
    },
  };
}

/**
 * 一站式在宿主页面挂载「页面感知 + 平台行走 + 统一行为大脑 + 感知可视化」完整运行时（SVG 木偶）
 */
export function createPageWorld({
  slotEl,
  pet,
  petPack,
  root = document.body,
  overlayHost = document.body,
  autonomous = true,
  spawn = 'bottom-right',
  decisionProvider = null,
  onStateChange = null,
  skills = true,
  speech = true,
  skillFrequency = 'normal',
  skillEffects = 'real',
  onSkill = null,
  onCastChange = null,
  behaviorStrategy = 'page-world',
}) {
  const perception = new PagePerception({ root, materialBias: petPack ? petPack.materialBias : null });
  const bubble = new SpeechBubble();
  let walker = null;
  let brain = null;

  const notifyMerged = () => {
    if (typeof onStateChange === 'function' && walker) {
      onStateChange({
        ...walker.getSnapshot(),
        brainState: brain ? brain.state : null,
        brainDetail: brain ? brain.stateDetail : null,
        drives: brain ? brain.getDrives() : null,
      });
    }
  };

  const overlay = new PerceptionOverlay({
    perception,
    hostEl: overlayHost,
    onPlatformClick(plat) {
      const label = perception.getKindLabel ? perception.getKindLabel(plat.kind) : plat.kindLabel;
      if (brain) brain.notifyManualCommand(pawgeI18n.t('core', 'cmd.stepOnto', { label }));
      if (walker) walker.goToPlatform(plat);
    },
  });

  walker = new PageWalker({
    slotEl,
    pet,
    petPack,
    perception,
    autoPatrol: false,
    spawn,
    onUserInteract(evt) {
      if (brain) brain.notifyUserInteract(evt.phase, evt.type, evt);
    },
    onStateChange(snap) {
      overlay.setActivePlatformId(snap.platformId);
      notifyMerged();
    },
  });

  perception.observe();
  walker.start();

  brain = new BehaviourBrain({
    perception,
    walker,
    pet,
    autonomy: Boolean(autonomous),
    decisionProvider,
    skills,
    speech,
    skillFrequency,
    skillEffects,
    onSkill,
    onCastChange,
    platformOnly: false,
    bubble,
    onStateChange() {
      notifyMerged();
    },
  });
  brain.start();

  return buildWorldHandle({
    kind: 'page-world',
    rendererMode: 'svg',
    behaviorStrategy,
    perception,
    walker,
    brain,
    overlay,
    bubble,
    pet,
  });
}

/**
 * Pixel 渲染宠物与共享 PagePerception + PixelWalker + 统一 BehaviourBrain + PerceptionOverlay 的完整运行时
 */
export function createPixelWorld({
  pet = null,
  createPixelPet = null,
  petPack,
  root = document.body,
  overlayHost = document.body,
  autonomous = true,
  spawnSelector = null,
  platformSelector = null,
  decisionProvider = null,
  skills = true,
  speech = true,
  skillFrequency = 'normal',
  skillEffects = 'real',
  onSkill = null,
  onStateChange = null,
  onCastChange = null,
  reducedMotion = null,
  behaviorStrategy = 'pixel-native',
}) {
  const perception = new PagePerception({
    root,
    minPlatformWidth: 52,
    materialBias: petPack ? petPack.materialBias : null,
    platformSelector: platformSelector || (petPack && petPack.platformSelector) || null,
  });
  const bubble = new SpeechBubble();
  const actor = pet || (typeof createPixelPet === 'function' ? createPixelPet(petPack, { reducedMotion }) : null);
  let walker = null;
  let brain = null;

  const notifyMerged = () => {
    if (typeof onStateChange === 'function' && walker) {
      onStateChange({
        ...walker.getSnapshot(),
        brainState: brain ? brain.state : null,
        brainDetail: brain ? brain.stateDetail : null,
        drives: brain ? brain.getDrives() : null,
      });
    }
  };

  const overlay = new PerceptionOverlay({
    perception,
    hostEl: overlayHost,
    onPlatformClick(plat) {
      const label = perception.getKindLabel ? perception.getKindLabel(plat.kind) : plat.kindLabel;
      if (brain) brain.notifyManualCommand(pawgeI18n.t('core', 'cmd.stepOnto', { label }));
      if (walker) walker.goToPlatform(plat);
    },
  });

  perception.observe();

  walker = new PixelWalker({
    pet: actor,
    petPack,
    perception,
    spawnSelector,
    onUserInteract(evt) {
      if (brain) brain.notifyUserInteract(evt.phase, evt.type, evt);
    },
    onStateChange(snap) {
      overlay.setActivePlatformId(snap.platformId);
      notifyMerged();
    },
  });
  walker.start();

  const skillPerformer = new PixelSkillPerformer({ actor, walker, perception, bubble });

  const resolvedSkillFreq = behaviorStrategy === 'page-world' && skillFrequency === 'normal' ? 'high' : skillFrequency;
  brain = new BehaviourBrain({
    perception,
    walker,
    pet: actor,
    autonomy: Boolean(autonomous),
    decisionProvider,
    skills,
    speech,
    skillFrequency: resolvedSkillFreq,
    skillEffects,
    onSkill,
    onCastChange,
    skillPerformer,
    platformOnly: true,
    bubble,
    onStateChange() {
      notifyMerged();
    },
  });
  brain.start();

  return buildWorldHandle({
    kind: 'pixel-world',
    rendererMode: 'pixel',
    behaviorStrategy,
    perception,
    walker,
    brain,
    overlay,
    bubble,
    pet: actor,
    skillPerformer,
  });
}

const WORLD_FACTORIES = {
  'page-world': createPageWorld,
  'pixel-native': createPixelWorld,
};

export function createWorld(options = {}) {
  const { rendererMode, behaviorStrategy } = resolveWorldStrategy(options.petPack, options);
  const nextOpts = { ...options, behaviorStrategy };
  if (rendererMode === 'pixel') {
    return createPixelWorld(nextOpts);
  }
  const factory = WORLD_FACTORIES[behaviorStrategy] || createPageWorld;
  return factory(nextOpts);
}
