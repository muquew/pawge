/**
 * Pawge 对外底座入口（@pawge/cdn）
 * - 统一导出 window.Pawge.mount(options) 与声明式 <script data-pawge-pet="..."> 自动挂载
 * - 依赖注入驱动 @pawge/puppet 与 @pawge/core，零外链依赖
 * - 纪律项（敏感禁区避让、表单打字让位、拖拽让位）永久生效，不暴露关闭开关
 */
import { createPetPuppet, createPixelPet } from '../../puppet/src/index.js';
import { createWorld, resolveWorldStrategy } from '../../core/src/index.js';
import { pawgeI18n } from '../../i18n/src/index.js';

const CDN_STYLE_ID = 'pawge-cdn-styles';
const activeHandles = [];
const autoMountedScripts = new WeakSet();
const loadedPackCache = new Map();
let domAutoHookBound = false;
const RUNTIME_SCRIPT_SRC =
  typeof document !== 'undefined' && document.currentScript && document.currentScript.src
    ? document.currentScript.src
    : null;

function whenDomReady() {
  if (typeof document === 'undefined') return Promise.resolve();
  if (document.body && document.readyState !== 'loading') return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      if (document.body) resolve();
      else setTimeout(done, 0);
    };
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', done, { once: true });
    } else {
      done();
    }
  });
}

function ensureCdnStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById(CDN_STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = CDN_STYLE_ID;
  style.textContent = `
.pawge-pet-stage {
  position: fixed;
  inset: 0;
  pointer-events: none;
  z-index: 999;
  overflow: hidden;
}
.pawge-pet-slot {
  position: absolute;
  top: 0;
  left: 0;
  width: 116px;
  height: 116px;
  will-change: transform;
  pointer-events: auto;
  cursor: grab;
  touch-action: none;
  user-select: none;
}
.pawge-pet-slot.dragging {
  cursor: grabbing;
}
.pawge-pet-actor {
  width: 100%;
  height: 100%;
}
@media (max-width: 600px) {
  .pawge-pet-slot {
    width: 98px;
    height: 98px;
  }
}
`;
  (document.head || document.documentElement).appendChild(style);
}

function cleanupCdnStylesIfIdle() {
  if (typeof document === 'undefined' || activeHandles.length > 0) return;
  const style = document.getElementById(CDN_STYLE_ID);
  if (style) style.remove();
}

