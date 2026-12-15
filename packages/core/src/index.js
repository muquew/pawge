/**
 * Pawge Core 入口模块（页面感知 + 平台物理行走 + 自主行为大脑 + 可视化开关）
 */
import { PagePerception, scanPage } from './perception.js';
import { PageWalker } from './walker.js';
import { BehaviourBrain } from './brain.js';
import { PerceptionOverlay } from './overlay.js';
import { inferMaterial, registerMaterial, registerSignal } from './materials.js';
import { resolveReaction } from './reactions.js';
import { project, applyEffects, hasBodyEffect } from './effects.js';
import { GENERIC_SKILLS } from './brain.js';
import { playPageSkill, pageSkillSuitability, PAGE_INTERACTIONS } from './page-skills.js';
import { pawgeI18n } from '../../i18n/src/index.js';

export { PagePerception, scanPage } from './perception.js';
export { PageWalker } from './walker.js';
export { BehaviourBrain } from './brain.js';
export { PerceptionOverlay } from './overlay.js';
export { inferMaterial, registerMaterial, registerSignal } from './materials.js';
export { resolveReaction } from './reactions.js';
export { project, applyEffects, hasBodyEffect } from './effects.js';
export { GENERIC_SKILLS } from './brain.js';
export { playPageSkill, pageSkillSuitability, skillInteraction, skillTiming, PAGE_INTERACTIONS } from './page-skills.js';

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

/**
 * 一站式在宿主页面挂载「页面感知 + 平台行走 + 自主行为大脑 + 感知可视化」完整运行时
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
}) {
  const perception = new PagePerception({ root, materialBias: petPack ? petPack.materialBias : null });
  let walker = null;
  let brain = null;

  const notifyMerged = () => {
    if (typeof onStateChange === 'function' && walker) {
      onStateChange({
        ...walker.getSnapshot(),
        brainState: brain ? brain.state : null,
        brainDetail: brain ? brain.stateDetail : null,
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
    onStateChange() {
      notifyMerged();
    },
  });
  brain.start();

  return {
    kind: 'page-world',
    rendererMode: 'svg',
    behaviorStrategy: 'page-world',
    perception,
    walker,
    brain,
    overlay,
    getState() {
      const snap = walker ? walker.getSnapshot() : {};
      return {
        ...snap,
        brainState: brain ? brain.state : null,
        brainDetail: brain ? brain.stateDetail : null,
      };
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
      if (brain) brain.destroy();
      walker.destroy();
      overlay.destroy();
      perception.destroy();
    },
  };
}

/**
 * Pixel 渲染宠物与共享 PagePerception + PerceptionOverlay 的统一 World 底座封装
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
  locale = null,
  skills = true,
  speech = true,
  skillFrequency = 'normal',
  skillEffects = 'real',
  onSkill = null,
  onStateChange = null,
  onCastChange = null,
  reducedMotion = null,
}) {
  const perception = new PagePerception({
    root,
    minPlatformWidth: 52,
    materialBias: petPack ? petPack.materialBias : null,
    platformSelector: platformSelector || (petPack && petPack.platformSelector) || null,
  });
  let pixelPet = pet || null;

  const overlay = new PerceptionOverlay({
    perception,
    hostEl: overlayHost,
    onPlatformClick(plat) {
      if (pixelPet && typeof pixelPet.goToElement === 'function') {
        pixelPet.goToElement(plat.el);
      }
    },
  });

  perception.observe();

  const worldAdapter = {
    getPlatforms() {
      const sx = typeof window !== 'undefined' ? (window.scrollX || 0) : 0;
      const sy = typeof window !== 'undefined' ? (window.scrollY || 0) : 0;
      const out = [];
      for (const p of perception.platforms) {
        if (!p || !p.el || !p.el.isConnected || p.width < 52 || p.height < 16) continue;
        const r = p.isFixed ? perception.getViewportRect(p, true) : null;
        out.push({
          id: p.id,
          el: p.el,
          x: r ? r.left + sx : p.docLeft,
          y: r ? r.top + sy : p.docTop,
          w: r ? r.width : p.width,
          h: r ? r.height : p.height,
          climbLeft: p.climbLeft,
          climbRight: p.climbRight,
          surface: p.surface,
          materialGuess: p.materialGuess,
        });
      }
      return out;
    },
    isSensitiveFocused() {
      return perception.isSensitiveFocused();
    },
    detectModalOverlay() {
      const ms = perception.detectModalOverlay();
      return {
        active: Boolean(ms.active),
        minZ: ms.minZIndex != null ? ms.minZIndex : (ms.active ? 1000 : null),
      };
    },
    getMaterial(el) {
      const p = perception.getPlatformByEl(el);
      return p && p.materialGuess ? p.materialGuess.material : null;
    },
    onActivePlatformChange(platId) {
      overlay.setActivePlatformId(platId || null);
    },
  };

  if (!pixelPet && typeof createPixelPet === 'function') {
    pixelPet = createPixelPet(petPack, {
      autonomy: Boolean(autonomous),
      skills,
      speech,
      skillFrequency,
      skillEffects,
      onSkill,
      onStateChange,
      onCastChange,
      locale,
      spawnSelector,
      platformSelector,
      reducedMotion,
      world: worldAdapter,
    });
  }

  return {
    kind: 'pixel-world',
    rendererMode: 'pixel',
    behaviorStrategy: 'pixel-native',
    perception,
    walker: null,
    brain: null,
    overlay,
    pet: pixelPet,
    getState() {
      return pixelPet && typeof pixelPet.getState === 'function' ? pixelPet.getState() : null;
    },
    castSkill(id = null) {
      return pixelPet && typeof pixelPet.castSkill === 'function'
        ? Boolean(pixelPet.castSkill(id))
        : false;
    },
    goToElement(target) {
      return pixelPet && typeof pixelPet.goToElement === 'function'
        ? Boolean(pixelPet.goToElement(target))
        : false;
    },
    setDayNight(mode) {
      if (pixelPet && typeof pixelPet.setDayNight === 'function') {
        pixelPet.setDayNight(mode);
      }
    },
    destroy() {
      if (pixelPet && typeof pixelPet.destroy === 'function') pixelPet.destroy();
      overlay.destroy();
      perception.destroy();
    },
  };
}

const WORLD_FACTORIES = {
  'page-world': createPageWorld,
  'pixel-native': createPixelWorld,
};

export function createWorld(options = {}) {
  const { behaviorStrategy } = resolveWorldStrategy(options.petPack, options);
  const factory = WORLD_FACTORIES[behaviorStrategy] || createPageWorld;
  return factory(options);
}
