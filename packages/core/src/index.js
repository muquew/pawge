/**
 * Pawge Core 入口模块（页面感知 + 平台物理行走 + 自主行为大脑 + 可视化开关）
 */
import { PagePerception, scanPage } from './perception.js';
import { PageWalker } from './walker.js';
import { BehaviourBrain } from './brain.js';
import { PerceptionOverlay } from './overlay.js';
import { pawgeI18n } from '../../i18n/src/index.js';

export { PagePerception, scanPage } from './perception.js';
export { inferMaterial, registerMaterial, registerSignal } from './materials.js';
export { resolveReaction, normalizeEffectList, getEffectLayer, ELEMENT_THEMES, EFFECT_LAYER_MAP } from './reactions.js';
export { project, applyEffects } from './effects.js';
export { PageWalker } from './walker.js';
export { BehaviourBrain } from './brain.js';
export { PerceptionOverlay } from './overlay.js';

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
  materialBias = null,
  skills = true,
  speech = true,
  skillFrequency = 'normal',
  skillEffects = 'real',
  onSkill = null,
}) {
  const bias = materialBias ?? petPack?.materialBias ?? null;
  const perception = new PagePerception({ root, materialBias: bias });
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
    petPack,
    autonomy: Boolean(autonomous),
    decisionProvider,
    skills,
    speech,
    skillFrequency,
    skillEffects,
    onSkill,
    onStateChange() {
      notifyMerged();
    },
  });
  brain.start();

  return {
    perception,
    walker,
    brain,
    overlay,
    castSkill(skillId, target) {
      return brain ? brain.castSkill(skillId, target) : false;
    },
    destroy() {
      if (brain) brain.destroy();
      walker.destroy();
      overlay.destroy();
      perception.destroy();
    },
  };
}
