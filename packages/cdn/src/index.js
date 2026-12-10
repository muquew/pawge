/**
 * Pawge 对外底座入口（@pawge/cdn）
 * - 统一导出 window.Pawge.mount(options) 与声明式 <script data-pawge-pet="..."> 自动挂载
 * - 依赖注入驱动 @pawge/puppet 与 @pawge/core，零外链依赖
 * - 纪律项（敏感禁区避让、表单打字让位、拖拽让位）永久生效，不暴露关闭开关
 */
import { createPetPuppet } from '../../puppet/src/index.js';
import { createPageWorld } from '../../core/src/index.js';

const CDN_STYLE_ID = 'pawge-cdn-styles';
const activeHandles = [];
const autoMountedScripts = new WeakSet();
const loadedPackCache = new Map();
let domAutoHookBound = false;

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

function resolveAbsoluteUrl(url) {
  try {
    return typeof document !== 'undefined' && document.baseURI ? new URL(url, document.baseURI).href : url;
  } catch (_) {
    return url;
  }
}

function loadPackScriptFallback(url, packId) {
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
        reject(new Error(`[Pawge] 已加载 ${jsUrl}，但未找到宠物包 "${packId}"`));
      }
    };
    script.onerror = () => {
      script.remove();
      reject(new Error(`[Pawge] 无法从本地脚本加载宠物包: ${jsUrl}`));
    };
    (document.head || document.documentElement).appendChild(script);
  });
}

async function resolvePetPack(petOption) {
  if (petOption && typeof petOption === 'object') {
    if (!petOption.parts || !petOption.expressions) {
      throw new Error('[Pawge] 无效的宠物包对象，缺少 parts 或 expressions 字段');
    }
    return petOption;
  }
  if (typeof petOption !== 'string' || !petOption.trim()) {
    throw new Error('[Pawge] Pawge.mount({ pet }) 需要传入宠物包对象或宠物包 JSON URL');
  }

  const url = petOption.trim();
  const absUrl = resolveAbsoluteUrl(url);
  if (loadedPackCache.has(absUrl)) {
    return loadedPackCache.get(absUrl);
  }
  const packId = extractPackId(url);
  if (typeof window !== 'undefined' && window.__PET_PACKS__ && packId && window.__PET_PACKS__[packId]) {
    const cached = window.__PET_PACKS__[packId];
    loadedPackCache.set(absUrl, cached);
    return cached;
  }

  // file:// 直开环境通过同级 .petpack.js 离线加载，避免浏览器原生 fetch CORS 报错
  if (typeof window !== 'undefined' && window.location && window.location.protocol === 'file:') {
    const pack = await loadPackScriptFallback(url, packId);
    loadedPackCache.set(absUrl, pack);
    return pack;
  }

  const res = await fetch(url, { credentials: 'same-origin' });
  if (!res.ok) {
    throw new Error(`[Pawge] 加载宠物包失败 (${res.status}): ${url}`);
  }
  const pack = await res.json();
  if (!pack || typeof pack !== 'object' || !pack.parts || !pack.expressions) {
    throw new Error(`[Pawge] 宠物包格式不正确: ${url}`);
  }
  loadedPackCache.set(absUrl, pack);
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
  slotEl.title = '点我互动，或拎起来放上页面元素';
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
 * @param {object|string} options.pet 宠物包对象或宠物包 .petpack.json URL
 * @param {boolean} [options.autonomy=true] 是否开启自主探索/生活，默认开启
 * @param {string|object} [options.spawn='bottom-right'] 出生位置，默认页面右下地面
 * @param {HTMLElement} [options.container] 舞台宿主元素，默认 document.body
 * @param {number} [options.size] 槽位宽高（像素）
 * @param {function} [options.onStateChange] 状态变化回调
 */
export function mount(options = {}) {
  if (!options || !options.pet) {
    throw new Error('[Pawge] mount(options) 必须提供 pet（宠物包对象或 URL）');
  }
  if (typeof document === 'undefined') {
    throw new Error('[Pawge] mount(options) 仅可在浏览器 DOM 环境调用');
  }

  const autonomy = options.autonomy !== false;
  const spawn = options.spawn ?? 'bottom-right';
  const customContainer = options.container || null;
  const size = typeof options.size === 'number' ? options.size : null;
  const onStateChange = typeof options.onStateChange === 'function' ? options.onStateChange : null;

  let isDestroyed = false;
  let currentPet = null;
  let currentWorld = null;
  let stageNodes = null;

  const activate = (pack) => {
    if (isDestroyed) return handle;
    const hostEl = customContainer || document.body || document.documentElement;
    ensureCdnStyles();
    stageNodes = createStageNodes(hostEl, size);
    currentPet = createPetPuppet(stageNodes.actorEl, pack);
    currentWorld = createPageWorld({
      slotEl: stageNodes.slotEl,
      pet: currentPet,
      petPack: pack,
      root: document.body || hostEl,
      overlayHost: document.body || hostEl,
      autonomous: autonomy,
      spawn,
      onStateChange,
    });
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
      return currentWorld ? currentWorld.walker.getSnapshot() : null;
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
  if (typeof options.pet === 'object') {
    if (!options.pet.parts || !options.pet.expressions) {
      handle.destroy();
      throw new Error('[Pawge] 无效的宠物包对象，缺少 parts 或 expressions 字段');
    }
    if (customContainer || document.body) {
      activate(options.pet);
      readyPromise = Promise.resolve(handle);
    } else {
      readyPromise = whenDomReady().then(() => activate(options.pet));
    }
  } else {
    readyPromise = Promise.all([resolvePetPack(options.pet), whenDomReady()])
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
  const petUrl = scriptEl.getAttribute('data-pawge-pet');
  if (!petUrl || !petUrl.trim()) return null;

  autoMountedScripts.add(scriptEl);
  const autoAttr = scriptEl.getAttribute('data-pawge-autonomy');
  const autonomy = autoAttr === null ? true : !(autoAttr === 'false' || autoAttr === '0');
  const spawn = scriptEl.getAttribute('data-pawge-spawn') || 'bottom-right';
  const sizeAttr = scriptEl.getAttribute('data-pawge-size');
  const size = sizeAttr && !Number.isNaN(Number(sizeAttr)) ? Number(sizeAttr) : undefined;

  return mount({ pet: petUrl.trim(), autonomy, spawn, size });
}

function scanAutoMountScripts() {
  if (typeof document === 'undefined') return;
  document.querySelectorAll('script[data-pawge-pet]').forEach((el) => {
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
