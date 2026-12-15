/**
 * Pawge 统一运行时源码装配辅助（供 CDN 单文件构建与 npm 包构建共用，保证单一实现零分叉）
 */
import fs from 'node:fs';
import path from 'node:path';
import { I18N_RUNTIME_ENTRY, compileI18nInitStatements } from './i18n.mjs';

export const PUPPET_FILES = [
  'packages/puppet/src/visible-surface.js',
  'packages/puppet/src/physics.js',
  'packages/puppet/src/poses.js',
  'packages/puppet/src/core.js',
  'packages/puppet/src/renderer-svg.js',
  'packages/puppet/src/pixel-canvas.js',
  'packages/puppet/src/renderer-pixel.js',
  'packages/puppet/src/index.js',
];

export const CORE_FILES = [
  'packages/puppet/src/visible-surface.js',
  'packages/core/src/bubble.js',
  'packages/core/src/color-sample.js',
  'packages/core/src/materials.js',
  'packages/core/src/perception.js',
  'packages/core/src/reactions.js',
  'packages/core/src/effects.js',
  'packages/core/src/page-skills.js',
  'packages/core/src/pixel-skills.js',
  'packages/core/src/walker.js',
  'packages/core/src/pixel-walker.js',
  'packages/core/src/brain.js',
  'packages/core/src/overlay.js',
  'packages/core/src/index.js',
];

export const CDN_FILES = [
  'packages/cdn/src/index.js',
];

export const PUBLIC_EXPORTS = [
  'mount',
  'getInstances',
  'destroyAll',
  'createPetPuppet',
  'createPageWorld',
  'createPixelWorld',
  'createWorld',
  'resolveWorldStrategy',
  'WORLD_STRATEGIES',
  'PetPuppetEngine',
  'SvgPuppetRenderer',
  'PixelPuppetRenderer',
  'PixelPuppetActor',
  'createPixelPet',
  'SpringValue',
  'PhysicsChain',
  'PagePerception',
  'scanPage',
  'PageWalker',
  'PixelWalker',
  'BehaviourBrain',
  'PerceptionOverlay',
  'SpeechBubble',
  'PixelSkillPerformer',
  'sampleElementColor',
  'inferMaterial',
  'resolveReaction',
  'applyEffects',
  'project',
  'GENERIC_SKILLS',
  'playPageSkill',
  'pageSkillSuitability',
  'PAGE_INTERACTIONS',
];

export function stripModuleSyntax(code) {
  return code
    .replace(/^\s*import\s+[\s\S]*?from\s+['"][^'"]+['"];?\s*$/gm, '')
    .replace(/^\s*export\s+\{[^}]*\}\s+from\s+['"][^'"]+['"];?\s*$/gm, '')
    .replace(/\bexport\s+(class|function|const|let|var)\s+/g, '$1 ');
}

export function readChunks(rootDir, files) {
  return files
    .map((rel) => {
      const raw = fs.readFileSync(path.join(rootDir, rel), 'utf8');
      return `// ===== ${rel} =====\n${stripModuleSyntax(raw).trim()}\n`;
    })
    .join('\n');
}

export function lightMinify(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .filter((line) => !/^\s*\/\//.test(line))
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n');
}

/**
 * 装配统一 i18n 内核并按需注入目标包/应用所需字典切片
 */
export function assembleI18nRuntime(rootDir, namespaces, opts = {}) {
  const appLine = opts.bindAppNs
    ? `\n  const pawgeI18nApp = pawgeI18n.bindApp(${JSON.stringify(opts.bindAppNs)});`
    : '';
  return `  const pawgeI18n = (function () {
${readChunks(rootDir, [I18N_RUNTIME_ENTRY])}
${compileI18nInitStatements(rootDir, namespaces)}
    return pawgeI18n;
  })();${appLine}`;
}

/**
 * 装配核心运行时内部主体（在给定 `global` 词法作用域内定义 pawgeI18n、PetPuppet、PawgeCore 与 Pawge）
 */
export function assemblePawgeBody(rootDir) {
  const exportLines = PUBLIC_EXPORTS.map((name) => `      ${name},`).join('\n');
  return `${assembleI18nRuntime(rootDir, ['puppet', 'core', 'cdn'])}

  const PetPuppet = (function () {
${readChunks(rootDir, PUPPET_FILES)}
    return {
      createPetPuppet,
      createPixelPet,
      PetPuppetEngine,
      SvgPuppetRenderer,
      PixelPuppetRenderer,
      PixelPuppetActor,
      SpringValue,
      PhysicsChain,
    };
  })();

  const PawgeCore = (function () {
${readChunks(rootDir, CORE_FILES)}
    return {
      PagePerception,
      scanPage,
      PageWalker,
      PixelWalker,
      BehaviourBrain,
      PerceptionOverlay,
      SpeechBubble,
      PixelSkillPerformer,
      sampleElementColor,
      createPageWorld,
      createPixelWorld,
      createWorld,
      resolveWorldStrategy,
      WORLD_STRATEGIES,
      inferMaterial,
      resolveReaction,
      applyEffects,
      project,
      GENERIC_SKILLS,
      playPageSkill,
      pageSkillSuitability,
      PAGE_INTERACTIONS,
    };
  })();

  const Pawge = (function () {
    const { createPetPuppet, createPixelPet, PetPuppetEngine, SvgPuppetRenderer, PixelPuppetRenderer, PixelPuppetActor, SpringValue, PhysicsChain } = PetPuppet;
    const {
      createPageWorld,
      createPixelWorld,
      createWorld,
      resolveWorldStrategy,
      WORLD_STRATEGIES,
      PagePerception,
      scanPage,
      PageWalker,
      PixelWalker,
      BehaviourBrain,
      PerceptionOverlay,
      SpeechBubble,
      PixelSkillPerformer,
      sampleElementColor,
      inferMaterial,
      resolveReaction,
      applyEffects,
      project,
      GENERIC_SKILLS,
      playPageSkill,
      pageSkillSuitability,
      PAGE_INTERACTIONS,
    } = PawgeCore;
${readChunks(rootDir, CDN_FILES)}
    return {
${exportLines}
    };
  })();`;
}