function extractPackId(url) {
  const clean = String(url).split(/[?#]/)[0];
  const folderMatch = clean.match(/([^/\\]+)\/petpack\.json$/i);
  if (folderMatch) return folderMatch[1];
  const m = clean.match(/([^/\\]+?)(?:\.petpack)?\.json$/i) || clean.match(/([^/\\]+)$/);
  return m ? m[1] : null;
}

function isBarePackId(spec) {
  return /^[a-z0-9][a-z0-9_-]*$/i.test(String(spec || '').trim());
}

function getRuntimeBaseUrl(scriptEl = null) {
  if (scriptEl && scriptEl.src) return scriptEl.src;
  if (RUNTIME_SCRIPT_SRC) return RUNTIME_SCRIPT_SRC;
  if (typeof document !== 'undefined') {
    const scripts = Array.from(document.querySelectorAll('script[src]'));
    const pawgeScript = scripts.find((s) => /(?:^|\/)pawge(?:\.min)?\.js(?:[?#]|$)/i.test(s.getAttribute('src') || ''));
    if (pawgeScript && pawgeScript.src) return pawgeScript.src;
    if (document.baseURI) return document.baseURI;
  }
  return undefined;
}

function resolvePetSourceUrl(petSpec, baseHintUrl = null) {
  const raw = String(petSpec).trim();
  if (isBarePackId(raw)) {
    const base = baseHintUrl || getRuntimeBaseUrl();
    try {
      return { raw, isBareId: true, resolvedUrl: new URL(`packs/${raw}.petpack.json`, base).href };
    } catch (_) {
      return { raw, isBareId: true, resolvedUrl: `packs/${raw}.petpack.json` };
    }
  }
  return { raw, isBareId: false, resolvedUrl: resolveAbsoluteUrl(raw) };
}

function formatLoadError(raw, resolvedUrl, isBareId, detail = '') {
  const suffix = detail ? pawgeI18n.t('cdn', 'err.detailParen', { detail }) : '';
  return pawgeI18n.t('cdn', isBareId ? 'err.notFoundBare' : 'err.loadFailed', { raw, resolvedUrl, suffix });
}

function resolveAbsoluteUrl(url) {
  try {
    return typeof document !== 'undefined' && document.baseURI ? new URL(url, document.baseURI).href : url;
  } catch (_) {
    return url;
  }
}

function loadPackScriptFallback(url, packId, isBareId = false, raw = url) {
  return new Promise((resolve, reject) => {
    const jsUrl = /\.petpack\.json(\?.*)?$/i.test(url)
      ? url.replace(/\.petpack\.json(\?.*)?$/i, '.petpack.js$1')
      : /\.json(\?.*)?$/i.test(url)
        ? url.replace(/\.json(\?.*)?$/i, '.petpack.js$1')
        : url;

    const script = document.createElement('script');
    script.src = jsUrl;
    script.async = true;
    script.onload = () => {
      script.remove();
      const map = typeof window !== 'undefined' ? window.__PET_PACKS__ : null;
      const loaded = map && packId ? map[packId] : null;
      if (loaded) {
        resolve(loaded);
      } else {
        reject(new Error(formatLoadError(raw, jsUrl, isBareId, pawgeI18n.t('cdn', 'err.scriptNoExport', { packId }))));
      }
    };
    script.onerror = () => {
      script.remove();
      reject(new Error(formatLoadError(raw, jsUrl, isBareId, pawgeI18n.t('cdn', 'err.scriptFailed'))));
    };
    (document.head || document.documentElement).appendChild(script);
  });
}

function isValidPack(pack) {
  if (!pack || typeof pack !== 'object') return false;
  if (pack.renderer === 'pixel') return Array.isArray(pack.skills) && Array.isArray(pack.expressions);
  return Boolean(pack.parts && pack.expressions);
}

async function resolvePetPack(petOption, baseHintUrl = null) {
  if (petOption && typeof petOption === 'object') {
    if (!isValidPack(petOption)) {
      throw new Error(pawgeI18n.t('cdn', 'err.invalidPack'));
    }
    return petOption;
  }
  if (typeof petOption !== 'string' || !petOption.trim()) {
    throw new Error(pawgeI18n.t('cdn', 'err.mountRequirePetSpec'));
  }

  const { raw, isBareId, resolvedUrl } = resolvePetSourceUrl(petOption, baseHintUrl);
  if (loadedPackCache.has(resolvedUrl)) {
    return loadedPackCache.get(resolvedUrl);
  }
  const packId = isBareId ? raw : extractPackId(resolvedUrl);
  if (typeof window !== 'undefined' && window.__PET_PACKS__ && packId && window.__PET_PACKS__[packId]) {
    const cached = window.__PET_PACKS__[packId];
    loadedPackCache.set(resolvedUrl, cached);
    return cached;
  }

  // file:// 直开环境通过同级 .petpack.js 离线加载，避免浏览器原生 fetch CORS 报错
  if (typeof window !== 'undefined' && window.location && window.location.protocol === 'file:') {
    const pack = await loadPackScriptFallback(resolvedUrl, packId, isBareId, raw);
    loadedPackCache.set(resolvedUrl, pack);
    return pack;
  }

  let res;
  try {
    res = await fetch(resolvedUrl, { credentials: 'same-origin' });
  } catch (networkErr) {
    throw new Error(formatLoadError(raw, resolvedUrl, isBareId, networkErr?.message || pawgeI18n.t('cdn', 'err.networkFailed')));
  }
  if (!res.ok) {
    throw new Error(formatLoadError(raw, resolvedUrl, isBareId, `HTTP ${res.status}`));
  }
  let pack;
  try {
    pack = await res.json();
  } catch (_) {
    throw new Error(formatLoadError(raw, resolvedUrl, isBareId, pawgeI18n.t('cdn', 'err.invalidJson')));
  }
  if (!isValidPack(pack)) {
    throw new Error(formatLoadError(raw, resolvedUrl, isBareId, pawgeI18n.t('cdn', 'err.missingPartsOrExpr')));
  }
  loadedPackCache.set(resolvedUrl, pack);
  return pack;
}

function createStageNodes(hostEl, size) {
  const stageEl = document.createElement('div');
  stageEl.className = 'pawge-pet-stage';
  stageEl.setAttribute('data-pawge-ignore', 'true');
  stageEl.setAttribute('aria-hidden', 'true');

  const slotEl = document.createElement('div');
  slotEl.className = 'pawge-pet-slot';
  if (!document.getElementById('pawgePetSlot')) {
    slotEl.id = 'pawgePetSlot';
  }
  slotEl.title = pawgeI18n.t('cdn', 'slot.title');
  if (typeof size === 'number' && size > 20) {
    slotEl.style.width = `${size}px`;
    slotEl.style.height = `${size}px`;
  }

  const actorEl = document.createElement('div');
  actorEl.className = 'pawge-pet-actor';
  if (!document.getElementById('pawgePetActor')) {
    actorEl.id = 'pawgePetActor';
  }

  slotEl.appendChild(actorEl);
  stageEl.appendChild(slotEl);
  hostEl.appendChild(stageEl);

  return { stageEl, slotEl, actorEl };
}

/**
 * 在当前网页挂载一只 Pawge 宠物
 * @param {object} options
 * @param {object|string} [options.pet='bookmark'] 宠物包对象、裸包 id（如 'bookmark' / 'chameleon'）或 .petpack.json URL；省略时默认 bookmark
 * @param {boolean} [options.autonomy=true] 是否开启自主探索/生活，默认开启
 * @param {string|object} [options.spawn='bottom-right'] 出生位置，默认页面右下地面
 * @param {HTMLElement} [options.container] 舞台宿主元素，默认 document.body
 * @param {number} [options.size] 槽位宽高（像素）
 * @param {function} [options.onStateChange] 状态变化回调
 */
export function mount(options = {}) {
  if (!options || typeof options !== 'object') {
    throw new Error(pawgeI18n.t('cdn', 'err.mountRequirePet'));
  }
  const petOption = options.pet == null || options.pet === '' ? 'bookmark' : options.pet;
  if (typeof document === 'undefined') {
    throw new Error(pawgeI18n.t('cdn', 'err.requireDom'));
  }

  const autonomy = options.autonomy !== false;
  const skills = options.skills !== false;
  const speech = options.speech !== false;
  const skillFrequency = ['low', 'normal', 'high'].includes(options.skillFrequency) ? options.skillFrequency : 'normal';
  const skillEffects = ['real', 'visual', 'off'].includes(options.skillEffects) ? options.skillEffects : 'real';
  const onSkill = typeof options.onSkill === 'function' ? options.onSkill : null;
  const spawn = options.spawn ?? 'bottom-right';
  const customContainer = options.container || null;
  const size = typeof options.size === 'number' ? options.size : null;
  const onStateChange = typeof options.onStateChange === 'function' ? options.onStateChange : null;

  let isDestroyed = false;
  let currentPet = null;
  let currentWorld = null;
  let stageNodes = null;

  const MOUNT_STRATEGIES = {
    svg: (pack, opts) => {
      const hostEl = opts.customContainer || document.body || document.documentElement;
      ensureCdnStyles();
      const nodes = createStageNodes(hostEl, opts.size);
      const pet = createPetPuppet(nodes.actorEl, pack);
      const world = createWorld({
        behaviorStrategy: opts.behaviorStrategy,
        slotEl: nodes.slotEl,
        pet,
        petPack: pack,
        root: document.body || hostEl,
        overlayHost: document.body || hostEl,
        autonomous: opts.autonomy,
        spawn: opts.spawn,
        onStateChange: opts.onStateChange,
        skills: opts.skills,
        speech: opts.speech,
        skillFrequency: opts.skillFrequency,
        skillEffects: opts.skillEffects,
        onSkill: opts.onSkill,
        onCastChange: opts.onCastChange,
      });
      return { pet, world, stageNodes: nodes };
    },
    pixel: (pack, opts) => {
      const hostEl = opts.customContainer || document.body || document.documentElement;
      const world = createWorld({
        behaviorStrategy: opts.behaviorStrategy,
        createPixelPet,
        petPack: pack,
        root: document.body || hostEl,
        overlayHost: document.body || hostEl,
        autonomous: opts.autonomy,
        skills: opts.skills,
        speech: opts.speech,
        skillFrequency: opts.skillFrequency,
        skillEffects: opts.skillEffects,
        onSkill: opts.onSkill,
        onStateChange: opts.onStateChange,
        onCastChange: opts.onCastChange,
        locale: opts.locale,
        spawnSelector: opts.spawnSelector,
        platformSelector: opts.platformSelector,
      });
      return { pet: world.pet, world, stageNodes: null };
    },
  };

  const activate = (pack) => {
    if (isDestroyed) return handle;
    const { rendererMode, behaviorStrategy } = resolveWorldStrategy(pack, options);
    const strategy = MOUNT_STRATEGIES[rendererMode] || MOUNT_STRATEGIES.svg;
    const mounted = strategy(pack, {
      behaviorStrategy,
      customContainer,
      size,
      autonomy,
      spawn,
      onStateChange,
      skills,
      speech,
      skillFrequency,
      skillEffects,
      onSkill,
      onCastChange: options.onCastChange,
      locale: options.locale,
      spawnSelector: options.spawnSelector,
      platformSelector: options.platformSelector,
    });
    currentPet = mounted.pet;
    currentWorld = mounted.world;
    stageNodes = mounted.stageNodes;
    return handle;
  };

  let readyPromise;
  const handle = {
    get pet() {
      return currentPet;
    },
    get world() {
      return currentWorld;
    },
    get slotEl() {
      return stageNodes ? stageNodes.slotEl : null;
    },
    get ready() {
      return readyPromise;
    },
    get destroyed() {
      return isDestroyed;
    },
    getState() {
      if (currentWorld) return currentWorld.getState();
      return currentPet && typeof currentPet.getState === 'function' ? currentPet.getState() : null;
    },
    castSkill(id = null, target = null) {
      if (currentWorld) return currentWorld.castSkill(id, target);
      return currentPet && typeof currentPet.castSkill === 'function'
        ? Boolean(currentPet.castSkill(id))
        : false;
    },
    destroy() {
      if (isDestroyed) return;
      isDestroyed = true;
      const idx = activeHandles.indexOf(handle);
      if (idx !== -1) activeHandles.splice(idx, 1);

      if (currentWorld) {
        currentWorld.destroy();
        currentWorld = null;
      }
      if (currentPet) {
        currentPet.destroy();
        currentPet = null;
      }
      if (stageNodes && stageNodes.stageEl) {
        stageNodes.stageEl.remove();
        stageNodes = null;
      }
      cleanupCdnStylesIfIdle();
    },
  };

  activeHandles.push(handle);

  // 若直接传入宠物包对象且 body 已就绪，则同步完成挂载；若在 <head> 内早于 body 调用则等 body 就绪
  if (typeof petOption === 'object') {
    if (!isValidPack(petOption)) {
      handle.destroy();
      throw new Error(pawgeI18n.t('cdn', 'err.invalidPack'));
    }
    if (customContainer || document.body) {
      activate(petOption);
      readyPromise = Promise.resolve(handle);
    } else {
      readyPromise = whenDomReady().then(() => activate(petOption));
    }
  } else {
    const scriptHint = typeof options._scriptBase === 'string' ? options._scriptBase : null;
    readyPromise = Promise.all([resolvePetPack(petOption, scriptHint), whenDomReady()])
      .then(([pack]) => activate(pack))
      .catch((err) => {
        if (isDestroyed) return handle;
        handle.destroy();
        throw err;
      });
  }

  return handle;
}

export function getInstances() {
  return activeHandles.slice();
}

export function destroyAll() {
  activeHandles.slice().forEach((h) => h.destroy());
}

function mountFromScriptTag(scriptEl) {
  if (!scriptEl || autoMountedScripts.has(scriptEl)) return null;
  const petSpec = scriptEl.getAttribute('data-pawge-pet') || scriptEl.getAttribute('data-pet');
  if (!petSpec || !petSpec.trim()) return null;

  autoMountedScripts.add(scriptEl);
  const autoAttr = scriptEl.getAttribute('data-pawge-autonomy') ?? scriptEl.getAttribute('data-autonomy');
  const autonomy = autoAttr === null ? true : !(autoAttr === 'false' || autoAttr === '0');
  const spawn = scriptEl.getAttribute('data-pawge-spawn') || scriptEl.getAttribute('data-spawn') || 'bottom-right';
  const sizeAttr = scriptEl.getAttribute('data-pawge-size') || scriptEl.getAttribute('data-size');
  const size = sizeAttr && !Number.isNaN(Number(sizeAttr)) ? Number(sizeAttr) : undefined;
  const _scriptBase = getRuntimeBaseUrl(scriptEl);
  const boolAttr = (name) => {
    const v = scriptEl.getAttribute(name);
    return v === null ? undefined : !(v === 'false' || v === '0');
  };
  const skills = boolAttr('data-pawge-skills');
  const speech = boolAttr('data-pawge-speech');
  const skillFrequency = scriptEl.getAttribute('data-pawge-skill-frequency') || undefined;
  const skillEffects = scriptEl.getAttribute('data-pawge-skill-effects') || undefined;

  const handle = mount({ pet: petSpec.trim(), autonomy, spawn, size, skills, speech, skillFrequency, skillEffects, _scriptBase });
  handle.ready.catch((err) => {
    console.error(err && err.message ? err.message : err);
  });
  return handle;
}

function scanAutoMountScripts() {
  if (typeof document === 'undefined') return;
  document.querySelectorAll('script[data-pawge-pet], script[data-pet]').forEach((el) => {
    mountFromScriptTag(el);
  });
}

function initAutoMount() {
  if (typeof document === 'undefined') return;
  const entryScript = document.currentScript;
  const boot = () => {
    if (entryScript) mountFromScriptTag(entryScript);
    scanAutoMountScripts();
  };

  if (document.readyState === 'loading') {
    if (!domAutoHookBound) {
      domAutoHookBound = true;
      document.addEventListener('DOMContentLoaded', boot, { once: true });
    }
  } else {
    boot();
  }
}

initAutoMount();
