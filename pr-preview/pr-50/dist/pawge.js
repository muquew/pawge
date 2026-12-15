/*!
 * Pawge Public Single-File Runtime (Puppet + Page Perception + Walker + BehaviourBrain + Auto-Mount)
 */
(function (global) {
  'use strict';

  const pawgeI18n = (function () {
// ===== packages/i18n/src/index.js =====
/**
 * Pawge 统一国际化运行时内核（全仓库单一实现，供 puppet / core / cdn / site 共用）
 * - 浏览器环境通过 globalThis.__PAWGE_I18N_STORE__ 共享单一状态与词表（各端按需注入自己的命名空间切片）
 * - 纯零第三方依赖，支持浏览器 <html lang> / navigator.language / localStorage 与 Node 无 DOM 回退
 */

function createStore() {
  return {
    locales: [],
    defaultLocale: 'en',
    nodeFallback: 'zh-CN',
    dicts: {},
    appMode: false,
    appNamespaces: new Set(),
    currentLang: '',
    storageKey: 'pawge_lang',
    legacyStorageKey: 'pawge_site_lang',
    listeners: new Set(),
  };
}

function resolveHostStore() {
  if (typeof document !== 'undefined' && typeof globalThis !== 'undefined') {
    if (!globalThis.__PAWGE_I18N_STORE__) {
      globalThis.__PAWGE_I18N_STORE__ = createStore();
    }
    return globalThis.__PAWGE_I18N_STORE__;
  }
  return createStore();
}

function matchLocaleTag(tag, supported) {
  const norm = String(tag || '').trim().toLowerCase().replace(/_/g, '-');
  if (!norm) return '';
  for (let i = 0; i < supported.length; i++) {
    if (supported[i].toLowerCase() === norm) return supported[i];
  }
  const primary = norm.split('-')[0];
  for (let i = 0; i < supported.length; i++) {
    if (supported[i].toLowerCase().split('-')[0] === primary) return supported[i];
  }
  return '';
}

function formatMessage(str, params) {
  if (!params || typeof str !== 'string') return str;
  return str.replace(/\{(\w+)\}/g, (_, k) => (k in params ? String(params[k]) : `{${k}}`));
}

function createPawgeI18n(store = resolveHostStore()) {
  function getLocale() {
    if (store.appMode && store.currentLang) {
      return store.currentLang;
    }
    if (typeof document !== 'undefined') {
      const rawDoc = (document.documentElement?.lang || '').trim();
      const matched = matchLocaleTag(rawDoc, store.locales);
      if (matched) return matched;
      if (rawDoc) return store.defaultLocale;
    }
    if (typeof navigator !== 'undefined') {
      const rawNav = (navigator.language || navigator.userLanguage || '').trim();
      const matched = matchLocaleTag(rawNav, store.locales);
      if (matched) return matched;
      if (rawNav) return store.defaultLocale;
    }
    if (typeof document === 'undefined' && typeof navigator === 'undefined') {
      return store.nodeFallback;
    }
    return store.defaultLocale;
  }

  function configure(opts = {}) {
    if (Array.isArray(opts.locales)) {
      for (const code of opts.locales) {
        if (code && !store.locales.includes(code)) store.locales.push(code);
      }
    }
    if (typeof opts.defaultLocale === 'string' && opts.defaultLocale) {
      store.defaultLocale = opts.defaultLocale;
    }
    if (typeof opts.nodeFallback === 'string' && opts.nodeFallback) {
      store.nodeFallback = opts.nodeFallback;
    }
  }

  function register(ns, dictByLocale) {
    if (!ns || !dictByLocale || typeof dictByLocale !== 'object') return;
    const nsDict = store.dicts[ns] || (store.dicts[ns] = {});
    for (const [code, entries] of Object.entries(dictByLocale)) {
      if (!store.locales.includes(code)) store.locales.push(code);
      nsDict[code] = Object.assign(nsDict[code] || {}, entries);
    }
  }

  function has(ns, key) {
    const lang = getLocale();
    const nsDict = store.dicts[ns];
    if (!nsDict) return false;
    return Boolean(
      (nsDict[lang] && Object.prototype.hasOwnProperty.call(nsDict[lang], key)) ||
      (nsDict[store.defaultLocale] && Object.prototype.hasOwnProperty.call(nsDict[store.defaultLocale], key))
    );
  }

  function t(ns, key, params) {
    const lang = getLocale();
    const nsDict = store.dicts[ns];
    if (!nsDict) return formatMessage(key, params);
    const active = nsDict[lang] || nsDict[store.defaultLocale] || {};
    const raw = Object.prototype.hasOwnProperty.call(active, key)
      ? active[key]
      : (nsDict[store.defaultLocale]?.[key] ?? key);
    return formatMessage(raw, params);
  }

  function detectAppInitialLang() {
    try {
      const saved = window.localStorage.getItem(store.storageKey) || window.localStorage.getItem(store.legacyStorageKey);
      const matchedSaved = matchLocaleTag(saved, store.locales);
      if (matchedSaved) return matchedSaved;
    } catch (_) {}
    const matchedNav = matchLocaleTag(typeof navigator !== 'undefined' ? (navigator.language || navigator.userLanguage) : '', store.locales);
    if (matchedNav) return matchedNav;
    return store.locales.includes(store.defaultLocale) ? store.defaultLocale : (store.locales[0] || store.defaultLocale);
  }

  function applyDom(ns, root = document) {
    if (typeof document === 'undefined') return;
    const lang = getLocale();
    document.documentElement.lang = lang;

    const titleKey = document.body?.dataset?.titleI18n;
    if (titleKey) document.title = t(ns, titleKey);
    const descKey = document.body?.dataset?.descI18n;
    const metaDesc = document.querySelector('meta[name="description"]');
    if (descKey && metaDesc) metaDesc.setAttribute('content', t(ns, descKey));

    root.querySelectorAll('[data-i18n]').forEach((el) => {
      el.textContent = t(ns, el.dataset.i18n);
    });
    root.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
      el.setAttribute('placeholder', t(ns, el.dataset.i18nPlaceholder));
    });
    root.querySelectorAll('[data-i18n-title]').forEach((el) => {
      el.setAttribute('title', t(ns, el.dataset.i18nTitle));
    });
    root.querySelectorAll('[data-i18n-alt]').forEach((el) => {
      el.setAttribute('alt', t(ns, el.dataset.i18nAlt));
    });
    root.querySelectorAll('[data-i18n-aria-label]').forEach((el) => {
      el.setAttribute('aria-label', t(ns, el.dataset.i18nAriaLabel));
    });
    root.querySelectorAll('[data-lang-choice]').forEach((btn) => {
      const active = btn.dataset.langChoice === lang;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });

    document.documentElement.classList.remove('i18n-cloak');
  }

  function setLang(nextLang) {
    const resolved = matchLocaleTag(nextLang, store.locales);
    if (!resolved) return getLocale();
    const prev = getLocale();
    store.appMode = true;
    store.currentLang = resolved;
    try {
      window.localStorage.setItem(store.storageKey, resolved);
    } catch (_) {}
    for (const ns of store.appNamespaces) {
      applyDom(ns);
    }
    if (resolved !== prev) {
      store.listeners.forEach((fn) => {
        try { fn(resolved); } catch (_) {}
      });
    }
    return resolved;
  }

  function bindSwitchers(root = document) {
    if (typeof document === 'undefined') return;
    root.querySelectorAll('[data-lang-choice]').forEach((btn) => {
      if (btn.dataset.langBound === '1') return;
      btn.dataset.langBound = '1';
      btn.addEventListener('click', () => setLang(btn.dataset.langChoice));
    });
  }

  function bindApp(ns) {
    store.appMode = true;
    store.appNamespaces.add(ns);
    if (!store.currentLang || !store.locales.includes(store.currentLang)) {
      store.currentLang = detectAppInitialLang();
    }
    applyDom(ns);
    bindSwitchers();

    return {
      supportedLangs: store.locales,
      getLang: getLocale,
      isZh: () => getLocale().toLowerCase().startsWith('zh'),
      setLang,
      t: (key, params) => t(ns, key, params),
      has: (key) => has(ns, key),
      applyDom: (root) => applyDom(ns, root),
      register: (langMap, opts) => {
        if (opts) configure(opts);
        register(ns, langMap);
        applyDom(ns);
        bindSwitchers();
      },
      registerLang: (code, table) => {
        if (!code || !table) return;
        const base = store.dicts[ns]?.[store.defaultLocale] || {};
        register(ns, { [code]: Object.assign({}, base, table) });
        applyDom(ns);
        bindSwitchers();
      },
      onChange: (fn) => {
        if (typeof fn === 'function') store.listeners.add(fn);
        return () => store.listeners.delete(fn);
      },
    };
  }

  return {
    configure,
    register,
    getLocale,
    has,
    t,
    setLang,
    bindApp,
  };
}

const pawgeI18n = createPawgeI18n();

pawgeI18n.configure({ locales: ["zh-CN","en"], defaultLocale: "en", nodeFallback: "zh-CN" });
pawgeI18n.register("puppet", {"zh-CN":{"pose.stand":"站/走/跑","pose.sit":"坐下","pose.sleep_enter":"躺下","pose.sleep":"睡觉","pose.sleep_wake":"醒来","pose.drag":"被拎起","pose.climb":"贴边爬","pose.jump":"跳","pose.fall":"掉落","pose.land":"落地","pose.toss":"被抛飞","pose.peek":"扒边探头","pose.read":"专注阅读","pose.yawn_stretch":"打哈欠伸懒腰","pose.look_around":"四处看","pose.flutter":"微风飘舞","pose.happy_hop":"开心蹦","pose.startle":"受惊","pose.wave":"挥手打招呼","pose.groom_enter":"准备梳理","pose.groom":"梳理","pose.groom_exit":"收起梳理","pose.eat_enter":"准备吃喝","pose.eat":"吃喝","pose.eat_exit":"吃完擦嘴","pose.bounce_enter":"弹跳蓄力","pose.bounce":"韵律弹跳","pose.bounce_exit":"弹跳收势","pose.pounce_enter":"前扑蓄力","pose.pounce":"前扑","pose.pounce_exit":"前扑落地","pose.climb_edge":"侧身攀爬","pose.climb_hold":"攀爬停顿","pose.climb_crest":"翻身上台","pose.cover_eyes":"隐私捂眼","pose.cast_enter":"施法蓄力","pose.cast":"施法","pose.cast_exit":"施法收势","log.loadPet":"载入宠物包: {name}","log.setPose":"切换姿态 → {name} ({label})","log.facingRight":"朝右 (1)","log.facingLeft":"朝左 (-1)","log.triggerLand":"落地冲击力度 {impact}","log.setExpression":"切换表情 → {name}{suffix}","log.eyesSuppressedSuffix":" (触发眼睛抑制)","log.blinkSkipped":"当前处于睡眠/闭眼抑制态，忽略眨眼","log.triggerBlink":"眨眼 ({ms}ms)","log.doubleBlinkSkipped":"当前处于抑制态，忽略双眨","log.triggerDoubleBlink":"双眨序列启动","log.interact":"叠加互动反馈 ({ms}ms)","log.timeScale":"播放速度 {scale}×","log.paused":"已暂停","log.resumed":"继续播放","log.autoTransition":"动作衔接 → {next}","err.invalidPetPackArg":"[PetPuppet] createPetPuppet(container, petPack) 需要传入标准宠物包对象 (.petpack.json)"},"en":{"pose.stand":"Stand / Walk","pose.sit":"Sit","pose.sleep_enter":"Lie down","pose.sleep":"Sleep","pose.sleep_wake":"Wake up","pose.drag":"Held / Drag","pose.climb":"Climb","pose.jump":"Jump","pose.fall":"Fall","pose.land":"Land","pose.toss":"Fling","pose.peek":"Edge Peek","pose.read":"Read","pose.yawn_stretch":"Yawn & Stretch","pose.look_around":"Look Around","pose.flutter":"Flutter","pose.happy_hop":"Happy Hop","pose.startle":"Startle","pose.wave":"Wave","pose.groom_enter":"Groom Enter","pose.groom":"Groom","pose.groom_exit":"Groom Exit","pose.eat_enter":"Snack Enter","pose.eat":"Snack","pose.eat_exit":"Snack Exit","pose.bounce_enter":"Bounce Enter","pose.bounce":"Bounce","pose.bounce_exit":"Bounce Exit","pose.pounce_enter":"Pounce Enter","pose.pounce":"Pounce","pose.pounce_exit":"Pounce Exit","pose.climb_edge":"Side Climb","pose.climb_hold":"Climb Pause","pose.climb_crest":"Crest Ledge","pose.cover_eyes":"Cover Eyes","pose.cast_enter":"Cast Wind-Up","pose.cast":"Cast","pose.cast_exit":"Cast Recover","log.loadPet":"Loaded pet pack: {name}","log.setPose":"Pose -> {name} ({label})","log.facingRight":"Right (1)","log.facingLeft":"Left (-1)","log.triggerLand":"Land impact {impact}","log.setExpression":"Expression -> {name}{suffix}","log.eyesSuppressedSuffix":" (eyes suppressed)","log.blinkSkipped":"Eyes suppressed; blink skipped","log.triggerBlink":"Blink ({ms}ms)","log.doubleBlinkSkipped":"Eyes suppressed; double blink skipped","log.triggerDoubleBlink":"Double blink","log.interact":"Interact overlay ({ms}ms)","log.timeScale":"Speed {scale}x","log.paused":"Paused","log.resumed":"Resumed","log.autoTransition":"Auto transition -> {next}","err.invalidPetPackArg":"[PetPuppet] createPetPuppet(container, petPack) requires a valid pet pack object (.petpack.json)"}});
pawgeI18n.register("core", {"zh-CN":{"kind.heading":"标题","kind.image":"图片","kind.button":"按钮","kind.code":"代码块","kind.quote":"引用","kind.card":"卡片","kind.nav":"导航","kind.table":"表头","kind.list":"列表","zone.password":"禁区 · 密码","zone.payment":"禁区 · 支付字段","zone.captcha":"禁区 · 验证码区","zone.default":"禁区","overlay.platformTitle":"点击让宠物站到该「{label}」平台","cmd.stepOnto":"站上{label}","brain.idleRest":"地面小憩","brain.standBy":"静候陪伴","brain.calmIdle":"安分静待","brain.stroll":"地面漫步","brain.backToGround":"回到地面","brain.beingHeld":"响应拖拽互动","brain.wokenByTap":"被轻拍唤醒","brain.afterInteract":"互动后小憩","brain.manualDefault":"手动命令","brain.runningCmd":"执行{label}","brain.brainReady":"自主行为大脑就绪","brain.yieldPrivacy":"隐私守护：背转捂眼","brain.yieldInput":"礼貌避让输入","brain.yieldAsideCover":"退至安全可见位置捂眼","brain.yieldAside":"退至可见安全边缘","brain.yieldAwayCover":"退避敏感区域并捂眼","brain.yieldFormInput":"避让表单输入","brain.yieldPrepPrivacy":"准备隐私捂眼避让","brain.resumeNormal":"恢复正常活动","brain.returnToPlat":"返回视口「{label}」","brain.returnViewportGround":"回到视口地面","brain.yieldModal":"弹窗遮罩中静待","brain.idleStand":"地面待机","brain.idleLook":"地面张望","brain.idleSit":"地面静坐","brain.idleGroom":"理毛整理","brain.idleEat":"品尝小点心","brain.idleBounce":"开心蹦跳","brain.idlePounce":"跃起轻扑","brain.idleRead":"坐读随记","brain.idleStretch":"打哈欠伸懒腰","brain.idleWave":"挥手致意","brain.climbPlat":"沿侧边爬上「{label}」","brain.explorePlat":"探访更远处「{label}」","brain.hopPlat":"前往「{label}」","brain.patrolGround":"地面巡游","brain.actSit":"静坐晃脚","brain.actRead":"阅读页面","brain.actGroom":"整理羽毛","brain.actPeek":"趴边探头","brain.actLook":"高处张望","brain.actWave":"挥手问好","brain.actBounce":"欢快轻跳","brain.actDefault":"休憩","brain.stayFormat":"在「{label}」上{act}","brain.climbDown":"沿侧边爬下","brain.stepOffLedge":"走下平台边缘","brain.dropGround":"落回地面","brain.sleepApproachNight":"深夜困倦回地面睡眠","brain.sleepApproachNap":"安静小憩一会儿","brain.sleepNight":"深夜安稳熟睡","brain.sleepNap":"短暂打个盹","brain.casting":"施放{name}"},"en":{"kind.heading":"Heading","kind.image":"Image","kind.button":"Button","kind.code":"Code","kind.quote":"Quote","kind.card":"Card","kind.nav":"Nav","kind.table":"Table","kind.list":"List","zone.password":"Zone · Password","zone.payment":"Zone · Payment","zone.captcha":"Zone · CAPTCHA","zone.default":"Restricted","overlay.platformTitle":"Click to step onto {label}","cmd.stepOnto":"Step onto {label}","brain.idleRest":"Resting on ground","brain.standBy":"Standing by","brain.calmIdle":"Calm idle","brain.stroll":"Strolling ground","brain.backToGround":"Back to ground","brain.beingHeld":"Being held","brain.wokenByTap":"Woken by tap","brain.afterInteract":"After interaction","brain.manualDefault":"Command","brain.runningCmd":"Running {label}","brain.brainReady":"Behavior brain ready","brain.yieldPrivacy":"Privacy: covering eyes","brain.yieldInput":"Yielding to input","brain.yieldAsideCover":"Stepping aside to cover eyes","brain.yieldAside":"Stepping aside","brain.yieldAwayCover":"Stepping away from sensitive field","brain.yieldFormInput":"Yielding to input","brain.yieldPrepPrivacy":"Preparing privacy yield","brain.resumeNormal":"Resuming normal activity","brain.returnToPlat":"Returning to {label}","brain.returnViewportGround":"Returning to ground","brain.yieldModal":"Quiet beneath modal","brain.idleStand":"Ground idle","brain.idleLook":"Looking around","brain.idleSit":"Sitting","brain.idleGroom":"Grooming","brain.idleEat":"Snacking","brain.idleBounce":"Bouncing","brain.idlePounce":"Pouncing","brain.idleRead":"Reading","brain.idleStretch":"Stretching","brain.idleWave":"Waving","brain.climbPlat":"Climbing {label}","brain.explorePlat":"Exploring {label}","brain.hopPlat":"Hopping to {label}","brain.patrolGround":"Patrolling ground","brain.actSit":"Sitting","brain.actRead":"Reading","brain.actGroom":"Grooming","brain.actPeek":"Peeking over","brain.actLook":"Looking out","brain.actWave":"Waving","brain.actBounce":"Bouncing","brain.actDefault":"Resting","brain.stayFormat":"{act} on {label}","brain.climbDown":"Climbing down","brain.stepOffLedge":"Stepping off ledge","brain.dropGround":"Dropping to ground","brain.sleepApproachNight":"Getting sleepy at night","brain.sleepApproachNap":"Taking a short nap","brain.sleepNight":"Fast asleep","brain.sleepNap":"Napping","brain.casting":"Casting {name}"}});
pawgeI18n.register("cdn", {"zh-CN":{"err.detailParen":"（{detail}）","err.notFoundBare":"[Pawge] 未找到宠物包 \"{raw}\"，尝试加载 {resolvedUrl}{suffix}。请确认已构建宠物包（npm run build / node tools/pack/pack.mjs --all），或确保脚本同目录下存在 packs/{raw}.petpack.json，也可直接传完整 .petpack.json URL。","err.loadFailed":"[Pawge] 宠物包加载失败：{resolvedUrl}{suffix}。请检查路径是否正确、跨域是否允许，或确认目标是有效的 *.petpack.json 文件（例如 packs/bookmark.petpack.json）。","err.scriptNoExport":"脚本已加载但未导出 \"{packId}\"","err.scriptFailed":"本地离线脚本加载失败","err.invalidPack":"[Pawge] 无效的宠物包对象：缺少 parts 或 expressions 字段","err.mountRequirePetSpec":"[Pawge] Pawge.mount({ pet }) 需要传入宠物包 ID（如 \"bookmark\"）、.petpack.json URL 或宠物包对象","err.networkFailed":"网络请求失败","err.invalidJson":"响应不是合法 JSON","err.missingPartsOrExpr":"宠物包格式缺少 parts 或 expressions","slot.title":"点我互动，或拎起来放上页面元素","err.mountRequirePet":"[Pawge] mount(options) 必须提供 pet（宠物包对象或 URL）","err.requireDom":"[Pawge] mount(options) 仅可在浏览器 DOM 环境调用"},"en":{"err.detailParen":" ({detail})","err.notFoundBare":"[Pawge] Pet pack \"{raw}\" was not found at {resolvedUrl}{suffix}. Ensure packs are built (npm run build / node tools/pack/pack.mjs --all), serve packs/{raw}.petpack.json next to the script, or pass a full .petpack.json URL.","err.loadFailed":"[Pawge] Failed to load pet pack at {resolvedUrl}{suffix}. Check the URL, CORS headers, or ensure it points to a valid *.petpack.json file (for example packs/bookmark.petpack.json).","err.scriptNoExport":"script loaded without \"{packId}\"","err.scriptFailed":"offline pack script failed","err.invalidPack":"[Pawge] Invalid pet pack object: missing \"parts\" or \"expressions\"","err.mountRequirePetSpec":"[Pawge] Pawge.mount({ pet }) requires a pack ID (e.g. \"bookmark\"), .petpack.json URL, or pack object","err.networkFailed":"network error","err.invalidJson":"invalid JSON response","err.missingPartsOrExpr":"pack JSON missing parts or expressions","slot.title":"Click to interact, or drag onto page elements","err.mountRequirePet":"[Pawge] mount(options) requires \"pet\" (pack ID, URL, or object)","err.requireDom":"[Pawge] mount(options) requires a browser DOM environment"}});
    return pawgeI18n;
  })();

  const PetPuppet = (function () {
// ===== packages/puppet/src/visible-surface.js =====
/**
 * Visible-surface assessment — the single mechanism deciding whether a
 * DOM element has an edge a human can actually see.
 *
 * A platform needs a visibly solid TOP to stand on. Climbing a side
 * needs that SIDE to be visibly solid too. Text glyphs make a top
 * (stand on the tight text rect) but never a wall: a transparent
 * heading/li/nav-link has no visible side edge, so nothing may climb
 * its bounding-box sides. A wrapper/container with no surface of its
 * own (transparent article/div/figure/table/panel) is not a platform
 * at all — its visible children may be. Pseudo-element-only paint is
 * not counted (its geometry is not the element box), and neither is
 * paint clipped away by an overflow ancestor, faded out by ancestor
 * opacity, or rotated so the box edge is not the painted edge.
 *
 * Shared by core perception (bookmark) and the pixel renderer
 * (chameleon): bundled into both scopes by tools/lib/pawge-bundle.mjs.
 */

function parseCssColor(css) {
  if (!css) return null;
  const m = /rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[/,]\s*([\d.]+%?))?\s*\)/i.exec(css);
  if (!m) return null;
  let a = m[4] === undefined ? 1 : parseFloat(m[4]);
  if (m[4] && m[4].endsWith('%')) a /= 100;
  return { r: +m[1], g: +m[2], b: +m[3], a };
}

function colorDistance(c1, c2) {
  if (!c1 || !c2) return 999;
  return Math.hypot(c1.r - c2.r, c1.g - c2.g, c1.b - c2.b);
}

function compositeOver(fg, bg) {
  if (!fg) return bg;
  if (!bg || fg.a >= 1) return { r: fg.r, g: fg.g, b: fg.b, a: 1 };
  return {
    r: fg.r * fg.a + bg.r * (1 - fg.a),
    g: fg.g * fg.a + bg.g * (1 - fg.a),
    b: fg.b * fg.a + bg.b * (1 - fg.a),
    a: 1,
  };
}

/** Nearest ancestor paint behind el (for contrast checks), or null. */
function backdropColor(el) {
  let cur = el.parentElement;
  while (cur && cur.nodeType === 1) {
    const s = getComputedStyle(cur);
    if (s.backgroundImage && s.backgroundImage !== 'none') return { image: true, el: cur };
    const bg = parseCssColor(s.backgroundColor);
    if (bg && bg.a >= 0.92) return { ...bg, el: cur };
    if (bg && bg.a > 0.05) {
      const under = backdropColor(cur);
      if (under && !under.image) return compositeOver(bg, under);
      return under;
    }
    cur = cur.parentElement;
  }
  return null;
}

function borderSideVisible(style, side) {
  const w = parseFloat(style[`border${side}Width`]) || 0;
  const st = style[`border${side}Style`];
  if (w < 1 || !st || st === 'none' || st === 'hidden') return false;
  const c = parseCssColor(style[`border${side}Color`]);
  return Boolean(c && c.a >= 0.15);
}

function backgroundImageVisible(style) {
  const img = style.backgroundImage;
  if (!img || img === 'none') return false;
  if (/url\(/.test(img)) return true;
  // gradient: visible only if some stop actually paints
  const stops = [...img.matchAll(/rgba?\([^)]+\)/g)].map((m) => parseCssColor(m[0]));
  if (!stops.length) return true; // named-color gradient etc.
  return stops.some((c) => c && c.a >= 0.12);
}

function shadowVisible(style) {
  const sh = style.boxShadow;
  if (!sh || sh === 'none') return false;
  const colors = [...sh.matchAll(/rgba?\([^)]+\)/g)].map((m) => parseCssColor(m[0]));
  if (!colors.length) return true;
  return colors.some((c) => c && c.a >= 0.12);
}

function outlineVisible(style) {
  const w = parseFloat(style.outlineWidth) || 0;
  if (w < 1 || !style.outlineStyle || style.outlineStyle === 'none') return false;
  const c = parseCssColor(style.outlineColor);
  return !c || c.a >= 0.15;
}

function isMediaElement(el) {
  const tag = (el.tagName || '').toUpperCase();
  if (tag === 'IMG') return el.naturalWidth > 0 || Boolean(el.currentSrc || el.src);
  if (tag === 'CANVAS' || tag === 'VIDEO' || tag === 'PICTURE') return true;
  if (tag === 'SVG') return el.childElementCount > 0;
  return false;
}

/**
 * Ancestor chain must actually paint the element: no display:none,
 * visibility hidden/collapse, near-zero effective opacity (own +
 * ancestors + filter opacity), content-visibility hidden, fully
 * clipped clip-path, or rotation that moves the painted edge away
 * from the bounding box.
 */
function chainPaints(el, style) {
  let opacity = 1;
  let cur = el;
  let first = true;
  while (cur && cur.nodeType === 1) {
    const s = first ? style : getComputedStyle(cur);
    first = false;
    if (s.display === 'none') return false;
    if (cur === el && (s.visibility === 'hidden' || s.visibility === 'collapse')) return false;
    if (s.contentVisibility === 'hidden') return false;
    const o = parseFloat(s.opacity);
    if (!Number.isNaN(o)) opacity *= o;
    const fo = /opacity\(\s*([\d.]+%?)\s*\)/.exec(s.filter || '');
    if (fo) {
      let v = parseFloat(fo[1]);
      if (fo[1].endsWith('%')) v /= 100;
      opacity *= v;
    }
    if (opacity < 0.08) return false;
    const clip = s.clipPath || '';
    if (/inset\(\s*(?:100%|5[0-9]%)/.test(clip) || /circle\(\s*0/.test(clip)) return false;
    const t = s.transform;
    if (t && t !== 'none') {
      const m = /matrix\(([^)]+)\)/.exec(t);
      if (m) {
        const [a, b, c, d] = m[1].split(',').map(Number);
        // rotation/skew: painted edge is not the box edge
        if (Math.abs(b) > 0.04 || Math.abs(c) > 0.04) return false;
        if (Math.abs(a) < 0.05 || Math.abs(d) < 0.05) return false; // scaled away
      } else if (/rotate|skew/.test(t)) return false;
    }
    cur = cur.parentElement;
  }
  return true;
}

/**
 * Intersect rect with overflow-clipping ancestors. Returns the visible
 * part plus which edges survived unclipped.
 */
function clipRect(el, rect) {
  let { left, top, right, bottom } = rect;
  let cur = el.parentElement;
  while (cur && cur.nodeType === 1) {
    const s = getComputedStyle(cur);
    const clipX = /hidden|clip|scroll|auto/.test(s.overflowX || '');
    const clipY = /hidden|clip|scroll|auto/.test(s.overflowY || '');
    if (clipX || clipY) {
      const cr = cur.getBoundingClientRect();
      if (clipX) { left = Math.max(left, cr.left); right = Math.min(right, cr.right); }
      if (clipY) { top = Math.max(top, cr.top); bottom = Math.min(bottom, cr.bottom); }
    }
    cur = cur.parentElement;
  }
  return {
    left, top, right, bottom,
    width: right - left, height: bottom - top,
    topClipped: top > rect.top + 3,
    leftClipped: left > rect.left + 3,
    rightClipped: right < rect.right - 3,
  };
}

function tightTextRect(el, rawRect) {
  if (!(el.textContent || '').trim()) return null;
  try {
    const range = document.createRange();
    range.selectNodeContents(el);
    const tr = range.getBoundingClientRect();
    if (tr.width < 24 || tr.height < 10) return null;
    const left = Math.max(rawRect.left, tr.left - 4);
    const right = Math.min(rawRect.right, tr.right + 4);
    const top = Math.max(rawRect.top, tr.top - 1);
    const bottom = Math.min(rawRect.bottom, tr.bottom + 1);
    if (right - left < 24 || bottom - top < 10) return null;
    return { left, top, right, bottom, width: right - left, height: bottom - top };
  } catch (_) {
    return null;
  }
}

function textPaints(style) {
  const fill = parseCssColor(style.webkitTextFillColor || '');
  if (fill) return fill.a >= 0.15;
  const c = parseCssColor(style.color);
  if (c && c.a >= 0.15) return true;
  // gradient-clipped text paints even with transparent color
  return /text/.test(style.webkitBackgroundClip || '') && backgroundImageVisible(style);
}

/**
 * Table head/row: the cells paint the surface. Rect is the row; sides
 * are climbable only where the end cells paint to the edge (bg or
 * side border).
 */
function tableRowSurface(el) {
  let row = null;
  if (el.tagName === 'TR') row = el;
  else if (el.tagName === 'THEAD') row = el.querySelector('tr');
  else if (el.tagName === 'TABLE') row = el.querySelector('thead tr, tr');
  if (!row) return null;
  const cells = [...row.children].filter((c) => c.tagName === 'TH' || c.tagName === 'TD');
  if (!cells.length) return null;
  const cellPaints = (cell) => {
    const s = getComputedStyle(cell);
    const bg = parseCssColor(s.backgroundColor);
    return Boolean(
      (bg && bg.a >= 0.25) || backgroundImageVisible(s) ||
      borderSideVisible(s, 'Top') || borderSideVisible(s, 'Bottom')
    );
  };
  if (!cells.some(cellPaints)) return null;
  const rr = row.getBoundingClientRect();
  const sidePaints = (cell, side) => {
    const s = getComputedStyle(cell);
    const bg = parseCssColor(s.backgroundColor);
    return Boolean((bg && bg.a >= 0.25) || backgroundImageVisible(s) || borderSideVisible(s, side));
  };
  return {
    rect: { left: rr.left, top: rr.top, right: rr.right, bottom: rr.bottom, width: rr.width, height: rr.height },
    climbLeft: sidePaints(cells[0], 'Left'),
    climbRight: sidePaints(cells[cells.length - 1], 'Right'),
    reason: 'table-cells',
  };
}

/**
 * Assess whether el has a visibly solid top (stand) and sides (climb).
 * options.textStand: glyphs may form the top (heading/list/nav/button/
 * quote/code). Containers pass false — children do not lend edges.
 * Returns { rect, climbLeft, climbRight, reason } or null.
 */
function assessVisibleSurface(el, options = {}) {
  if (!el || el.nodeType !== 1 || !el.isConnected) return null;
  const style = getComputedStyle(el);
  if (!chainPaints(el, style)) return null;
  const raw = el.getBoundingClientRect();
  if (raw.width < 24 || raw.height < 8) return null;

  let surface = null;

  if (el.tagName === 'TABLE' || el.tagName === 'THEAD' || el.tagName === 'TR') {
    surface = tableRowSurface(el);
    if (!surface) return null;
  } else if (isMediaElement(el)) {
    surface = {
      rect: { left: raw.left, top: raw.top, right: raw.right, bottom: raw.bottom, width: raw.width, height: raw.height },
      climbLeft: true, climbRight: true, reason: 'media',
    };
  } else {
    // figure/wrapper whose top is a media child: the media is the surface
    const mediaChild = el.querySelector(':scope > img, :scope > canvas, :scope > video, :scope > picture img, :scope > svg');
    let mediaSurface = null;
    if (mediaChild && isMediaElement(mediaChild)) {
      const mr = mediaChild.getBoundingClientRect();
      if (mr.width >= raw.width * 0.7 && mr.top - raw.top <= 24 && mr.height >= 18) {
        mediaSurface = {
          rect: { left: mr.left, top: mr.top, right: mr.right, bottom: mr.bottom, width: mr.width, height: mr.height },
          climbLeft: true, climbRight: true, reason: 'media-child',
        };
      }
    }

    const bg = parseCssColor(style.backgroundColor);
    const bgImg = backgroundImageVisible(style);
    const borders = {
      top: borderSideVisible(style, 'Top'),
      left: borderSideVisible(style, 'Left'),
      right: borderSideVisible(style, 'Right'),
      bottom: borderSideVisible(style, 'Bottom'),
    };
    const anyBorder = borders.top || borders.left || borders.right || borders.bottom;
    const shadow = shadowVisible(style);
    const outline = outlineVisible(style);

    // Own painted box: bg/image that actually contrasts with what is
    // behind it, or a border/outline tracing the box. A bg identical
    // to the backdrop with no border/shadow has no visible edge.
    let boxPaints = false;
    if (bgImg) boxPaints = true;
    else if (bg && bg.a >= 0.25) {
      const behind = backdropColor(el);
      if (!behind || behind.image) boxPaints = bg.a >= 0.92 || anyBorder || shadow;
      else {
        const composited = compositeOver(bg, behind);
        boxPaints = colorDistance(composited, behind) >= 18 || anyBorder || shadow || outline;
      }
    }
    if (outline) boxPaints = true;

    // Same paint as the backdrop: this element's own edge is
    // invisible, but the backdrop box may be the visible surface
    // (e.g. a dark <pre> inside a bordered dark code card — stand
    // and climb on the card, not on the pre's phantom sides).
    if (!boxPaints && bg && bg.a >= 0.25 && !anyBorder && !outline) {
      const behind = backdropColor(el);
      if (behind && behind.el && !behind.image
        && colorDistance(compositeOver(bg, behind), behind) < 18) {
        const bs = getComputedStyle(behind.el);
        const bb = {
          left: borderSideVisible(bs, 'Left'), right: borderSideVisible(bs, 'Right'),
          top: borderSideVisible(bs, 'Top'),
        };
        if (bb.top || shadowVisible(bs)) {
          const br = behind.el.getBoundingClientRect();
          if (br.width >= raw.width && br.height >= raw.height) {
            surface = {
              rect: { left: br.left, top: br.top, right: br.right, bottom: br.bottom, width: br.width, height: br.height },
              climbLeft: bb.left, climbRight: bb.right, reason: 'backdrop-box',
            };
          }
        }
      }
    }

    if (surface) {
      // backdrop-box surface already decided
    } else if (boxPaints) {
      surface = {
        rect: { left: raw.left, top: raw.top, right: raw.right, bottom: raw.bottom, width: raw.width, height: raw.height },
        // A painted box face is a wall on both sides; a lone top
        // border is only a ledge line, sides need their own border.
        climbLeft: bgImg || (bg && bg.a >= 0.25) || outline || borders.left,
        climbRight: bgImg || (bg && bg.a >= 0.25) || outline || borders.right,
        reason: bgImg ? 'background-image' : 'painted-box',
      };
    } else if (mediaSurface) {
      surface = mediaSurface;
    } else if (borders.top) {
      // ledge line across the top; sides only where bordered
      surface = {
        rect: { left: raw.left, top: raw.top, right: raw.right, bottom: raw.bottom, width: raw.width, height: raw.height },
        climbLeft: borders.left, climbRight: borders.right, reason: 'top-border',
      };
    } else if (options.textStand && textPaints(style)) {
      const tr = tightTextRect(el, raw);
      if (!tr) return null;
      // Glyphs are a perch, never a wall.
      surface = { rect: tr, climbLeft: false, climbRight: false, reason: 'text' };
    } else {
      return null;
    }
  }

  // Overflow ancestors may clip the painted edge away.
  const clipped = clipRect(el, surface.rect);
  if (clipped.width < 24 || clipped.height < 10 || clipped.topClipped) return null;
  return {
    rect: {
      left: clipped.left, top: clipped.top, right: clipped.right, bottom: clipped.bottom,
      width: clipped.width, height: clipped.height,
    },
    climbLeft: surface.climbLeft && !clipped.leftClipped,
    climbRight: surface.climbRight && !clipped.rightClipped,
    reason: surface.reason,
  };
}

// ===== packages/puppet/src/physics.js =====
/**
 * 通用木偶引擎 - 弹簧/Verlet 物理链系统
 * 适用于丝带、尾巴、耳朵、披风、呆毛等柔性挂件。
 */

class SpringValue {
  constructor(initial = 0, stiffness = 180, damping = 18) {
    this.value = initial;
    this.target = initial;
    this.velocity = 0;
    this.stiffness = stiffness;
    this.damping = damping;
  }

  step(dt) {
    const clampedDt = Math.min(dt, 0.05);
    const force = (this.target - this.value) * this.stiffness;
    const damp = -this.velocity * this.damping;
    this.velocity += (force + damp) * clampedDt;
    this.value += this.velocity * clampedDt;
    return this.value;
  }

  impulse(dv) {
    this.velocity += dv;
  }

  snap(val) {
    this.value = val;
    this.target = val;
    this.velocity = 0;
  }
}

class PhysicsChain {
  /**
   * @param {object} config
   * @param {number} config.segments      节点段数（4 节丝带 = 5 个点：1 个锚点 + 4 个物理点）
   * @param {number} config.segmentLength 每节长度
   * @param {number} config.gravity       重力加速度
   * @param {number} config.damping       阻尼 (0.8 ~ 0.98)
   * @param {number} config.windScale     风阻/运动反作用力系数
   * @param {number} config.waveAmp       待机微风摆动幅度
   * @param {number} config.waveFreq      待机微风频率
   * @param {number} config.restAngle     静止下垂偏角（弧度）
   */
  constructor(config = {}) {
    this.segments = config.segments ?? 4;
    this.segmentLength = config.segmentLength ?? 22;
    this.gravity = config.gravity ?? 420;
    this.damping = config.damping ?? 0.9;
    this.windScale = config.windScale ?? 0.75;
    this.waveAmp = config.waveAmp ?? 38;
    this.waveFreq = config.waveFreq ?? 2.4;
    this.restAngle = config.restAngle ?? 0.25;
    this.restOffsets = config.restOffsets ?? null; // 可选：每节相对锚点的自然 S 弯静止目标偏移 [{x, y}, ...]
    this.restStiffness = config.restStiffness ?? 18; // 回弹到自然 S 弯的柔和刚度

    this.points = [];
    this.reset(0, 0);
  }

  reset(anchorX, anchorY) {
    this.points = [];
    for (let i = 0; i <= this.segments; i++) {
      let x, y;
      if (this.restOffsets && i > 0 && this.restOffsets[i - 1]) {
        x = anchorX + this.restOffsets[i - 1].x;
        y = anchorY + this.restOffsets[i - 1].y;
      } else {
        x = anchorX + Math.sin(this.restAngle) * i * this.segmentLength;
        y = anchorY + Math.cos(this.restAngle) * i * this.segmentLength;
      }
      this.points.push({ x, y, prevX: x, prevY: y });
    }
  }

  /**
   * 更新物理链
   * @param {number} dt      帧时间（秒）
   * @param {number} anchorX 锚点 X（角色局部坐标系）
   * @param {number} anchorY 锚点 Y（角色局部坐标系）
   * @param {object} forces  { windX, windY, time, stiffness }
   */
  update(dt, anchorX, anchorY, forces = {}) {
    const clampedDt = Math.min(dt, 0.033);
    const dt2 = clampedDt * clampedDt;
    const windX = (forces.windX ?? 0) * this.windScale;
    const windY = (forces.windY ?? 0) * this.windScale;
    const time = forces.time ?? 0;
    const gravityScale = forces.gravityScale ?? 1;
    const restScale = forces.restStiffnessScale ?? 1;
    const rotRad = ((forces.rootRot ?? 0) * Math.PI) / 180;
    const cosR = Math.cos(rotRad);
    const sinR = Math.sin(rotRad);
    // 世界重力 (0, g) 投影到 root 局部坐标系：(sin(rot)*g, cos(rot)*g)
    const gravDirX = sinR;
    const gravDirY = cosR;
    const rootY = forces.rootY ?? 0;
    const floorWorldY = forces.floorWorldY ?? -4;

    // 锚点固定
    this.points[0].x = anchorX;
    this.points[0].y = anchorY;
    this.points[0].prevX = anchorX;
    this.points[0].prevY = anchorY;

    // Verlet 积分
    for (let i = 1; i < this.points.length; i++) {
      const p = this.points[i];
      const vx = (p.x - p.prevX) * this.damping;
      const vy = (p.y - p.prevY) * this.damping;
      p.prevX = p.x;
      p.prevY = p.y;

      // 沿链条传播的柔和正弦微风
      const phase = time * this.waveFreq - i * 0.9;
      const segNorm = i / this.segments;
      const breezeX = Math.sin(phase) * this.waveAmp * segNorm;
      const breezeY = Math.cos(phase * 0.85) * (this.waveAmp * 0.25) * segNorm;

      let ax = windX + breezeX;
      let ay = windY + breezeY;

      if (this.restOffsets && this.restOffsets[i - 1]) {
        // 站立时柔和弹簧牵引向 S 弯自然形态；侧躺睡觉时释放 S 弯拉力，随真实世界重力自然垂落贴地
        const targetX = anchorX + this.restOffsets[i - 1].x;
        const targetY = anchorY + this.restOffsets[i - 1].y;
        const effStiff = this.restStiffness * restScale;
        const gravWeight = 0.12 + (1 - restScale) * 0.88;
        ax += (targetX - p.x) * effStiff + gravDirX * this.gravity * gravWeight * gravityScale;
        ay += (targetY - p.y) * effStiff + gravDirY * this.gravity * gravWeight * gravityScale;
      } else {
        const curlX = Math.sin(this.restAngle + i * 0.12) * 55;
        ax += curlX * restScale + gravDirX * this.gravity * gravityScale;
        ay += gravDirY * this.gravity * gravityScale;
      }

      p.x += vx + ax * dt2;
      p.y += vy + ay * dt2;
    }

    // 距离约束迭代（保持丝带不拉长）
    const iterations = 6;
    for (let iter = 0; iter < iterations; iter++) {
      this.points[0].x = anchorX;
      this.points[0].y = anchorY;
      for (let i = 1; i < this.points.length; i++) {
        const prev = this.points[i - 1];
        const curr = this.points[i];
        const dx = curr.x - prev.x;
        const dy = curr.y - prev.y;
        const dist = Math.hypot(dx, dy) || 0.0001;
        const diff = (dist - this.segmentLength) / dist;

        if (i === 1) {
          curr.x -= dx * diff;
          curr.y -= dy * diff;
        } else {
          prev.x += dx * diff * 0.25;
          prev.y += dy * diff * 0.25;
          curr.x -= dx * diff * 0.75;
          curr.y -= dy * diff * 0.75;
        }
        // 世界空间地面碰撞约束：无论站立还是侧躺，丝带都轻轻搭在地面上并向外侧自然铺开，防止向回折死角
        const outDir = forces.ribbonSide ?? (this.restOffsets?.[0]?.x >= 0 ? 1 : -1);
        const worldY = rootY + curr.x * sinR + curr.y * cosR;
        if (worldY > floorWorldY) {
          const pen = worldY - floorWorldY;
          curr.x -= pen * sinR;
          curr.y -= pen * cosR;
          if (Math.abs(rotRad) < 0.35) {
            curr.x += outDir * Math.min(pen * 0.4, 2.2);
          }
        }
        // 兼容直立局部平面安全约束
        if (Math.abs(rotRad) < 0.05 && forces.floorY !== undefined && curr.y > forces.floorY) {
          curr.y = forces.floorY;
          if (curr.x * outDir < prev.x * outDir + 6) {
            curr.x += outDir * 1.4;
          }
        }
      }
    }

    return this.points;
  }
}

// ===== packages/puppet/src/poses.js =====
/**
 * 通用木偶引擎 - 全套内置动作库（Body Layer Poses & Additive Interacts）
 * 包含：
 * - 基础姿态：stand (0~100 1D混合)、sit、sleep、drag
 * - 睡眠三段：sleep_enter（躺下）→ sleep（睡眠循环）→ sleep_wake（醒来）
 * - 物理/平台动作：climb（爬）、jump（跳）、fall（掉落）、land（落地冲击）、toss（被抛飞）、peek（扒边缘探头）
 * - 活气日常动作：groom（理毛）、yawn_stretch（打哈欠+伸懒腰）、look_around（四处看）、eat（吃东西）、happy_hop（开心蹦）、startle（受惊）、pounce（扑）
 * 所有动作均可通过 pet.registerPose() 覆盖或无限扩展。
 */

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}


/**
 * 施法姿态变体（数据驱动，作者在 SkillDef.castPose 里选 variant 并调 amplitude/wind）。
 * 三段时序不变：cast_enter 蓄力 0.5s → cast 释放 0.55s（投射在释放帧射出）→ cast_exit 收势 0.5s；
 * 变体只在基础 cast 姿态上叠加各自的身体语言，不 warp 已绘制部件，scale 保持适度。
 * variant: spin 旋身 / reach 踮脚伸手（折页角）/ sweep 丝带横扫（划重点/划线）/ fling 后仰甩出 /
 *          magnet 被吸向前（摘字）/ hop 小跳（盖章/书签定位）/ tap 轻敲 / orbit 双臂画圈（放大镜）/ breeze 迎风。
 */
function applyCastVariant(phase, p, ctx, out) {
  const cp = ctx.castPose;
  if (!cp || !cp.variant) return;
  // 保持期（释放后陪播）动作降幅：是“还在做这件事”，不是反复重放释放
  const holding = phase === 'cast' && cp.holdMs > 550 && ctx.poseTime > 0.55;
  const A = clamp(cp.amplitude ?? 1, 0, 1.5) * (holding ? 0.55 : 1);
  if (A <= 0) return;
  const W = clamp(cp.wind ?? 1, -2, 2);
  const ribbonSide = ctx.ribbonSide ?? 1;
  const fwd = ribbonSide > 0 ? -1 : 1;
  const worldFwd = ctx.facing < 0 ? -1 : 1;
  const ns = ribbonSide >= 0 ? 1 : -1; // 近侧臂向前转的符号
  const near = ribbonSide >= 0 ? out.armL : out.armR;
  const far = ribbonSide >= 0 ? out.armR : out.armL;
  const e = phase === 'enter' ? 1 - Math.pow(1 - p, 2) : phase === 'exit' ? Math.pow(1 - p, 2) : 1;
  const t = clamp(e * A, 0, 1);
  const PI = Math.PI;
  const sin = Math.sin;

  switch (cp.variant) {
    case 'spin': // 旋身：转身旋起、双臂风车、丝带盘旋
      if (phase === 'cast') {
        const sw = sin(p * PI * 2);
        out.turn = clamp(out.turn + sin(p * PI) * 0.52 * A, 0, 1);
        out.root.rot += fwd * sw * 16 * A;
        out.root.y -= sin(p * PI) * 12 * A;
        out.body.rot += fwd * sw * 10 * A;
        out.armL.rot += sw * 85 * A;
        out.armR.rot -= sw * 85 * A;
        out.legL.rot += sw * 18 * A;
        out.legR.rot -= sw * 18 * A;
        out.windX = ribbonSide * (700 + 500 * sin(p * PI)) * W;
        out.windY = -650 * W * sin(p * PI);
      } else {
        out.root.y += 4 * e * A;
        out.armL.rot += 55 * e * A;
        out.armR.rot -= 55 * e * A;
        out.turn = clamp(out.turn + 0.18 * e * A, 0, 1);
        out.windX += ribbonSide * 260 * e * W;
        out.windY -= 260 * e * W;
      }
      break;
    case 'reach': // 踮脚伸手向上（折页角/折角）、回形针微光
      out.root.y -= 13 * e * A + (phase === 'cast' ? sin(p * PI * 2) * 2 * A : 0);
      out.root.scaleY += 0.045 * e * A;
      out.root.scaleX -= 0.02 * e * A;
      out.armL.rot = lerp(out.armL.rot, 168, t);
      out.armR.rot = lerp(out.armR.rot, -168, t);
      out.armL.y -= 6 * e * A;
      out.armR.y -= 6 * e * A;
      out.legL.rot *= 1 - 0.7 * e;
      out.legR.rot *= 1 - 0.7 * e;
      out.legL.y += 5 * e * A;
      out.legR.y += 5 * e * A;
      out.face.y -= 4 * e * A;
      out.clipGlow = e * A;
      out.clip.y -= 3 * e * A;
      out.shadow.scaleX -= 0.08 * e;
      out.windY -= 120 * e * W;
      out.gazeOverrideY = -42;
      break;
    case 'sweep': // 丝带横扫（划重点/划线）：横臂大扫、丝带水平横摆
      if (phase === 'cast') {
        const arc = sin((p * 2 - 0.5) * PI);
        out.root.x += worldFwd * sin(p * PI) * 14 * A;
        out.root.rot += fwd * arc * 11 * A;
        out.body.rot += fwd * arc * 7 * A;
        near.rot = lerp(near.rot, ns * (95 + 55 * arc), clamp(A, 0, 1));
        far.rot = lerp(far.rot, ns * 42, clamp(A, 0, 1));
        out.turn = clamp(lerp(out.turn, 0.58 + 0.18 * sin(p * PI), clamp(A, 0, 1)), 0, 1);
        out.windX = Math.cos(p * PI * 2) * 880 * W;
        out.windY = -40 * W;
      } else {
        near.rot = lerp(near.rot, ns * 100, t);
        out.root.rot += fwd * 6 * e * A;
        out.windX = lerp(out.windX, ribbonSide * 520 * W, e);
        out.windY = lerp(out.windY, -30 * W, e);
      }
      break;
    case 'fling': // 折纸飞镖：蓄力后仰、释放猛地向前甩出
      if (phase === 'enter') {
        out.root.x -= worldFwd * 9 * e * A;
        out.root.rot -= fwd * 11 * e * A;
        out.body.rot -= fwd * 6 * e * A;
        near.rot = lerp(near.rot, -ns * 135, t);
        far.rot += ns * 30 * e * A;
        out.windX -= ribbonSide * 180 * e * W;
      } else if (phase === 'cast') {
        const fling = 1 - Math.pow(1 - clamp(p / 0.38, 0, 1), 3);
        out.root.x += worldFwd * lerp(-9, 17, fling) * A;
        out.root.rot += fwd * lerp(-11, 15, fling) * A;
        out.body.rot += fwd * 10 * fling * A;
        near.rot = lerp(near.rot, lerp(-ns * 135, ns * 150, fling), clamp(A, 0, 1));
        out.windX = ribbonSide * lerp(-200, 920, fling) * W;
        out.windY = lerp(-160, -420, fling) * W;
      } else {
        out.root.x += worldFwd * 10 * e * A;
        near.rot = lerp(near.rot, ns * 120, e * 0.6);
      }
      break;
    case 'magnet': // 被吸向前（摘字）：身体被吸向前、回形针颤动
      out.root.x += worldFwd * 15 * e * A + (phase === 'cast' ? sin(ctx.time * 40) * 0.8 * A : 0);
      out.root.rot += fwd * 10 * e * A;
      out.body.rot += fwd * 6 * e * A;
      near.rot = lerp(near.rot, ns * 118, t);
      far.rot = lerp(far.rot, ns * 96, t);
      out.legL.rot -= fwd * 12 * e * A;
      out.legR.rot -= fwd * 8 * e * A;
      out.clip.x += worldFwd * 3.5 * e * A;
      out.clip.rot += sin(ctx.time * 52) * 4.5 * e * A;
      out.clipGlow = 0.55 * e * A;
      out.windX += ribbonSide * 300 * e * W;
      break;
    case 'hop': // 小跳翻页摇摆（盖章/书签定位）：小跳起、左右翻页式摇摆
      if (phase === 'cast') {
        const hop = sin(p * PI);
        out.root.y -= 27 * hop * A;
        out.shadow.scaleX -= 0.22 * hop;
        out.shadow.opacity = Math.max(0.05, out.shadow.opacity - 0.07 * hop);
        out.body.rot += sin(p * PI * 2) * 9 * A;
        out.root.rot += sin(p * PI * 2 + 0.6) * 5 * A;
        out.armL.rot += sin(p * PI * 2) * 48 * A;
        out.armR.rot -= sin(p * PI * 2) * 48 * A;
        out.legL.y -= 10 * hop * A;
        out.legR.y -= 12 * hop * A;
        out.windY = -520 * hop * W;
        out.windX += ribbonSide * 220 * sin(p * PI * 2) * W;
      } else if (phase === 'enter') {
        out.root.y += 6 * e * A;
        out.root.scaleY -= 0.05 * e * A;
        out.armL.rot -= 34 * e * A;
        out.armR.rot += 34 * e * A;
      } else {
        out.root.y += 3 * e * A;
        out.root.scaleY -= 0.04 * e * A;
      }
      break;
    case 'tap': // 通用·轻敲：近臂两下轻敲、身体小点头
      if (phase === 'cast') {
        const tap = sin(p * PI * 4);
        out.body.rot += tap * 4 * A;
        out.face.y += tap * 1.5 * A;
        near.rot += ns * (35 + 30 * tap) * A;
        out.root.y += Math.abs(sin(p * PI * 2)) * 2.5 * A;
      } else {
        near.rot += ns * 40 * e * A;
      }
      break;
    case 'orbit': // 双臂画圈（放大镜）：双臂画圈、回形针微光
      if (phase === 'cast') {
        const o = p * PI * 2;
        out.armL.rot += sin(o) * 65 * A;
        out.armR.rot += sin(o + PI) * 65 * A;
        out.root.x += Math.cos(o) * 5 * A;
        out.root.y -= (0.5 + 0.5 * sin(o)) * 6 * A;
        out.body.rot += Math.cos(o) * 6 * A;
        out.clipGlow = 0.6 * A * (0.6 + 0.4 * sin(o));
        out.windX = ribbonSide * 450 * W * sin(o);
        out.windY = -350 * W;
      } else {
        out.armL.rot += 45 * e * A;
        out.armR.rot -= 45 * e * A;
        out.clipGlow = 0.5 * e * A;
      }
      break;
    case 'breeze': // 迎风前倾：迎风前倾、双臂后拖、丝带扬起
      out.root.rot += fwd * 7 * e * A;
      out.root.x += worldFwd * 6 * e * A;
      out.armL.rot -= 38 * e * A;
      out.armR.rot += 38 * e * A;
      out.windX = lerp(out.windX, ribbonSide * 780 * W, e);
      out.windY = lerp(out.windY, -160 * W, e);
      if (phase === 'cast') {
        out.body.rot += sin(p * PI * 2) * 4 * A;
        out.root.y -= sin(p * PI) * 4 * A;
      }
      break;
    default:
      break;
  }
}

const BUILTIN_POSES = {
  // 0: 站 / 走 / 跑（1D 速度连续混合；走路为真侧面 turn≈0.92~1.0）
  stand(ctx, out) {
    const t = ctx.time;
    const moveWeight = clamp(ctx.speed / 25, 0, 1);
    const runWeight = clamp((ctx.speed - 50) / 50, 0, 1);
    const breath = Math.sin(t * 2.1);
    const breathLag = Math.sin(t * 2.1 - 0.55);
    const idleSway = Math.sin(t * 1.15);

    const stride = ctx.walkPhase;
    const stepSin = Math.sin(stride);
    const stepCos = Math.cos(stride);
    const bounce = Math.abs(stepSin);

    out.turn = lerp(0, lerp(0.92, 1.0, runWeight), moveWeight);

    const hopAmp = lerp(4.0, 9.5, runWeight) * moveWeight;
    out.root.y = -bounce * hopAmp;
    const squash = lerp(0.014 * breath, (bounce - 0.5) * lerp(0.045, 0.085, runWeight), moveWeight);
    out.root.scaleX = 1 - squash;
    out.root.scaleY = 1 + squash;
    out.shadow.scaleX = 1 - bounce * 0.18 * moveWeight;
    out.shadow.opacity = lerp(0.2, 0.12, bounce * moveWeight);

    const ribbonSide = ctx.ribbonSide ?? 1;
    const forwardSign = ribbonSide > 0 ? -1 : 1;
    out.body.y = lerp(breath * 1.1, 0, moveWeight);
    out.body.rot = lerp(
      idleSway * 1.8 + breathLag * 1.0,
      forwardSign * lerp(5.5, 10.5, runWeight) + stepCos * 2.0,
      moveWeight
    );
    out.body.scaleY = 1 + breath * 0.014 * (1 - moveWeight);
    out.face.y = lerp(breathLag * 0.8, 0, moveWeight);

    // 腿部：侧身行走前后步态分明
    const legSwing = lerp(20, 30, runWeight) * moveWeight;
    const legLift = lerp(7, 13, runWeight) * moveWeight;
    out.legL.rot = stepSin * legSwing;
    out.legL.y = Math.min(0, stepCos) * legLift;
    out.legR.rot = -stepSin * legSwing;
    out.legR.y = Math.min(0, -stepCos) * legLift;

    const armSwing = lerp(24, 38, runWeight) * moveWeight;
    if (forwardSign < 0) {
      out.armL.rot = lerp(-16 + breathLag * 3.5, -18 + stepSin * armSwing, moveWeight);
      out.armR.rot = lerp(16 - breathLag * 3.5, 18 - stepSin * armSwing, moveWeight);
    } else {
      out.armR.rot = lerp(16 - breathLag * 3.5, 18 - stepSin * armSwing, moveWeight);
      out.armL.rot = lerp(-16 + breathLag * 3.5, -18 + stepSin * armSwing, moveWeight);
    }

    out.windX = ribbonSide * lerp(0, lerp(380, 760, runWeight), moveWeight);
    out.windY = -lerp(0, lerp(30, 120, runWeight), moveWeight);

    if (ctx.speed > 8) {
      out.gazeOverrideX = ctx.facing * lerp(36, 62, clamp(ctx.speed / 100, 0, 1));
      out.gazeOverrideY = 4;
      out.gazeReason = 'forward';
    }
  },

  // 1: 坐姿（对照 04 设计稿：整片稳落地面，双腿向左右前方对称舒展贴地，双臂自然垂撑身侧）
  sit(ctx, out) {
    const t = ctx.time;
    const breath = Math.sin(t * 2.1);
    const sway = Math.sin(t * 1.3);
    const ribbonSide = ctx.ribbonSide ?? 1;

    out.turn = 0.06;
    out.root.y = 14;
    out.root.scaleX = 1.03;
    out.root.scaleY = 0.96 + breath * 0.014;
    out.shadow.scaleX = 1.24;
    out.shadow.opacity = 0.25;

    out.body.rot = sway * 1.4;
    out.armLInFront = true;
    out.armRInFront = true;
    out.farLegFaceFwd = false;

    const wiggle = Math.sin(t * 2.4) * 3.2;
    out.legL.x = -2;
    out.legL.y = -5;
    out.legL.rot = 62 + wiggle;
    out.legR.x = 2;
    out.legR.y = -5;
    out.legR.rot = -62 - wiggle * 0.9;

    out.armL.x = -1;
    out.armL.y = 1;
    out.armL.rot = 4 + breath * 2.0;
    out.armR.x = 1;
    out.armR.y = 1;
    out.armR.rot = -4 - breath * 2.0;
    out.windX = ribbonSide * 42;
    out.windY = -12;
    out.chainRestScale = 0.35;
  },

  // 2a: 睡眠三段 - 自然侧躺倒下（对照 04 设计稿：丝带侧贴枕地铺开，一手枕脸一手搭身）
  sleep_enter(ctx, out) {
    const p = clamp(ctx.poseTime / 1.05, 0, 1);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const lieSign = ribbonSide > 0 ? 1 : -1;

    const crouch = Math.sin(clamp(p / 0.36, 0, 1) * Math.PI);
    const rollRaw = clamp((p - 0.14) / 0.86, 0, 1);
    const roll = 1 - Math.pow(1 - rollRaw, 3);
    const settle = rollRaw > 0.72 ? Math.sin(((rollRaw - 0.72) / 0.28) * Math.PI) * 1.6 : 0;

    out.turn = lerp(0, 0.14, roll);
    out.suppressEyes = p > 0.24;
    out.armLInFront = roll > 0.3;
    out.armRInFront = roll > 0.3;

    out.root.x = lerp(0, -lieSign * 72, roll);
    out.root.y = lerp(0, -55, roll) + crouch * 6 - settle;
    out.root.rot = lerp(0, lieSign * 88, roll) + lieSign * settle * 0.4;
    out.shadow.scaleX = lerp(1, 1.92, roll);
    out.shadow.opacity = lerp(0.2, 0.26, roll);

    out.body.rot = lerp(0, lieSign * 2.5, roll);
    out.face.y = lerp(0, 1.5, roll);

    out.legL.rot = lerp(0, 8, roll) - crouch * 5;
    out.legL.x = lerp(0, -5, roll);
    out.legL.y = lerp(0, 2, roll) - crouch * 2;
    out.legR.rot = lerp(0, -6, roll) + crouch * 5;
    out.legR.x = lerp(0, -3, roll);
    out.legR.y = lerp(0, -3, roll) - crouch * 2;

    out.armL.rot = lerp(0, -66, roll);
    out.armL.x = lerp(0, 8, roll);
    out.armL.y = lerp(0, 4, roll);
    out.armR.rot = lerp(0, -108, roll);
    out.armR.x = lerp(0, -6, roll);
    out.armR.y = lerp(0, -4, roll);

    out.windX = lerp(0, 160, roll);
    out.windY = lerp(0, 300, roll);
    out.chainRestScale = lerp(1, 0.3, roll);
    out.gravityScale = lerp(1, 1.35, roll);
    if (p >= 1) out.nextPose = 'sleep';
  },

  // 2b: 睡眠循环（对照 04 设计稿：整片水平侧躺，丝带沿地板下缘向左侧长铺展开，呼吸轻微起伏）
  sleep(ctx, out) {
    const t = ctx.time;
    const slowBreath = Math.sin(t * 1.25);
    const breathLag = Math.sin(t * 1.25 - 0.65);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const lieSign = ribbonSide > 0 ? 1 : -1;

    out.turn = 0.14;
    out.suppressEyes = true;
    out.armLInFront = true;
    out.armRInFront = true;

    out.root.x = -lieSign * 72;
    out.root.y = -55;
    out.root.rot = lieSign * 88 + slowBreath * 0.8;
    out.shadow.scaleX = 1.92 + slowBreath * 0.04;
    out.shadow.opacity = 0.26;

    out.body.y = slowBreath * 1.0;
    out.body.rot = lieSign * 2.5 + slowBreath * 1.4;
    out.body.scaleY = 1 + slowBreath * 0.015;
    out.face.y = 1.5 + breathLag * 0.8;

    out.legL.rot = 8 + breathLag * 1.6;
    out.legL.x = -5;
    out.legL.y = 2;
    out.legR.rot = -6 + breathLag * 2.0;
    out.legR.x = -3;
    out.legR.y = -3;

    out.armL.rot = -66 + breathLag * 2.2;
    out.armL.x = 8;
    out.armL.y = 4 - breathLag * 0.6;
    out.armR.rot = -108 + slowBreath * 1.2;
    out.armR.x = -6;
    out.armR.y = -4;

    out.windX = 160;
    out.windY = 300;
    out.chainRestScale = 0.3;
    out.gravityScale = 1.35;
  },

  // 2c: 醒来
  sleep_wake(ctx, out) {
    const p = clamp(ctx.poseTime / 1.0, 0, 1);
    const rise = clamp(p / 0.68, 0, 1);
    const ease = 1 - Math.pow(1 - rise, 3);
    const stretch = Math.sin(clamp((p - 0.36) / 0.56, 0, 1) * Math.PI);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const lieSign = ribbonSide > 0 ? 1 : -1;

    out.turn = lerp(0.14, 0, ease);
    out.suppressEyes = p < 0.28;
    if (p < 0.45) {
      out.armLInFront = true;
      out.armRInFront = true;
    }

    out.root.x = lerp(-lieSign * 72, 0, ease);
    out.root.y = lerp(-55, 0, ease) - stretch * 5;
    out.root.rot = lerp(lieSign * 88, 0, ease);
    out.shadow.scaleX = lerp(1.92, 1, ease);
    out.shadow.opacity = lerp(0.26, 0.2, ease);

    out.body.rot = lerp(lieSign * 2.5, 0, ease) - stretch * 5;
    out.body.scaleY = 1 + stretch * 0.03;
    out.face.y = lerp(1.5, 0, ease) - stretch * 1.5;

    out.legL.rot = lerp(8, 0, ease);
    out.legL.x = lerp(-5, 0, ease);
    out.legL.y = lerp(2, 0, ease);
    out.legR.rot = lerp(-6, 0, ease);
    out.legR.x = lerp(-3, 0, ease);
    out.legR.y = lerp(-3, 0, ease);

    out.armL.rot = lerp(-66, 0, ease) + stretch * 68;
    out.armL.x = lerp(8, 0, ease);
    out.armL.y = lerp(4, 0, ease);
    out.armR.rot = lerp(-108, 0, ease) - stretch * 68;
    out.armR.x = lerp(-6, 0, ease);
    out.armR.y = lerp(-4, 0, ease);

    out.windX = lerp(160, ribbonSide * 80, ease);
    out.windY = lerp(220 * (1 - rise), 0, rise);
    out.chainRestScale = lerp(0.02, 1, ease);
    out.gravityScale = lerp(1.35, 1, ease);
    if (p >= 1) out.nextPose = 'stand';
  },

  // 3: 被拎起（通用顶部挂点单摆悬吊：根据不同宠物 rig 自动计算吊点高度）
  drag(ctx, out) {
    const t = ctx.time;
    const dangle = Math.sin(t * 5.2);
    const kick = Math.sin(t * 10.5);
    const vx = clamp(ctx.externalVx, -650, 650);
    const vy = clamp(ctx.externalVy, -650, 650);

    const swingDeg = clamp(-vx * 0.055 * ctx.facing, -26, 26) + dangle * 5.5;
    const rad = (swingDeg * Math.PI) / 180;
    const hangH = ctx.hangHeight ?? 155;

    out.turn = 0.06;
    out.root.x = hangH * Math.sin(rad);
    out.root.y = -24 + hangH * (1 - Math.cos(rad)) * 0.45;
    out.root.rot = swingDeg;
    out.root.scaleX = 0.94;
    out.root.scaleY = 1.09;
    out.shadow.scaleX = 0.46;
    out.shadow.opacity = 0.07;

    out.body.y = 2.0;
    out.body.rot = clamp(-vx * 0.025 * ctx.facing, -12, 12) - swingDeg * 0.18;

    out.legL.y = 2;
    out.legL.rot = -10 + kick * 16;
    out.legR.y = 2;
    out.legR.rot = 10 - kick * 16;

    out.armL.rot = -14 + Math.sin(t * 8.5) * 12;
    out.armR.rot = 14 - Math.sin(t * 8.5) * 12;

    out.gravityScale = 1.55;
    out.windX = -vx * ctx.facing * 1.35;
    out.windY = -vy * 1.05;
  },

  // 4: 贴边爬（双手交替前抓高边 + 抬膝踩踏墙缘）
  climb(ctx, out) {
    const t = ctx.time * 6.2;
    const s = Math.sin(t);
    const c = Math.cos(t);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const fwd = ribbonSide > 0 ? -1 : 1;

    out.turn = 0.8;
    out.showFarArm = true;
    out.farLegFaceFwd = true;
    out.root.y = -8 + Math.abs(s) * -5;
    out.root.rot = fwd * 6 + s * 3.5;
    out.shadow.scaleX = 0.65;
    out.shadow.opacity = 0.1;

    out.body.rot = -s * 4.5;
    if (ribbonSide >= 0) {
      out.armL.rot = 88 + s * 22;
      out.armL.x = -5;
      out.armL.y = -4 - Math.max(0, s) * 8;
      out.armR.rot = 138 - s * 18;
      out.armR.x = -24;
      out.armR.y = -15 - Math.max(0, -s) * 8;
    } else {
      out.armR.rot = -88 - s * 22;
      out.armR.x = 5;
      out.armR.y = -4 - Math.max(0, s) * 8;
      out.armL.rot = -138 + s * 18;
      out.armL.x = 24;
      out.armL.y = -15 - Math.max(0, -s) * 8;
    }
    const liftL = Math.max(0, -c);
    const liftR = Math.max(0, c);
    out.legL.rot = -fwd * (28 + liftL * 24);
    out.legL.y = -6 - liftL * 8;
    out.legR.rot = -fwd * (28 + liftR * 24);
    out.legR.y = -6 - liftR * 8;
    out.windX = ribbonSide * 30;
    out.windY = 160;
    out.gazeOverrideX = ctx.facing * 32;
    out.gazeOverrideY = -48;
    out.gazeReason = 'pose';
  },

  // 5: 跳（蓄力→腾空→自动衔接落地缓冲→站立，控制在画框安全高度内）
  jump(ctx, out) {
    const p = clamp(ctx.poseTime / 0.88, 0, 1);
    if (p < 0.22) {
      const c = Math.sin((p / 0.22) * Math.PI * 0.5);
      out.root.y = c * 11;
      out.root.scaleX = 1 + c * 0.14;
      out.root.scaleY = 1 - c * 0.16;
      out.shadow.scaleX = 1 + c * 0.16;
      out.armL.rot = -22 * c;
      out.armR.rot = 22 * c;
    } else {
      const air = (p - 0.22) / 0.78;
      const h = Math.sin(air * Math.PI);
      const vel = Math.cos(air * Math.PI);
      out.root.y = -h * 42;
      out.root.scaleX = 1 - Math.abs(vel) * 0.09;
      out.root.scaleY = 1 + Math.abs(vel) * 0.11;
      out.shadow.scaleX = 1 - h * 0.48;
      out.shadow.opacity = 0.2 * (1 - h * 0.6);
      out.armL.rot = 54 * h;
      out.armR.rot = -54 * h;
      out.legL.rot = -14 + air * 26;
      out.legR.rot = 14 - air * 26;
      out.windY = vel * 340;
    }
    if (p >= 1) out.nextPose = 'land';
  },

  // 6: 掉落（高空自由落体，四肢惊慌乱挥、丝带朝上猛吹）
  fall(ctx, out) {
    const t = ctx.time;
    const flail = Math.sin(t * 16);
    out.turn = 0.12;
    out.root.y = Math.sin(t * 6) * 3;
    out.root.rot = flail * 7;
    out.root.scaleX = 0.92;
    out.root.scaleY = 1.09;
    out.shadow.scaleX = 0.48;
    out.shadow.opacity = 0.07;

    out.body.rot = -flail * 4;
    out.armL.rot = 68 + flail * 18;
    out.armR.rot = -68 + flail * 18;
    out.legL.rot = flail * 24;
    out.legR.rot = -flail * 24;
    out.windY = -580;
    out.windX = 80;
    out.gazeOverrideX = 0;
    out.gazeOverrideY = 58;
    out.gazeReason = 'pose';
  },

  // 7: 落地（受 landingImpact 0~100 控制冲击力度，播完回 stand）
  land(ctx, out) {
    const impact = clamp((ctx.landingImpact ?? 50) / 100, 0.1, 1);
    const dur = lerp(0.35, 0.72, impact);
    const p = clamp(ctx.poseTime / dur, 0, 1);
    const env = Math.exp(-5.2 * p) * Math.sin(p * Math.PI * 2.6);
    const squash = Math.sin(clamp(p / 0.38, 0, 1) * Math.PI) * impact;

    out.root.y = squash * 20;
    out.root.scaleX = 1 + squash * 0.34 - env * 0.08 * impact;
    out.root.scaleY = 1 - squash * 0.32 + env * 0.08 * impact;
    out.shadow.scaleX = 1 + squash * 0.42;
    out.shadow.opacity = 0.22 + squash * 0.12;

    out.body.rot = squash * 8;
    out.armL.rot = -squash * 45;
    out.armR.rot = squash * 45;
    out.legL.y = -squash * 8;
    out.legR.y = -squash * 8;
    out.windY = squash * 380;
    if (p >= 1) out.nextPose = 'stand';
  },

  // 8: 被抛飞（围绕身体中心在空中翻滚旋转，倒立时也保持离地安全高度不穿地）
  toss(ctx, out) {
    const t = ctx.time;
    const rad = t * 6.5;
    const deg = (rad * 180) / Math.PI;
    const pivotHeight = 96;
    out.turn = 0.15;
    out.root.y = -28 - pivotHeight * (1 - Math.cos(rad)) + Math.sin(t * 4.5) * 6;
    out.root.x = -pivotHeight * Math.sin(rad);
    out.root.rot = deg;
    out.root.scaleX = 0.96;
    out.root.scaleY = 1.04;
    out.shadow.scaleX = 0.42;
    out.shadow.opacity = 0.07;

    out.armL.rot = 55;
    out.armR.rot = -55;
    out.legL.rot = 22;
    out.legR.rot = -22;
    out.windX = Math.cos(rad) * 420;
    out.windY = -Math.sin(rad) * 420 - 180;
  },

  // 9: 扒边探头（侧身紧靠边缘扒手稳住，倾斜身体往下探出半个身子好奇张望）
  peek(ctx, out) {
    const t = ctx.time;
    const bob = Math.sin(t * 2.3);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const fwd = ribbonSide > 0 ? -1 : 1;
    out.turn = 0.48;
    out.farLegFaceFwd = true;
    out.root.y = 12 + bob * 2.5;
    out.root.rot = fwd * (20 + Math.sin(t * 1.4) * 3);
    out.shadow.scaleX = 0.72;
    out.shadow.opacity = 0.14;

    out.body.rot = fwd * 5 + bob * 1.8;
    if (ribbonSide >= 0) {
      out.armLInFront = true;
      out.armL.x = -6;
      out.armL.y = 2;
      out.armL.rot = 28 + bob * 4;
    } else {
      out.armRInFront = true;
      out.armR.x = 6;
      out.armR.y = 2;
      out.armR.rot = -28 - bob * 4;
    }
    out.legL.rot = -fwd * 24;
    out.legL.y = -8;
    out.legR.rot = -fwd * 6;
    out.legR.y = -4;
    out.gazeOverrideX = ctx.facing * 72;
    out.gazeOverrideY = 18 + Math.sin(t * 1.8) * 14;
    out.gazeReason = 'pose';
  },

  // 10: 专注阅读（舒适坐稳或微屈前倾，双手从两侧向胸前抱弯捧住虚空书本，眼神左右均匀扫读）
  read(ctx, out) {
    const t = ctx.time;
    const scan = ((t * 0.65) % 1) * 2 - 1;
    const nod = Math.sin(t * 2.4);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const fwd = ribbonSide > 0 ? -1 : 1;
    out.turn = 0.12;
    out.root.y = 14;
    out.root.scaleX = 1.03;
    out.root.scaleY = 0.96;
    out.body.rot = fwd * 3 + nod * 1.8;
    out.face.y = 3.0;
    out.armLInFront = true;
    out.armRInFront = true;
    out.farLegFaceFwd = true;
    out.legL.x = -3;
    out.legL.y = -8;
    out.legL.rot = -fwd * 78;
    out.legR.x = -12;
    out.legR.y = -6;
    out.legR.rot = -fwd * 56;
    // 双臂向内环抱捧书于胸前
    out.armL.rot = -104 + nod * 3;
    out.armL.x = 2;
    out.armL.y = 4;
    out.armR.rot = 104 - nod * 3;
    out.armR.x = -2;
    out.armR.y = 4;
    out.windX = ribbonSide * 58;
    out.windY = -12;
    out.gazeOverrideX = scan * 70;
    out.gazeOverrideY = 48;
    out.gazeReason = 'pose';
    out.chainRestScale = 0.35;
  },

  // 11: 打哈欠 + 伸懒腰（双臂高举舒展过肩 + 惊呼张嘴联动）
  yawn_stretch(ctx, out) {
    const p = clamp(ctx.poseTime / 2.1, 0, 1);
    const stretch = Math.sin(clamp((p - 0.08) / 0.74, 0, 1) * Math.PI);
    out.suppressEyes = stretch > 0.28;
    if (stretch > 0.35) out.mouthOverride = 'surprised';
    out.root.y = -stretch * 8;
    out.root.scaleX = 1 - stretch * 0.08;
    out.root.scaleY = 1 + stretch * 0.14;
    out.body.rot = -stretch * 8;
    out.armL.rot = stretch * 124;
    out.armL.y = -stretch * 6;
    out.armR.rot = -stretch * 124;
    out.armR.y = -stretch * 6;
    out.legL.rot = stretch * 8;
    out.legR.rot = -stretch * 8;
    out.shadow.scaleX = 1 - stretch * 0.12;
    if (p >= 1) out.nextPose = 'stand';
  },

  // 12: 四处看（大幅左右转身张望）
  look_around(ctx, out) {
    const t = ctx.time;
    const scan = Math.sin(t * 1.7);
    out.turn = Math.abs(scan) * 0.44;
    out.body.rot = scan * 9;
    out.face.x = scan * 6;
    out.face.y = Math.cos(t * 3.4) * 2.0;
    out.gazeOverrideX = scan * 88;
    out.gazeOverrideY = -10;
    out.gazeReason = 'pose';
    out.armL.rot = 18 + scan * 18;
    out.armR.rot = -18 + scan * 18;
  },

  // 13: 微风飘舞（书签精灵专属：纸片轻盈被风托起摇曳）
  flutter(ctx, out) {
    const t = ctx.time;
    const floatY = Math.sin(t * 2.8);
    const sway = Math.sin(t * 1.9);
    out.turn = Math.abs(sway) * 0.28;
    out.root.y = -18 + floatY * 7;
    out.root.rot = sway * 14;
    out.shadow.scaleX = 0.65 - floatY * 0.08;
    out.shadow.opacity = 0.1;
    out.body.rot = -sway * 8;
    out.armL.rot = 54 + sway * 18;
    out.armR.rot = -54 + sway * 18;
    out.legL.rot = sway * 14;
    out.legR.rot = -sway * 10;
    out.windX = sway * 260;
    out.windY = -130;
  },

  // 14: 开心蹦（对照 04 设计稿：欢呼雀跃大字张臂跃起 + 曲腿俏皮踢蹬）
  happy_hop(ctx, out) {
    const t = ctx.time * 7.2;
    const hop = Math.abs(Math.sin(t));
    const sway = Math.sin(t * 0.5);
    out.turn = 0.08;
    out.root.y = -8 - hop * 24;
    out.root.rot = sway * 6.5;
    out.root.scaleX = 1 - (hop - 0.5) * 0.1;
    out.root.scaleY = 1 + (hop - 0.5) * 0.12;
    out.shadow.scaleX = 0.92 - hop * 0.34;
    out.shadow.opacity = 0.18 * (1 - hop * 0.5);
    out.armL.rot = 104 + hop * 18;
    out.armR.rot = -104 - hop * 18;
    out.legL.rot = -22 - hop * 20 + sway * 10;
    out.legL.y = -5 - hop * 6;
    out.legR.rot = 22 + hop * 20 - sway * 10;
    out.legR.y = -5 - hop * 6;
    out.windY = -hop * 200;
  },

  // 15: 受惊（瞬间弹起微颤，播完顺滑回正）
  startle(ctx, out) {
    const p = clamp(ctx.poseTime / 0.85, 0, 1);
    const jump = Math.sin(clamp(p / 0.45, 0, 1) * Math.PI);
    const shiver = Math.sin(ctx.time * 48) * (1 - p);

    if (jump > 0.28) out.mouthOverride = 'surprised';
    out.root.y = -jump * 24;
    out.root.x = shiver * 4;
    out.root.scaleX = 1 - jump * 0.13;
    out.root.scaleY = 1 + jump * 0.16;
    out.shadow.scaleX = 1 - jump * 0.36;
    out.body.rot = shiver * 6;
    out.armL.rot = 78 * Math.max(jump, 0.45 * (1 - p));
    out.armR.rot = -78 * Math.max(jump, 0.45 * (1 - p));
    out.legL.rot = -16 * jump;
    out.legR.rot = 16 * jump;
    out.windY = -jump * 280;
    if (p >= 1) out.nextPose = 'stand';
  },

  // 16: 挥手打招呼（高举小手欢快招手）
  wave(ctx, out) {
    const t = ctx.time;
    const wave = Math.sin(t * 11);
    const bob = Math.sin(t * 5.5);
    out.turn = 0.08;
    out.root.y = -Math.abs(bob) * 5;
    out.body.rot = -5 + wave * 3;
    out.armL.rot = 114 + wave * 24;
    out.armL.y = -4;
    out.armR.rot = -6 + bob * 4;
  },

  // 17a: 梳理进入（对照 04 设计稿：坐地前伸双腿、一臂曲起至嘴边微笑准备舔毛）
  groom_enter(ctx, out) {
    const p = clamp(ctx.poseTime / 0.48, 0, 1);
    const ease = 1 - Math.pow(1 - p, 2);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const fwd = ribbonSide > 0 ? -1 : 1;

    out.turn = lerp(0, 0.16, ease);
    out.root.y = lerp(0, 14, ease);
    out.root.scaleX = lerp(1, 1.03, ease);
    out.root.scaleY = lerp(1, 0.96, ease);
    out.shadow.scaleX = lerp(1, 1.24, ease);
    out.shadow.opacity = lerp(0.2, 0.25, ease);

    out.armLInFront = true;
    out.armRInFront = true;
    out.farLegFaceFwd = true;
    out.suppressedEyeStyle = 'closed_happy';

    out.legL.x = lerp(0, -5, ease);
    out.legL.y = lerp(0, -9, ease);
    out.legL.rot = lerp(0, -fwd * 82, ease);
    out.legR.x = lerp(0, 6, ease);
    out.legR.y = lerp(0, -7, ease);
    out.legR.rot = lerp(0, -fwd * 75, ease);

    out.body.rot = lerp(0, fwd * 4, ease);
    out.face.y = lerp(0, 2.0, ease);

    if (ribbonSide >= 0) {
      out.armL.x = lerp(0, 4, ease);
      out.armL.y = lerp(0, -6, ease);
      out.armL.rot = lerp(0, -134, ease);
      out.armR.x = lerp(0, 1, ease);
      out.armR.y = lerp(0, 1, ease);
      out.armR.rot = lerp(0, 6, ease);
    } else {
      out.armR.x = lerp(0, -4, ease);
      out.armR.y = lerp(0, -6, ease);
      out.armR.rot = lerp(0, 134, ease);
      out.armL.x = lerp(0, -1, ease);
      out.armL.y = lerp(0, 1, ease);
      out.armL.rot = lerp(0, -6, ease);
    }
    out.gazeOverrideX = ribbonSide * 26 * ease;
    out.gazeOverrideY = 30 * ease;
    out.gazeReason = 'pose';
    if (p >= 1) out.nextPose = 'groom';
  },

  // 17b: 梳理循环（对照 04 设计稿：笑弯弯眼 ^ ^、一臂自然撑地、一臂抬向嘴边舔爪）
  groom(ctx, out) {
    const t = ctx.time;
    const slow = t * 2.2;
    const lick = Math.sin(slow) * 0.5 + 0.5;
    const dip = Math.pow(Math.max(0, Math.sin(slow)), 1.4);
    const breath = Math.sin(t * 1.6);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const fwd = ribbonSide > 0 ? -1 : 1;

    out.turn = 0.16 + lick * 0.03;
    out.root.y = 14;
    out.root.scaleX = 1.03 + breath * 0.01;
    out.root.scaleY = 0.96 - breath * 0.01;
    out.shadow.scaleX = 1.24;
    out.shadow.opacity = 0.25;

    out.armLInFront = true;
    out.armRInFront = true;
    out.farLegFaceFwd = true;
    out.suppressEyes = true;
    out.suppressedEyeStyle = 'closed_happy';

    out.legL.x = -5;
    out.legL.y = -9;
    out.legL.rot = -fwd * (82 + breath * 2.0);
    out.legR.x = 6;
    out.legR.y = -7;
    out.legR.rot = -fwd * (75 - breath * 2.0);

    out.body.rot = fwd * (5.5 + dip * 3.0);
    out.face.y = 3.0 + dip * 2.0;

    if (ribbonSide >= 0) {
      out.armL.x = 4 + lick * 3;
      out.armL.y = -6 - lick * 4;
      out.armL.rot = -134 - lick * 8;
      out.armR.x = 1;
      out.armR.y = 1;
      out.armR.rot = 6 - breath * 2.0;
    } else {
      out.armR.x = -4 - lick * 3;
      out.armR.y = -6 - lick * 4;
      out.armR.rot = 134 + lick * 8;
      out.armL.x = -1;
      out.armL.y = 1;
      out.armL.rot = -6 + breath * 2.0;
    }

    out.windX = ribbonSide * (48 + lick * 32);
    out.windY = -12;
    out.chainRestScale = 0.35;
    out.gazeOverrideX = ribbonSide * 30;
    out.gazeOverrideY = 34;
    out.gazeReason = 'pose';
  },

  // 17c: 梳理退出
  groom_exit(ctx, out) {
    const p = clamp(ctx.poseTime / 0.42, 0, 1);
    const ease = 1 - Math.pow(1 - p, 2);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const fwd = ribbonSide > 0 ? -1 : 1;

    out.turn = lerp(0.16, 0, ease);
    out.root.y = lerp(14, 0, ease);
    out.root.scaleX = lerp(1.03, 1, ease);
    out.root.scaleY = lerp(0.96, 1, ease);
    out.armLInFront = p < 0.7;
    out.armRInFront = p < 0.7;
    out.farLegFaceFwd = p < 0.5;
    out.suppressedEyeStyle = 'closed_happy';

    out.legL.x = lerp(-5, 0, ease);
    out.legL.y = lerp(-9, 0, ease);
    out.legL.rot = lerp(-fwd * 82, 0, ease);
    out.legR.x = lerp(6, 0, ease);
    out.legR.y = lerp(-7, 0, ease);
    out.legR.rot = lerp(-fwd * 75, 0, ease);

    out.body.rot = lerp(fwd * 4, 0, ease);
    out.face.y = lerp(2.0, 0, ease);

    if (ribbonSide >= 0) {
      out.armL.x = lerp(4, 0, ease);
      out.armL.y = lerp(-6, 0, ease);
      out.armL.rot = lerp(-134, 0, ease);
      out.armR.x = lerp(1, 0, ease);
      out.armR.y = lerp(1, 0, ease);
      out.armR.rot = lerp(6, 0, ease);
    } else {
      out.armR.x = lerp(-4, 0, ease);
      out.armR.y = lerp(-6, 0, ease);
      out.armR.rot = lerp(134, 0, ease);
      out.armL.x = lerp(-1, 0, ease);
      out.armL.y = lerp(1, 0, ease);
      out.armL.rot = lerp(-6, 0, ease);
    }
    if (p >= 1) out.nextPose = 'stand';
  },

  // 18a: 吃喝进入
  eat_enter(ctx, out) {
    const p = clamp(ctx.poseTime / 0.45, 0, 1);
    const ease = 1 - Math.pow(1 - p, 2);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const fwd = ribbonSide > 0 ? -1 : 1;

    out.turn = lerp(0, 0.34, ease);
    out.root.y = lerp(0, 15, ease);
    out.root.scaleX = lerp(1, 1.03, ease);
    out.root.scaleY = lerp(1, 0.96, ease);
    out.armLInFront = true;
    out.armRInFront = true;
    out.farLegFaceFwd = true;

    out.legL.x = lerp(0, -5, ease);
    out.legL.y = lerp(0, -9, ease);
    out.legL.rot = lerp(0, -fwd * 80, ease);
    out.legR.x = lerp(0, 6, ease);
    out.legR.y = lerp(0, -7, ease);
    out.legR.rot = lerp(0, -fwd * 74, ease);

    out.body.rot = lerp(0, fwd * 6, ease);
    out.face.y = lerp(0, 3.0, ease);
    out.face.x = lerp(0, fwd * 3, ease);

    if (ribbonSide >= 0) {
      out.armL.rot = lerp(0, -92, ease);
      out.armL.x = lerp(0, 6, ease);
      out.armL.y = lerp(0, 14, ease);
      out.armR.rot = lerp(0, 6, ease);
      out.armR.x = lerp(0, 2, ease);
      out.armR.y = lerp(0, -2, ease);
    } else {
      out.armR.rot = lerp(0, 92, ease);
      out.armR.x = lerp(0, -6, ease);
      out.armR.y = lerp(0, 14, ease);
      out.armL.rot = lerp(0, -6, ease);
      out.armL.x = lerp(0, -2, ease);
      out.armL.y = lerp(0, -2, ease);
    }

    out.gazeOverrideX = ctx.facing * 42 * ease;
    out.gazeOverrideY = 46 * ease;
    out.gazeReason = 'pose';
    if (p >= 1) out.nextPose = 'eat';
  },

  // 18b: 吃喝循环（小爪在嘴下方送食不挡眼，满足咀嚼）
  eat(ctx, out) {
    const t = ctx.time;
    const feed = Math.sin(t * 2.6) * 0.5 + 0.5;
    const chew = Math.abs(Math.sin(t * 7.8)) * (1 - feed * 0.6);
    const bitePeak = Math.pow(feed, 2.2);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const fwd = ribbonSide > 0 ? -1 : 1;

    out.turn = 0.34;
    out.root.y = 15;
    out.root.scaleX = 1.03 + chew * 0.025;
    out.root.scaleY = 0.96 - chew * 0.025;
    out.armLInFront = true;
    out.armRInFront = true;
    out.farLegFaceFwd = true;

    out.legL.x = -5;
    out.legL.y = -9;
    out.legL.rot = -fwd * 80;
    out.legR.x = 6;
    out.legR.y = -7;
    out.legR.rot = -fwd * 74;

    out.body.rot = fwd * (6 + bitePeak * 5 + chew * 2.5);
    out.face.y = 3.0 + bitePeak * 3.0 + chew * 2.0;
    out.face.x = fwd * 3;

    if (ribbonSide >= 0) {
      out.armL.rot = -92 - feed * 10;
      out.armL.x = 6 + feed * 2;
      out.armL.y = 14 - feed * 4;
      out.armR.rot = 6 + bitePeak * 8;
      out.armR.x = 2;
      out.armR.y = -2;
    } else {
      out.armR.rot = 92 + feed * 10;
      out.armR.x = -6 - feed * 2;
      out.armR.y = 14 - feed * 4;
      out.armL.rot = -6 - bitePeak * 8;
      out.armL.x = -2;
      out.armL.y = -2;
    }

    if (bitePeak > 0.65) out.mouthOverride = 'surprised';
    else if (chew > 0.45) out.mouthOverride = 'happy';

    out.windX = ribbonSide * (68 + chew * 18);
    out.windY = -12;
    out.chainRestScale = 0.35;
    out.gazeOverrideX = ctx.facing * 45;
    out.gazeOverrideY = 48;
    out.gazeReason = 'pose';
  },

  // 18c: 吃喝退出
  eat_exit(ctx, out) {
    const p = clamp(ctx.poseTime / 0.44, 0, 1);
    const ease = 1 - Math.pow(1 - p, 2);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const fwd = ribbonSide > 0 ? -1 : 1;

    out.turn = lerp(0.34, 0, ease);
    out.root.y = lerp(15, 0, ease);
    out.root.scaleX = lerp(1.03, 1, ease);
    out.root.scaleY = lerp(0.96, 1, ease);
    out.armLInFront = p < 0.7;
    out.armRInFront = p < 0.7;
    out.farLegFaceFwd = p < 0.5;

    out.legL.x = lerp(-5, 0, ease);
    out.legL.y = lerp(-9, 0, ease);
    out.legL.rot = lerp(-fwd * 80, 0, ease);
    out.legR.x = lerp(6, 0, ease);
    out.legR.y = lerp(-7, 0, ease);
    out.legR.rot = lerp(-fwd * 74, 0, ease);

    out.body.rot = lerp(fwd * 6, 0, ease);
    out.face.y = lerp(3.0, 0, ease);
    out.face.x = lerp(fwd * 3, 0, ease);

    if (ribbonSide >= 0) {
      out.armL.rot = lerp(-92, 0, ease);
      out.armL.x = lerp(6, 0, ease);
      out.armL.y = lerp(14, 0, ease);
      out.armR.rot = lerp(6, 0, ease);
      out.armR.x = lerp(2, 0, ease);
      out.armR.y = lerp(-2, 0, ease);
    } else {
      out.armR.rot = lerp(92, 0, ease);
      out.armR.x = lerp(-6, 0, ease);
      out.armR.y = lerp(14, 0, ease);
      out.armL.rot = lerp(-6, 0, ease);
      out.armL.x = lerp(-2, 0, ease);
      out.armL.y = lerp(-2, 0, ease);
    }
    if (p >= 1) out.nextPose = 'stand';
  },

  // 19a: 韵律弹跳进入（微屈蓄节拍，准备开心大字蹦跳）
  bounce_enter(ctx, out) {
    const p = clamp(ctx.poseTime / 0.28, 0, 1);
    const c = Math.sin(p * Math.PI * 0.5);

    out.root.y = 8 * c;
    out.root.scaleX = 1 + 0.08 * c;
    out.root.scaleY = 1 - 0.1 * c;
    out.legL.y = -5 * c;
    out.legR.y = -5 * c;
    out.armL.rot = -16 * c;
    out.armR.rot = 16 * c;
    if (p >= 1) out.nextPose = 'bounce';
  },

  // 19b: 韵律弹跳循环（对照 04 设计稿：张臂上举 45~60° 轻快跳跃 + 双脚凌空俏皮曲踢）
  bounce(ctx, out) {
    const phase = ctx.time * 6.8;
    const hop = Math.abs(Math.sin(phase));
    const sway = Math.sin(phase * 0.5);

    out.turn = Math.abs(sway) * 0.1;
    out.root.y = -8 - hop * 24;
    out.root.rot = sway * 5.0;
    out.root.scaleX = 1 - (hop - 0.35) * 0.08;
    out.root.scaleY = 1 + (hop - 0.35) * 0.1;
    out.shadow.scaleX = 0.92 - hop * 0.34;
    out.shadow.opacity = 0.2 * (1 - hop * 0.48);

    out.body.rot = -sway * 4;
    out.armL.rot = 102 + hop * 18;
    out.armR.rot = -102 - hop * 18;
    out.legL.rot = -20 - hop * 20 + sway * 7;
    out.legL.y = -5 - hop * 6;
    out.legR.rot = 20 + hop * 20 - sway * 7;
    out.legR.y = -5 - hop * 6;
    out.windY = (0.25 - hop) * 240;
  },

  // 19c: 韵律弹跳退出
  bounce_exit(ctx, out) {
    const p = clamp(ctx.poseTime / 0.34, 0, 1);
    const ease = 1 - Math.pow(1 - p, 2);
    const hop = (1 - ease) * Math.sin(p * Math.PI) * 8;

    out.root.y = -hop;
    out.root.scaleX = lerp(1.04, 1, ease);
    out.root.scaleY = lerp(0.96, 1, ease);
    out.armL.rot = lerp(64, 0, ease);
    out.armR.rot = lerp(-64, 0, ease);
    out.legL.rot = lerp(-14, 0, ease);
    out.legR.rot = lerp(14, 0, ease);
    if (p >= 1) out.nextPose = 'stand';
  },

  // 20a: 扑进入（对照 04 设计稿：3/4 清晰瞪眼压低前倾蓄力、远手前探、近手收腰准备）
  pounce_enter(ctx, out) {
    const p = clamp(ctx.poseTime / 0.56, 0, 1);
    const c = 1 - Math.pow(1 - p, 2);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const fwd = ribbonSide > 0 ? -1 : 1;
    const worldFwd = ctx.facing < 0 ? -1 : 1;
    const wiggle = Math.sin(p * Math.PI * 5) * clamp((p - 0.16) / 0.84, 0, 1);

    out.turn = lerp(0, 0.48, c);
    out.showFarArm = true;
    out.farLegFaceFwd = true;
    out.root.x = -worldFwd * 14 * c;
    out.root.y = 14 * c;
    out.root.rot = fwd * (18 * c);
    out.root.scaleX = 1 + 0.06 * c;
    out.root.scaleY = 1 - 0.1 * c;
    out.shadow.scaleX = 1 + 0.24 * c;

    out.legL.y = -12 * c;
    out.legR.y = -10 * c;
    out.legL.rot = -fwd * 38 * c;
    out.legR.rot = -fwd * 28 * c;

    out.body.rot = fwd * 6 * c + wiggle * 4;
    out.face.y = 3 * c;
    out.face.x = fwd * 3 * c;

    if (ribbonSide >= 0) {
      out.armLInFront = true;
      out.armL.rot = 68 * c;
      out.armL.x = -6 * c;
      out.armL.y = 2 * c;
      out.armRInFront = false;
      out.armR.rot = 152 * c;
      out.armR.x = -16 * c;
      out.armR.y = -2 * c;
    } else {
      out.armRInFront = true;
      out.armR.rot = -68 * c;
      out.armR.x = 6 * c;
      out.armR.y = 2 * c;
      out.armLInFront = false;
      out.armL.rot = -152 * c;
      out.armL.x = 16 * c;
      out.armL.y = -2 * c;
    }

    out.mouthOverride = 'angry';
    out.windX = ribbonSide * 110 * c;
    out.gazeOverrideX = worldFwd * 88;
    out.gazeOverrideY = 26;
    out.gazeReason = 'pose';
    if (p >= 1) out.nextPose = 'pounce';
  },

  // 20b: 扑中段（清晰真侧面腾空前扑，零重影）
  pounce(ctx, out) {
    const p = clamp(ctx.poseTime / 0.52, 0, 1);
    const air = Math.sin(p * Math.PI);
    const fwdEase = Math.sin(p * Math.PI * 0.5);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const fwd = ribbonSide > 0 ? -1 : 1;
    const worldFwd = ctx.facing < 0 ? -1 : 1;

    out.turn = 0.88;
    out.showFarArm = true;
    out.farLegFaceFwd = true;
    out.root.x = lerp(-worldFwd * 12, worldFwd * 34, fwdEase);
    out.root.y = lerp(14, 0, clamp(p / 0.16, 0, 1)) - air * 44;
    out.root.rot = fwd * lerp(18, 30, p);
    out.root.scaleX = 1 - air * 0.06;
    out.root.scaleY = 1 + air * 0.12;
    out.shadow.scaleX = 1 - air * 0.48;
    out.shadow.opacity = 0.2 * (1 - air * 0.6);

    out.body.rot = fwd * lerp(6, 10, p);
    out.face.x = fwd * 3;

    if (ribbonSide >= 0) {
      out.armLInFront = true;
      out.armL.rot = 64 + 18 * air;
      out.armL.x = -6;
      out.armL.y = -4;
      out.armR.rot = 176 + 12 * air;
      out.armR.x = -14;
    } else {
      out.armRInFront = true;
      out.armR.rot = -64 - 18 * air;
      out.armR.x = 6;
      out.armR.y = -4;
      out.armL.rot = -176 - 12 * air;
      out.armL.x = 14;
    }

    out.legL.y = -10 * air;
    out.legR.y = -10 * air;
    out.legL.rot = -fwd * 38 * air;
    out.legR.rot = -fwd * 24 * air;

    out.mouthOverride = 'happy';
    out.windX = ribbonSide * 860;
    out.windY = Math.cos(p * Math.PI) * 320;
    out.gazeOverrideX = worldFwd * 90;
    out.gazeOverrideY = lerp(-6, 36, p);
    out.gazeReason = 'pose';
    if (p >= 1) out.nextPose = 'pounce_exit';
  },

  // 20c: 扑退出（清晰 3/4 趴地按爪，不沉穿地面线，再轻快起立回站立）
  pounce_exit(ctx, out) {
    const p = clamp(ctx.poseTime / 1.38, 0, 1);
    const landCurve = clamp(p / 0.16, 0, 1);
    const pressPulse = Math.sin(clamp((p - 0.04) / 0.2, 0, 1) * Math.PI);
    const returnPhase = clamp((p - 0.72) / 0.28, 0, 1);
    const easeBack = 1 - Math.pow(1 - returnPhase, 2);
    const holdWeight = Math.sin(landCurve * Math.PI * 0.5) * (1 - easeBack);
    const pat = Math.sin(clamp((p - 0.2) / 0.5, 0, 1) * Math.PI * 2) * (1 - returnPhase);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const fwd = ribbonSide > 0 ? -1 : 1;
    const worldFwd = ctx.facing < 0 ? -1 : 1;
    const hopLift = Math.sin(returnPhase * Math.PI) * 4;

    out.turn = lerp(0.46, 0, easeBack);
    out.showFarArm = p < 0.72;
    out.farLegFaceFwd = p < 0.72;
    out.root.x = lerp(worldFwd * 34, 0, easeBack);
    out.root.y = lerp(0, 8, Math.sin(landCurve * Math.PI * 0.5)) * (1 - easeBack) + pressPulse * 2 - hopLift;
    out.root.rot = lerp(lerp(28, 16, landCurve) * fwd, 0, easeBack) + fwd * pat * 1.6;
    out.root.scaleX = (1 + holdWeight * 0.08) * (1 - easeBack * 0.02);
    out.root.scaleY = (1 - holdWeight * 0.1) * (1 + easeBack * 0.02);
    out.shadow.scaleX = 1 + holdWeight * 0.28;

    out.legL.y = -14 * holdWeight - hopLift * 0.25;
    out.legR.y = -12 * holdWeight - hopLift * 0.25;
    out.legL.rot = -fwd * 28 * holdWeight;
    out.legR.rot = -fwd * 18 * holdWeight;

    out.body.rot = lerp(fwd * 8, 0, easeBack) + fwd * pat * 3.0;
    out.face.y = 3.0 * holdWeight;
    out.face.x = fwd * 3 * holdWeight;

    if (ribbonSide >= 0) {
      out.armLInFront = p < 0.75;
      out.armL.rot = lerp(48, 0, easeBack) + pat * 9;
      out.armL.x = lerp(2, 0, easeBack);
      out.armR.rot = lerp(168, 0, easeBack);
      out.armR.x = lerp(-14, 0, easeBack);
    } else {
      out.armRInFront = p < 0.75;
      out.armR.rot = lerp(-48, 0, easeBack) - pat * 9;
      out.armR.x = lerp(-2, 0, easeBack);
      out.armL.rot = lerp(-168, 0, easeBack);
      out.armL.x = lerp(14, 0, easeBack);
    }

    if (p < 0.82) out.mouthOverride = 'cat';
    if (p < 0.76) {
      out.gazeOverrideX = worldFwd * 78;
      out.gazeOverrideY = 38;
      out.gazeReason = 'pose';
    }
    out.windX = ribbonSide * (pressPulse * 240 + pat * 160);
    out.windY = pressPulse * 210 - pat * 60;
    if (p >= 1) out.nextPose = 'stand';
  },

  // 21a: 侧身贴边攀爬（双手交替向前探抓墙边 + 双膝蹬墙上爬）
  climb_edge(ctx, out) {
    const phase = ctx.climbPhase ?? ctx.time * 6.4;
    const s = Math.sin(phase);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const fwd = ribbonSide > 0 ? -1 : 1;
    const isDown = ctx.externalVy > 10;

    out.turn = 0.8;
    out.showFarArm = true;
    out.farLegFaceFwd = true;
    out.root.y = -4 - Math.abs(s) * 4;
    out.root.rot = fwd * 6 + s * 2.8;
    out.shadow.scaleX = 0.56;
    out.shadow.opacity = 0.08;

    out.body.rot = fwd * 4 - s * 4;
    out.face.x = fwd * 3;

    if (ribbonSide >= 0) {
      out.armL.rot = 90 + s * 22;
      out.armL.x = -5;
      out.armL.y = -4 - Math.max(0, s) * 8;
      out.armR.rot = 140 - s * 18;
      out.armR.x = -24;
      out.armR.y = -16 - Math.max(0, -s) * 8;
    } else {
      out.armR.rot = -90 - s * 22;
      out.armR.x = 5;
      out.armR.y = -4 - Math.max(0, s) * 8;
      out.armL.rot = -140 + s * 18;
      out.armL.x = 24;
      out.armL.y = -16 - Math.max(0, -s) * 8;
    }

    const liftL = Math.max(0, -s);
    const liftR = Math.max(0, s);
    out.legL.rot = -fwd * (32 + liftL * 24);
    out.legL.y = -6 - liftL * 8;
    out.legR.rot = -fwd * (32 + liftR * 24);
    out.legR.y = -6 - liftR * 8;

    out.windX = ribbonSide * 30;
    out.windY = isDown ? -110 : 170;
    out.gazeOverrideX = ctx.facing * 36;
    out.gazeOverrideY = isDown ? 58 : -58;
    out.gazeReason = 'pose';
  },

  // 21b: 攀爬停顿/挂壁观望（双手一上一下稳抓墙边观望）
  climb_hold(ctx, out) {
    const breath = Math.sin(ctx.time * 2.2);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const fwd = ribbonSide > 0 ? -1 : 1;

    out.turn = 0.8;
    out.showFarArm = true;
    out.farLegFaceFwd = true;
    out.root.y = -4 + breath * 1.5;
    out.root.rot = fwd * 6;
    out.shadow.scaleX = 0.54;
    out.shadow.opacity = 0.08;

    out.body.rot = fwd * 4 - breath * 1.2;
    out.face.x = fwd * 3;

    if (ribbonSide >= 0) {
      out.armL.rot = 88 + breath * 3;
      out.armL.x = -5;
      out.armL.y = -3;
      out.armR.rot = 138;
      out.armR.x = -24;
      out.armR.y = -16;
    } else {
      out.armR.rot = -88 - breath * 3;
      out.armR.x = 5;
      out.armR.y = -3;
      out.armL.rot = -138;
      out.armL.x = 24;
      out.armL.y = -16;
    }

    out.legL.rot = -fwd * 34;
    out.legL.y = -8;
    out.legR.rot = -fwd * 42;
    out.legR.y = -11;

    out.windX = ribbonSide * 24;
    out.windY = 30;
    out.gazeOverrideX = ctx.facing * 30;
    out.gazeOverrideY = -12 + Math.sin(ctx.time * 1.2) * 20;
    out.gazeReason = 'pose';
  },

  // 21c: 翻身上台（撑手提膝干净利落落台上立）
  climb_crest(ctx, out) {
    const p = clamp(ctx.poseTime / 0.4, 0, 1);
    const ease = 1 - Math.pow(1 - p, 2);
    const lift = Math.sin(p * Math.PI);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const fwd = ribbonSide > 0 ? -1 : 1;

    out.turn = lerp(0.86, 0.08, ease);
    out.root.y = lerp(-5, 0, ease) - lift * 12;
    out.root.rot = lerp(fwd * 14, 0, ease);
    out.root.scaleX = 1 + lift * 0.06;
    out.root.scaleY = 1 - lift * 0.05;
    out.shadow.scaleX = lerp(0.56, 1, ease);
    out.shadow.opacity = lerp(0.09, 0.2, ease);

    out.body.rot = lerp(fwd * 8, 0, ease);
    out.legL.y = lerp(-16, 0, ease);
    out.legR.y = lerp(-16, 0, ease);
    out.legL.rot = lerp(-fwd * 20, 0, ease);
    out.legR.rot = lerp(-fwd * 14, 0, ease);

    if (ribbonSide >= 0) {
      out.armL.rot = lerp(-18, 0, ease);
      out.armR.rot = lerp(18, 0, ease);
    } else {
      out.armR.rot = lerp(18, 0, ease);
      out.armL.rot = lerp(-18, 0, ease);
    }

    out.windY = lift * 180;
    if (p >= 1) out.nextPose = 'stand';
  },

  // 22: 隐私捂眼（侧转背对敏感区 + 平静闭眼 + 双手对称抬起挡住视线）
  cover_eyes(ctx, out) {
    const t = ctx.time;
    const p = clamp(ctx.poseTime / 0.26, 0, 1);
    const raise = 1 - Math.pow(1 - p, 2);
    const breath = Math.sin(t * 2.2);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const fwd = ribbonSide > 0 ? -1 : 1;

    out.turn = lerp(0, 0.28, raise);
    out.root.y = 3 * raise + breath * 0.9;
    out.root.scaleX = 1 + 0.015 * raise;
    out.root.scaleY = 1 - 0.025 * raise + breath * 0.006;
    out.shadow.scaleX = 0.96;
    out.shadow.opacity = 0.22;

    out.armLInFront = true;
    out.armRInFront = true;
    out.showFarArm = true;
    out.suppressEyes = true;
    out.suppressedEyeStyle = 'closed_sleepy';
    out.mouthOverride = 'thinking';

    out.body.rot = -fwd * (3.2 * raise);
    out.face.x = fwd * 1.5 * raise;
    out.face.y = 1.5 * raise;

    out.armL.rot = lerp(0, 152, raise) + breath * 1.0;
    out.armL.x = lerp(0, 10 + fwd * 2, raise);
    out.armL.y = lerp(0, 1, raise) + breath * 0.5;

    out.armR.rot = lerp(0, -152, raise) - breath * 1.0;
    out.armR.x = lerp(0, -10 + fwd * 2, raise);
    out.armR.y = lerp(0, 1, raise) + breath * 0.5;

    out.legL.rot = lerp(0, 3, raise);
    out.legR.rot = lerp(0, -3, raise);
    out.windX = ribbonSide * 20;
    out.windY = -6;
  },
  // 22a: 施法蓄力（动作解读：聚力——身体微后仰、双臂回收、丝带被气流扬起，约 0.5s）
  cast_enter(ctx, out) {
    const p = clamp(ctx.poseTime / 0.5, 0, 1);
    const c = 1 - Math.pow(1 - p, 2);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const fwd = ribbonSide > 0 ? -1 : 1;
    const worldFwd = ctx.facing < 0 ? -1 : 1;
    const tremble = Math.sin(p * Math.PI * 6) * c * (1 - p) * 1.6;

    out.turn = lerp(0, 0.34, c);
    out.showFarArm = true;
    out.root.x = -worldFwd * 7 * c;
    out.root.y = 5 * c;
    out.root.rot = -fwd * 7 * c + tremble;
    out.root.scaleX = 1 + 0.03 * c;
    out.root.scaleY = 1 - 0.045 * c;
    out.shadow.scaleX = 1 + 0.12 * c;
    out.body.rot = -fwd * 4 * c;
    out.face.y = -2 * c;
    out.legL.rot = -fwd * 14 * c;
    out.legR.rot = -fwd * 9 * c;
    out.legL.y = -4 * c;
    out.legR.y = -3 * c;
    out.armLInFront = true;
    out.armRInFront = true;
    out.armL.rot = lerp(0, -58, c);
    out.armL.x = -5 * c;
    out.armL.y = 3 * c;
    out.armR.rot = lerp(0, 58, c);
    out.armR.x = 5 * c;
    out.armR.y = 3 * c;
    out.windX = ribbonSide * 160 * c;
    out.windY = -520 * c;
    out.gazeOverrideX = worldFwd * 84;
    out.gazeOverrideY = -6;
    out.gazeReason = 'pose';
    applyCastVariant('enter', p, ctx, out);
    if (p >= 1) out.nextPose = 'cast';
  },

  // 22b: 施法释放（动作解读：放出——前倾推出、双臂向前送出；带 holdMs 时
  // 停留在释放姿态陪互动主体播完，变体动作以约 1.1s 周期轻轻循环）
  cast(ctx, out) {
    const holdSec = clamp(((ctx.castPose && ctx.castPose.holdMs) || 0) / 1000, 0, 6);
    const dur = Math.max(0.55, holdSec);
    const p = clamp(ctx.poseTime / 0.55, 0, 1);
    const variantP = holdSec > 0.55 ? (ctx.poseTime % 1.15) / 1.15 : p;
    const push = Math.sin(clamp(p / 0.42, 0, 1) * Math.PI * 0.5);
    const hold = 1 - clamp((p - 0.55) / 0.45, 0, 1) * 0.35;
    const k = push * hold;
    const ribbonSide = ctx.ribbonSide ?? 1;
    const fwd = ribbonSide > 0 ? -1 : 1;
    const worldFwd = ctx.facing < 0 ? -1 : 1;

    out.turn = lerp(0.34, 0.5, k);
    out.showFarArm = true;
    out.root.x = lerp(-worldFwd * 7, worldFwd * 12, k);
    out.root.y = lerp(5, -3, k);
    out.root.rot = fwd * lerp(-7, 11, k);
    out.root.scaleX = 1 - 0.025 * k;
    out.root.scaleY = 1 + 0.04 * k;
    out.shadow.scaleX = 1.12 - 0.14 * k;
    out.body.rot = fwd * lerp(-4, 6, k);
    out.face.x = fwd * 2.5 * k;
    out.legL.rot = fwd * 16 * k;
    out.legR.rot = fwd * 8 * k;
    out.armLInFront = true;
    out.armRInFront = true;
    if (ribbonSide >= 0) {
      out.armL.rot = lerp(-58, 96, k);
      out.armL.x = lerp(-5, -9, k);
      out.armL.y = lerp(3, -6, k);
      out.armR.rot = lerp(58, 74, k);
      out.armR.x = lerp(5, -4, k);
      out.armR.y = lerp(3, -3, k);
    } else {
      out.armR.rot = lerp(58, -96, k);
      out.armR.x = lerp(5, 9, k);
      out.armR.y = lerp(3, -6, k);
      out.armL.rot = lerp(-58, -74, k);
      out.armL.x = lerp(-5, 4, k);
      out.armL.y = lerp(3, -3, k);
    }
    out.windX = ribbonSide * lerp(160, 620, k);
    out.windY = lerp(-520, -140, k);
    out.gazeOverrideX = worldFwd * 90;
    out.gazeOverrideY = 2;
    out.gazeReason = 'pose';
    applyCastVariant('cast', variantP, ctx, out);
    if (ctx.poseTime >= dur) out.nextPose = 'cast_exit';
  },

  // 22c: 施法收势（动作解读：收势——缓缓收回双臂、丝带落回，回到站立）
  cast_exit(ctx, out) {
    const p = clamp(ctx.poseTime / 0.5, 0, 1);
    const ease = 1 - Math.pow(1 - p, 2);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const fwd = ribbonSide > 0 ? -1 : 1;
    const worldFwd = ctx.facing < 0 ? -1 : 1;
    const settle = Math.sin(p * Math.PI) * 2.2;

    out.turn = lerp(0.5, 0, ease);
    out.root.x = lerp(worldFwd * 12, 0, ease);
    out.root.y = lerp(-3, 0, ease) + settle * 0.4;
    out.root.rot = fwd * lerp(11, 0, ease);
    out.root.scaleX = lerp(0.975, 1, ease);
    out.root.scaleY = lerp(1.04, 1, ease);
    out.body.rot = fwd * lerp(6, 0, ease);
    out.armLInFront = p < 0.7;
    out.armRInFront = p < 0.7;
    out.armL.rot = lerp(ribbonSide >= 0 ? 96 : -74, 0, ease);
    out.armR.rot = lerp(ribbonSide >= 0 ? 74 : -96, 0, ease);
    out.legL.rot = fwd * lerp(16, 0, ease);
    out.legR.rot = fwd * lerp(8, 0, ease);
    out.windX = ribbonSide * lerp(620, 60, ease);
    out.windY = lerp(-140, -20, ease);
    applyCastVariant('exit', p, ctx, out);
    if (p >= 1) out.nextPose = 'stand';
  },

};

const BUILTIN_INTERACTS = {
  // 戳身：Q 弹缩身回弹
  poke(progress, out) {
    const env = Math.sin(progress * Math.PI);
    const bounce = Math.sin(progress * Math.PI * 2.5) * (1 - progress);
    out.root.scaleX += bounce * 0.16;
    out.root.scaleY -= bounce * 0.16;
    out.root.y -= env * 6;
    out.body.rot += bounce * 9;
    out.armL.rot -= env * 28;
    out.armR.rot += env * 28;
  },
  // 摸头：温顺微压头 + 满足轻晃
  pet(progress, out) {
    const press = Math.sin(progress * Math.PI);
    const wiggle = Math.sin(progress * Math.PI * 4) * (1 - progress * 0.45);
    out.root.y += press * 5;
    out.root.scaleX += press * 0.08;
    out.root.scaleY -= press * 0.09;
    out.body.rot += wiggle * 7;
    out.armL.rot += press * 18;
    out.armR.rot -= press * 18;
  },
};

// ===== packages/puppet/src/core.js =====
/**
 * 通用木偶引擎核心（Core）
 * - 动作库（姿态 + 睡眠三段自动衔接 + 落地冲击力度）
 * - 播放速度倍率与暂停控制
 * - 手动 turn 覆盖、腮红覆盖、眨眼速度切换、丝带物理热调
 * - 事件监听与实时状态遥测
 */



function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function createEmptyPose() {
  return {
    root: { x: 0, y: 0, rot: 0, scaleX: 1, scaleY: 1 },
    shadow: { scaleX: 1, opacity: 0.2 },
    body: { x: 0, y: 0, rot: 0, scaleX: 1, scaleY: 1 },
    legL: { x: 0, y: 0, rot: 0, scaleY: 1 },
    legR: { x: 0, y: 0, rot: 0, scaleY: 1 },
    armL: { x: 0, y: 0, rot: 0 },
    armR: { x: 0, y: 0, rot: 0 },
    face: { x: 0, y: 0, rot: 0 },
    clip: { x: 0, y: 0, rot: 0 },
    turn: 0,
    clipGlow: 0,
    armLInFront: null,
    armRInFront: null,
    showFarArm: false,
    farLegFaceFwd: false,
    windX: 0,
    windY: 0,
    gravityScale: 1,
    chainRestScale: 1,
    suppressEyes: false,
    suppressedEyeStyle: 'closed_sleepy',
    nextPose: null,
    mouthOverride: null,
    gazeOverrideX: null,
    gazeOverrideY: null,
    gazeReason: null,
  };
}

const THREE_STAGE_POSES = {
  sleep: { enter: 'sleep_enter', exit: 'sleep_wake' },
  groom: { enter: 'groom_enter', exit: 'groom_exit' },
  eat: { enter: 'eat_enter', exit: 'eat_exit' },
  bounce: { enter: 'bounce_enter', exit: 'bounce_exit' },
  pounce: { enter: 'pounce_enter', exit: 'pounce_exit' },
  cast: { enter: 'cast_enter', exit: 'cast_exit' },
};

class PetPuppetEngine {
  constructor(container, renderer, petPack) {
    this.container = container;
    this.renderer = renderer;

    // 可扩展注册表
    this.poseRegistry = new Map();
    this.poseIndexMap = [];
    this.poseMeta = new Map();
    this.expressionRegistry = new Map();
    this.expressionIndexMap = [];
    this.interactRegistry = new Map();

    // 注册全套内置姿态
    Object.entries(BUILTIN_POSES).forEach(([name, fn], idx) => {
      const k = `pose.${name}`;
      this.registerPose(name, fn, idx, pawgeI18n.has('puppet', k) ? pawgeI18n.t('puppet', k) : name);
    });
    this.registerInteract('poke', BUILTIN_INTERACTS.poke, 0.42);
    this.registerInteract('pet', BUILTIN_INTERACTS.pet, 0.65);

    // 状态机输入
    this.inputs = {
      pose: 'stand',
      speed: 0,
      facing: 1,
      expression: 'neutral',
      lookX: 0,
      lookY: 0,
      externalVx: 0,
      externalVy: 0,
      manualTurn: null,       // null=自动跟随姿态；0~1=手动锁定 2.5D 角度
      blushOverride: null,    // null=跟随表情；0~1=手动独立覆盖腮红浓度
      landingImpact: 55,      // 0~100 落地冲击力度
      ambientWindX: 0,        // 外部环境风力（-600 ~ +600）
      debugOverlay: false,    // 骨骼/枢轴/边界调试模式
      backdropMode: 'light',  // 'light' | 'dark'（深色网页自动开启柔和微光轮廓）
      gazeMode: 'auto',
      castPose: null,       // SkillDef.castPose 变体（{variant, amplitude, wind}），施法三段叠加       // 'auto'（动作优先：走路看前/阅读扫行，空闲再跟鼠标）| 'manual'（强制使用外部视线）
    };

    // 播放控制
    this.timeScale = 1;
    this.paused = false;

    // 内部计时与弹簧
    this.time = 0;
    this.poseTime = 0;
    this.walkPhase = 0;
    this.climbPhase = 0;
    this.facingSpring = new SpringValue(1, 220, 20);
    this.lookXSpring = new SpringValue(0, 140, 18);
    this.lookYSpring = new SpringValue(0, 140, 18);
    this.gazeOutX = new SpringValue(0, 160, 20);
    this.gazeOutY = new SpringValue(0, 160, 20);
    this.clipRotSpring = new SpringValue(0, 160, 10);
    this.mouthPopSpring = new SpringValue(1, 320, 18);
    this._lastMouth = 'smile';
    this.prevRootY = 0;

    this.currentPose = createEmptyPose();
    // 表情平滑插值缓冲（消除切表情时的生硬跳变）
    this.currentExpr = {
      upperLid: 0,
      lowerLid: 0,
      browY: 0,
      browRot: 0,
      eyeScale: 1,
      pupilScale: 1,
      blush: 0,
      pupilOffsetX: 0,
      pupilOffsetY: 0,
    };

    // 眨眼状态（支持快/慢眨与双眨队列）
    this.blinkTimer = 0;
    this.blinkDuration = 0.15;
    this.pendingBlinks = 0;
    this.pendingBlinkGap = 0;

    this.activeInteract = null;
    this.chains = new Map();
    this.eventListeners = new Set();

    // 实时遥测快照（供状态栏读数）
    this.telemetry = {
      pose: 'stand',
      speed: 0,
      facing: 1,
      expression: 'neutral',
      turn: 0,
      eyesSuppressed: false,
      gazeSource: 'mouse',
      fps: 60,
    };
    this._fpsFrames = 0;
    this._fpsAccum = 0;

    this.petPack = null;
    if (petPack) {
      this.loadPet(petPack);
    }

    this._rafId = null;
    this._lastTs = 0;
    this._running = false;
  }

  /* ==================== 事件日志订阅 ==================== */

  onEvent(callback) {
    this.eventListeners.add(callback);
    return () => this.eventListeners.delete(callback);
  }

  _emit(layer, action, detail = '') {
    const evt = { ts: new Date(), layer, action, detail };
    for (const cb of this.eventListeners) {
      try { cb(evt); } catch (_) {}
    }
  }

  /* ==================== 可扩展注册 API ==================== */

  registerPose(name, updaterFn, index, label) {
    this.poseRegistry.set(name, updaterFn);
    if (label || !this.poseMeta.has(name)) {
      this.poseMeta.set(name, { label: label ?? name });
    }
    if (typeof index === 'number') {
      this.poseIndexMap[index] = name;
    } else if (!this.poseIndexMap.includes(name)) {
      this.poseIndexMap.push(name);
    }
    return this;
  }

  registerExpression(name, config, index) {
    this.expressionRegistry.set(name, {
      suppressEyes: false,
      upperLid: 0,
      lowerLid: 0,
      browY: 0,
      browRot: 0,
      eyeScale: 1,
      pupilScale: 1,
      blush: 0,
      mouth: 'smile',
      eyeStyle: 'open',
      ...config,
    });
    if (typeof index === 'number') {
      this.expressionIndexMap[index] = name;
    } else if (!this.expressionIndexMap.includes(name)) {
      this.expressionIndexMap.push(name);
    }
    return this;
  }

  registerInteract(name, updaterFn, duration = 0.5) {
    this.interactRegistry.set(name, { updaterFn, duration });
    return this;
  }

  loadPet(petPack) {
    this.petPack = petPack;

    if (petPack.expressions) {
      if (Array.isArray(petPack.expressions)) {
        petPack.expressions.forEach((expr, idx) => {
          this.registerExpression(expr.name, expr, idx);
        });
      } else {
        Object.entries(petPack.expressions).forEach(([name, cfg]) => {
          this.registerExpression(name, cfg, cfg.index);
        });
      }
    }
    if (petPack.poses) {
      Object.entries(petPack.poses).forEach(([name, fn]) => this.registerPose(name, fn));
    }
    if (petPack.interacts) {
      Object.entries(petPack.interacts).forEach(([name, def]) => {
        this.registerInteract(name, def.updaterFn ?? def, def.duration ?? 0.5);
      });
    }

    this.chains.clear();
    if (petPack.chains) {
      const initPose = createEmptyPose();
      for (const [chainId, chainCfg] of Object.entries(petPack.chains)) {
        const chain = new PhysicsChain(chainCfg);
        const anchor = this._computeChainAnchor(chainCfg, initPose);
        chain.reset(anchor.x, anchor.y);
        this.chains.set(chainId, { chain, config: { ...chainCfg } });
      }
    }

    this.renderer.mount(this.container, petPack);
    // 首帧立即同步求解并渲染，杜绝挂载瞬间未定位闪烁
    this.step(0);
    const packName = pawgeI18n.getLocale().startsWith('zh') ? (petPack.name ?? petPack.id) : petPack.id;
    this._emit('System', 'loadPet', pawgeI18n.t('puppet', 'log.loadPet', { name: packName }));
    return this;
  }

  /* ==================== 大脑控制与调试接口 ==================== */

  setPose(poseOrIndex, opts = {}) {
    let name = typeof poseOrIndex === 'number' ? this.poseIndexMap[poseOrIndex] : poseOrIndex;
    if (!name || !this.poseRegistry.has(name)) return this;

    // 三段式动作（进入 → 循环 → 退出）自动衔接：除非传 immediate，否则自动经 enter/exit 过渡
    if (!opts.immediate) {
      const enterRule = THREE_STAGE_POSES[name];
      if (enterRule && this.inputs.pose !== name && this.inputs.pose !== enterRule.enter) {
        if (this.poseRegistry.has(enterRule.enter)) {
          name = enterRule.enter;
        }
      } else if (name === 'stand') {
        for (const [mainName, rule] of Object.entries(THREE_STAGE_POSES)) {
          if (this.inputs.pose === mainName || this.inputs.pose === rule.enter) {
            if (this.poseRegistry.has(rule.exit)) {
              name = rule.exit;
            }
            break;
          }
        }
      }
    }

    const changed = this.inputs.pose !== name;
    this.inputs.pose = name;
    this.poseTime = 0;
    if (changed) {
      const k = `pose.${name}`;
      const metaLabel = pawgeI18n.has('puppet', k) ? pawgeI18n.t('puppet', k) : (this.poseMeta.get(name)?.label ?? name);
      this._emit('Body', 'setPose', pawgeI18n.t('puppet', 'log.setPose', { name, label: metaLabel }));
    }
    if (this.paused) this.step(0);
    return this;
  }

  /** 设置施法姿态变体（SkillDef.castPose）；传 null 清除，回到基础 cast 姿态 */
  setCastPose(castPose) {
    this.inputs.castPose = castPose && castPose.variant
      ? {
        variant: String(castPose.variant),
        amplitude: clamp(Number(castPose.amplitude ?? 1) || 0, 0, 1.5),
        wind: clamp(Number(castPose.wind ?? 1) || 0, -2, 2),
        // 保持时长：页面互动播数秒时 cast 段停留到主体完成再收势
        holdMs: clamp(Number(castPose.holdMs) || 0, 0, 6000),
      }
      : null;
    return this;
  }

  /** 语义化快捷接口：平滑躺下进入睡眠 */
  sleep() {
    return this.setPose('sleep');
  }

  /** 语义化快捷接口：从睡眠平滑伸懒腰醒来 */
  wake() {
    if (this.inputs.pose === 'sleep' || this.inputs.pose === 'sleep_enter') {
      return this.setPose('stand');
    }
    return this.setPose('sleep_wake');
  }

  /** 获取当前完整输入与运行状态快照（供外部主程序读取） */
  getState() {
    return {
      petId: this.petPack?.id ?? null,
      pose: this.inputs.pose,
      speed: this.inputs.speed,
      facing: this.inputs.facing,
      expression: this.inputs.expression,
      lookX: this.inputs.lookX,
      lookY: this.inputs.lookY,
      gazeMode: this.inputs.gazeMode,
      backdropMode: this.inputs.backdropMode,
      castPose: this.inputs.castPose ? this.inputs.castPose.variant : null,
      paused: this.paused,
      timeScale: this.timeScale,
    };
  }

  setSpeed(speed) {
    this.inputs.speed = clamp(Number(speed) || 0, 0, 100);
    return this;
  }

  setFacing(facing) {
    const dir = facing < 0 ? -1 : 1;
    if (dir !== this.inputs.facing) {
      this.inputs.facing = dir;
      this.facingSpring.target = dir;
      this._emit('Body', 'setFacing', pawgeI18n.t('puppet', dir > 0 ? 'log.facingRight' : 'log.facingLeft'));
    }
    return this;
  }

  setManualTurn(turnOrNull) {
    this.inputs.manualTurn = turnOrNull === null || turnOrNull === undefined ? null : clamp(Number(turnOrNull), 0, 1);
    return this;
  }

  setLandingImpact(impact) {
    this.inputs.landingImpact = clamp(Number(impact) || 0, 0, 100);
    return this;
  }

  triggerLand(impact) {
    if (impact !== undefined) this.setLandingImpact(impact);
    this.setPose('land');
    this._emit('Body', 'triggerLand', pawgeI18n.t('puppet', 'log.triggerLand', { impact: Math.round(this.inputs.landingImpact) }));
    return this;
  }

  setExpression(exprOrIndex) {
    const name = typeof exprOrIndex === 'number' ? this.expressionIndexMap[exprOrIndex] : exprOrIndex;
    if (name && this.expressionRegistry.has(name)) {
      const changed = this.inputs.expression !== name;
      this.inputs.expression = name;
      if (changed) {
        const cfg = this.expressionRegistry.get(name);
        const exprLabel = pawgeI18n.getLocale().startsWith('zh') ? (cfg?.label ?? name) : name;
        const suffix = cfg?.suppressEyes ? pawgeI18n.t('puppet', 'log.eyesSuppressedSuffix') : '';
        this._emit('Expression', 'setExpression', pawgeI18n.t('puppet', 'log.setExpression', { name: exprLabel, suffix }));
      }
      if (this.paused) this.step(0);
    }
    return this;
  }

  setBlushOverride(valOrNull) {
    this.inputs.blushOverride = valOrNull === null || valOrNull === undefined ? null : clamp(Number(valOrNull), 0, 1);
    return this;
  }

  setLook(x, y) {
    this.inputs.lookX = clamp(Number(x) || 0, -100, 100);
    this.inputs.lookY = clamp(Number(y) || 0, -100, 100);
    this.lookXSpring.target = this.inputs.lookX;
    this.lookYSpring.target = this.inputs.lookY;
    return this;
  }

  setBlinkSpeed(modeOrSeconds) {
    if (modeOrSeconds === 'fast') this.blinkDuration = 0.11;
    else if (modeOrSeconds === 'slow') this.blinkDuration = 0.28;
    else if (modeOrSeconds === 'normal') this.blinkDuration = 0.16;
    else if (typeof modeOrSeconds === 'number') this.blinkDuration = clamp(modeOrSeconds, 0.06, 0.5);
    return this;
  }

  triggerBlink() {
    const exprCfg = this.getExpressionConfig();
    if (this.currentPose.suppressEyes || exprCfg.suppressEyes) {
      this._emit('Eyes', 'blinkIgnored', pawgeI18n.t('puppet', 'log.blinkSkipped'));
      return this;
    }
    this.blinkTimer = this.blinkDuration;
    this._emit('Eyes', 'triggerBlink', pawgeI18n.t('puppet', 'log.triggerBlink', { ms: Math.round(this.blinkDuration * 1000) }));
    return this;
  }

  triggerDoubleBlink() {
    const exprCfg = this.getExpressionConfig();
    if (this.currentPose.suppressEyes || exprCfg.suppressEyes) {
      this._emit('Eyes', 'blinkIgnored', pawgeI18n.t('puppet', 'log.doubleBlinkSkipped'));
      return this;
    }
    this.blinkTimer = this.blinkDuration;
    this.pendingBlinks = 1;
    this.pendingBlinkGap = 0.08;
    this._emit('Eyes', 'triggerDoubleBlink', pawgeI18n.t('puppet', 'log.triggerDoubleBlink'));
    return this;
  }

  triggerInteract(type = 'poke') {
    const def = this.interactRegistry.get(type);
    if (!def) return this;
    this.activeInteract = {
      name: type,
      timer: 0,
      duration: def.duration,
      updaterFn: def.updaterFn,
    };
    this.clipRotSpring.impulse((Math.random() - 0.5) * 180);
    this._emit('Interact', type, pawgeI18n.t('puppet', 'log.interact', { ms: Math.round(def.duration * 1000) }));
    return this;
  }

  setVelocity(vx, vy) {
    this.inputs.externalVx = Number(vx) || 0;
    this.inputs.externalVy = Number(vy) || 0;
    return this;
  }

  setAmbientWind(wind) {
    this.inputs.ambientWindX = clamp(Number(wind) || 0, -900, 900);
    return this;
  }

  setPhysicsConfig(chainId, patch = {}) {
    const entry = this.chains.get(chainId);
    if (!entry) return this;
    if (patch.restStiffness !== undefined) entry.chain.restStiffness = Number(patch.restStiffness);
    if (patch.damping !== undefined) entry.chain.damping = clamp(Number(patch.damping), 0.7, 0.98);
    if (patch.gravity !== undefined) entry.chain.gravity = Number(patch.gravity);
    if (patch.waveAmp !== undefined) entry.chain.waveAmp = Number(patch.waveAmp);
    return this;
  }

  setTimeScale(scale) {
    this.timeScale = clamp(Number(scale) || 1, 0.1, 4);
    this._emit('Playback', 'setTimeScale', pawgeI18n.t('puppet', 'log.timeScale', { scale: this.timeScale }));
    return this;
  }

  setPaused(paused) {
    this.paused = Boolean(paused);
    this._emit('Playback', this.paused ? 'pause' : 'resume', pawgeI18n.t('puppet', this.paused ? 'log.paused' : 'log.resumed'));
    return this;
  }

  setDebugOverlay(enabled) {
    this.inputs.debugOverlay = Boolean(enabled);
    if (this.paused) this.step(0);
    return this;
  }

  setBackdropMode(mode) {
    this.inputs.backdropMode = mode === 'dark' ? 'dark' : 'light';
    if (this.paused) this.step(0);
    return this;
  }

  setGazeMode(mode) {
    this.inputs.gazeMode = mode === 'manual' ? 'manual' : 'auto';
    return this;
  }

  getRegisteredPoses() {
    const supported = Array.isArray(this.petPack?.supportedPoses) ? new Set(this.petPack.supportedPoses) : null;
    return this.poseIndexMap
      .map((name, index) => {
        const k = `pose.${name}`;
        return {
          index,
          name,
          label: pawgeI18n.has('puppet', k) ? pawgeI18n.t('puppet', k) : (this.poseMeta.get(name)?.label ?? name),
        };
      })
      .filter((item) => !supported || supported.has(item.name));
  }

  getChainIds() {
    return Array.from(this.chains.keys());
  }

  getRegisteredExpressions() {
    return this.expressionIndexMap.map((name, index) => ({
      index,
      name,
      label: this.expressionRegistry.get(name)?.label ?? name,
    }));
  }

  getRegisteredInteracts() {
    return Array.from(this.interactRegistry.keys());
  }

  getTelemetry() {
    return { ...this.telemetry };
  }

  getExpressionConfig() {
    return (
      this.expressionRegistry.get(this.inputs.expression) ?? {
        suppressEyes: false,
        upperLid: 0,
        lowerLid: 0,
        browY: 0,
        browRot: 0,
        eyeScale: 1,
        pupilScale: 1,
        blush: 0,
        mouth: 'smile',
        eyeStyle: 'open',
      }
    );
  }

  /* ==================== 主循环与三层状态机求解 ==================== */

  start() {
    if (this._running) return this;
    this._running = true;
    this._lastTs = performance.now();
    const tick = (now) => {
      if (!this._running) return;
      const realDt = Math.min((now - this._lastTs) / 1000, 0.05);
      this._lastTs = now;

      // 实时 FPS 统计
      this._fpsFrames += 1;
      this._fpsAccum += realDt;
      if (this._fpsAccum >= 0.4) {
        this.telemetry.fps = Math.round(this._fpsFrames / this._fpsAccum);
        this._fpsFrames = 0;
        this._fpsAccum = 0;
      }

      if (!this.paused) {
        this.step(realDt * this.timeScale);
      }
      this._rafId = requestAnimationFrame(tick);
    };
    this._rafId = requestAnimationFrame(tick);
    return this;
  }

  stop() {
    this._running = false;
    if (this._rafId != null) {
      cancelAnimationFrame(this._rafId);
      this._rafId = null;
    }
    return this;
  }

  destroy() {
    this.stop();
    this.renderer.destroy();
  }

  step(dt) {
    this.time += dt;
    this.poseTime += dt;

    const speedNorm = this.inputs.speed / 100;
    const walkFreq = lerp(0, lerp(7.5, 13.5, Math.max(0, (speedNorm - 0.5) * 2)), Math.min(1, speedNorm * 2));
    this.walkPhase += dt * walkFreq;

    const climbDir = this.inputs.externalVy > 10 ? -1 : 1;
    const climbNorm = this.inputs.speed > 0 ? speedNorm : 0.42;
    const climbFreq = lerp(4.4, 9.2, climbNorm);
    this.climbPhase += dt * climbFreq * climbDir;

    const smoothFacing = this.facingSpring.step(dt);
    const lookX = this.lookXSpring.step(dt);
    const lookY = this.lookYSpring.step(dt);

    // Layer 1: 身体层求解（按当前宠物 rig 动态计算悬挂高度，脱离具体宠物硬编码）
    const targetPose = createEmptyPose();
    const poseUpdater = this.poseRegistry.get(this.inputs.pose) ?? BUILTIN_POSES.stand;
    const bodyY = this.petPack?.rig?.bodyPivot?.y ?? -32;
    const clipY = this.petPack?.rig?.clipPivot?.y ?? -120;
    const hangHeight = Math.abs(bodyY + clipY);

    poseUpdater(
      {
        time: this.time,
        poseTime: this.poseTime,
        dt,
        speed: this.inputs.speed,
        walkPhase: this.walkPhase,
        climbPhase: this.climbPhase,
        facing: this.inputs.facing,
        ribbonSide: this.petPack?.rig?.ribbonSide ?? 1,
        hangHeight,
        landingImpact: this.inputs.landingImpact,
        externalVx: this.inputs.externalVx,
        externalVy: this.inputs.externalVy,
        castPose: this.inputs.castPose,
      },
      targetPose
    );

    // 支持单次动作（躺下/醒来/落地）播完自动无缝衔接下一姿态
    if (targetPose.nextPose && this.poseRegistry.has(targetPose.nextPose)) {
      const next = targetPose.nextPose;
      this.inputs.pose = next;
      this.poseTime = 0;
      this._emit('Body', 'autoTransition', pawgeI18n.t('puppet', 'log.autoTransition', { next }));
    }

    // 手动 turn 滑杆覆盖
    if (this.inputs.manualTurn !== null) {
      targetPose.turn = this.inputs.manualTurn;
      if (this.inputs.pose === 'stand' && this.inputs.speed <= 5) {
        const ribbonSide = this.petPack?.rig?.ribbonSide ?? 1;
        const fwd = ribbonSide > 0 ? -1 : 1;
        targetPose.armL.rot = lerp(targetPose.armL.rot, fwd < 0 ? -24 : 10, targetPose.turn);
        targetPose.armR.rot = lerp(targetPose.armR.rot, fwd > 0 ? 24 : -10, targetPose.turn);
      }
    }

    const blend = dt <= 0 ? 1 : 1 - Math.exp(-11 * dt);
    this._lerpPose(this.currentPose, targetPose, blend);
    this.currentPose.suppressEyes = targetPose.suppressEyes;
    this.currentPose.suppressedEyeStyle = targetPose.suppressedEyeStyle ?? 'closed_sleepy';
    this.currentPose.mouthOverride = targetPose.mouthOverride ?? null;
    this.currentPose.armLInFront = targetPose.armLInFront ?? null;
    this.currentPose.armRInFront = targetPose.armRInFront ?? null;
    this.currentPose.showFarArm = Boolean(targetPose.showFarArm);
    this.currentPose.farLegFaceFwd = Boolean(targetPose.farLegFaceFwd);
    this.currentPose.windX = lerp(this.currentPose.windX, targetPose.windX, blend);
    this.currentPose.windY = lerp(this.currentPose.windY, targetPose.windY, blend);
    this.currentPose.gravityScale = lerp(this.currentPose.gravityScale, targetPose.gravityScale, blend);
    this.currentPose.chainRestScale = lerp(this.currentPose.chainRestScale ?? 1, targetPose.chainRestScale ?? 1, blend);

    // 叠加即时互动
    const finalPose = this._clonePose(this.currentPose);
    if (this.activeInteract) {
      this.activeInteract.timer += dt;
      const progress = clamp(this.activeInteract.timer / this.activeInteract.duration, 0, 1);
      this.activeInteract.updaterFn(progress, finalPose);
      if (progress >= 1) this.activeInteract = null;
    }

    // 回形针二级弹性（被拎起时回形针尽量保持竖直捏持感，反方向补偿身体摆角）
    const rootVy = dt > 0 ? (finalPose.root.y - this.prevRootY) / Math.max(dt, 0.008) : 0;
    this.prevRootY = finalPose.root.y;
    const isDragging = this.inputs.pose === 'drag';
    this.clipRotSpring.target = isDragging
      ? clamp(-finalPose.root.rot * 0.72, -22, 22)
      : clamp(finalPose.body.rot * 0.35 - rootVy * 0.05, -18, 18);
    finalPose.clip.rot = this.clipRotSpring.step(dt) + (this.currentPose.clip.rot || 0);

    // Layer 2: 表情层（带 130ms 平滑插值 + 嘴型切换 Q 弹微缩放，告别生硬跳帧）
    const targetExpr = { ...this.getExpressionConfig() };
    if (this.inputs.blushOverride !== null) {
      targetExpr.blush = this.inputs.blushOverride;
      targetExpr._blushForced = true;
    }
    const exprBlend = dt <= 0 ? 1 : 1 - Math.exp(-15 * dt);
    for (const k of ['upperLid', 'lowerLid', 'browY', 'browRot', 'eyeScale', 'pupilScale', 'blush', 'pupilOffsetX', 'pupilOffsetY']) {
      this.currentExpr[k] = lerp(this.currentExpr[k], targetExpr[k] ?? (k.includes('Scale') ? 1 : 0), exprBlend);
    }
    const exprCfg = { ...targetExpr, ...this.currentExpr };

    const activeMouthKey = finalPose.suppressEyes
      ? (finalPose.mouthOverride ?? 'smile')
      : (finalPose.mouthOverride ?? exprCfg.mouth ?? 'smile');
    if (activeMouthKey !== this._lastMouth) {
      this._lastMouth = activeMouthKey;
      this.mouthPopSpring.impulse(2.8);
    }
    const mouthPop = clamp(this.mouthPopSpring.step(dt), 0.86, 1.18);

    // Layer 3: 眼睛层（防冲突抑制 + 双眨调度 + 动作眼神联动）
    const eyesSuppressed = Boolean(finalPose.suppressEyes || exprCfg.suppressEyes);
    let blinkScaleY = 1;
    if (!eyesSuppressed) {
      if (this.blinkTimer > 0) {
        this.blinkTimer = Math.max(0, this.blinkTimer - dt);
        const p = 1 - this.blinkTimer / this.blinkDuration;
        blinkScaleY = Math.max(0.06, 1 - Math.sin(p * Math.PI) * 0.94);
      } else if (this.pendingBlinks > 0) {
        this.pendingBlinkGap -= dt;
        if (this.pendingBlinkGap <= 0) {
          this.pendingBlinks -= 1;
          this.blinkTimer = this.blinkDuration;
        }
      }
    } else {
      this.blinkTimer = 0;
      this.pendingBlinks = 0;
    }

    const ribbonSide = this.petPack?.rig?.ribbonSide ?? 1;
    const visualFacing = ribbonSide > 0 ? -smoothFacing : smoothFacing;
    const flipSign = visualFacing < 0 ? -1 : 1;

    // 视线优先级仲裁：抑制态 > 动作内生视线（走路看前/阅读扫行/攀爬抬头）> 外部鼠标视线；manual 模式除外
    let effLookX = lookX;
    let effLookY = lookY;
    let gazeSource = 'mouse';
    if (eyesSuppressed) {
      effLookX = 0;
      effLookY = 0;
      gazeSource = 'suppressed';
    } else if (this.inputs.gazeMode !== 'manual' && (targetPose.gazeOverrideX !== null || targetPose.gazeOverrideY !== null)) {
      effLookX = targetPose.gazeOverrideX ?? 0;
      effLookY = targetPose.gazeOverrideY ?? 0;
      gazeSource = targetPose.gazeReason === 'forward' ? 'forward' : 'pose';
    } else if (this.inputs.gazeMode === 'manual') {
      gazeSource = 'manual';
    }

    this.gazeOutX.target = effLookX;
    this.gazeOutY.target = effLookY;
    const smoothLookX = dt <= 0 ? effLookX : this.gazeOutX.step(dt);
    const smoothLookY = dt <= 0 ? effLookY : this.gazeOutY.step(dt);

    const localLookX = (smoothLookX / 100) * flipSign;
    const localLookY = smoothLookY / 100;

    // 眼神微转头联动（2.5D turn 脸部透视平移已由 renderer-svg 按纸面真实宽度连续投影）
    const headLookFactor = gazeSource === 'forward' ? 0.35 : 1;
    finalPose.face.x += eyesSuppressed ? 0 : localLookX * 4.0 * headLookFactor;
    finalPose.face.y += eyesSuppressed ? 0 : localLookY * 2.8 * headLookFactor;
    finalPose.body.rot += eyesSuppressed ? 0 : localLookX * 2.2 * headLookFactor;

    // 物理链更新（融合动作风阻 + 外部环境风力滑杆 + 拖拽速度）
    const chainStates = {};
    for (const [chainId, entry] of this.chains.entries()) {
      const cfg = entry.config;
      const anchor = this._computeChainAnchor(cfg, finalPose);
      const localAmbientWind = this.inputs.ambientWindX * flipSign;
      const points = entry.chain.update(dt, anchor.x, anchor.y, {
        windX: finalPose.windX + localAmbientWind - this.inputs.externalVx * this.inputs.facing * 0.5,
        windY: finalPose.windY - this.inputs.externalVy * 0.4,
        time: this.time,
        gravityScale: finalPose.gravityScale,
        restStiffnessScale: finalPose.chainRestScale ?? 1,
        ribbonSide,
        rootRot: finalPose.root.rot,
        rootY: finalPose.root.y,
        floorY: -finalPose.root.y - 10,
        floorWorldY: Math.abs(finalPose.root.rot) > 45 ? -3 : -10,
      });
      chainStates[chainId] = points;
    }

    // 更新状态读数快照
    this.telemetry.pose = this.inputs.pose;
    this.telemetry.speed = this.inputs.speed;
    this.telemetry.facing = this.inputs.facing;
    this.telemetry.expression = this.inputs.expression;
    this.telemetry.turn = finalPose.turn;
    this.telemetry.eyesSuppressed = eyesSuppressed;
    this.telemetry.gazeSource = gazeSource;

    this.renderer.render({
      time: this.time,
      pose: finalPose,
      facing: this.inputs.facing,
      smoothFacing: Math.abs(visualFacing) < 0.08 ? (visualFacing < 0 ? -0.08 : 0.08) : visualFacing,
      expression: exprCfg,
      expressionName: this.inputs.expression,
      eyes: {
        suppressed: eyesSuppressed,
        blinkScaleY,
        lookX: eyesSuppressed ? 0 : localLookX,
        lookY: eyesSuppressed ? 0 : localLookY,
      },
      chains: chainStates,
      debugOverlay: this.inputs.debugOverlay,
      backdropMode: this.inputs.backdropMode,
      mouthPop,
    });
  }

  _computeChainAnchor(cfg, pose) {
    const pivotBody = this.petPack?.rig?.bodyPivot ?? { x: 0, y: -32 };
    const ribbonSide = this.petPack?.rig?.ribbonSide ?? 1;
    const turn = clamp(pose.turn ?? 0, 0, 1);
    const bodyWidthScale = 1 - 0.32 * Math.pow(turn, 0.92);
    const ax = (cfg.anchorX ?? 0) * (pose.body.scaleX * bodyWidthScale) + ribbonSide * turn * 1.5;
    const ay = (cfg.anchorY ?? 0) * pose.body.scaleY;

    const rad = (pose.body.rot * Math.PI) / 180;
    const cosB = Math.cos(rad);
    const sinB = Math.sin(rad);
    return {
      x: ax * cosB - ay * sinB + pivotBody.x + pose.body.x,
      y: ax * sinB + ay * cosB + pivotBody.y + pose.body.y,
    };
  }

  _lerpPose(curr, target, t) {
    const lerpObj = (a, b) => {
      for (const k of Object.keys(b)) {
        if (typeof b[k] === 'number' && typeof a[k] === 'number') {
          a[k] = lerp(a[k], b[k], t);
        }
      }
    };
    lerpObj(curr.root, target.root);
    lerpObj(curr.shadow, target.shadow);
    lerpObj(curr.body, target.body);
    lerpObj(curr.legL, target.legL);
    lerpObj(curr.legR, target.legR);
    lerpObj(curr.armL, target.armL);
    lerpObj(curr.armR, target.armR);
    lerpObj(curr.face, target.face);
    lerpObj(curr.clip, target.clip);
    curr.turn = lerp(curr.turn, target.turn, t);
    curr.clipGlow = lerp(curr.clipGlow || 0, target.clipGlow || 0, t);
  }

  _clonePose(p) {
    return {
      root: { ...p.root },
      shadow: { ...p.shadow },
      body: { ...p.body },
      legL: { ...p.legL },
      legR: { ...p.legR },
      armL: { ...p.armL },
      armR: { ...p.armR },
      face: { ...p.face },
      clip: { ...p.clip },
      turn: p.turn,
      clipGlow: p.clipGlow || 0,
      armLInFront: p.armLInFront,
      armRInFront: p.armRInFront,
      showFarArm: p.showFarArm,
      farLegFaceFwd: p.farLegFaceFwd,
      windX: p.windX,
      windY: p.windY,
      gravityScale: p.gravityScale,
      chainRestScale: p.chainRestScale,
      suppressEyes: p.suppressEyes,
      suppressedEyeStyle: p.suppressedEyeStyle,
      mouthOverride: p.mouthOverride,
    };
  }
}

// ===== packages/puppet/src/renderer-svg.js =====
/**
 * 通用木偶引擎 - 高清 SVG 矢量渲染器
 * - 支持纸张渐变质感、柔光腮红、深邃渐变高光瞳孔、金属回形针高光、顺滑曲线双面丝带
 * - 精准分层遮挡：待机时双臂永远在身体下层无穿帮，2.5D 侧身走路时近侧臂平滑切至前景
 * - 支持矢量部件 + 透明切件贴图混合渲染
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

function el(tag, attrs = {}, parent = null) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== undefined && v !== null) {
      node.setAttribute(k, String(v));
    }
  }
  if (parent) parent.appendChild(node);
  return node;
}

/**
 * 使用 Catmull-Rom 转三次贝塞尔算法生成极其顺滑、无折角的手绘感燕尾丝带
 */
function buildSmoothCurve(pts) {
  if (pts.length < 2) return '';
  let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    const c1x = p1.x + (p2.x - p0.x) / 6;
    const c1y = p1.y + (p2.y - p0.y) / 6;
    const c2x = p2.x - (p3.x - p1.x) / 6;
    const c2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C ${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d;
}

function buildRibbonPath(points, widths) {
  if (!points || points.length < 2) return { body: '', shade: '', highlight: '' };
  const n = points.length;
  const leftEdge = [];
  const rightEdge = [];

  for (let i = 0; i < n; i++) {
    const p = points[i];
    const prev = points[Math.max(0, i - 1)];
    const next = points[Math.min(n - 1, i + 1)];
    let tx = next.x - prev.x;
    let ty = next.y - prev.y;
    const len = Math.hypot(tx, ty) || 1;
    tx /= len;
    ty /= len;
    const nx = -ty;
    const ny = tx;
    const w = (widths?.[i] ?? 14) * 0.5;
    leftEdge.push({ x: p.x + nx * w, y: p.y + ny * w });
    rightEdge.push({ x: p.x - nx * w, y: p.y - ny * w });
  }

  // 燕尾尖端与深凹口
  const last = points[n - 1];
  const prevLast = points[n - 2];
  let endTx = last.x - prevLast.x;
  let endTy = last.y - prevLast.y;
  const endLen = Math.hypot(endTx, endTy) || 1;
  endTx /= endLen;
  endTy /= endLen;

  const notch = {
    x: last.x - endTx * 9.5 + endTy * 1.5,
    y: last.y - endTy * 9.5 - endTx * 1.5,
  };
  const tipL = {
    x: leftEdge[n - 1].x + endTx * 7.5,
    y: leftEdge[n - 1].y + endTy * 7.5,
  };
  const tipR = {
    x: rightEdge[n - 1].x + endTx * 2.5,
    y: rightEdge[n - 1].y + endTy * 2.5,
  };

  // 左边缘平滑 Catmull-Rom 曲线
  const leftCurvePts = [...leftEdge.slice(0, -1), tipL];
  const rightCurvePts = [tipR, ...rightEdge.slice(0, -1).reverse()];

  let body = buildSmoothCurve(leftCurvePts);
  body += ` L ${notch.x.toFixed(1)} ${notch.y.toFixed(1)}`;
  body += ` L ${tipR.x.toFixed(1)} ${tipR.y.toFixed(1)}`;
  // 拼接右边缘反向曲线（去掉开头 M）
  const rightCurve = buildSmoothCurve(rightCurvePts).replace(/^M\s+[-.\d]+\s+[-.\d]+/, '');
  body += rightCurve + ' Z';

  const shadePts = points.slice(0, -1).map((p, i) => ({
    x: p.x * 0.45 + rightEdge[i].x * 0.55,
    y: p.y * 0.45 + rightEdge[i].y * 0.55,
  }));
  // 用丝带右外边界扩边闭合构造干净的双色明暗分割区块（配合 clipPath 裁剪后完美贴合外轮廓）
  const outerShadePts = rightEdge.slice(0, -1).map((re, i) => ({
    x: points[i].x + (re.x - points[i].x) * 1.45,
    y: points[i].y + (re.y - points[i].y) * 1.45,
  }));
  const shadeArea =
    shadePts.length >= 2
      ? buildSmoothCurve(shadePts) +
        buildSmoothCurve([...outerShadePts].reverse()).replace(/^M\s+/, ' L ') +
        ' Z'
      : '';
  // 亮面高光丝带（沿左侧受光边缘）
  const hiPts = points.slice(0, -1).map((p, i) => ({
    x: p.x * 0.42 + leftEdge[i].x * 0.58,
    y: p.y * 0.42 + leftEdge[i].y * 0.58,
  }));

  return {
    body,
    shade: shadeArea,
    highlight: buildSmoothCurve(hiPts),
  };
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

class SvgPuppetRenderer {
  constructor() {
    this.container = null;
    this.petPack = null;
    this.svg = null;
    this.nodes = {};
    this._armDepth = { nearInFront: false, farInFront: false };
    this._uid = Math.random().toString(36).slice(2, 7);
  }

  mount(container, petPack) {
    this.destroy();
    this.container = container;
    this.petPack = petPack;
    this._armDepth = { nearInFront: false, farInFront: false };

    const vb = petPack.viewBox ?? { width: 260, height: 260, originX: 130, originY: 224 };
    const palette = petPack.palette;
    const rig = petPack.rig;
    const parts = petPack.parts;
    const ribbonSide = rig.ribbonSide ?? 1;
    const fwd = ribbonSide > 0 ? -1 : 1;
    const nearSide = fwd < 0 ? 'L' : 'R';

    this.svg = el('svg', {
      viewBox: `0 0 ${vb.width} ${vb.height}`,
      width: '100%',
      height: '100%',
      style: 'overflow: visible; user-select: none; display: block;',
    });

    // 定义全局渐变、物理链裁剪路径与柔光
    const defs = this._buildDefs(palette);

    const stage = el('g', { transform: `translate(${vb.originX}, ${vb.originY})` }, this.svg);

    // 0. 地面柔影（pose.shadow 数据此前从未渲染，宠物像贴纸浮着）
    this.nodes.groundShadow = el('ellipse', {
      cx: 0, cy: 5, rx: 46, ry: 8.5,
      fill: `url(#shadow-grad-${this._uid})`, opacity: 0.2,
    }, stage);

    // 1. 根节点
    this.nodes.root = el('g', {}, stage);

    // 2. 纸后层：回形针后片（同步 bodyFrame 刚体位移与旋转，但始终渲染在最底层纸后）
    this.nodes.backGroup = el('g', {}, this.nodes.root);
    this.nodes.clipBack = el('g', {}, this.nodes.backGroup);
    this._appendPart(this.nodes.clipBack, parts.clipBack, palette);

    // 3. 物理挂件链层（位于身体/双腿/手臂之后，永不遮挡脸部、躯干与同侧手臂）
    this.nodes.chainsBack = el('g', {}, this.nodes.root);
    this.nodes.chainPaths = {};
    if (petPack.chains) {
      for (const [chainId, cfg] of Object.entries(petPack.chains)) {
        const clipId = `ribbon-clip-${chainId}-${this._uid}`;
        const clipNode = el('clipPath', { id: clipId }, defs);
        const clipPathShape = el('path', {}, clipNode);

        const g = el('g', {}, this.nodes.chainsBack);
        const innerClipped = el('g', { 'clip-path': `url(#${clipId})` }, g);
        const fillPath = el('path', { fill: `url(#ribbon-grad-${this._uid})`, stroke: 'none' }, innerClipped);
        const shadePath = el('path', { fill: cfg.shade ?? palette.accentDark, stroke: 'none', opacity: 0.72 }, innerClipped);
        const hiPath = el(
          'path',
          {
            fill: 'none',
            stroke: '#FFA796',
            'stroke-width': 2.6,
            'stroke-linecap': 'round',
            opacity: 0.45,
          },
          innerClipped
        );
        const strokePath = el(
          'path',
          {
            fill: 'none',
            stroke: palette.stroke,
            'stroke-width': palette.strokeWidth,
            'stroke-linejoin': 'round',
            'stroke-linecap': 'round',
          },
          g
        );
        this.nodes.chainPaths[chainId] = { clipPathShape, fillPath, shadePath, hiPath, strokePath, config: cfg };
      }
    }

    // 4. 双腿（位于身体下缘之后、物理链之前，按远近腿分层防止交叉透底）
    this.nodes.legFarSlot = el('g', {}, this.nodes.root);
    this.nodes.legNearSlot = el('g', {}, this.nodes.root);
    this.nodes.legL = el('g', {}, nearSide === 'L' ? this.nodes.legNearSlot : this.nodes.legFarSlot);
    this._appendPart(this.nodes.legL, parts.legL, palette);
    this.nodes.legR = el('g', {}, nearSide === 'R' ? this.nodes.legNearSlot : this.nodes.legFarSlot);
    this._appendPart(this.nodes.legR, parts.legR, palette);

    // 5. 后景手臂容器（待机/跃起手臂贴在纸缘后方，且稳稳压在丝带链前面）
    this.nodes.armBackGroup = el('g', {}, this.nodes.root);
    this.nodes.armBackSlot = el('g', {}, this.nodes.armBackGroup);
    this.nodes.armL = el('g', {}, this.nodes.armBackSlot);
    this._appendPart(this.nodes.armL, parts.armL, palette);
    this.nodes.armR = el('g', {}, this.nodes.armBackSlot);
    this._appendPart(this.nodes.armR, parts.armR, palette);

    // 6. 一体化身体前景框架（平移 + 旋转；内部 bodyWidthWrap 单独承载 2.5D 纸宽缩放，确保手脚/回形针/结不被压扁）
    this.nodes.bodyFrame = el('g', {}, this.nodes.root);
    this.nodes.bodyWidthWrap = el('g', {}, this.nodes.bodyFrame);
    this._appendPart(this.nodes.bodyWidthWrap, parts.body, palette);

    // 丝带绳结（紧扣纸角随纸宽同步追踪）
    if (parts.ribbonKnot) {
      this.nodes.ribbonKnot = el('g', {}, this.nodes.bodyFrame);
      this._appendPart(this.nodes.ribbonKnot, parts.ribbonKnot, palette);
    }

    // 回形针前景段（压在书签正面）
    this.nodes.clipFront = el('g', {}, this.nodes.bodyFrame);
    this._appendPart(this.nodes.clipFront, parts.clipFront, palette);

    // 7. 脸部骨（独立 2.5D 透视挤压与远眼隐藏）
    this.nodes.face = el('g', {}, this.nodes.bodyFrame);
    this._buildFace(this.nodes.face, rig, palette, parts);

    // 8. 前景手臂槽（侧身或伸手/理毛/坐姿撑地等物理前景手臂）
    this.nodes.armFrontSlot = el('g', {}, this.nodes.bodyFrame);

    // 9. 骨骼/枢轴/部件调试叠加层
    this.nodes.debugLayer = el('g', { display: 'none', 'pointer-events': 'none' }, this.nodes.root);
    this._buildDebugLayer(this.nodes.debugLayer, vb);

    container.innerHTML = '';
    container.appendChild(this.svg);
  }

  _buildDebugLayer(layer, vb) {
    const bw = Math.round((vb?.width ?? 240) * 0.44);
    const bh = Math.round((vb?.height ?? 240) * 0.72);
    this.nodes.dbgBox = el('rect', {
      x: -bw / 2, y: -bh, width: bw, height: bh,
      fill: 'none', stroke: '#00a8e8', 'stroke-width': 1.2, 'stroke-dasharray': '4 3', opacity: 0.75,
    }, layer);
    this.nodes.dbgBones = el('path', {
      d: '', fill: 'none', stroke: '#00a8e8', 'stroke-width': 2.0, opacity: 0.9,
    }, layer);
    this.nodes.dbgChainLine = el('path', {
      d: '', fill: 'none', stroke: '#ff6b00', 'stroke-width': 2.0, 'stroke-dasharray': '3 2',
    }, layer);
    this.nodes.dbgDots = el('g', {}, layer);
  }

  _buildDefs(palette) {
    const defs = el('defs', {}, this.svg);
    const id = this._uid;

    // 暖色绵纸渐变（左上受光更亮，右下温润柔和）
    const paperGrad = el('linearGradient', { id: `paper-grad-${id}`, x1: '0%', y1: '0%', x2: '100%', y2: '100%' }, defs);
    el('stop', { offset: '0%', 'stop-color': '#FFFBF7' }, paperGrad);
    el('stop', { offset: '60%', 'stop-color': palette.body }, paperGrad);
    el('stop', { offset: '100%', 'stop-color': '#F9E6D8' }, paperGrad);

    // 折痕下方柔影渐变
    const foldGrad = el('linearGradient', { id: `fold-grad-${id}`, x1: '0%', y1: '0%', x2: '0%', y2: '100%' }, defs);
    el('stop', { offset: '0%', 'stop-color': '#DFC4B2', 'stop-opacity': '0.52' }, foldGrad);
    el('stop', { offset: '100%', 'stop-color': '#DFC4B2', 'stop-opacity': '0' }, foldGrad);

    // 珊瑚丝带立体渐变
    const ribGrad = el('linearGradient', { id: `ribbon-grad-${id}`, x1: '0%', y1: '0%', x2: '100%', y2: '100%' }, defs);
    el('stop', { offset: '0%', 'stop-color': '#F47C68' }, ribGrad);
    el('stop', { offset: '55%', 'stop-color': palette.accent }, ribGrad);
    el('stop', { offset: '100%', 'stop-color': '#DC5644' }, ribGrad);

    // 深邃温暖瞳孔渐变（顶部深咖，底部暖棕微光，告别死黑）
    const irisGrad = el('radialGradient', { id: `iris-grad-${id}`, cx: '42%', cy: '35%', r: '65%' }, defs);
    el('stop', { offset: '0%', 'stop-color': '#2B2421' }, irisGrad);
    el('stop', { offset: '70%', 'stop-color': '#3C332F' }, irisGrad);
    el('stop', { offset: '100%', 'stop-color': '#5E4B42' }, irisGrad);

    const shadowGrad = el('radialGradient', { id: `shadow-grad-${id}`, cx: '50%', cy: '50%', r: '50%' }, defs);
    el('stop', { offset: '0%', 'stop-color': '#4A3A32', 'stop-opacity': '0.55' }, shadowGrad);
    el('stop', { offset: '70%', 'stop-color': '#4A3A32', 'stop-opacity': '0.28' }, shadowGrad);
    el('stop', { offset: '100%', 'stop-color': '#4A3A32', 'stop-opacity': '0' }, shadowGrad);

    // 柔焦腮红渐变
    const blushGrad = el('radialGradient', { id: `blush-grad-${id}`, cx: '50%', cy: '50%', r: '50%' }, defs);
    el('stop', { offset: '0%', 'stop-color': palette.blush, 'stop-opacity': '0.95' }, blushGrad);
    el('stop', { offset: '100%', 'stop-color': palette.blush, 'stop-opacity': '0' }, blushGrad);
    return defs;
  }

  _appendPart(parent, partDef, palette) {
    if (!partDef) return;
    const shapes = Array.isArray(partDef) ? partDef : [partDef];
    for (const s of shapes) {
      if (s.tag === 'image' || s.type === 'image') {
        const attrs = {
          x: s.x ?? s.attrs?.x ?? 0,
          y: s.y ?? s.attrs?.y ?? 0,
          width: s.width ?? s.attrs?.width ?? 100,
          height: s.height ?? s.attrs?.height ?? 100,
          href: s.src ?? s.href ?? s.attrs?.href ?? '',
          preserveAspectRatio: s.preserveAspectRatio ?? 'xMidYMid meet',
          ...(s.attrs ?? {}),
        };
        if (s.src) attrs.href = s.src;
        el('image', attrs, parent);
        continue;
      }
      const attrs = { ...s.attrs };
      if (attrs.stroke === '$stroke') attrs.stroke = palette.stroke;
      if (attrs.fill === '$body') attrs.fill = `url(#paper-grad-${this._uid})`;
      if (attrs.fill === '$bodyFlat') attrs.fill = palette.body;
      if (attrs.fill === '$bodyShade') attrs.fill = palette.bodyShade;
      if (attrs.fill === '$foldShade') attrs.fill = `url(#fold-grad-${this._uid})`;
      if (attrs.fill === '$accent') attrs.fill = `url(#ribbon-grad-${this._uid})`;
      if (attrs.fill === '$stroke') attrs.fill = palette.stroke;
      if (attrs['stroke-width'] === '$sw') attrs['stroke-width'] = palette.strokeWidth;
      if (attrs.stroke && !attrs['stroke-linecap']) attrs['stroke-linecap'] = 'round';
      if (attrs.stroke && !attrs['stroke-linejoin']) attrs['stroke-linejoin'] = 'round';
      el(s.tag ?? 'path', attrs, parent);
    }
  }

  _buildFace(faceGroup, rig, palette, parts) {
    const eyeSpan = rig.eyeSpan ?? 19;
    const eyeY = rig.eyeY ?? 0;

    // 柔焦腮红（支持独立滑杆覆盖 0~100%；默认留一丝元气淡粉 0.24）
    this.nodes.blushL = el(
      'ellipse',
      { cx: -eyeSpan - 7.5, cy: eyeY + 13.5, rx: 11.5, ry: 6.2, fill: `url(#blush-grad-${this._uid})`, opacity: 0.36 },
      faceGroup
    );
    this.nodes.blushR = el(
      'ellipse',
      { cx: eyeSpan + 7.5, cy: eyeY + 13.5, rx: 11.5, ry: 6.2, fill: `url(#blush-grad-${this._uid})`, opacity: 0.36 },
      faceGroup
    );

    // 左/右眼（防冲突嵌套：eyeRoot -> blinkWrap -> openGroup / closed / dizzy）
    this.nodes.eyes = { L: null, R: null };
    for (const side of ['L', 'R']) {
      const sign = side === 'L' ? -1 : 1;
      const eyeRoot = el('g', { transform: `translate(${sign * eyeSpan}, ${eyeY})` }, faceGroup);
      const blinkWrap = el('g', {}, eyeRoot);

      // 睁眼组
      const openGroup = el('g', {}, blinkWrap);
      const clipId = `eye-clip-${side}-${this._uid}`;
      const defs = el('defs', {}, this.svg);
      const clipPath = el('clipPath', { id: clipId }, defs);
      el('circle', { cx: 0, cy: 0, r: 12.3 }, clipPath);

      // 眼白底
      el(
        'circle',
        { cx: 0, cy: 0, r: 12.3, fill: '#FFFFFF', stroke: palette.stroke, 'stroke-width': 3.5 },
        openGroup
      );

      // 剪裁内部：深邃暖咖瞳孔 + 双高光 + 上下眼皮
      const inner = el('g', { 'clip-path': `url(#${clipId})` }, openGroup);
      const pupilGroup = el('g', {}, inner);
      el('circle', { cx: 0, cy: 0.6, r: 9.0, fill: `url(#iris-grad-${this._uid})` }, pupilGroup);
      el('path', { d: 'M -4.6 5.4 Q 0 8.6 4.6 5.4', fill: 'none', stroke: '#8A6F60', 'stroke-width': 1.6, 'stroke-linecap': 'round', opacity: 0.65 }, pupilGroup);
      el('circle', { cx: -2.8, cy: -2.7, r: 3.0, fill: '#FFFFFF' }, pupilGroup);
      el('circle', { cx: 3.0, cy: 2.9, r: 1.15, fill: '#FFFFFF', opacity: 0.9 }, pupilGroup);

      // 上眼皮（无缝纸色遮罩 + 仅下沿柔弧细描边，彻底告别方框黑条切眼）
      const upperLid = el('g', {}, inner);
      el('path', { d: 'M -20 -32 L 20 -32 L 20 -13.2 Q 0 -11.4 -20 -13.2 Z', fill: palette.body, stroke: 'none' }, upperLid);
      el('path', { d: 'M -15 -13.2 Q 0 -11.4 15 -13.2', fill: 'none', stroke: palette.stroke, 'stroke-width': 2.5, 'stroke-linecap': 'round' }, upperLid);

      // 下眼皮（无缝纸色遮罩 + 仅上沿笑眼轻弧）
      const lowerLid = el('g', {}, inner);
      el('path', { d: 'M -20 28 L 20 28 L 20 14.0 Q 0 11.2 -20 14.0 Z', fill: palette.body, stroke: 'none' }, lowerLid);
      el('path', { d: 'M -15 14.0 Q 0 11.2 15 14.0', fill: 'none', stroke: palette.stroke, 'stroke-width': 2.2, 'stroke-linecap': 'round' }, lowerLid);

      // 外眼眶粗描边
      el(
        'circle',
        { cx: 0, cy: 0, r: 12.3, fill: 'none', stroke: palette.stroke, 'stroke-width': 3.5 },
        openGroup
      );

      // 闭眼-困/惬意（柔美弯月 + 外侧两根小睫毛）
      const closedSleepy = el('g', { display: 'none' }, eyeRoot);
      el(
        'path',
        {
          d: 'M -8.0 -0.8 Q 0 6.2 8.0 -0.8',
          fill: 'none',
          stroke: palette.stroke,
          'stroke-width': 2.8,
          'stroke-linecap': 'round',
        },
        closedSleepy
      );
      el(
        'path',
        {
          d: sign < 0 ? 'M -8.0 -0.8 L -11.2 -3.2 M -5.2 2.0 L -7.8 4.8' : 'M 8.0 -0.8 L 11.2 -3.2 M 5.2 2.0 L 7.8 4.8',
          fill: 'none',
          stroke: palette.stroke,
          'stroke-width': 2.1,
          'stroke-linecap': 'round',
        },
        closedSleepy
      );

      // 闭眼-害羞/开心弯笑眼
      const closedHappy = el('g', { display: 'none' }, eyeRoot);
      el(
        'path',
        {
          d: 'M -7.6 1.8 Q 0 -6.2 7.6 1.8',
          fill: 'none',
          stroke: palette.stroke,
          'stroke-width': 3.1,
          'stroke-linecap': 'round',
        },
        closedHappy
      );

      // 晕眩眼（对照设计稿：左眼清晰螺旋 + 右眼斜叉 X）
      const dizzyEye = el('g', { display: 'none' }, eyeRoot);
      if (side === 'L') {
        el(
          'path',
          {
            d: 'M 0 0 C 0 -2.8 3.5 -2.8 3.5 0 C 3.5 4.4 -4.4 4.4 -4.4 0 C -4.4 -6.0 6.4 -6.0 6.4 0 C 6.4 7.4 -7.4 7.4 -7.4 0.8',
            fill: 'none',
            stroke: palette.stroke,
            'stroke-width': 2.8,
            'stroke-linecap': 'round',
          },
          dizzyEye
        );
      } else {
        el(
          'path',
          {
            d: 'M -6.4 -6.4 L 6.4 6.4 M 6.4 -6.4 L -6.4 6.4',
            fill: 'none',
            stroke: palette.stroke,
            'stroke-width': 3.0,
            'stroke-linecap': 'round',
          },
          dizzyEye
        );
      }

      // 眉毛（难过八字眉 / 生气倒八字眉）
      const brow = el(
        'path',
        {
          d: 'M -6.4 0 Q 0 -1.8 6.4 0',
          fill: 'none',
          stroke: palette.stroke,
          'stroke-width': 2.8,
          'stroke-linecap': 'round',
          opacity: 0,
        },
        eyeRoot
      );

      this.nodes.eyes[side] = {
        eyeRoot,
        blinkWrap,
        openGroup,
        pupilGroup,
        upperLid,
        lowerLid,
        closedSleepy,
        closedHappy,
        dizzyEye,
        brow,
        sign,
      };
    }

    // 嘴巴容器（带纸边轮廓裁剪，侧面时紧贴前轮廓收口而不浮于脸中或穿边）
    const mouthDefsEl = el('defs', {}, this.svg);
    const mouthClipId = `mouth-clip-${this._uid}`;
    const mouthClip = el('clipPath', { id: mouthClipId }, mouthDefsEl);
    this.nodes.mouthClipRect = el('rect', { x: -42.4, y: -18, width: 84.8, height: 64 }, mouthClip);
    const mouthWrap = el('g', { 'clip-path': `url(#${mouthClipId})` }, faceGroup);
    this.nodes.mouthGroup = el('g', { transform: `translate(0, ${rig.mouthY ?? 15.5})` }, mouthWrap);
    this.nodes.mouths = {};
    const mouthDefs = {
      smile: [{ tag: 'path', attrs: { d: 'M -7.0 -1.4 Q 0 6.0 7.0 -1.4', fill: 'none', stroke: '$stroke', 'stroke-width': 3.0 } }],
      happy: [
        { tag: 'path', attrs: { d: 'M -8.4 -2.0 Q 0 -0.2 8.4 -2.0 C 8.0 8.2 -8.0 8.2 -8.4 -2.0 Z', fill: '#E56D60', stroke: '$stroke', 'stroke-width': 2.8 } },
        { tag: 'path', attrs: { d: 'M -4.8 3.4 Q 0 1.0 4.8 3.4 C 3.4 7.0 -3.4 7.0 -4.8 3.4 Z', fill: '#F8A99F', stroke: 'none' } },
      ],
      sad: [{ tag: 'path', attrs: { d: 'M -6.8 4.2 Q 0 -2.8 6.8 4.2', fill: 'none', stroke: '$stroke', 'stroke-width': 3.0 } }],
      surprised: [{ tag: 'ellipse', attrs: { cx: 0, cy: 1.6, rx: 3.6, ry: 4.6, fill: '#E56D60', stroke: '$stroke', 'stroke-width': 2.7 } }],
      angry: [{ tag: 'path', attrs: { d: 'M -6.4 3.4 Q 0 -2.6 6.4 3.4', fill: 'none', stroke: '$stroke', 'stroke-width': 3.0 } }],
      cat: [{ tag: 'path', attrs: { d: 'M -7.2 0 Q -3.6 4.8 0 0.6 Q 3.6 4.8 7.2 0', fill: 'none', stroke: '$stroke', 'stroke-width': 2.9 } }],
      wavy: [{ tag: 'path', attrs: { d: 'M -7.6 1 Q -3.8 -2.6 0 1 Q 3.8 4.6 7.6 1', fill: 'none', stroke: '$stroke', 'stroke-width': 2.9 } }],
      smug: [{ tag: 'path', attrs: { d: 'M -6.8 1.4 Q 1.0 4.6 7.6 -2.0', fill: 'none', stroke: '$stroke', 'stroke-width': 3.0 } }],
      thinking: [{ tag: 'path', attrs: { d: 'M -4.5 2.0 Q -0.5 0.5 3.5 2.2 Q 5.8 2.8 7.0 0.8', fill: 'none', stroke: '$stroke', 'stroke-width': 2.8 } }],
      ...(parts.customMouths ?? {}),
    };

    for (const [name, shapes] of Object.entries(mouthDefs)) {
      const g = el('g', { display: name === 'smile' ? '' : 'none' }, this.nodes.mouthGroup);
      this._appendPart(g, shapes, palette);
      this.nodes.mouths[name] = g;
    }
  }

  render(frame) {
    if (!this.svg || !this.petPack) return;
    const { pose, smoothFacing, expression, eyes, chains } = frame;
    const rig = this.petPack.rig;
    const ribbonSide = rig.ribbonSide ?? 1;

    // 0. 暗色背景自适应柔和外微光（保证深色网页上深炭灰轮廓与回形针同样清晰）
    const darkMode = frame.backdropMode === 'dark';
    this.nodes.root.style.filter = darkMode
      ? 'drop-shadow(0 0 1.6px rgba(255, 246, 236, 0.45))'
      : '';

    // 1. 根节点
    const rootScaleX = pose.root.scaleX * smoothFacing;
    this.nodes.root.setAttribute(
      'transform',
      `translate(${pose.root.x.toFixed(2)}, ${pose.root.y.toFixed(2)}) scale(${rootScaleX.toFixed(3)}, ${pose.root.scaleY.toFixed(3)}) rotate(${pose.root.rot.toFixed(2)})`
    );

    if (this.nodes.groundShadow) {
      const sh = pose.shadow ?? { scaleX: 1, opacity: 0.2 };
      const lift = clamp(-pose.root.y, 0, 90);
      this.nodes.groundShadow.setAttribute('cx', (pose.root.x * smoothFacing).toFixed(2));
      this.nodes.groundShadow.setAttribute('rx', (46 * (sh.scaleX ?? 1) * (1 - lift / 260)).toFixed(2));
      this.nodes.groundShadow.setAttribute('opacity', ((sh.opacity ?? 0.2) * (1 - lift / 160)).toFixed(3));
    }

    // 2.5D 透视与物理方向参数
    const turn = clamp(pose.turn ?? 0, 0, 1);
    const bodyWidthScale = 1 - 0.24 * Math.pow(turn, 0.92);
    const fwd = ribbonSide > 0 ? -1 : 1; // 局部面对方向 (-1 = 向左，+1 = 向右)
    const nearSide = fwd < 0 ? 'L' : 'R';
    const farSide = fwd < 0 ? 'R' : 'L';
    const pBody = rig.bodyPivot;

    // 2. 身体骨刚体框架 + 纸片独立宽度缩放
    const bodyFrameTf = `translate(${(pBody.x + pose.body.x).toFixed(2)}, ${(pBody.y + pose.body.y).toFixed(2)}) rotate(${pose.body.rot.toFixed(2)})`;
    this.nodes.backGroup.setAttribute('transform', bodyFrameTf);
    this.nodes.armBackGroup.setAttribute('transform', bodyFrameTf);
    this.nodes.bodyFrame.setAttribute('transform', bodyFrameTf);
    this.nodes.bodyWidthWrap.setAttribute(
      'transform',
      `scale(${(pose.body.scaleX * bodyWidthScale).toFixed(3)}, ${pose.body.scaleY.toFixed(3)})`
    );

    // 3. 腿部（接地不随微倾悬浮；turn 越大两腿向中轴收拢，turn=1 静态时远侧腿完全隐藏，步态大步时自动显露）
    const legSpread = 1 - 0.92 * Math.pow(turn, 0.85);
    const legLPivot = rig.legLPivot;
    const legRPivot = rig.legRPivot;
    const strideSep = Math.max(
      Math.abs(pose.legL.rot - pose.legR.rot),
      Math.abs(pose.legL.y - pose.legR.y) * 1.5,
      Math.abs(pose.legL.x - pose.legR.x)
    );
    const hideWeight = turn > 0.7 ? clamp((turn - 0.7) / 0.2, 0, 1) * (1 - clamp(strideSep / 6, 0, 1)) : 0;
    const farLegAlpha = pose.farLegFaceFwd ? 1 : 1 - hideWeight;
    const flipFarFoot = Boolean(pose.farLegFaceFwd) || turn >= 0.34;

    for (const side of ['L', 'R']) {
      const isFar = side === farSide;
      const node = side === 'L' ? this.nodes.legL : this.nodes.legR;
      const piv = side === 'L' ? legLPivot : legRPivot;
      const pLeg = side === 'L' ? pose.legL : pose.legR;
      const lx = pBody.x + pose.body.x + piv.x * legSpread + pLeg.x;
      const ly = pBody.y + pose.body.y + piv.y + pLeg.y;
      const sx = isFar && flipFarFoot ? -1 : 1;
      node.setAttribute('transform', `translate(${lx.toFixed(2)}, ${ly.toFixed(2)}) rotate(${pLeg.rot.toFixed(2)}) scale(${sx}, 1)`);
      if (isFar) {
        node.setAttribute('display', farLegAlpha <= 0.02 ? 'none' : '');
        node.setAttribute('opacity', farLegAlpha.toFixed(2));
      } else {
        node.setAttribute('display', '');
        node.setAttribute('opacity', '1');
      }
    }

    // 4. 手臂物理分层：正面/垂臂默认走纸后；转侧近臂与前伸/舔毛/坐姿撑地切到前景；半转至全侧面时远臂隐藏
    const nearInFront = (nearSide === 'L' ? pose.armLInFront : pose.armRInFront) ?? (turn > 0.22);
    const farInFront = (farSide === 'L' ? pose.armLInFront : pose.armRInFront) ?? false;
    const nearArmNode = nearSide === 'L' ? this.nodes.armL : this.nodes.armR;
    const farArmNode = farSide === 'L' ? this.nodes.armL : this.nodes.armR;
    if (nearInFront !== this._armDepth.nearInFront || farInFront !== this._armDepth.farInFront) {
      this._armDepth = { nearInFront, farInFront };
      (nearInFront ? this.nodes.armFrontSlot : this.nodes.armBackSlot).appendChild(nearArmNode);
      (farInFront ? this.nodes.armFrontSlot : this.nodes.armBackSlot).appendChild(farArmNode);
    }

    const farArmFade = (farInFront || pose.showFarArm) ? 1 : 1 - clamp((turn - 0.34) / 0.16, 0, 1);
    const armTurnRatio = Math.pow(turn, 0.85);
    for (const side of ['L', 'R']) {
      const isNear = side === nearSide;
      const node = side === 'L' ? this.nodes.armL : this.nodes.armR;
      const piv = side === 'L' ? rig.armLPivot : rig.armRPivot;
      const pArm = side === 'L' ? pose.armL : pose.armR;
      const ax = (isNear ? lerp(piv.x, fwd * 2, armTurnRatio) : lerp(piv.x, -fwd * 6, turn)) + pArm.x;
      const ay = piv.y * pose.body.scaleY + pArm.y;
      node.setAttribute('transform', `translate(${ax.toFixed(2)}, ${ay.toFixed(2)}) rotate(${pArm.rot.toFixed(2)})`);
      if (!isNear) {
        node.setAttribute('display', farArmFade <= 0.02 ? 'none' : '');
        node.setAttribute('opacity', farArmFade.toFixed(2));
      } else {
        node.setAttribute('display', '');
        node.setAttribute('opacity', '1');
      }
    }

    // 丝带绳结与挂件链锚点严格保持一致（紧抱缩窄后的背面纸角）
    if (this.nodes.ribbonKnot) {
      const firstChain = this.petPack.chains ? Object.values(this.petPack.chains)[0] : null;
      const rawAx = firstChain?.anchorX ?? ribbonSide * 47.5;
      const rawAy = firstChain?.anchorY ?? -117;
      const dxKnot = rawAx * (pose.body.scaleX * bodyWidthScale) + ribbonSide * turn * 1.5 - rawAx;
      const dyKnot = rawAy * pose.body.scaleY - rawAy;
      this.nodes.ribbonKnot.setAttribute('transform', `translate(${dxKnot.toFixed(2)}, ${dyKnot.toFixed(2)})`);
    }

    const clipPivot = rig.clipPivot;
    const clipX = clipPivot.x * (1 - turn * 0.78) - ribbonSide * turn * 1.5 + (pose.clip.x || 0);
    const clipY = clipPivot.y * pose.body.scaleY + (pose.clip.y || 0);
    const clipTf = `translate(${clipX.toFixed(2)}, ${clipY.toFixed(2)}) rotate(${pose.clip.rot.toFixed(2)})`;
    this.nodes.clipBack.setAttribute('transform', clipTf);
    this.nodes.clipFront.setAttribute('transform', clipTf);
    // 施法变体回形针发光（墨迹点亮/磁吸/环绕光点）：柔和金色 drop-shadow，随 clipGlow 渐入渐出
    const clipGlow = clamp(pose.clipGlow ?? 0, 0, 1.5);
    const clipFilter = clipGlow > 0.02
      ? `drop-shadow(0 0 ${(3 + 5 * clipGlow).toFixed(1)}px rgba(224, 192, 120, ${(0.55 + 0.3 * Math.min(1, clipGlow)).toFixed(2)}))`
      : '';
    if (this.nodes.clipBack.style.filter !== clipFilter) this.nodes.clipBack.style.filter = clipFilter;
    if (this.nodes.clipFront.style.filter !== clipFilter) this.nodes.clipFront.style.filter = clipFilter;

    // 5. 顺滑 S 弯双色矢量裁剪丝带渲染
    for (const [chainId, points] of Object.entries(chains)) {
      const entry = this.nodes.chainPaths[chainId];
      if (!entry) continue;
      const { body, shade, highlight } = buildRibbonPath(points, entry.config.widths);
      entry.clipPathShape.setAttribute('d', body);
      entry.fillPath.setAttribute('d', body);
      entry.shadePath.setAttribute('d', shade);
      entry.hiPath.setAttribute('d', highlight);
      entry.strokePath.setAttribute('d', body);
    }

    // 6. 脸部 2.5D 透视投影（半转时远眼缩小并向近眼收拢不出脸；全侧面只留单眼贴前缘）
    const facePivot = rig.facePivot;
    this.nodes.face.setAttribute(
      'transform',
      `translate(${(facePivot.x + pose.face.x).toFixed(2)}, ${((facePivot.y + pose.face.y) * pose.body.scaleY).toFixed(2)})`
    );

    const halfW = (rig.bodyHalfWidth ?? 46) * bodyWidthScale;
    const eyeSpan = rig.eyeSpan ?? 19.5;
    // 真实 3D 转头透视：朝左看时，右脸颊眼（camSide）面向镜头保持更大并在侧面保留；左轮廓外侧眼（outerSide）透视缩窄并先转至脑后
    const camSide = fwd < 0 ? 'R' : 'L';
    const outerSide = fwd < 0 ? 'L' : 'R';
    const tFirst = clamp(turn / 0.5, 0, 1);
    const tSecond = clamp((turn - 0.5) / 0.5, 0, 1);

    const outerStartX = fwd * eyeSpan;
    const outerMidX = fwd * Math.max(8, halfW - 12.0);
    const outerEndX = fwd * Math.max(7, halfW - 9.0);
    const outerEyeX = turn <= 0.5
      ? lerp(outerStartX, outerMidX, tFirst)
      : lerp(outerMidX, outerEndX, clamp((turn - 0.5) / 0.14, 0, 1));
    const outerEyeFade = 1 - clamp((turn - 0.48) / 0.06, 0, 1);
    const outerScaleX = lerp(1, 0.56, tFirst) * lerp(1, 0.25, clamp((turn - 0.48) / 0.06, 0, 1));
    const outerScaleY = lerp(1, 0.9, tFirst);

    const camStartX = -fwd * eyeSpan;
    const camMidX = -fwd * 2.0;
    const camEndX = fwd * Math.max(8, halfW - 11.2);
    const camEyeX = turn <= 0.5
      ? lerp(camStartX, camMidX, tFirst)
      : lerp(camMidX, camEndX, Math.pow(tSecond, 0.9));
    const camScaleX = lerp(1, 0.88, tFirst) * lerp(1, 0.77, tSecond);
    const camScaleY = lerp(1, 0.98, tFirst) * lerp(1, 0.96, tSecond);

    const eyeY = rig.eyeY ?? 0;
    const eyePos = {
      [camSide]: { x: camEyeX, sx: camScaleX, sy: camScaleY, fade: 1 },
      [outerSide]: { x: outerEyeX, sx: outerScaleX, sy: outerScaleY, fade: outerEyeFade },
    };

    // 柔焦腮红跟随眼睛立体位置与显隐
    const blushOpacity = expression._blushForced ? expression.blush : Math.max(0.36, expression.blush ?? 0);
    this.nodes.blushL.setAttribute('cx', (eyePos.L.x - 6.5 * eyePos.L.sx).toFixed(2));
    this.nodes.blushL.setAttribute('cy', (eyeY + 13.5).toFixed(2));
    this.nodes.blushL.setAttribute('opacity', (blushOpacity * eyePos.L.fade).toFixed(2));
    this.nodes.blushR.setAttribute('cx', (eyePos.R.x + 6.5 * eyePos.R.sx).toFixed(2));
    this.nodes.blushR.setAttribute('cy', (eyeY + 13.5).toFixed(2));
    this.nodes.blushR.setAttribute('opacity', (blushOpacity * eyePos.R.fade).toFixed(2));

    const effectiveEyeStyle = pose.suppressEyes ? (pose.suppressedEyeStyle || 'closed_sleepy') : (expression.eyeStyle ?? 'open');
    let gx = eyes.lookX;
    let gy = eyes.lookY;
    const gMag = Math.hypot(gx, gy);
    if (gMag > 1) {
      gx /= gMag;
      gy /= gMag;
    }
    // 转侧时抑制反向后瞥（防止侧面时眼珠反贴耳后），并略向前缘引导聚焦
    const gxAdj = gx * fwd < 0 ? gx * lerp(1, 0.2, clamp((turn - 0.35) / 0.5, 0, 1)) : gx;
    const turnLookBias = fwd * 2.0 * Math.pow(turn, 0.9);
    const pupilDx = gxAdj * 3.0 + turnLookBias + (expression.pupilOffsetX ?? 0);
    const pupilDy = gy * 2.4 + (expression.pupilOffsetY ?? 0);

    for (const side of ['L', 'R']) {
      const eye = this.nodes.eyes[side];
      const ep = eyePos[side];
      eye.eyeRoot.setAttribute('display', ep.fade <= 0.02 ? 'none' : '');
      eye.eyeRoot.setAttribute('opacity', ep.fade.toFixed(2));
      eye.eyeRoot.setAttribute('transform', `translate(${ep.x.toFixed(2)}, ${eyeY.toFixed(2)}) scale(${ep.sx.toFixed(3)}, ${ep.sy.toFixed(3)})`);

      const eScale = expression.eyeScale ?? 1;
      eye.openGroup.setAttribute('display', effectiveEyeStyle === 'open' ? '' : 'none');
      eye.closedSleepy.setAttribute('display', effectiveEyeStyle === 'closed_sleepy' ? '' : 'none');
      eye.closedHappy.setAttribute('display', effectiveEyeStyle === 'closed_happy' ? '' : 'none');
      eye.dizzyEye.setAttribute('display', effectiveEyeStyle === 'dizzy' ? '' : 'none');

      if (effectiveEyeStyle === 'open') {
        eye.blinkWrap.setAttribute('transform', `scale(${eScale.toFixed(3)}, ${(eScale * eyes.blinkScaleY).toFixed(3)})`);
        const pScale = expression.pupilScale ?? 1;
        eye.pupilGroup.setAttribute('transform', `translate(${pupilDx.toFixed(2)}, ${pupilDy.toFixed(2)}) scale(${pScale.toFixed(3)})`);

        const upperDrop = (expression.upperLid ?? 0) * 14.0;
        const lidTilt = expression.lidFlat ? 0 : -(expression.browRot ?? 0) * eye.sign * 0.72;
        eye.upperLid.setAttribute('transform', `translate(0, ${upperDrop.toFixed(2)}) rotate(${lidTilt.toFixed(2)})`);
        const lowerRise = -(expression.lowerLid ?? 0) * 14.0;
        eye.lowerLid.setAttribute('transform', `translate(0, ${lowerRise.toFixed(2)})`);
      } else if (effectiveEyeStyle === 'dizzy' && side === 'L') {
        eye.dizzyEye.setAttribute('transform', `rotate(${((frame.time * 240) % 360).toFixed(1)})`);
      }

      const showBrow = Boolean(expression.showBrow) && !pose.suppressEyes;
      eye.brow.setAttribute('opacity', showBrow ? '1' : '0');
      if (showBrow) {
        const asymY = expression.asymBrow ? (side === 'R' ? -4.0 : 1.2) : 0;
        const asymRot = expression.asymBrow ? (side === 'R' ? -18 : 6) : 0;
        const by = -13.4 + (expression.browY ?? 0) + asymY;
        const brot = -(expression.browRot ?? 0) * eye.sign + asymRot;
        eye.brow.setAttribute('transform', `translate(0, ${by.toFixed(2)}) rotate(${brot.toFixed(2)})`);
      }
    }

    // 嘴巴随 3D 转头连续跟进到前轮廓边沿（前半段跟随鼻梁中线，后半段直抵侧面轮廓线）
    const activeMouth = pose.suppressEyes
      ? (pose.mouthOverride ?? 'smile')
      : (pose.mouthOverride ?? expression.mouth ?? 'smile');
    const mouthPop = frame.mouthPop ?? 1;
    const bodyHalfRef = (rig.bodyHalfWidth ?? 45) * 0.942;
    const bodyInnerHalfW = bodyHalfRef * bodyWidthScale;
    const faceBaseX = facePivot.x + pose.face.x;
    if (this.nodes.mouthClipRect) {
      this.nodes.mouthClipRect.setAttribute('x', (-bodyInnerHalfW - faceBaseX).toFixed(2));
      this.nodes.mouthClipRect.setAttribute('width', Math.max(4, bodyInnerHalfW * 2).toFixed(2));
    }
    const mouthMidX = fwd * Math.min(11.4, bodyInnerHalfW * 0.36);
    const mouthEndX = fwd * Math.max(6.5, bodyInnerHalfW - 2.1);
    const mouthX = turn <= 0.5 ? lerp(0, mouthMidX, tFirst) : lerp(mouthMidX, mouthEndX, tSecond);
    const mouthScaleX = mouthPop * lerp(1, 0.68, turn);
    this.nodes.mouthGroup.setAttribute(
      'transform',
      `translate(${mouthX.toFixed(2)}, ${(rig.mouthY ?? 14.5).toFixed(1)}) scale(${mouthScaleX.toFixed(3)}, ${(2 - mouthPop).toFixed(3)})`
    );
    for (const [mName, mNode] of Object.entries(this.nodes.mouths)) {
      mNode.setAttribute('display', mName === activeMouth ? '' : 'none');
    }

    // 7. 骨骼/枢轴/物理节点调试叠加层
    if (this.nodes.debugLayer) {
      const showDbg = Boolean(frame.debugOverlay);
      this.nodes.debugLayer.setAttribute('display', showDbg ? '' : 'none');
      if (showDbg) {
        this._renderDebugOverlay(rig, pose, chains, bodyWidthScale);
      }
    }
  }

  _renderDebugOverlay(rig, pose, chains, bodyWidthScale = 1) {
    const pBody = { x: rig.bodyPivot.x + pose.body.x, y: rig.bodyPivot.y + pose.body.y };
    const legSpread = 1 - 0.92 * Math.pow(clamp(pose.turn ?? 0, 0, 1), 0.85);
    const pLegL = { x: pBody.x + rig.legLPivot.x * legSpread + pose.legL.x, y: pBody.y + rig.legLPivot.y + pose.legL.y };
    const pLegR = { x: pBody.x + rig.legRPivot.x * legSpread + pose.legR.x, y: pBody.y + rig.legRPivot.y + pose.legR.y };
    const pArmL = { x: pBody.x + rig.armLPivot.x * bodyWidthScale + pose.armL.x, y: pBody.y + rig.armLPivot.y + pose.armL.y };
    const pArmR = { x: pBody.x + rig.armRPivot.x * bodyWidthScale + pose.armR.x, y: pBody.y + rig.armRPivot.y + pose.armR.y };
    const pFace = { x: pBody.x + rig.facePivot.x + pose.face.x, y: pBody.y + rig.facePivot.y + pose.face.y };
    const pClip = { x: pBody.x + rig.clipPivot.x * bodyWidthScale, y: pBody.y + rig.clipPivot.y };

    const seg = (a, b) => `M ${a.x.toFixed(1)} ${a.y.toFixed(1)} L ${b.x.toFixed(1)} ${b.y.toFixed(1)}`;
    const bonePath = [
      seg({ x: 0, y: 0 }, pBody),
      seg(pBody, pLegL),
      seg(pBody, pLegR),
      seg(pBody, pArmL),
      seg(pBody, pArmR),
      seg(pBody, pFace),
      seg(pBody, pClip),
    ].join(' ');
    this.nodes.dbgBones.setAttribute('d', bonePath);

    const chainSegs = [];
    const chainNodes = [];
    if (chains) {
      for (const [cid, pts] of Object.entries(chains)) {
        if (pts && pts.length > 1) {
          chainSegs.push(
            `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)} ` +
            pts.slice(1).map((p) => `L ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ')
          );
          pts.forEach((p, i) => chainNodes.push([`${cid[0]}${i}`, p.x, p.y, '#ff6b00']));
        }
      }
    }
    this.nodes.dbgChainLine.setAttribute('d', chainSegs.join(' '));

    const dots = this.nodes.dbgDots;
    dots.innerHTML = '';
    const pivots = [
      ['root', 0, 0, '#00a8e8'],
      ['body', pBody.x, pBody.y, '#00a8e8'],
      ['legL', pLegL.x, pLegL.y, '#00a8e8'],
      ['legR', pLegR.x, pLegR.y, '#00a8e8'],
      ['armL', pArmL.x, pArmL.y, '#00a8e8'],
      ['armR', pArmR.x, pArmR.y, '#00a8e8'],
      ['face', pFace.x, pFace.y, '#10b981'],
      ['clip', pClip.x, pClip.y, '#8b5cf6'],
      ...chainNodes,
    ];
    for (const [name, x, y, color] of pivots) {
      el('circle', { cx: x.toFixed(1), cy: y.toFixed(1), r: 3.4, fill: color, stroke: '#fff', 'stroke-width': 1.2 }, dots);
      const txt = el('text', {
        x: (x + 5).toFixed(1), y: (y + 3).toFixed(1),
        'font-size': 8, 'font-family': 'monospace', 'font-weight': 'bold',
        fill: color,
      }, dots);
      txt.textContent = name;
    }
  }

  destroy() {
    if (this.svg && this.svg.parentNode) {
      this.svg.parentNode.removeChild(this.svg);
    }
    this.svg = null;
    this.nodes = {};
  }
}

// ===== packages/puppet/src/pixel-canvas.js =====
/**
 * Pawge Pixel Puppet Renderer — 纯 Canvas 2D 程序化像素绘制与色彩内核
 * 只负责画图、色盘派生、表情/微表情渲染与画布特效，零 DOM 感知、零寻路、零大脑。
 */

const PIXEL_GW = 88;
const PIXEL_GH = 56;
const PIXEL_SCALE = 2;
const PIXEL_W = PIXEL_GW * PIXEL_SCALE; // 176
const PIXEL_H = PIXEL_GH * PIXEL_SCALE; // 112
const PIXEL_STRIDE = 36;
const DUTY = 0.62;
const REACH = PIXEL_STRIDE * DUTY / 2 / PIXEL_SCALE;

const TONGUE_COLOR = '#e2547a';
const TONGUE_DARK = '#b93a5c';

const pixHexRgb = (h) => [
  parseInt(h.slice(1, 3), 16),
  parseInt(h.slice(3, 5), 16),
  parseInt(h.slice(5, 7), 16),
];
const pixRgbCss = (c) => `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`;
const pixMix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);

function pixRgbHsl(c) {
  const [r, g, b] = c.map((v) => v / 255);
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  let h = 0;
  const l = (mx + mn) / 2;
  const d = mx - mn;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  if (d) {
    if (mx === r) h = ((g - b) / d) % 6;
    else if (mx === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return [h, s, l];
}

function pixHslRgb(h, s, l) {
  h = ((h % 360) + 360) % 360 / 360;
  const f = (p, q, t) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p;
  };
  if (!s) return [l * 255, l * 255, l * 255];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [f(p, q, h + 1 / 3) * 255, f(p, q, h) * 255, f(p, q, h - 1 / 3) * 255];
}

function derivePixelPalette(base, flashK = 0) {
  let [h, s, l] = pixRgbHsl(base);
  s = Math.max(0.14, Math.min(0.8, s));
  l = Math.max(0.2, Math.min(0.68, l));
  const dir = l > 0.55 ? -1 : 1;
  const fk = flashK || 0;
  const barHue = h + 150 * fk;
  const tones = [
    pixRgbCss(pixHslRgb(h - 10, s * 0.9, Math.min(0.8, l + 0.24))),
    pixRgbCss(pixHslRgb(h - 6, s * 0.95, l + 0.12)),
    pixRgbCss(pixHslRgb(h, s, l)),
    pixRgbCss(pixHslRgb(h + 4, s, l - 0.08)),
    pixRgbCss(pixHslRgb(h + 7, s * 1.02, l - 0.16)),
    pixRgbCss(pixHslRgb(h + 10, Math.min(0.7, s), Math.max(0.14, l - 0.27))),
  ];
  return {
    tones,
    outline: pixRgbCss(pixHslRgb(h, Math.min(0.65, Math.max(0.18, s * 0.85)), Math.min(0.3, Math.max(0.1, l - 0.34)))),
    deep: tones[4],
    body: tones[2],
    light: tones[1],
    belly: pixRgbCss(pixHslRgb(h - 14, s * 0.38, Math.min(0.8, l + 0.26))),
    bellyShade: pixRgbCss(pixHslRgb(h - 8, s * 0.5, Math.min(0.62, l + 0.1))),
    bar: pixRgbCss(pixHslRgb(barHue, Math.min(0.88, s + 0.1 + 0.22 * fk), l + dir * 0.13 + 0.24 * fk)),
    barDeep: pixRgbCss(pixHslRgb(barHue, Math.min(0.9, s + 0.14 + 0.18 * fk), l + dir * 0.22 + 0.2 * fk)),
    stripe: pixRgbCss(pixHslRgb(h - 16, Math.max(0.1, s * 0.5), l - dir * 0.14 + 0.08 * fk)),
    spot: pixRgbCss(pixHslRgb(h - 20, Math.max(0.08, s * 0.42), l - dir * 0.2 + 0.06 * fk)),
    crest: pixRgbCss(pixHslRgb(h + 10 * fk, s, l - 0.09)),
  };
}

function gaitStep(u) {
  u = ((u % 1) + 1) % 1;
  if (u < DUTY) return { rel: REACH * (1 - 2 * u / DUTY), lift: 0, planted: true };
  const v = (u - DUTY) / (1 - DUTY);
  const e = v * v * (3 - 2 * v);
  const lift = Math.pow(Math.sin(Math.PI * Math.min(1, v * 1.06)), 0.72) * 3.4;
  return { rel: -REACH + 2 * REACH * e, lift, planted: false };
}

const pixHash2 = (x, y) => {
  let n = (x * 73856093) ^ (y * 19349663);
  n = (n ^ (n >> 13)) * 1274126177;
  return ((n ^ (n >> 16)) >>> 0) % 100;
};

const PIXEL_STAMPS = {
  leaf: ['00011', '00111', '01110', '11100', '11000'],
  leafB: ['010', '111', '010'],
  bit: ['11', '11'],
  speck: ['1'],
  drop: ['010', '111', '111', '010'],
  star: ['00100', '01110', '11111', '01010', '10001'],
  chip: ['0110', '1111', '1110', '0110'],
};

/**
 * 在离线精灵画布 g 上按骨架与表情姿态绘制变色龙（支持 13 种扩展表情）
 */
function drawPixelChameleon(g, P, pose) {
  if (!g) return;
  const px = (x, y, w, h, c) => {
    g.fillStyle = c;
    g.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
  };
  const disc = (cx, cy, r, c) => {
    for (let y = -Math.ceil(r); y <= r; y++) {
      const w = Math.sqrt(Math.max(0, r * r - y * y));
      px(cx - w, cy + y, w * 2 + 1, 1, c);
    }
  };
  const seg = (x1, y1, x2, y2, w, c) => {
    const n = Math.max(2, Math.round(Math.hypot(x2 - x1, y2 - y1)));
    for (let i = 0; i <= n; i++) {
      px(x1 + (x2 - x1) * i / n - w / 2, y1 + (y2 - y1) * i / n - w / 2, w, w, c);
    }
  };

  const bob = pose.bob || 0;
  const rock = pose.rock || 0;
  const sitK = pose.sit === true ? 1 : (pose.sit || 0);
  const sleepK = pose.sleep || 0;
  const startleK = pose.startle || 0;
  const airK = pose.air || 0;
  const landK = pose.landK || 0;
  const DROP = 6;
  const by = bob + DROP;
  const tailBy = bob + 1.5;
  const lean = rock * 0.5 + (pose.headX || 0);
  const tones = P.tones;
  const ripplePal = pose.ripplePal || null;
  const waveX = pose.ripple == null ? -999 : 96 - pose.ripple * 116;
  const toneAt = (x, ti) => {
    ti = Math.max(0, Math.min(5, ti));
    if (ripplePal) {
      const d = x - waveX;
      if (d > -6 && d < 30 && (d < 22 || ((x | 0) + (ti & 1)) % 2 === 0)) return ripplePal.tones[ti];
    }
    return tones[ti];
  };
  const patK = pose.pattern == null ? 0 : pose.pattern;

  if (!pose.tailHide) {
    const curl = pose.tailCurl == null ? 0.75 : pose.tailCurl;
    const sway = pose.tailSway || 0;
    const tailPts = [];
    for (let i = 0; i <= 22; i++) {
      const k = i / 22;
      const e = k * k * (3 - 2 * k);
      const lag = Math.sin(pose.t / 780 - k * 2.6) * 0.9 * k + sway * k * k;
      tailPts.push([
        21.5 - e * 13.5 + lag * 0.4,
        33.8 + tailBy + Math.sin(k * Math.PI * 0.62) * 5.2 + k * 1.6 + lag * 0.55,
      ]);
    }
    const tcx = 11.6 + sway * 0.35;
    const tcy = 45.4 + tailBy;
    const turns = 0.85 + curl * 0.85;
    const r0 = 8.6 - curl * 1.1;
    for (let i = 1; i <= 64; i++) {
      const k = i / 64;
      const a = -Math.PI * 0.78 - k * turns * Math.PI * 2;
      const r = r0 * (1 - k * 0.74);
      const lag = Math.sin(pose.t / 780 - 2.6 - k * 3.4) * (0.5 + k * 1.1) + sway * (0.5 + k * 0.8);
      tailPts.push([
        tcx + Math.cos(a) * r + lag * 0.45,
        tcy + Math.sin(a) * r * 0.92 + lag * 0.4,
      ]);
    }
    const tailW = (i) => {
      const k = i / (tailPts.length - 1);
      return 1.15 + 5.3 * Math.pow(1 - k, 0.78);
    };
    tailPts.forEach((pt, i) => {
      const w = tailW(i) + 1.5;
      px(pt[0] - w / 2, pt[1] - w / 2 + 0.55, w, w, P.outline);
    });
    tailPts.forEach((pt, i) => {
      const w = tailW(i);
      const band = (i % 9 === 4 || i % 9 === 5);
      px(pt[0] - w / 2, pt[1] - w / 2, w, w, band ? P.bar : toneAt(pt[0], 2));
      if (w > 2.6) {
        px(pt[0] - w / 2, pt[1] - w / 2, w, Math.max(1, w * 0.3), toneAt(pt[0], 1));
        px(pt[0] - w / 2, pt[1] + w / 2 - Math.max(1, w * 0.28), w, Math.max(1, w * 0.28), toneAt(pt[0], 4));
      }
      if (i % 6 === 3 && w > 1.9) {
        const q = tailPts[Math.min(tailPts.length - 1, i + 1)];
        const dx = q[0] - pt[0];
        const dy = q[1] - pt[1];
        const m = Math.hypot(dx, dy) || 1;
        seg(
          pt[0] - dy / m * w * 0.42, pt[1] + dx / m * w * 0.42,
          pt[0] + dy / m * w * 0.42, pt[1] - dx / m * w * 0.42,
          1.15, band ? P.barDeep : toneAt(pt[0], 5),
        );
      }
      if (i % 5 === 2 && w > 3.2) px(pt[0] - 0.6, pt[1] - 0.6, 1.3, 1.3, band ? P.barDeep : toneAt(pt[0], 3));
    });
  }

  const gait = pose.gait || 0;
  const blend = pose.gaitBlend == null ? (pose.walking ? 1 : 0) : pose.gaitBlend;
  const foot = (hipX, hipY, phaseOff, far, front) => {
    const step = gaitStep(gait + phaseOff);
    const idleStep = (!pose.dangle && sitK < 0.5 && !pose.hang && sleepK < 0.5)
      ? Math.pow(Math.max(0, Math.sin(pose.t / 1050 + phaseOff * 6.1 + (far ? 1.7 : 0))), 10)
      : 0;
    const hangSway = pose.hang ? Math.sin(pose.t / 340 + phaseOff * 6.28) * 3.2 : 0;
    const rel = step.rel * (pose.climb ? 0.92 : 1);
    const lift = step.lift * (pose.climb ? 0.8 : 1);
    const gaitFx = hipX + rel + (far ? -1.6 : 0.8);
    const gaitFy = (far ? 51.1 : 52.4) - lift;
    const idleFx = hipX + idleStep * 1.8 + hangSway + (pose.climb ? (far ? -2.4 : 2.4) : 0)
      + sitK * 2.5
      + (front ? 1 : -1) * (landK * 2.4 + startleK * 1.7 + airK * 2.6)
      - sleepK * (front ? 2.4 : -1.2);
    const idleFy = 52.4 - idleStep * 2.6
      + (pose.dangle || pose.hang ? 2.6 + Math.sin(pose.t / 300 + phaseOff * 6.28) * 1.9 : 0)
      - sitK * 1.2 - airK * 3.4 - sleepK * 2.5;
    const fx = idleFx + (gaitFx - idleFx) * blend;
    const fy = idleFy + (gaitFy - idleFy) * blend;
    const hy = hipY + by + sitK * 2.4 + sleepK * 3.4;
    const bow = (2.7 + lift * blend * 0.7) * (front ? 1 : -1);
    const kx = (hipX + fx) / 2 + bow;
    const ky = hy + (fy - hy) * 0.44 - lift * blend * 0.42;
    const ti = far ? 4 : 2;
    const tiD = far ? 5 : 4;
    seg(hipX, hy + 0.8, kx, ky + 0.8, 6.0, P.outline);
    seg(kx, ky + 0.8, fx, fy - 0.2, 4.3, P.outline);
    seg(hipX, hy, kx, ky, 4.6, toneAt(hipX, ti));
    disc(hipX, hy + 0.4, 2.5, toneAt(hipX, ti));
    seg(hipX - 0.6, hy - 1.7, kx - 0.6, ky - 1.7, 2.0, toneAt(hipX, ti - 1));
    seg(hipX + 0.8, hy + 2.2, kx + 0.8, ky + 2.2, 1.8, toneAt(hipX, tiD));
    for (let i = 1; i <= 3; i++) {
      const tx = hipX + (kx - hipX) * i / 4;
      const ty = hy + (ky - hy) * i / 4;
      px(tx - 0.5, ty - 0.5, 1.1, 1.1, toneAt(hipX, tiD));
    }
    seg(kx, ky, fx, fy, 3.3, toneAt(hipX, ti));
    seg(kx - 0.4, ky - 1.0, fx - 0.4, fy - 1.0, 1.4, toneAt(hipX, ti - 1));
    disc(kx, ky, 2.0, toneAt(hipX, ti));
    const curlToe = (!step.planted && blend > 0.3) ? 1.5 : 0;
    const toeD = far ? 5 : 4;
    const toeL = far ? 3 : 2;
    px(fx - 4.3, fy - 1.5 - curlToe * 0.3, 4.0, 2.6, P.outline);
    px(fx - 3.9, fy - 1.2 - curlToe * 0.3, 3.3, 2.0, toneAt(fx, toeD));
    px(fx - 3.5, fy - 1.2 - curlToe * 0.3, 1.7, 1.0, toneAt(fx, toeL));
    px(fx + 0.2, fy - 1.5 - curlToe * 0.3, 4.0, 2.6, P.outline);
    px(fx + 0.6, fy - 1.2 - curlToe * 0.3, 3.3, 2.0, toneAt(fx, toeD));
    px(fx + 1.0, fy - 1.2 - curlToe * 0.3, 1.7, 1.0, toneAt(fx, toeL));
    px(fx - 1.2, fy - 2.3, 2.4, 1.8, toneAt(fx, ti));
  };

  if (!pose.armUp) foot(57, 34, 0.50, true, true);
  foot(28, 34, 0.10, true, false);

  const puff = pose.puff || 0;
  const gulp = pose.gulp || 0;
  const aimDip = pose.aimDip || 0;
  const headDx = pose.headX || 0;
  const headDy = pose.headY || 0;
  const sitDrop = sitK * 2.6;
  const outline = [
    [16, 33], [15, 29], [16.5, 24],
    [22, 18.8], [30, 15.8], [39, 14.5], [46, 15.0],
    [50, 16.4], [54, 19],
    [55, 13.5], [57.5, 8], [61, 5.8],
    [64.5, 7.8], [66.5, 12],
    [70, 15.5], [74, 18],
    [77.5, 20], [80, 22], [79.6, 24.8],
    [76.5, 27], [71.5, 28],
    [68, 32], [62, 36],
    [53, 38.6], [43, 39.4],
    [34, 38.4], [24, 36.8],
  ].map(([x, y]) => {
    const headK = x > 54 ? 1 : x > 44 ? 0.5 : 0.2;
    const fanK = (x > 58 && x < 76 && y > 24) ? 1 : 0;
    const puffY = puff * (y > 25 ? 2.6 : -1.5) * (x > 26 && x < 72 ? 1 : 0.3) + puff * fanK * 2.2;
    const gulpY = gulp * fanK * 2.4;
    const curlX = -sleepK * (x > 54 ? 2.6 : x > 40 ? 0.8 : 0) + startleK * (x > 54 ? 0.9 : 0);
    const curlY = sleepK * (x > 54 ? 3.4 : x > 40 ? 1.4 : -0.8) - startleK * (x > 54 ? 1.7 : 0.4);
    return [
      x + lean * headK + puff * fanK * 1.2 + curlX,
      y + by + sitDrop + puffY + gulpY + curlY + (x > 68 ? aimDip : 0),
    ];
  });

  const rowSpan = (y) => {
    let lo = 1e9;
    let hi = -1e9;
    for (let i = 0; i < outline.length; i++) {
      const [x1, y1] = outline[i];
      const [x2, y2] = outline[(i + 1) % outline.length];
      if ((y1 <= y && y2 > y) || (y2 <= y && y1 > y)) {
        const x = x1 + (y - y1) / (y2 - y1) * (x2 - x1);
        lo = Math.min(lo, x);
        hi = Math.max(hi, x);
      }
    }
    return hi > lo ? [lo, hi] : null;
  };

  const spans = [];
  const colTop = {};
  const colBot = {};
  for (let y = 1; y <= 54; y++) {
    const s = rowSpan(y + 0.5);
    spans[y] = s;
    if (s) {
      for (let x = Math.ceil(s[0]); x <= s[1]; x++) {
        if (colTop[x] == null) colTop[x] = y;
        colBot[x] = y;
      }
    }
  }

  const bars = [25, 35, 45];
  for (let y = 1; y <= 54; y++) {
    const span = spans[y];
    if (!span) continue;
    const [x0, x1] = span;
    for (let x = Math.floor(x0); x <= x1; x++) {
      const top = colTop[x] == null ? y : colTop[x];
      const bot = colBot[x] == null ? y : colBot[x];
      const yy = y - DROP;
      if (x <= x0 + 0.7 || x >= x1 - 1.3 || y <= top + 0.4 || y >= bot - 0.4) {
        px(x, y, 1, 1, P.outline);
        continue;
      }
      const depth = Math.max(1, bot - top);
      const t = (y - top) / depth;
      let ti = Math.round(t * 4.4 + (((x + y) % 2) ? 0.2 : -0.2));
      if (y === top + 1 && x < 55) ti = Math.min(ti, 1);
      if (y >= bot - 2) ti = Math.max(ti, 4);
      if (x >= 55 && yy <= 16) ti += (x < 62 - (yy - 6) * 0.3) ? 1 : -1;
      if (x >= 70 && yy <= 21 && y < top + 4) ti -= 1;
      if (x >= 63 && x < 74 && yy >= 24) ti += 1;
      if (yy >= 17 && yy <= 37 && x < 56) {
        const row = (yy / 3.5) | 0;
        const u = (x + (row % 2) * 2.2) % 4.4;
        const v = yy % 3.5;
        if (v > 2.4 && u > 0.3 && u < 4.1) ti += 1;
        else if (v < 0.6 && u > 1.4 && u < 3.0 && pixHash2(x, yy) < 60) ti -= 1;
      }
      if (x >= 55 && yy <= 17 && ((x + yy * 2) % 6 === 0)) ti += 1;
      if (x >= 55 && yy <= 12 && pixHash2(x, yy) < 24) ti -= 1;
      const hs = pixHash2(x * 3, y * 3);
      if (hs < 3) ti -= 1;
      else if (hs > 97) ti += 1;
      let c = toneAt(x, ti);
      if (yy >= 18 && yy <= 37 && x < 56) {
        for (const bx of bars) {
          const slant = (yy - 27) * 0.15;
          const half = 1.9 - Math.abs(yy - 27) * 0.04;
          const d = Math.abs(x - (bx + slant));
          if (patK > 0.5) {
            const sd = ((x - bx) / 3.3) ** 2 + ((yy - 23) / 3.1) ** 2;
            const sd2 = ((x - bx - 2) / 2.5) ** 2 + ((yy - 31) / 2.5) ** 2;
            if (sd < 1 || sd2 < 1) c = P.bar;
          } else if (d < half && pixHash2(bx | 0, yy) > 14) c = d > half - 1.0 ? P.barDeep : P.bar;
          const sd = ((x - bx - slant) / 1.7) ** 2 + ((yy - 27) / 2.7) ** 2;
          if (sd < 1) c = P.spot;
        }
      }
      if (x >= 18 && x <= 54) {
        const sy = 28 + Math.round(Math.sin((x - 18) / 36 * Math.PI) * 1.5);
        if (yy === sy && x % 10 !== 9) c = P.stripe;
        if (yy === sy + 2 && x % 6 === 2) c = P.stripe;
      }
      if (x < 58 && y >= bot - 5 && yy > 32 && !(y === bot - 5 && (x % 2 === 0))) {
        c = (yy % 3 === 0 || x % 5 === 0) ? P.bellyShade : P.belly;
        if (y >= bot - 2) c = P.bellyShade;
      }
      if (x >= 60 && x <= 71 && yy >= 28 && yy <= 36 && ((x - yy) % 4 === 0)) c = P.bar;
      px(x, y, 1, 1, c);
    }
  }

  // dorsal crest
  for (let i = 0; i < 11; i++) {
    const x = 18.5 + i * 3.35;
    const topY = colTop[Math.round(x)] == null ? 17 : colTop[Math.round(x)];
    const hgt = (2.2 + Math.sin(i / 10 * Math.PI) * 1.8 + (pose.flash ? 1.2 : 0)
      + Math.sin(pose.t / 720 + i * 0.9) * 0.25) * (1 - sleepK * 0.45) + startleK * 1.7;
    for (let r = 0; r < hgt; r++) {
      const w = Math.max(1.0, 3.4 - r * 1.05);
      px(x + (3.4 - w) / 2 - r * 0.45, topY - 1 - r, w, 1, r > hgt - 1.4 ? P.outline : P.crest);
    }
    px(x + 0.3, topY - 1, 1, Math.max(1, hgt - 1.2), toneAt(x, 1));
  }

  // casque ridge
  for (let i = 0; i <= 8; i++) {
    const k = i / 8;
    px(61.5 + k * 9 + lean + headDx, 7.2 + k * k * 9.5 + by + sitDrop + headDy, 1.6, 1.3, toneAt(66, 0));
    px(60.6 - k * 4.6 + lean * 0.8 + headDx, 7.6 + k * 7.5 + by + sitDrop + headDy, 1.4, 1.3, P.outline);
  }

  // throat fan
  if (puff > 0.12) {
    for (let x = 59; x <= 72; x++) {
      const botY = colBot[Math.round(x + lean + headDx)] == null ? 35 + by + sitDrop : colBot[Math.round(x + lean + headDx)];
      const depth = puff * Math.max(0, 6.2 - Math.abs(x - 65.5) * 0.62);
      if (depth < 0.8) continue;
      px(x + lean + headDx, botY - 0.5, 1.7, depth, (x % 3 === 0) ? P.barDeep : toneAt(x, 1));
      px(x + lean + headDx, botY + depth - 1.2, 1.7, 1.2, P.outline);
    }
  }
  const fan = (pose.flash ? 4.8 : 3.0) + puff * 2.4;
  for (let i = 0; i < 8; i++) {
    const x = 59.5 + i * 1.75 + lean + headDx;
    const botY = colBot[Math.round(x)] == null ? 35 : colBot[Math.round(x)];
    const hgt = fan - Math.abs(i - 3.5) * 0.5;
    px(x, botY, 1.5, hgt, P.crest);
    px(x, botY + hgt - 1, 1.5, 1, P.outline);
  }

  // mouth & expressions
  const mx = 79.6 + lean + headDx;
  const my = 24.8 + by + sitDrop + headDy + aimDip;
  if (pose.mouth === 'sad') {
    for (let i = 0; i < 10; i++) px(mx - i, my + Math.sin(i / 10 * Math.PI) * 1.4, 1.2, 1.2, P.outline);
  } else if (pose.mouth === 'wavy') {
    for (let i = 0; i < 10; i++) px(mx - i, my + Math.sin(i * 1.15) * 1.1, 1.2, 1.2, P.outline);
  } else {
    for (let i = 0; i < 10; i++) px(mx - i, my - Math.sin(i / 10 * Math.PI) * 1.1, 1.2, 1.2, P.outline);
  }
  px(mx - 9.5, my + 1.7, 8.5, 1, toneAt(mx - 4, 4));

  if (pose.mouthOpen) {
    px(mx - 7.2, my + 1, 7.4, 3.4, '#7c2d3e');
    px(mx - 2.0, my + 2.4, 2.6, 2.0, TONGUE_COLOR);
    px(mx - 7.2, my + 3.9, 7.4, 1, P.outline);
  } else if (pose.mouth === 'smile') {
    px(mx - 6.4, my + 0.9, 6.2, 2.2, '#7c2d3e');
    px(mx - 4.6, my + 2.2, 3.4, 1.4, TONGUE_COLOR);
    px(mx - 6.4, my + 3.0, 6.2, 1, P.outline);
    px(mx - 10.6, my - 1.9, 1.7, 1.7, P.outline);
    px(mx - 9.6, my - 1.0, 1.5, 1.5, P.outline);
  } else if (pose.mouth === 'smug') {
    px(mx - 10.6, my - 2.1, 1.7, 1.7, P.outline);
    px(mx - 9.4, my - 1.1, 1.5, 1.5, P.outline);
  } else if (pose.mouth === 'o') {
    disc(mx - 3.4, my + 1.7, 2.1, P.outline);
    disc(mx - 3.4, my + 1.7, 1.45, '#7c2d3e');
    px(mx - 4.1, my + 2.2, 1.6, 1.2, TONGUE_COLOR);
  } else if (pose.mouth === 'yawn') {
    disc(mx - 4.4, my + 2.4, 3.2, P.outline);
    disc(mx - 4.4, my + 2.4, 2.5, '#7c2d3e');
    px(mx - 6.2, my + 3.8, 3.8, 1.7, TONGUE_COLOR);
    px(mx - 7.2, my + 5.6, 6.4, 1.1, P.outline);
  } else if (pose.mouth === 'flat') {
    px(mx - 9.5, my + 0.3, 9.5, 1.4, P.outline);
  }

  if (pose.blush) {
    const blushA = typeof pose.blush === 'number' ? Math.min(82, Math.round(pose.blush * 55)) : 44;
    for (let bx2 = 61; bx2 <= 67; bx2++) {
      for (let by2 = 26; by2 <= 28; by2++) {
        if (pixHash2(bx2 * 3, by2 * 7) < blushA) px(bx2 + lean + headDx, by2 + by + sitDrop + headDy, 1.5, 1.3, '#ff9d8a');
      }
    }
  }
  px(mx - 2.4, my - 3.6, 1.6, 1.6, P.outline);
  for (let i = 0; i < 6; i++) px(mx - 3 - i * 1.5, my - 5.2 - i * 0.9, 1.5, 1.2, toneAt(mx, 0));
  for (let i = 0; i < 12; i++) px(54.6 + Math.sin(i / 11 * Math.PI) * 1.5 + lean * 0.5 + headDx * 0.5, 18 + i * 1.4 + by + sitDrop + headDy * 0.6, 1.3, 1.5, toneAt(55, 5));
  for (let i = 0; i < 8; i++) px(63 + i * 1.5 + lean + headDx, 25.8 - Math.sin(i / 7 * Math.PI) * 1.2 + by + sitDrop + headDy + aimDip * 0.5, 1.5, 1.2, toneAt(67, 4));

  // turret eyes (supports full expression range)
  const eye = (ex, ey, r, look, lid, far) => {
    const base = far ? 4 : 3;
    const lit = far ? 2 : 1;
    const hi = far ? 1 : 0;
    const deep = far ? 5 : 4;
    disc(ex, ey + 0.9, r + 1.1, P.outline);
    disc(ex, ey, r + 0.7, toneAt(ex, base));
    const ax = ex + look.x * r * 0.36;
    const ay = ey + look.y * r * 0.36;
    disc(ex - r * 0.18 + look.x * r * 0.14, ey - r * 0.3 + look.y * r * 0.14, r * 0.74, toneAt(ex, lit));
    disc(ex - r * 0.34 + look.x * r * 0.1, ey - r * 0.46 + look.y * r * 0.1, r * 0.4, toneAt(ex, hi));
    for (let gy = -r; gy <= r; gy += 1.7) {
      for (let gx = -r; gx <= r; gx += 1.7) {
        const d = Math.hypot(gx, gy);
        if (d > r - 0.4 || d < r * 0.34) continue;
        const hsh = pixHash2(Math.round(ex + gx) * 3, Math.round(ey + gy) * 5);
        if (hsh < 34) px(ex + gx, ey + gy, 1.5, 1.5, toneAt(ex, d > r * 0.72 ? deep : base));
        else if (hsh > 88) px(ex + gx, ey + gy, 1.4, 1.4, toneAt(ex, lit));
      }
    }
    for (const rr of [0.58, 0.82]) {
      for (let a = 0; a < Math.PI * 2; a += 0.3) {
        const rx = ax + Math.cos(a) * r * rr;
        const ry = ay + Math.sin(a) * r * rr;
        if (Math.hypot(rx - ex, ry - ey) > r - 0.3) continue;
        if (pixHash2(Math.round(rx * 2), Math.round(ry * 2)) < 62) {
          px(rx, ry, 1.4, 1.4, toneAt(ex, Math.sin(a) > 0.25 ? deep : base));
        }
      }
    }
    for (let a = 0; a < Math.PI * 2; a += 0.26) {
      const rx = ex + Math.cos(a) * (r - 0.2);
      const ry = ey + Math.sin(a) * (r - 0.2);
      px(rx, ry, 1.6, 1.6, ((a * 3) | 0) % 2 ? toneAt(ex, base) : toneAt(ex, deep));
    }
    const pupilK = pose.pupilK || 1;
    if (lid > 0.8) {
      for (let a = Math.PI * 0.1; a <= Math.PI * 0.9; a += 0.14) {
        px(ax + Math.cos(a) * r * 0.44, ay + Math.sin(a) * r * 0.3 - r * 0.05, 1.8, 1.8, P.outline);
      }
      px(ax - r * 0.42, ay - r * 0.3, r * 0.84, 1.3, toneAt(ex, base));
    } else {
      const open = Math.max(0.12, 1 - lid * 0.88);
      const ringR = Math.max(far ? 1.05 : 1.5, r * (far ? 0.33 : 0.4) * Math.min(1.18, pupilK) * (0.55 + 0.45 * open));
      for (let a = 0; a < Math.PI * 2; a += 0.24) {
        const rx = ax + Math.cos(a) * ringR;
        const ry = ay + Math.sin(a) * ringR * (0.45 + 0.55 * open);
        px(rx, ry, 1.7, 1.7, ((a * 4) | 0) % 2 ? toneAt(ex, deep) : toneAt(ex, base));
      }
      const apR = Math.max(far ? 0.5 : 0.9, r * (far ? 0.17 : 0.26) * pupilK * open);
      disc(ax, ay, apR + (far ? 0.35 : 0.7), P.outline);
      if (!far) disc(ax, ay, apR, '#b97e26');
      if (r > 4 && pose.expr === 'dizzy') {
        px(ax - 1.2, ay - 0.5, 2.4, 1.0, '#fff3d6');
        px(ax - 0.5, ay - 1.2, 1.0, 2.4, '#fff3d6');
      } else {
        disc(ax, ay, Math.max(0.55, apR * 0.68), far ? P.outline : '#160f06');
        if (!far && r > 4) px(ax - apR * 0.55, ay - apR * 0.7, 1.1, 1.1, '#fff3d6');
      }
      if (lid > 0.08) {
        const droopH = lid * ringR * 1.15;
        for (let gx = -ringR; gx <= ringR; gx += 1.5) {
          const edge = Math.sqrt(Math.max(0, ringR * ringR - gx * gx));
          px(ax + gx, ay - edge - 0.6, 1.6, Math.min(droopH, edge + droopH * 0.4), toneAt(ex, base));
        }
      }
      if (r > 4 && (pose.expr === 'focused' || pose.expr === 'angry')) {
        const slope = pose.expr === 'angry' ? 0.48 : 0.3;
        for (let i = -r; i <= r; i += 1.4) {
          const edgeY = ey - r * 0.98 + ((i + r) / (2 * r)) * r * slope;
          px(ex + i, ey - r - 0.6, 1.7, Math.max(1, edgeY - (ey - r - 0.6)), toneAt(ex, base));
          px(ex + i, edgeY, 1.7, 1.2, P.outline);
        }
      }
      if (r > 4 && pose.expr === 'sad') {
        for (let i = -r; i <= r; i += 1.4) {
          const edgeY = ey - r * 0.72 - ((i + r) / (2 * r)) * r * 0.28;
          px(ex + i, edgeY, 1.6, 1.2, P.outline);
        }
      }
      if (r > 4 && (pose.expr === 'happy' || pose.expr === 'content')) {
        for (let a = Math.PI * 1.08; a <= Math.PI * 1.92; a += 0.13) {
          px(ax + Math.cos(a) * ringR * 1.25, ay + Math.sin(a) * ringR * 0.72 + ringR * 0.85, 1.6, 1.6, P.outline);
        }
        px(ax - ringR * 1.1, ay + ringR * 0.95, ringR * 2.2, r * 0.3, toneAt(ex, lit));
      }
    }
  };

  eye(54.6 + lean * 0.6 + headDx * 0.8, 11.6 + by + sitDrop + headDy * 0.9, 2.5, pose.eyeB, pose.lidB, true);
  eye(67 + lean + headDx, 18.2 + by + sitDrop + headDy + aimDip * 0.6, 6.6, pose.eyeA, pose.lidA, false);
  for (let i = 0; i < 7; i++) {
    px(62 + i * 1.6 + lean + headDx, 12 - Math.sin(i / 6 * Math.PI) * 1.3 + by + sitDrop + headDy, 1.7, 1.3, toneAt(66, 0));
  }

  if (pose.armUp) {
    const k = pose.armK == null ? 1 : pose.armK;
    const sx2 = 55 + lean;
    const sy2 = 35 + by + sitDrop;
    let tx2 = 64 + lean;
    let ty2 = 17 + by;
    if (pose.armMode === 'scratch') {
      tx2 = 58.5 + lean + Math.sin(pose.t / 52) * 1.7;
      ty2 = 10.5 + by + sitDrop + Math.cos(pose.t / 52) * 1.3;
    } else if (pose.armMode === 'stretch') {
      tx2 = 75 + lean;
      ty2 = 49.5;
    }
    const hx = sx2 + (tx2 - sx2) * k;
    const hy2 = sy2 + (ty2 - sy2) * k + Math.sin(pose.t / 520) * 0.7 * k;
    const ex2 = (sx2 + hx) / 2 + 4.5 * k;
    const ey2 = (sy2 + hy2) / 2 + 2;
    seg(sx2, sy2 + 0.8, ex2, ey2 + 0.8, 6.2, P.outline);
    seg(ex2, ey2 + 0.8, hx, hy2 + 0.8, 4.6, P.outline);
    seg(sx2, sy2, ex2, ey2, 4.8, toneAt(sx2, 2));
    seg(ex2, ey2, hx, hy2, 3.5, toneAt(sx2, 2));
    seg(sx2 - 1, sy2 - 1, ex2 - 1, ey2 - 1, 1.7, toneAt(sx2, 1));
    px(hx - 3.6, hy2 - 1.8, 3.6, 2.8, toneAt(hx, 4));
    px(hx + 0.8, hy2 - 1.8, 3.6, 2.8, toneAt(hx, 4));
    px(hx - 0.9, hy2 - 3.2, 2.2, 1.9, toneAt(hx, 3));
  } else {
    foot(57 - 2, 36, 0, false, true);
  }
  foot(26, 35.5, 0.60, false, false);
}

/**
 * 纯 Canvas 2D 像素画布与粒子/着色特效渲染器
 */
class PixelPuppetRenderer {
  constructor(pack = null) {
    this.pack = pack;
    this.naturalColor = pixHexRgb((pack && pack.palette && pack.palette.body) || '#3f9e57');
    this.canvas = null;
    this.ctx = null;
    this.sprite = null;
    this.sg = null;
    this.particles = [];
    this.stains = [];
    this._onResize = null;
    this._initCanvases();
  }

  _initCanvases() {
    if (typeof document === 'undefined') return;
    const canvas = document.createElement('canvas');
    canvas.className = 'pawge-pixel-canvas';
    canvas.setAttribute('data-pawge-ignore', 'true');
    canvas.setAttribute('aria-hidden', 'true');
    canvas.style.cssText = 'position:fixed;inset:0;z-index:998;pointer-events:none;image-rendering:pixelated';
    (document.body || document.documentElement).appendChild(canvas);
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');

    const sprite = document.createElement('canvas');
    sprite.width = PIXEL_GW;
    sprite.height = PIXEL_GH;
    this.sprite = sprite;
    this.sg = sprite.getContext('2d');

    this._onResize = () => {
      if (this.canvas) {
        this.canvas.width = window.innerWidth;
        this.canvas.height = window.innerHeight;
      }
    };
    this._onResize();
    if (typeof window !== 'undefined') {
      window.addEventListener('resize', this._onResize, { passive: true });
    }
  }

  setLayer(zIndex, opacity) {
    if (!this.canvas) return;
    if (zIndex != null) this.canvas.style.zIndex = String(zIndex);
    if (opacity != null) this.canvas.style.opacity = String(opacity);
  }

  spawnParticles(x, y, kind, n, power, colors, up) {
    const stamp = PIXEL_STAMPS[kind];
    if (!stamp) return;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = (0.6 + Math.random() * 2.2) * power;
      this.particles.push({
        x, y,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v - (up == null ? 1.6 : up),
        stamp,
        color: colors[i % colors.length],
        size: kind === 'leaf' ? 3 : 3 + (Math.random() * 3 | 0),
        rot: (Math.random() - 0.5) * 1.2,
        vr: (Math.random() - 0.5) * 0.22,
        life: 1,
        decay: 0.009 + Math.random() * 0.012,
        grav: kind === 'leaf' ? 0.045 : 0.13,
        flutter: kind === 'leaf' || kind === 'leafB',
      });
    }
  }

  addStain(x, y, r, color, alpha) {
    const blobs = [];
    for (let i = 0; i < 10; i++) {
      blobs.push({
        dx: (Math.random() - 0.5) * r * 1.7,
        dy: (Math.random() - 0.5) * r * 0.5,
        w: r * (0.35 + Math.random() * 0.6),
        h: r * (0.15 + Math.random() * 0.28),
      });
    }
    this.stains.push({ x, y, blobs, color, alpha, life: 1, bloom: 0.3 });
  }

  drawStamp(p) {
    const ctx = this.ctx;
    if (!ctx || !p.stamp) return;
    const s = p.size;
    const rows = p.stamp;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.rot || 0);
    ctx.globalAlpha = Math.max(0, Math.min(1, p.life));
    ctx.fillStyle = p.color;
    const ox = -rows[0].length * s / 2;
    const oy = -rows.length * s / 2;
    rows.forEach((r, j) => {
      for (let i = 0; i < r.length; i++) {
        if (r[i] === '1') ctx.fillRect(ox + i * s, oy + j * s, s, s);
      }
    });
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  renderFrame(state) {
    const ctx = this.ctx;
    if (!ctx || !this.canvas) return;
    const {
      now, dt, scrollX, scrollY, frozen, reduced,
      x, y, dir, heightAboveGround, groundY, climbSide,
      palette, poseFrame, flashStrength, castVisual,
    } = state;

    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);

    // stains
    const easeOut = (k) => 1 - Math.pow(1 - k, 3);
    for (let i = this.stains.length - 1; i >= 0; i--) {
      const s = this.stains[i];
      if (!frozen) { s.bloom = Math.min(1, s.bloom + 0.05 * dt); s.life -= 0.006 * dt; }
      if (s.life <= 0) { this.stains.splice(i, 1); continue; }
      const b = 0.55 + easeOut(s.bloom) * 0.45;
      ctx.globalAlpha = s.alpha * s.life;
      ctx.fillStyle = s.color;
      s.blobs.forEach((bl) => {
        ctx.fillRect(
          Math.round((s.x - scrollX + bl.dx * b - bl.w * b / 2) / 3) * 3,
          Math.round((s.y - scrollY + bl.dy * b - bl.h / 2) / 3) * 3,
          Math.round(bl.w * b / 3) * 3,
          Math.round(bl.h / 3) * 3,
        );
      });
      ctx.globalAlpha = 1;
    }

    // particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      if (!frozen) {
        p.vy += p.grav * dt;
        if (p.flutter) {
          p.vx += Math.sin(now / 130 + p.rot * 6) * 0.05 * dt;
          p.vx *= 0.985;
          p.vy = Math.min(p.vy, 1.5);
        }
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.rot += p.vr * dt;
        p.life -= p.decay * dt;
      }
      if (p.life <= 0) { this.particles.splice(i, 1); continue; }
      this.drawStamp({ ...p, x: p.x - scrollX, y: p.y - scrollY });
    }

    // contact shadow
    const sx = x - scrollX;
    const sy = y - scrollY;
    const shScale = Math.max(0.45, 1 - heightAboveGround / 260);
    if (heightAboveGround < 240 && !poseFrame.climb) {
      ctx.fillStyle = `rgba(38,50,56,${(0.17 * shScale).toFixed(3)})`;
      const shY = (groundY - scrollY) - 3;
      ctx.fillRect(sx - 42 * shScale, shY, 84 * shScale, 5);
      ctx.fillRect(sx - 28 * shScale, shY - 3, 56 * shScale, 3);
    }

    // draw chameleon onto offscreen pixel sprite
    if (this.sg) {
      this.sg.clearRect(0, 0, PIXEL_GW, PIXEL_GH);
      drawPixelChameleon(this.sg, palette, poseFrame);
    }

    // transform sprite onto main canvas
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.translate(sx, sy);
    if (poseFrame.climb) {
      ctx.translate(0, -44);
      ctx.rotate(climbSide * -Math.PI / 2);
      ctx.translate(0, 56);
    } else if (poseFrame.hang) {
      ctx.translate(0, -46);
      ctx.rotate(Math.atan2(poseFrame.anchorX - x, poseFrame.anchorY - (y - 46)) * 0.35);
      ctx.translate(0, 46);
    }
    if (poseFrame.turnRatio != null) {
      const u = poseFrame.turnRatio * 2;
      const edge = Math.max(0.22, Math.abs(1 - u));
      ctx.scale(dir * edge * (1 + (poseFrame.squash || 0) * 0.25), 1 - (poseFrame.squash || 0) * 0.22);
    } else {
      const sq = poseFrame.squash || 0;
      const landStretch = poseFrame.landK ? -poseFrame.landK * 0.12 : 0;
      const pokeSq = poseFrame.pokeK ? poseFrame.pokeK * 0.14 : 0;
      ctx.scale(dir * (1 + sq * 0.24 - landStretch + pokeSq), 1 - sq * 0.22 + landStretch - pokeSq);
    }
    if (castVisual && castVisual.shedCanvas && castVisual.shedOutline && castVisual.t >= 18) {
      const k = Math.min(1, (castVisual.t - 18) / 150);
      const peel = Math.min(1, k * 1.6);
      ctx.save();
      ctx.globalAlpha = Math.max(0, 0.92 * (1 - Math.max(0, k - 0.45) * 1.7));
      ctx.translate(-peel * 74, -Math.sin(peel * Math.PI * 0.72) * 46 + Math.sin(castVisual.t / 15) * 4 * k);
      ctx.rotate(-peel * 0.42);
      const scX = 1 - k * 0.34;
      const scY = 1 + peel * 0.06 - k * 0.2;
      for (const [dx, dy] of [[-4, 0], [4, 0], [0, -4], [0, 4], [-3, -3], [3, 3]]) {
        ctx.drawImage(castVisual.shedOutline, -PIXEL_W / 2 * scX + dx, -PIXEL_H * scY + dy, PIXEL_W * scX, PIXEL_H * scY);
      }
      ctx.drawImage(castVisual.shedCanvas, -PIXEL_W / 2 * scX, -PIXEL_H * scY, PIXEL_W * scX, PIXEL_H * scY);
      ctx.restore();
      ctx.globalAlpha = 1;
    }
    if (this.sprite) ctx.drawImage(this.sprite, -PIXEL_W / 2, -PIXEL_H, PIXEL_W, PIXEL_H);
    ctx.restore();

    if (castVisual && typeof castVisual.renderOverlay === 'function') {
      castVisual.renderOverlay(ctx, { now, dt, scrollX, scrollY, sx, sy, dir, palette, reduced, drawStamp: (p) => this.drawStamp(p) });
    }
  }

  destroy() {
    if (this._onResize && typeof window !== 'undefined') {
      window.removeEventListener('resize', this._onResize);
      this._onResize = null;
    }
    if (this.canvas) {
      this.canvas.remove();
      this.canvas = null;
    }
    this.ctx = null;
    this.sprite = null;
    this.sg = null;
    this.particles = [];
    this.stains = [];
  }
}

// ===== packages/puppet/src/renderer-pixel.js =====
/**
 * Pawge Pixel Puppet Actor — 纯像素木偶引擎（零 DOM 感知、零寻路、零大脑）
 * 对齐 PetPuppetEngine 接口约定，仅负责接收姿态/表情/视线/坐标驱动并渲染像素画布。
 */

const pixClamp = (v, a, b) => Math.max(a, Math.min(b, v));

const PIXEL_EXPRESSION_MAP = {
  neutral: 'neutral',
  happy: 'happy',
  content: 'content',
  sad: 'sad',
  angry: 'angry',
  surprised: 'surprised',
  sleepy: 'sleepy',
  shy: 'shy',
  dizzy: 'dizzy',
  smug: 'smug',
  thinking: 'thinking',
  focused: 'focused',
  display: 'display',
  // aliases used internally
  normal: 'neutral',
  aim: 'focused',
};

const PIXEL_POSE_MAP = {
  stand: 'idle',
  idle: 'idle',
  walk: 'walk',
  climb: 'climb',
  jump: 'jump',
  crouch: 'crouch',
  fall: 'fall',
  land: 'idle',
  drag: 'drag',
  turn: 'turn',
  cast: 'cast',
  sit: 'sit',
  sleep: 'sleep',
  sleep_enter: 'sleep',
  sleep_wake: 'idle',
  cover_eyes: 'cover_eyes',
  look_around: 'look',
  look: 'look',
  yawn_stretch: 'yawn',
  yawn: 'yawn',
  puff: 'puff',
  stretch: 'stretch',
  scratch: 'scratch',
  read: 'look',
  wave: 'puff',
  groom: 'scratch',
  eat: 'yawn',
  bounce: 'puff',
  pounce: 'stretch',
  peek: 'look',
  startle: 'idle',
};

const EXPRESSION_LIST = [
  'neutral', 'happy', 'content', 'sad', 'angry', 'surprised',
  'sleepy', 'shy', 'dizzy', 'smug', 'thinking', 'focused', 'display',
];

class PixelPuppetActor {
  constructor(pack = null, options = {}) {
    this.pack = pack;
    this.options = options;
    this.renderer = new PixelPuppetRenderer(pack);
    this.naturalColor = this.renderer.naturalColor.slice();
    this.metrics = { gw: PIXEL_GW, gh: PIXEL_GH, w: PIXEL_W, h: PIXEL_H, stride: PIXEL_STRIDE };
    this.stamps = PIXEL_STAMPS;
    this.colors = { tongue: TONGUE_COLOR, tongueDark: TONGUE_DARK };

    this.color = this.naturalColor.slice();
    this.colorTarget = this.naturalColor.slice();

    this.pose = 'idle';
    this.act = null;
    this.actT = 0;
    this.actDur = 90;

    this.expression = 'neutral';
    this.facing = -1;
    this.speed = 0;
    this.gazeMode = 'auto';
    this.lookX = 0;
    this.lookY = 0;
    this.blushOverride = null;
    this.backdropMode = 'light';

    // World/locomotion-driven kinematics (set by PixelWalker or direct test driver)
    this.x = typeof window !== 'undefined' ? (window.innerWidth || 1280) - 190 : 400;
    this.y = 320;
    this.groundY = 320;
    this.vx = 0;
    this.vy = 0;
    this.gait = 0;
    this.gaitBlend = 0;
    this.turnRatio = null;
    this.climbSide = -1;

    // Micro-animation springs & blends
    this.sitK = 0;
    this.sleepK = 0;
    this.squash = 0;
    this.landT = 0;
    this.pokeT = 0;
    this.lidA = 0;
    this.lidB = 0;
    this.blinkAt = 0;
    this.eyeA = { x: 0, y: 0 };
    this.eyeB = { x: 0.3, y: 0.1 };
    this.eyeBT = 0;
    this.flashUntil = 0;
    this.flashStrength = 0;
    this.startleUntil = 0;
    this.gazeDir = 0;

    this.castVisual = null;
    this.paused = false;
    this.timeScale = 1;
    this.frozen = false;

    this._reducedMotion = options.reducedMotion != null
      ? Boolean(options.reducedMotion)
      : (typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)').matches : false);

    this._listeners = new Set();
    this._rafId = 0;
    this._lastNow = typeof performance !== 'undefined' ? performance.now() : 0;
    this._destroyed = false;
  }

  onEvent(cb) {
    if (typeof cb === 'function') this._listeners.add(cb);
    return () => this._listeners.delete(cb);
  }

  _emit(layer, action, detail = '') {
    const evt = { ts: new Date(), layer, action, detail };
    for (const cb of this._listeners) {
      try { cb(evt); } catch (_) {}
    }
  }

  start() {
    if (this._destroyed || this._rafId) return this;
    if (typeof requestAnimationFrame !== 'function') return this;
    this._lastNow = performance.now();
    const tick = (now) => {
      if (this._destroyed) return;
      this._rafId = requestAnimationFrame(tick);
      if (this.paused) return;
      const dtSec = Math.min(0.05, Math.max(0.001, (now - this._lastNow) / 1000)) * this.timeScale;
      this._lastNow = now;
      this.step(dtSec, now);
    };
    this._rafId = requestAnimationFrame(tick);
    return this;
  }

  stop() {
    if (this._rafId && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this._rafId);
    }
    this._rafId = 0;
    return this;
  }

  setPose(poseName) {
    const mapped = PIXEL_POSE_MAP[poseName] || 'idle';
    const isAct = ['look', 'yawn', 'puff', 'stretch', 'scratch'].includes(mapped);
    if (isAct) {
      this.pose = 'idle';
      this.act = mapped;
      this.actT = 0;
      this.actDur = mapped === 'yawn' ? 115 : mapped === 'puff' ? 100 : mapped === 'look' ? 120 : 88;
    } else {
      if (mapped !== 'idle' && mapped !== 'sit') this.act = null;
      else if (mapped === 'idle' && poseName === 'stand') this.act = null;
      this.pose = mapped;
    }
    this._emit('actor', 'pose', String(poseName));
    return this;
  }

  setExpression(expr) {
    const key = String(expr || 'neutral');
    this.expression = PIXEL_EXPRESSION_MAP[key] || 'neutral';
    this._emit('actor', 'expression', this.expression);
    return this;
  }

  setFacing(dir) {
    this.facing = dir >= 0 ? 1 : -1;
    return this;
  }

  setSpeed(speed) {
    this.speed = Number(speed) || 0;
    return this;
  }

  setGazeMode(mode) {
    this.gazeMode = mode === 'manual' ? 'manual' : 'auto';
    return this;
  }

  setLook(x, y) {
    this.lookX = pixClamp(Number(x) || 0, -200, 200);
    this.lookY = pixClamp(Number(y) || 0, -200, 200);
    return this;
  }

  setBackdropMode(mode) {
    this.backdropMode = mode === 'dark' ? 'dark' : 'light';
    return this;
  }

  setBlushOverride(val) {
    this.blushOverride = val == null ? null : pixClamp(Number(val) || 0, 0, 1);
    return this;
  }

  setPosition(x, y, groundY = null) {
    if (Number.isFinite(x)) this.x = x;
    if (Number.isFinite(y)) this.y = y;
    if (groundY != null && Number.isFinite(groundY)) this.groundY = groundY;
    return this;
  }

  setVelocity(vx, vy) {
    this.vx = Number(vx) || 0;
    this.vy = Number(vy) || 0;
    return this;
  }

  setGait(gait, blend = null) {
    if (Number.isFinite(gait)) this.gait = gait;
    if (blend != null && Number.isFinite(blend)) this.gaitBlend = pixClamp(blend, 0, 1);
    return this;
  }

  setTurnRatio(ratioOrNull) {
    this.turnRatio = ratioOrNull == null ? null : pixClamp(ratioOrNull, 0, 1);
    return this;
  }

  setClimbSide(side) {
    this.climbSide = side >= 0 ? 1 : -1;
    return this;
  }

  setColorTarget(rgb) {
    if (Array.isArray(rgb) && rgb.length >= 3) {
      this.colorTarget = [rgb[0], rgb[1], rgb[2]];
      if (this._reducedMotion) this.color = this.colorTarget.slice();
    }
    return this;
  }

  resetColor() {
    this.colorTarget = this.naturalColor.slice();
    this.setFlash(650, 0.14);
    if (this._reducedMotion) this.color = this.colorTarget.slice();
    return this;
  }

  setFlash(durationMs = 650, strength = 0.28) {
    const now = typeof performance !== 'undefined' ? performance.now() : 0;
    this.flashUntil = now + durationMs;
    this.flashStrength = strength;
    return this;
  }

  setStartle(durationMs = 520, gazeDir = 0) {
    const now = typeof performance !== 'undefined' ? performance.now() : 0;
    this.startleUntil = now + durationMs;
    this.gazeDir = gazeDir;
    this.squash = Math.max(this.squash, 0.45);
    return this;
  }

  triggerLand(impact = 55) {
    const power = pixClamp(Number(impact) || 55, 10, 100) / 55;
    const cols = ['#58b368', '#8fd07a'];
    this.renderer.spawnParticles(this.x, this.y - 6, 'leafB', Math.round(5 * power), 1.35, cols, 1.8);
    this.squash = Math.min(1, 0.55 * power);
    this.landT = 22;
    return this;
  }

  triggerBlink() {
    this.lidA = 1;
    this.lidB = 0.7;
    return this;
  }

  triggerDoubleBlink() {
    this.lidA = 1;
    this.lidB = 1;
    return this;
  }

  triggerInteract(type = 'poke') {
    const now = typeof performance !== 'undefined' ? performance.now() : 0;
    if (type === 'pet') {
      this.lidA = Math.max(this.lidA, 0.45);
      this.lidB = Math.max(this.lidB, 0.45);
      this.setFlash(480, 0.14);
      this.squash = Math.max(this.squash, 0.25);
    } else {
      this.pokeT = 26;
      this.eyeA = { x: 0, y: -0.4 };
      this.eyeB = { x: 0, y: -0.4 };
      this.setFlash(650, 0.35);
      this.squash = Math.max(this.squash, 0.7);
      this.renderer.spawnParticles(this.x, this.y - 56, 'leafB', 8, 1.6, ['#58b368', '#ff6b5e'], 2.1);
    }
    this._emit('actor', 'interact', `${type}@${Math.round(now)}`);
    return this;
  }

  setCastVisual(visualOrNull) {
    this.castVisual = visualOrNull || null;
    return this;
  }

  setLayer(zIndex, opacity) {
    this.renderer.setLayer(zIndex, opacity);
    return this;
  }

  sleep() {
    this.act = null;
    this.pose = 'sleep';
    this.setExpression('sleepy');
    return this;
  }

  wake() {
    if (this.pose !== 'sleep' && this.pose !== 'sit') return this;
    this.pose = 'idle';
    this.setExpression('sleepy');
    this.setPose('stretch');
    return this;
  }

  spawnParticles(x, y, kind, n, power, colors, up) {
    this.renderer.spawnParticles(x, y, kind, n, power, colors, up);
    return this;
  }

  addStain(x, y, r, color, alpha) {
    this.renderer.addStain(x, y, r, color, alpha);
    return this;
  }

  hitTest(vpX, vpY) {
    const sx = typeof window !== 'undefined' ? (window.scrollX || 0) : 0;
    const sy = typeof window !== 'undefined' ? (window.scrollY || 0) : 0;
    const px = vpX + sx;
    const py = vpY + sy;
    return Math.abs(px - this.x) < 58 && py > this.y - PIXEL_H - 4 && py < this.y + 6;
  }

  getRegisteredPoses() {
    return ['idle', 'walk', 'climb', 'jump', 'fall', 'crouch', 'turn', 'sit', 'sleep', 'drag', 'cast', 'cover_eyes', 'look', 'yawn', 'puff', 'stretch', 'scratch']
      .map((name, index) => ({ index, name, label: name }));
  }

  getRegisteredExpressions() {
    return EXPRESSION_LIST.map((name, index) => ({ index, name }));
  }

  getState() {
    return {
      petId: this.pack?.id || 'chameleon',
      pose: this.act || this.pose,
      speed: this.speed,
      facing: this.facing,
      expression: this.expression,
      lookX: this.lookX,
      lookY: this.lookY,
      gazeMode: this.gazeMode,
      backdropMode: this.backdropMode,
      paused: this.paused,
      timeScale: this.timeScale,
      x: this.x,
      y: this.y,
      dir: this.facing,
      color: this.color.map(Math.round),
      colorTarget: this.colorTarget.map(Math.round),
    };
  }

  getTelemetry() {
    const sleeping = this.pose === 'sleep' || this.pose === 'cover_eyes';
    return {
      pose: this.act || this.pose,
      speed: this.speed,
      facing: this.facing,
      expression: this.expression,
      turn: this.turnRatio == null ? 0 : this.turnRatio,
      eyesSuppressed: sleeping,
      gazeSource: this.pose === 'walk' ? 'forward' : 'auto',
      fps: 60,
    };
  }

  step(dtSec = 1 / 60, now = (typeof performance !== 'undefined' ? performance.now() : 0)) {
    if (this._destroyed) return;
    const dt = Math.min(3, (dtSec * 1000) / 16.7);

    const sleeping = this.pose === 'sleep';
    const privacy = this.pose === 'cover_eyes';
    const walking = this.pose === 'walk' || this.pose === 'climb' || this.pose === 'turn';
    const startled = now < this.startleUntil;
    const flashing = now < this.flashUntil;

    if (!this._reducedMotion && !this.frozen) {
      const k = 1 - Math.pow(0.94, dt);
      this.color = pixMix(this.color, this.colorTarget, k);
      if (this.pokeT > 0) this.pokeT = Math.max(0, this.pokeT - dt);
      if (this.landT > 0) this.landT = Math.max(0, this.landT - dt);
      this.squash = Math.max(0, this.squash - 0.045 * dt);

      const sitTarget = (this.pose === 'sit' || (this.castVisual && this.castVisual.sit)) ? 1 : 0;
      this.sitK += Math.max(-dt / 13, Math.min(dt / 13, sitTarget - this.sitK));
      const sleepTarget = sleeping ? 1 : 0;
      this.sleepK += Math.max(-dt / 26, Math.min(dt / 26, sleepTarget - this.sleepK));

      const gaitTarget = walking && !startled ? 1 : 0;
      this.gaitBlend += Math.max(-dt / 10, Math.min(dt / 10, gaitTarget - this.gaitBlend));

      if (this.act && this.pose === 'idle') {
        this.actT += dt;
        if (this.actT >= this.actDur) this.act = null;
      }

      if (!sleeping && now > this.blinkAt) {
        this.blinkAt = now + 2000 + Math.random() * 3400;
        this.lidA = 1;
        if (Math.random() < 0.6) this.lidB = 1;
      }
      this.lidA = Math.max(0, this.lidA - 0.14 * dt);
      this.lidB = Math.max(0, this.lidB - 0.11 * dt);

      let gx = pixClamp(this.lookX / 80, -1, 1) * this.facing;
      let gy = pixClamp(this.lookY / 80, -0.8, 0.8);
      if (this.gazeMode === 'auto') {
        if (this.castVisual && this.castVisual.lookA) {
          gx = this.castVisual.lookA.x;
          gy = this.castVisual.lookA.y;
        } else if (startled) {
          gx = 0.25;
          gy = this.gazeDir * 0.8;
        } else if (this.pose === 'fall' || this.pose === 'jump') {
          gx = 0.72;
          gy = 0.78;
        } else if (this.pose === 'climb') {
          gx = 0.45;
          gy = -0.82;
        } else if (this.pose === 'turn') {
          gx = 0.85;
          gy = 0;
        } else if (this.pose === 'walk') {
          gx = 0.65;
          gy = 0.08;
        } else if (this.lookX === 0 && this.lookY === 0) {
          gx = 0.45;
          gy = 0.08;
        }
      }
      this.eyeA.x += (gx - this.eyeA.x) * 0.16 * dt;
      this.eyeA.y += (gy - this.eyeA.y) * 0.16 * dt;

      if (this.castVisual && this.castVisual.lookB) {
        this.eyeB.x += (this.castVisual.lookB.x - this.eyeB.x) * 0.16 * dt;
        this.eyeB.y += (this.castVisual.lookB.y - this.eyeB.y) * 0.16 * dt;
      } else if (this.gazeMode === 'manual' || Math.hypot(this.lookX, this.lookY) > 10) {
        this.eyeB.x += (gx - this.eyeB.x) * 0.13 * dt;
        this.eyeB.y += (gy - this.eyeB.y) * 0.13 * dt;
        this.eyeBT = now + 1200;
      } else if (now > this.eyeBT) {
        this.eyeBT = now + 900 + Math.random() * 2200;
        this.eyeB = { x: (Math.random() * 2 - 1) * 0.9, y: (Math.random() * 2 - 1) * 0.7 };
      }
    }

    const startleK = startled ? Math.min(1, (this.startleUntil - now) / 480) : 0;
    const landK = this.landT > 0 ? Math.sin(Math.min(1, this.landT / 22) * Math.PI) : 0;
    const pokeK = this.pokeT > 0 ? Math.sin(this.pokeT / 26 * Math.PI) : 0;
    const actK = this.act ? Math.sin(Math.min(1, this.actT / this.actDur) * Math.PI) : 0;
    const cv = this.castVisual || {};

    let expr = this.expression;
    if (sleeping) expr = 'sleepy';
    else if (privacy) expr = 'shy';
    else if (startled || this.pose === 'drag') expr = 'surprised';
    else if (cv.expr) expr = cv.expr;
    else if (this.act === 'puff') expr = 'display';
    else if (this.pose === 'crouch' || this.pose === 'climb') expr = 'focused';

    let mouth = 'idle';
    if (cv.mouth) mouth = cv.mouth;
    else if (this.act === 'yawn') mouth = 'yawn';
    else if (expr === 'surprised' || expr === 'dizzy') mouth = expr === 'dizzy' ? 'wavy' : 'o';
    else if (expr === 'sad') mouth = 'sad';
    else if (expr === 'smug') mouth = 'smug';
    else if (expr === 'focused' || expr === 'angry' || expr === 'thinking') mouth = 'flat';
    else if (expr === 'happy' || expr === 'display' || expr === 'content') mouth = 'smile';

    const blush = this.blushOverride != null
      ? this.blushOverride > 0.05
      : Boolean(this.pokeT > 0 || expr === 'happy' || expr === 'shy' || expr === 'content' || cv.blush);

    const pupilK = startled || expr === 'surprised' ? 1.38
      : expr === 'focused' || expr === 'angry' ? 0.8
        : expr === 'shy' ? 1.12
          : 1;

    let lidA = this.lidA;
    let lidB = this.lidB;
    if (sleeping || privacy) {
      lidA = 1;
      lidB = 1;
    } else {
      const droop = cv.lidDroop != null ? cv.lidDroop
        : this.act === 'yawn' ? actK * 0.78
          : expr === 'sleepy' ? 0.62
            : expr === 'shy' ? 0.34
              : expr === 'smug' ? 0.38
                : expr === 'thinking' ? 0.22
                  : expr === 'content' ? 0.28
                    : this.pose === 'sit' ? 0.3 + Math.sin(now / 2600) * 0.12
                      : expr === 'happy' ? 0.16
                        : 0;
      lidA = Math.max(lidA, droop);
      lidB = Math.max(lidB, droop * 0.92);
    }

    const eyeA = this.act === 'look' && this.pose === 'idle'
      ? { x: Math.sin(this.actT / 13) * (1 - Math.min(1, this.actT / this.actDur) * 0.75), y: Math.cos(this.actT / 17) * 0.45 }
      : (cv.eyeAOverride || this.eyeA);
    const eyeB = this.act === 'look' && this.pose === 'idle'
      ? { x: -Math.sin(this.actT / 13) * 0.9 * (1 - Math.min(1, this.actT / this.actDur) * 0.75), y: -Math.cos(this.actT / 15) * 0.5 }
      : (cv.eyeBOverride || this.eyeB);

    const fk = flashing ? Math.sin(Math.min(1, (this.flashUntil - now) / 480) * Math.PI) * this.flashStrength : 0;
    const P = derivePixelPalette(this.color, fk);
    const gaitAng = this.gait * Math.PI * 2;
    const armAct = this.act === 'scratch' || this.act === 'stretch';

    const poseFrame = {
      headX: (cv.headX || 0)
        + (this.act === 'stretch' ? actK * 2.3 : 0)
        + (this.act === 'yawn' ? -actK * 1.3 : 0)
        + (this.act === 'look' ? Math.sin(this.actT / 16) * 1.3 * actK : 0)
        + pokeK * 1.1,
      gulp: cv.gulp || 0,
      armK: cv.armK != null ? cv.armK
        : armAct ? Math.min(1, this.actT / 16) * Math.min(1, (this.actDur - this.actT) / 14 + 0.25) : 1,
      armMode: cv.armMode || this.act,
      ripple: cv.ripple != null ? cv.ripple : null,
      ripplePal: cv.rippleOffsetHue != null
        ? derivePixelPalette(pixHslRgb(pixRgbHsl(this.color)[0] + cv.rippleOffsetHue, 0.45, 0.5), 0.2)
        : null,
      pattern: cv.pattern || 0,
      puff: cv.puff != null ? cv.puff
        : this.act === 'puff' ? actK * 0.95
          : expr === 'display' ? 0.55
            : expr === 'angry' ? 0.32
              : sleeping ? 0.1 + Math.sin(now / 1500) * 0.07
                : 0,
      sit: this.sitK,
      sleep: this.sleepK,
      startle: startleK,
      air: this.pose === 'jump' ? 0.75 : this.pose === 'fall' ? Math.min(1, this.vy / 11) : 0,
      landK,
      squash: this.squash,
      expr,
      mouth,
      mouthOpen: Boolean(cv.mouthOpen),
      aimDip: cv.aimDip || 0,
      blush,
      pupilK,
      armUp: Boolean(cv.armUp || armAct),
      hang: Boolean(cv.hang),
      tailHide: Boolean(cv.tailHide),
      anchorX: cv.anchorX || 0,
      anchorY: cv.anchorY || 0,
      t: now,
      gait: this.gait,
      gaitBlend: this.gaitBlend,
      walking,
      climb: this.pose === 'climb',
      turnRatio: this.turnRatio,
      tailSway: walking ? Math.sin(gaitAng + Math.PI) * 1.7
        : sleeping ? Math.sin(now / 2100) * 0.5
          : this.act === 'stretch' ? -actK * 2.2
            : 0,
      bob: this._reducedMotion ? 0
        : sleeping ? Math.sin(now / 1500) * 0.7
          : landK > 0 ? landK * 2.1
            : pokeK > 0 ? -pokeK * 1.7
              : this.act === 'yawn' ? actK * 1.15
                : this.act === 'stretch' ? actK * 1.5
                  : this.pose === 'sit' ? Math.sin(now / 760) * 0.35
                    : this.pose === 'idle' ? Math.sin(now / 520) * 0.55 + (expr === 'happy' ? Math.abs(Math.sin(now / 190)) * -0.55 : 0)
                      : walking ? Math.abs(Math.cos(gaitAng)) * -0.8
                        : this.pose === 'crouch' ? 1.9
                          : (cv.bob || 0),
      rock: walking ? Math.sin(gaitAng) * 1.0
        : cv.rock != null ? cv.rock
          : this.act === 'look' ? Math.sin(this.actT / 16) * 0.8
            : pokeK > 0 ? Math.sin(this.pokeT / 4.2) * pokeK * 1.1
              : (this.pose === 'idle' || this.pose === 'sit') ? Math.sin(now / 1500) * 0.35
                : 0,
      tailCurl: sleeping ? 1
        : this.pose === 'sit' ? 0.92
          : startled ? 0.98
            : this.act === 'stretch' ? 0.3
              : this.act === 'yawn' ? 0.9
                : this.pose === 'crouch' ? 0.95
                  : this.pose === 'jump' ? 0.22
                    : this.pose === 'drag' || this.pose === 'fall' ? 0.92
                      : this.pose === 'climb' ? 0.88 + Math.sin(now / 800) * 0.08
                        : walking ? 0.62 + Math.sin(gaitAng * 0.5) * 0.14
                          : this.pose === 'cast' ? 0.85
                            : 0.72 + Math.sin(now / 1350) * 0.17,
      eyeA,
      eyeB,
      lidA,
      lidB,
      dangle: this.pose === 'drag',
      flash: flashing || expr === 'display',
    };

    const sx = typeof window !== 'undefined' ? (window.scrollX || 0) : 0;
    const sy = typeof window !== 'undefined' ? (window.scrollY || 0) : 0;
    this.renderer.renderFrame({
      now,
      dt,
      scrollX: sx,
      scrollY: sy,
      frozen: this.frozen,
      reduced: this._reducedMotion,
      x: this.x,
      y: this.y,
      dir: this.facing,
      heightAboveGround: Math.max(0, this.groundY - this.y),
      groundY: this.groundY,
      climbSide: this.climbSide,
      palette: P,
      poseFrame,
      flashStrength: fk,
      castVisual: this.castVisual,
    });
  }

  destroy() {
    if (this._destroyed) return;
    this._destroyed = true;
    this.stop();
    this._listeners.clear();
    this.renderer.destroy();
  }
}

/**
 * 纯 Pixel 木偶快捷构造入口
 */
function createPixelPet(pack, options = {}) {
  return new PixelPuppetActor(pack, options).start();
}

// ===== packages/puppet/src/index.js =====
/**
 * 通用木偶运行时引擎入口（纯引擎，不绑定任何具体宠物数据、感知或大脑）
 * 外部程序用法：PetPuppet.createPetPuppet(container, petPack)
 */





/**
 * 加载任意标准宠物包 JSON 并返回纯木偶 Actor 实例（SVG 或 Pixel 均只负责外观、姿态与表情渲染）
 * @param {HTMLElement|null} container
 * @param {object} petPack 标准宠物包对象 (.petpack.json)
 */
function createPetPuppet(container, petPack, options = {}) {
  if (!petPack || typeof petPack !== 'object') {
    throw new Error(pawgeI18n.t('puppet', 'err.invalidPetPackArg'));
  }
  if (petPack.renderer === 'pixel') {
    return new PixelPuppetActor(petPack, options).start();
  }
  const renderer = new SvgPuppetRenderer();
  const engine = new PetPuppetEngine(container, renderer, petPack);
  engine.start();
  return engine;
}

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
// ===== packages/puppet/src/visible-surface.js =====
/**
 * Visible-surface assessment — the single mechanism deciding whether a
 * DOM element has an edge a human can actually see.
 *
 * A platform needs a visibly solid TOP to stand on. Climbing a side
 * needs that SIDE to be visibly solid too. Text glyphs make a top
 * (stand on the tight text rect) but never a wall: a transparent
 * heading/li/nav-link has no visible side edge, so nothing may climb
 * its bounding-box sides. A wrapper/container with no surface of its
 * own (transparent article/div/figure/table/panel) is not a platform
 * at all — its visible children may be. Pseudo-element-only paint is
 * not counted (its geometry is not the element box), and neither is
 * paint clipped away by an overflow ancestor, faded out by ancestor
 * opacity, or rotated so the box edge is not the painted edge.
 *
 * Shared by core perception (bookmark) and the pixel renderer
 * (chameleon): bundled into both scopes by tools/lib/pawge-bundle.mjs.
 */

function parseCssColor(css) {
  if (!css) return null;
  const m = /rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[/,]\s*([\d.]+%?))?\s*\)/i.exec(css);
  if (!m) return null;
  let a = m[4] === undefined ? 1 : parseFloat(m[4]);
  if (m[4] && m[4].endsWith('%')) a /= 100;
  return { r: +m[1], g: +m[2], b: +m[3], a };
}

function colorDistance(c1, c2) {
  if (!c1 || !c2) return 999;
  return Math.hypot(c1.r - c2.r, c1.g - c2.g, c1.b - c2.b);
}

function compositeOver(fg, bg) {
  if (!fg) return bg;
  if (!bg || fg.a >= 1) return { r: fg.r, g: fg.g, b: fg.b, a: 1 };
  return {
    r: fg.r * fg.a + bg.r * (1 - fg.a),
    g: fg.g * fg.a + bg.g * (1 - fg.a),
    b: fg.b * fg.a + bg.b * (1 - fg.a),
    a: 1,
  };
}

/** Nearest ancestor paint behind el (for contrast checks), or null. */
function backdropColor(el) {
  let cur = el.parentElement;
  while (cur && cur.nodeType === 1) {
    const s = getComputedStyle(cur);
    if (s.backgroundImage && s.backgroundImage !== 'none') return { image: true, el: cur };
    const bg = parseCssColor(s.backgroundColor);
    if (bg && bg.a >= 0.92) return { ...bg, el: cur };
    if (bg && bg.a > 0.05) {
      const under = backdropColor(cur);
      if (under && !under.image) return compositeOver(bg, under);
      return under;
    }
    cur = cur.parentElement;
  }
  return null;
}

function borderSideVisible(style, side) {
  const w = parseFloat(style[`border${side}Width`]) || 0;
  const st = style[`border${side}Style`];
  if (w < 1 || !st || st === 'none' || st === 'hidden') return false;
  const c = parseCssColor(style[`border${side}Color`]);
  return Boolean(c && c.a >= 0.15);
}

function backgroundImageVisible(style) {
  const img = style.backgroundImage;
  if (!img || img === 'none') return false;
  if (/url\(/.test(img)) return true;
  // gradient: visible only if some stop actually paints
  const stops = [...img.matchAll(/rgba?\([^)]+\)/g)].map((m) => parseCssColor(m[0]));
  if (!stops.length) return true; // named-color gradient etc.
  return stops.some((c) => c && c.a >= 0.12);
}

function shadowVisible(style) {
  const sh = style.boxShadow;
  if (!sh || sh === 'none') return false;
  const colors = [...sh.matchAll(/rgba?\([^)]+\)/g)].map((m) => parseCssColor(m[0]));
  if (!colors.length) return true;
  return colors.some((c) => c && c.a >= 0.12);
}

function outlineVisible(style) {
  const w = parseFloat(style.outlineWidth) || 0;
  if (w < 1 || !style.outlineStyle || style.outlineStyle === 'none') return false;
  const c = parseCssColor(style.outlineColor);
  return !c || c.a >= 0.15;
}

function isMediaElement(el) {
  const tag = (el.tagName || '').toUpperCase();
  if (tag === 'IMG') return el.naturalWidth > 0 || Boolean(el.currentSrc || el.src);
  if (tag === 'CANVAS' || tag === 'VIDEO' || tag === 'PICTURE') return true;
  if (tag === 'SVG') return el.childElementCount > 0;
  return false;
}

/**
 * Ancestor chain must actually paint the element: no display:none,
 * visibility hidden/collapse, near-zero effective opacity (own +
 * ancestors + filter opacity), content-visibility hidden, fully
 * clipped clip-path, or rotation that moves the painted edge away
 * from the bounding box.
 */
function chainPaints(el, style) {
  let opacity = 1;
  let cur = el;
  let first = true;
  while (cur && cur.nodeType === 1) {
    const s = first ? style : getComputedStyle(cur);
    first = false;
    if (s.display === 'none') return false;
    if (cur === el && (s.visibility === 'hidden' || s.visibility === 'collapse')) return false;
    if (s.contentVisibility === 'hidden') return false;
    const o = parseFloat(s.opacity);
    if (!Number.isNaN(o)) opacity *= o;
    const fo = /opacity\(\s*([\d.]+%?)\s*\)/.exec(s.filter || '');
    if (fo) {
      let v = parseFloat(fo[1]);
      if (fo[1].endsWith('%')) v /= 100;
      opacity *= v;
    }
    if (opacity < 0.08) return false;
    const clip = s.clipPath || '';
    if (/inset\(\s*(?:100%|5[0-9]%)/.test(clip) || /circle\(\s*0/.test(clip)) return false;
    const t = s.transform;
    if (t && t !== 'none') {
      const m = /matrix\(([^)]+)\)/.exec(t);
      if (m) {
        const [a, b, c, d] = m[1].split(',').map(Number);
        // rotation/skew: painted edge is not the box edge
        if (Math.abs(b) > 0.04 || Math.abs(c) > 0.04) return false;
        if (Math.abs(a) < 0.05 || Math.abs(d) < 0.05) return false; // scaled away
      } else if (/rotate|skew/.test(t)) return false;
    }
    cur = cur.parentElement;
  }
  return true;
}

/**
 * Intersect rect with overflow-clipping ancestors. Returns the visible
 * part plus which edges survived unclipped.
 */
function clipRect(el, rect) {
  let { left, top, right, bottom } = rect;
  let cur = el.parentElement;
  while (cur && cur.nodeType === 1) {
    const s = getComputedStyle(cur);
    const clipX = /hidden|clip|scroll|auto/.test(s.overflowX || '');
    const clipY = /hidden|clip|scroll|auto/.test(s.overflowY || '');
    if (clipX || clipY) {
      const cr = cur.getBoundingClientRect();
      if (clipX) { left = Math.max(left, cr.left); right = Math.min(right, cr.right); }
      if (clipY) { top = Math.max(top, cr.top); bottom = Math.min(bottom, cr.bottom); }
    }
    cur = cur.parentElement;
  }
  return {
    left, top, right, bottom,
    width: right - left, height: bottom - top,
    topClipped: top > rect.top + 3,
    leftClipped: left > rect.left + 3,
    rightClipped: right < rect.right - 3,
  };
}

function tightTextRect(el, rawRect) {
  if (!(el.textContent || '').trim()) return null;
  try {
    const range = document.createRange();
    range.selectNodeContents(el);
    const tr = range.getBoundingClientRect();
    if (tr.width < 24 || tr.height < 10) return null;
    const left = Math.max(rawRect.left, tr.left - 4);
    const right = Math.min(rawRect.right, tr.right + 4);
    const top = Math.max(rawRect.top, tr.top - 1);
    const bottom = Math.min(rawRect.bottom, tr.bottom + 1);
    if (right - left < 24 || bottom - top < 10) return null;
    return { left, top, right, bottom, width: right - left, height: bottom - top };
  } catch (_) {
    return null;
  }
}

function textPaints(style) {
  const fill = parseCssColor(style.webkitTextFillColor || '');
  if (fill) return fill.a >= 0.15;
  const c = parseCssColor(style.color);
  if (c && c.a >= 0.15) return true;
  // gradient-clipped text paints even with transparent color
  return /text/.test(style.webkitBackgroundClip || '') && backgroundImageVisible(style);
}

/**
 * Table head/row: the cells paint the surface. Rect is the row; sides
 * are climbable only where the end cells paint to the edge (bg or
 * side border).
 */
function tableRowSurface(el) {
  let row = null;
  if (el.tagName === 'TR') row = el;
  else if (el.tagName === 'THEAD') row = el.querySelector('tr');
  else if (el.tagName === 'TABLE') row = el.querySelector('thead tr, tr');
  if (!row) return null;
  const cells = [...row.children].filter((c) => c.tagName === 'TH' || c.tagName === 'TD');
  if (!cells.length) return null;
  const cellPaints = (cell) => {
    const s = getComputedStyle(cell);
    const bg = parseCssColor(s.backgroundColor);
    return Boolean(
      (bg && bg.a >= 0.25) || backgroundImageVisible(s) ||
      borderSideVisible(s, 'Top') || borderSideVisible(s, 'Bottom')
    );
  };
  if (!cells.some(cellPaints)) return null;
  const rr = row.getBoundingClientRect();
  const sidePaints = (cell, side) => {
    const s = getComputedStyle(cell);
    const bg = parseCssColor(s.backgroundColor);
    return Boolean((bg && bg.a >= 0.25) || backgroundImageVisible(s) || borderSideVisible(s, side));
  };
  return {
    rect: { left: rr.left, top: rr.top, right: rr.right, bottom: rr.bottom, width: rr.width, height: rr.height },
    climbLeft: sidePaints(cells[0], 'Left'),
    climbRight: sidePaints(cells[cells.length - 1], 'Right'),
    reason: 'table-cells',
  };
}

/**
 * Assess whether el has a visibly solid top (stand) and sides (climb).
 * options.textStand: glyphs may form the top (heading/list/nav/button/
 * quote/code). Containers pass false — children do not lend edges.
 * Returns { rect, climbLeft, climbRight, reason } or null.
 */
function assessVisibleSurface(el, options = {}) {
  if (!el || el.nodeType !== 1 || !el.isConnected) return null;
  const style = getComputedStyle(el);
  if (!chainPaints(el, style)) return null;
  const raw = el.getBoundingClientRect();
  if (raw.width < 24 || raw.height < 8) return null;

  let surface = null;

  if (el.tagName === 'TABLE' || el.tagName === 'THEAD' || el.tagName === 'TR') {
    surface = tableRowSurface(el);
    if (!surface) return null;
  } else if (isMediaElement(el)) {
    surface = {
      rect: { left: raw.left, top: raw.top, right: raw.right, bottom: raw.bottom, width: raw.width, height: raw.height },
      climbLeft: true, climbRight: true, reason: 'media',
    };
  } else {
    // figure/wrapper whose top is a media child: the media is the surface
    const mediaChild = el.querySelector(':scope > img, :scope > canvas, :scope > video, :scope > picture img, :scope > svg');
    let mediaSurface = null;
    if (mediaChild && isMediaElement(mediaChild)) {
      const mr = mediaChild.getBoundingClientRect();
      if (mr.width >= raw.width * 0.7 && mr.top - raw.top <= 24 && mr.height >= 18) {
        mediaSurface = {
          rect: { left: mr.left, top: mr.top, right: mr.right, bottom: mr.bottom, width: mr.width, height: mr.height },
          climbLeft: true, climbRight: true, reason: 'media-child',
        };
      }
    }

    const bg = parseCssColor(style.backgroundColor);
    const bgImg = backgroundImageVisible(style);
    const borders = {
      top: borderSideVisible(style, 'Top'),
      left: borderSideVisible(style, 'Left'),
      right: borderSideVisible(style, 'Right'),
      bottom: borderSideVisible(style, 'Bottom'),
    };
    const anyBorder = borders.top || borders.left || borders.right || borders.bottom;
    const shadow = shadowVisible(style);
    const outline = outlineVisible(style);

    // Own painted box: bg/image that actually contrasts with what is
    // behind it, or a border/outline tracing the box. A bg identical
    // to the backdrop with no border/shadow has no visible edge.
    let boxPaints = false;
    if (bgImg) boxPaints = true;
    else if (bg && bg.a >= 0.25) {
      const behind = backdropColor(el);
      if (!behind || behind.image) boxPaints = bg.a >= 0.92 || anyBorder || shadow;
      else {
        const composited = compositeOver(bg, behind);
        boxPaints = colorDistance(composited, behind) >= 18 || anyBorder || shadow || outline;
      }
    }
    if (outline) boxPaints = true;

    // Same paint as the backdrop: this element's own edge is
    // invisible, but the backdrop box may be the visible surface
    // (e.g. a dark <pre> inside a bordered dark code card — stand
    // and climb on the card, not on the pre's phantom sides).
    if (!boxPaints && bg && bg.a >= 0.25 && !anyBorder && !outline) {
      const behind = backdropColor(el);
      if (behind && behind.el && !behind.image
        && colorDistance(compositeOver(bg, behind), behind) < 18) {
        const bs = getComputedStyle(behind.el);
        const bb = {
          left: borderSideVisible(bs, 'Left'), right: borderSideVisible(bs, 'Right'),
          top: borderSideVisible(bs, 'Top'),
        };
        if (bb.top || shadowVisible(bs)) {
          const br = behind.el.getBoundingClientRect();
          if (br.width >= raw.width && br.height >= raw.height) {
            surface = {
              rect: { left: br.left, top: br.top, right: br.right, bottom: br.bottom, width: br.width, height: br.height },
              climbLeft: bb.left, climbRight: bb.right, reason: 'backdrop-box',
            };
          }
        }
      }
    }

    if (surface) {
      // backdrop-box surface already decided
    } else if (boxPaints) {
      surface = {
        rect: { left: raw.left, top: raw.top, right: raw.right, bottom: raw.bottom, width: raw.width, height: raw.height },
        // A painted box face is a wall on both sides; a lone top
        // border is only a ledge line, sides need their own border.
        climbLeft: bgImg || (bg && bg.a >= 0.25) || outline || borders.left,
        climbRight: bgImg || (bg && bg.a >= 0.25) || outline || borders.right,
        reason: bgImg ? 'background-image' : 'painted-box',
      };
    } else if (mediaSurface) {
      surface = mediaSurface;
    } else if (borders.top) {
      // ledge line across the top; sides only where bordered
      surface = {
        rect: { left: raw.left, top: raw.top, right: raw.right, bottom: raw.bottom, width: raw.width, height: raw.height },
        climbLeft: borders.left, climbRight: borders.right, reason: 'top-border',
      };
    } else if (options.textStand && textPaints(style)) {
      const tr = tightTextRect(el, raw);
      if (!tr) return null;
      // Glyphs are a perch, never a wall.
      surface = { rect: tr, climbLeft: false, climbRight: false, reason: 'text' };
    } else {
      return null;
    }
  }

  // Overflow ancestors may clip the painted edge away.
  const clipped = clipRect(el, surface.rect);
  if (clipped.width < 24 || clipped.height < 10 || clipped.topClipped) return null;
  return {
    rect: {
      left: clipped.left, top: clipped.top, right: clipped.right, bottom: clipped.bottom,
      width: clipped.width, height: clipped.height,
    },
    climbLeft: surface.climbLeft && !clipped.leftClipped,
    climbRight: surface.climbRight && !clipped.rightClipped,
    reason: surface.reason,
  };
}

// ===== packages/core/src/bubble.js =====
/**
 * Pawge Speech Bubble — 统一气泡浮层（SVG 与 Pixel 宠物共用，零重复样式与定位逻辑）
 */

const BUBBLE_STYLE_ID = 'pawge-speech-bubble-styles';
let _bubbleRefs = 0;

function ensureBubbleStyles() {
  if (typeof document === 'undefined' || document.getElementById(BUBBLE_STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = BUBBLE_STYLE_ID;
  style.textContent = `
.pawge-shout-bubble {
  position: fixed;
  left: 0;
  top: 0;
  z-index: 1002;
  max-width: min(260px, calc(100vw - 24px));
  padding: 6px 12px 7px;
  border-radius: 0;
  background: #ffffff;
  color: #263238;
  border: 3px solid #263238;
  box-shadow: 4px 4px 0 #263238;
  font-family: ui-rounded, "SF Pro Rounded", -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
  font-size: 13px;
  font-weight: 800;
  line-height: 1.3;
  letter-spacing: 0.02em;
  pointer-events: none;
  opacity: 0;
  transform: translate3d(0, 6px, 0) scale(0.92);
  transition: opacity 0.16s ease, transform 0.2s cubic-bezier(.2, 1.6, .4, 1);
  white-space: nowrap;
  text-align: center;
}
.pawge-shout-bubble.is-visible {
  opacity: 1;
  transform: translate3d(0, 0, 0) scale(1);
}
.pawge-shout-bubble::after {
  content: "";
  position: absolute;
  left: 50%;
  bottom: -9px;
  width: 10px;
  height: 10px;
  background: #ffffff;
  border-right: 3px solid #263238;
  border-bottom: 3px solid #263238;
  transform: translateX(-50%) rotate(45deg);
}`;
  (document.head || document.documentElement).appendChild(style);
}

class SpeechBubble {
  constructor() {
    ensureBubbleStyles();
    _bubbleRefs += 1;
    this.el = null;
    this._hideTimer = 0;
    this._until = 0;
    this._destroyed = false;
  }

  _ensureNode() {
    if (this._destroyed || typeof document === 'undefined') return null;
    if (this.el && this.el.isConnected) return this.el;
    const node = document.createElement('div');
    node.className = 'pawge-shout-bubble';
    node.setAttribute('data-pawge-ignore', 'true');
    node.setAttribute('aria-hidden', 'true');
    (document.body || document.documentElement).appendChild(node);
    this.el = node;
    return node;
  }

  /**
   * 展示气泡。anchor 可传 { x, y, width?, topLift? } 或直接传 HTMLElement（如 slotEl）。
   */
  show(text, anchor = null, durationMs = 2000) {
    if (this._destroyed || !text) return;
    const node = this._ensureNode();
    if (!node) return;
    node.textContent = String(text);
    this._until = performance.now() + Math.max(200, durationMs);
    this.position(anchor);
    node.classList.add('is-visible');
    clearTimeout(this._hideTimer);
    this._hideTimer = setTimeout(() => this.hide(), Math.max(200, durationMs));
  }

  position(anchor) {
    if (!this.el || !anchor) return;
    const vw = typeof window !== 'undefined' ? window.innerWidth || 1280 : 1280;
    const vh = typeof window !== 'undefined' ? window.innerHeight || 820 : 820;
    let cx = vw / 2;
    let topEdge = vh / 2;
    if (typeof anchor.getBoundingClientRect === 'function') {
      const sr = anchor.getBoundingClientRect();
      cx = sr.left + sr.width / 2;
      topEdge = sr.top;
    } else if (Number.isFinite(anchor.x) && Number.isFinite(anchor.y)) {
      cx = anchor.x;
      topEdge = anchor.y;
    }
    const bw = Math.min(260, this.el.offsetWidth || 160);
    const bh = this.el.offsetHeight || 34;
    const left = Math.max(12, Math.min(vw - bw - 12, cx - bw / 2));
    const lift = Number.isFinite(anchor.topLift) ? anchor.topLift : bh + 12;
    const top = topEdge - lift < 60
      ? Math.min(vh - bh - 12, topEdge + 12)
      : Math.max(10, topEdge - lift);
    this.el.style.left = `${Math.round(left)}px`;
    this.el.style.top = `${Math.round(top)}px`;
  }

  isActive() {
    return Boolean(this.el && this.el.classList.contains('is-visible') && performance.now() < this._until);
  }

  hide() {
    clearTimeout(this._hideTimer);
    this._until = 0;
    if (this.el) this.el.classList.remove('is-visible');
  }

  destroy() {
    if (this._destroyed) return;
    this._destroyed = true;
    clearTimeout(this._hideTimer);
    if (this.el) {
      this.el.remove();
      this.el = null;
    }
    _bubbleRefs = Math.max(0, _bubbleRefs - 1);
    if (_bubbleRefs === 0 && typeof document !== 'undefined') {
      const style = document.getElementById(BUBBLE_STYLE_ID);
      if (style) style.remove();
    }
  }
}

// ===== packages/core/src/color-sample.js =====
/**
 * Pawge DOM Color Sampler — 宿主元素表面主色采样与 HSL/RGB 色彩计算（供核心与像素技能共用）
 */

const hexRgb = (h) => [
  parseInt(h.slice(1, 3), 16),
  parseInt(h.slice(3, 5), 16),
  parseInt(h.slice(5, 7), 16),
];

const rgbCss = (c) => `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`;
const mixColor = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);

function rgbHsl(c) {
  const [r, g, b] = c.map((v) => v / 255);
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  let h = 0;
  const l = (mx + mn) / 2;
  const d = mx - mn;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  if (d) {
    if (mx === r) h = ((g - b) / d) % 6;
    else if (mx === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return [h, s, l];
}

function hslRgb(h, s, l) {
  h = ((h % 360) + 360) % 360 / 360;
  const f = (p, q, t) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p;
  };
  if (!s) return [l * 255, l * 255, l * 255];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [f(p, q, h + 1 / 3) * 255, f(p, q, h) * 255, f(p, q, h - 1 / 3) * 255];
}

function parseColor(css) {
  const m = /rgba?\(([^)]+)\)/.exec(css || '');
  if (!m) return null;
  const p = m[1].replace(/\//g, ' ').split(/[\s,]+/).filter(Boolean).map(Number);
  if (p.length < 3 || p.some(Number.isNaN)) return null;
  return { rgb: p.slice(0, 3), a: p.length > 3 ? p[3] : 1 };
}

const over = (fg, bg) => (fg.a >= 1 ? fg.rgb : mixColor(bg, fg.rgb, Math.max(0, Math.min(1, fg.a))));

function gradientColor(bgImage) {
  if (!bgImage || !/gradient\(/.test(bgImage)) return null;
  const stops = [...bgImage.matchAll(/rgba?\([^)]+\)/g)]
    .map((m) => parseColor(m[0]))
    .filter((c) => c && c.a > 0.05);
  if (!stops.length) return null;
  const w = stops.reduce((n, c) => n + c.a, 0);
  return stops.reduce((acc, c) => acc.map((v, i) => v + c.rgb[i] * c.a / w), [0, 0, 0]);
}

const imgColorCache = new WeakMap();
function imageColor(el) {
  const src = el.currentSrc || el.src || '';
  const hit = imgColorCache.get(el);
  if (hit && hit.src === src) return hit.rgb;
  let rgb = null;
  try {
    const c = document.createElement('canvas');
    c.width = 24;
    c.height = 24;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(el, 0, 0, 24, 24);
    const d = g.getImageData(0, 0, 24, 24).data;
    const buckets = new Map();
    let tr = 0, tg = 0, tb = 0, tn = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 128) continue;
      const px = [d[i], d[i + 1], d[i + 2]];
      tr += px[0]; tg += px[1]; tb += px[2]; tn++;
      const key = px.map((v) => v >> 5).join(',');
      const sat = rgbHsl(px)[1];
      const b = buckets.get(key) || { w: 0, r: 0, g: 0, b: 0 };
      const wgt = 0.35 + sat;
      b.w += wgt; b.r += px[0] * wgt; b.g += px[1] * wgt; b.b += px[2] * wgt;
      buckets.set(key, b);
    }
    if (tn) {
      let best = null;
      for (const b of buckets.values()) if (!best || b.w > best.w) best = b;
      const dom = [best.r / best.w, best.g / best.w, best.b / best.w];
      rgb = mixColor(dom, [tr / tn, tg / tn, tb / tn], 0.35);
    }
  } catch (_) { rgb = null; }
  if (rgb) imgColorCache.set(el, { src, rgb });
  return rgb;
}

const bgImgCache = new Map();
function bgImageColor(bgImage) {
  const m = /url\(["']?([^"')]+)["']?\)/.exec(bgImage || '');
  if (!m) return null;
  if (bgImgCache.has(m[1])) return bgImgCache.get(m[1]);
  bgImgCache.set(m[1], null);
  const im = new Image();
  im.crossOrigin = 'anonymous';
  im.onload = () => { bgImgCache.set(m[1], imageColor(im)); };
  im.src = m[1];
  return null;
}

/**
 * 对任意 DOM 元素采样可代表其视觉基调的主色（表面、边框、文字、子媒体加权竞争）。
 */
function sampleElementColor(el, fallbackRgb = [63, 158, 87]) {
  if (!el || typeof getComputedStyle !== 'function') return fallbackRgb.slice();
  const cs = getComputedStyle(el);
  const rect = el.getBoundingClientRect();
  const area = Math.max(1, rect.width * rect.height);
  const cands = [];
  const add = (rgb, w, src) => { if (rgb && w > 0) cands.push({ rgb, w, src }); };

  const media = /^(IMG|CANVAS|VIDEO)$/.test(el.tagName) ? el
    : el.querySelector(':scope > img, :scope > canvas, :scope > video, :scope > picture img');
  if (media) {
    const mr = media.getBoundingClientRect();
    add(imageColor(media), 0.25 + 2.2 * Math.min(1, (mr.width * mr.height) / area), 'media');
  }

  let surface = null;
  const grad = gradientColor(cs.backgroundImage);
  const bgImg = grad ? null : bgImageColor(cs.backgroundImage);
  const ownBg = parseColor(cs.backgroundColor);
  if (grad || bgImg) surface = grad || bgImg;
  if (ownBg && ownBg.a > 0.03) surface = surface ? over({ rgb: surface, a: 0.85 }, ownBg.rgb) : null;
  if (!surface || (ownBg && ownBg.a < 1)) {
    let anc = el.parentElement;
    let under = null;
    while (anc && !under) {
      const acs = getComputedStyle(anc);
      under = gradientColor(acs.backgroundImage) || bgImageColor(acs.backgroundImage);
      const abg = parseColor(acs.backgroundColor);
      if (!under && abg && abg.a > 0.03) under = abg.rgb;
      anc = anc.parentElement;
    }
    under = under || [255, 255, 255];
    surface = surface || (ownBg && ownBg.a > 0.03 ? over(ownBg, under) : under);
  }
  const surfaceSat = rgbHsl(surface)[1] * Math.sin(Math.PI * Math.min(0.98, Math.max(0.02, rgbHsl(surface)[2])));
  const ownSurface = Boolean(grad || bgImg || (ownBg && ownBg.a > 0.5));
  add(surface, media ? 0.35 : ownSurface ? 1.6 : 0.35, 'surface');

  for (const side of ['Top', 'Right', 'Bottom', 'Left']) {
    const bw = parseFloat(cs[`border${side}Width`]) || 0;
    const bc = parseColor(cs[`border${side}Color`]);
    if (bw > 0 && bc && bc.a > 0.1) add(over(bc, surface), 0.22 + Math.min(0.5, bw / 6), 'accent');
  }

  const fg = parseColor(cs.color);
  const isTexty = /^(H1|H2|H3|H4|H5|H6|A|BUTTON|LI|BLOCKQUOTE|PRE|TD|TH)$/.test(el.tagName)
    || (el.textContent || '').trim().length > 0;
  if (fg && fg.a > 0.1) add(over(fg, surface), isTexty ? 0.85 : 0.25, 'text');

  const kids = el.querySelectorAll('*');
  for (let i = 0; i < Math.min(kids.length, 48); i++) {
    const k = kids[i];
    if (k.closest('[data-pawge-ignore]')) continue;
    const kcs = getComputedStyle(k);
    const kr = k.getBoundingClientRect();
    const frac = Math.min(1, (kr.width * kr.height) / area);
    if (frac < 0.01) continue;
    const kGrad = gradientColor(kcs.backgroundImage);
    const kBg = parseColor(kcs.backgroundColor);
    const kCol = kGrad || (kBg && kBg.a > 0.5 ? kBg.rgb : null);
    if (kCol && rgbHsl(kCol)[1] * Math.sin(Math.PI * Math.min(0.98, Math.max(0.02, rgbHsl(kCol)[2]))) > 0.18) {
      add(kCol, 1.6 * Math.sqrt(frac), 'accent');
    }
  }

  const shadow = parseColor((cs.boxShadow || '').match(/rgba?\([^)]+\)/)?.[0]);
  if (shadow && shadow.a > 0.1) add(over(shadow, surface), 0.55, 'accent');

  const effSat = (rgb) => {
    const [, ss, ll] = rgbHsl(rgb);
    return ss * Math.sin(Math.PI * Math.min(0.98, Math.max(0.02, ll)));
  };
  let best = null;
  let bestScore = -1;
  for (const c of cands) {
    const sat = effSat(c.rgb);
    const score = c.w * (0.55 + sat) * (surfaceSat < 0.18 && sat > 0.18 ? 1.5 : 1);
    if (score > bestScore) { bestScore = score; best = c; }
  }
  let pick = best ? best.rgb : surface;
  if (best && best.src === 'accent' && surfaceSat < 0.18 && !media) pick = mixColor(surface, pick, 0.62);
  const [h, s, l] = rgbHsl(pick);
  const sOut = s < 0.06 ? s : Math.max(0.16, Math.min(0.8, s * (0.15 + 0.85 * Math.sin(Math.PI * Math.min(0.98, Math.max(0.02, l))))));
  return hslRgb(h, sOut, Math.max(0.24, Math.min(0.66, l)));
}

// ===== packages/core/src/materials.js =====
/**
 * Pawge Materials — 目标材质推断（引擎层，作者不可见、不可改）
 * 语义先验 + 计算样式信号 + 内容信号合成分布；water/ice/plant 先验诚实地弱，
 * 只靠内容/色相信号低置信度命中，不硬编码凑满 14 种。
 * bias 为乘数分布修正（{ material: multiplier }，1 为中性），来自宠物包 materialBias。
 */

// 属性向量顺序：flammable, conductive, fragile, buoyant, magnetic, edible, living
const MAT_PROP_KEYS = ['flammable', 'conductive', 'fragile', 'buoyant', 'magnetic', 'edible', 'living'];
const MAT_TABLE = {
  paper:   [0.90, 0.00, 0.35, 0.55, 0.00, 0.15, 0.05],
  wood:    [0.75, 0.00, 0.30, 0.70, 0.00, 0.05, 0.25],
  stone:   [0.02, 0.05, 0.15, 0.02, 0.10, 0.00, 0.00],
  metal:   [0.05, 0.95, 0.05, 0.02, 0.90, 0.00, 0.00],
  glass:   [0.02, 0.10, 0.95, 0.05, 0.00, 0.00, 0.00],
  water:   [0.00, 0.55, 0.10, 1.00, 0.00, 0.20, 0.30],
  ice:     [0.05, 0.25, 0.80, 0.85, 0.00, 0.10, 0.05],
  plant:   [0.65, 0.15, 0.45, 0.60, 0.00, 0.55, 0.95],
  cloth:   [0.80, 0.00, 0.25, 0.50, 0.00, 0.05, 0.05],
  plastic: [0.55, 0.05, 0.40, 0.65, 0.00, 0.00, 0.00],
  rubber:  [0.45, 0.02, 0.10, 0.60, 0.00, 0.00, 0.00],
  data:    [0.10, 0.70, 0.30, 0.30, 0.20, 0.00, 0.10],
  light:   [0.05, 0.30, 0.20, 0.90, 0.00, 0.00, 0.15],
  shadow:  [0.10, 0.10, 0.20, 0.40, 0.05, 0.00, 0.10],
};
const MAT_PRIOR = {
  paper: 0.22, cloth: 0.08, plastic: 0.08, data: 0.06, glass: 0.05, metal: 0.04,
  wood: 0.04, stone: 0.03, rubber: 0.03, light: 0.02, shadow: 0.02,
  water: 0.01, ice: 0.01, plant: 0.01,
};
const matExtraSignals = [];

/** 引擎内部扩展：注册新材质（不向宠物作者开放） */
function registerMaterial(def) {
  if (!def || !def.name || !Array.isArray(def.props)) return false;
  MAT_TABLE[def.name] = MAT_PROP_KEYS.map((k, i) => {
    const v = Array.isArray(def.props) ? def.props[i] : def.props[k];
    return Math.max(0, Math.min(1, Number(v) || 0));
  });
  MAT_PRIOR[def.name] = Math.max(0, Number(def.prior) || 0.01);
  return true;
}

/** 引擎内部扩展：注册新信号 fn(el, add, ctx)，add(material, weight) */
function registerSignal(fn) {
  if (typeof fn === 'function') matExtraSignals.push(fn);
  return matExtraSignals.length;
}

function matProps(material) {
  const row = MAT_TABLE[material] || MAT_TABLE.paper;
  const out = {};
  MAT_PROP_KEYS.forEach((k, i) => { out[k] = row[i]; });
  return out;
}

function matParseRgb(str) {
  if (!str) return null;
  const m = String(str).match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+))?\s*\)/i);
  if (!m) return null;
  const a = m[4] !== undefined ? parseFloat(m[4]) : 1;
  if (a < 0.3) return null;
  return { r: +m[1], g: +m[2], b: +m[3], a };
}

function matHueSat({ r, g, b }) {
  const mx = Math.max(r, g, b) / 255;
  const mn = Math.min(r, g, b) / 255;
  const d = mx - mn;
  let h = 0;
  if (d > 0.001) {
    if (mx === r / 255) h = ((g - b) / 255 / d) % 6;
    else if (mx === g / 255) h = (b - r) / 255 / d + 2;
    else h = (r - g) / 255 / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return { h, s: mx === 0 ? 0 : d / mx, v: mx, lum: 0.2126 * r / 255 + 0.7152 * g / 255 + 0.0722 * b / 255 };
}

const MAT_KEYWORDS = [
  ['water', /(water|ocean|sea|lake|river|rain|wave|水|海|湖|河|雨|浪)/i, 0.22],
  ['ice', /(ice|snow|frost|winter|冰|雪|霜|冬)/i, 0.22],
  ['plant', /(leaf|leaves|plant|flower|tree|forest|garden|叶|花|树|草|森|园)/i, 0.22],
  ['wood', /(wood|timber|木|竹)/i, 0.18],
  ['stone', /(stone|rock|marble|石|岩)/i, 0.16],
  ['metal', /(metal|steel|iron|chrome|金属|钢|铁)/i, 0.16],
  ['glass', /(glass|crystal|玻璃|水晶)/i, 0.16],
  ['paper', /(paper|book|note|letter|纸|书|信|页)/i, 0.16],
];

/**
 * 推断目标材质。opts: { bias?, kind? }（kind 为感知平台类型，可选提示）
 * 返回 { material, confidence, props }，confidence 诚实反映分布集中度。
 */
function inferMaterial(el, opts = {}) {
  const scores = { ...MAT_PRIOR };
  const add = (m, w) => { if (m in MAT_TABLE) scores[m] = (scores[m] || 0) + w; };
  if (!el || el.nodeType !== 1 || typeof window === 'undefined') {
    return { material: 'paper', confidence: 0.2, props: matProps('paper') };
  }
  const tag = el.tagName;
  const cls = String(el.className && el.className.baseVal !== undefined ? el.className.baseVal : el.className || '');
  const role = el.getAttribute('role') || '';
  const kind = opts.kind || '';

  // —— 语义先验 ——
  if (tag === 'PRE' || tag === 'CODE' || tag === 'KBD' || tag === 'SAMP' || kind === 'code') add('data', 1.15);
  if (tag === 'TABLE' || tag === 'THEAD' || kind === 'table') { add('data', 0.75); add('metal', 0.12); }
  if (tag === 'BLOCKQUOTE' || kind === 'quote') { add('paper', 0.55); add('cloth', 0.1); }
  if (/^H[1-6]$/.test(tag) || kind === 'heading') { add('paper', 0.38); add('stone', 0.08); }
  if (tag === 'IMG' || tag === 'FIGURE' || tag === 'VIDEO' || tag === 'CANVAS' || kind === 'image') {
    add('glass', 0.42); add('light', 0.18);
  }
  if (tag === 'BUTTON' || role === 'button' || kind === 'button') {
    add('plastic', 0.38); add('metal', 0.14); add('rubber', 0.1);
  }
  if (tag === 'A' || kind === 'nav') { add('data', 0.22); add('plastic', 0.12); }
  if (kind === 'card') { add('paper', 0.3); add('plastic', 0.14); add('glass', 0.08); }
  if (tag === 'HR') { add('metal', 0.2); add('wood', 0.15); }
  if (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(tag)) { add('glass', 0.25); add('paper', 0.2); }
  if (/(btn|button|pill|chip|badge)/i.test(cls)) add('plastic', 0.18);
  if (/(card|panel|paper|note|article|post)/i.test(cls)) add('paper', 0.22);
  if (/(glass|frost|blur)/i.test(cls)) add('glass', 0.3);
  if (/(dark|night|shadow)/i.test(cls)) add('shadow', 0.18);

  // —— 计算样式信号 ——
  let st = null;
  try { st = window.getComputedStyle(el); } catch (_) {}
  if (st) {
    const bg = matParseRgb(st.backgroundColor);
    if (bg) {
      const { h, s, lum } = matHueSat(bg);
      if (lum > 0.86 && s < 0.25) { add('paper', 0.34); add('light', 0.14); }
      else if (lum < 0.16) { add('shadow', 0.42); add('stone', 0.1); }
      else if (lum < 0.32) add('shadow', 0.2);
      if (s > 0.32) {
        if (h >= 185 && h <= 255) add('water', 0.16);       // 蓝色相：弱信号
        else if (h >= 70 && h <= 165) add('plant', 0.16);   // 绿色相：弱信号
        else if (h >= 15 && h <= 45 && lum < 0.55) add('wood', 0.18);
        else if (h >= 255 && h <= 320) add('data', 0.1);
      }
      if (s < 0.08 && lum >= 0.32 && lum <= 0.72) { add('stone', 0.2); add('metal', 0.14); }
    }
    const bgImg = st.backgroundImage || '';
    if (bgImg.includes('gradient')) { add('light', 0.22); add('glass', 0.12); }
    if (bgImg.includes('url(')) {
      add('glass', 0.14); add('light', 0.08);
      for (const [m, re, w] of MAT_KEYWORDS) if (re.test(bgImg)) add(m, w);
    }
    const radius = parseFloat(st.borderTopLeftRadius) || 0;
    const rect = el.getBoundingClientRect ? el.getBoundingClientRect() : { width: 0, height: 0 };
    if (radius >= 18 || (rect.height > 0 && radius >= rect.height * 0.45)) { add('rubber', 0.2); add('plastic', 0.16); add('cloth', 0.06); }
    else if (radius === 0) { add('stone', 0.08); add('paper', 0.06); }
    const shadow = st.boxShadow || '';
    if (shadow && shadow !== 'none') {
      add('shadow', 0.16);
      if (/inset/.test(shadow)) add('glass', 0.18);
      const glow = matParseRgb(shadow);
      if (glow && matHueSat(glow).s > 0.4) add('light', 0.18);
    }
    if (st.textShadow && st.textShadow !== 'none') add('light', 0.14);
    const bw = parseFloat(st.borderTopWidth) || 0;
    if (bw >= 1 && st.borderTopStyle === 'solid') { add('metal', 0.08); add('stone', 0.06); }
    if (st.borderTopStyle === 'dashed' || st.borderTopStyle === 'dotted') { add('cloth', 0.16); add('paper', 0.1); }
    if (parseFloat(st.opacity) < 0.92) add('glass', 0.3);
    if (st.backdropFilter && st.backdropFilter !== 'none') add('glass', 0.45);
    const font = (st.fontFamily || '').toLowerCase();
    if (/(mono|consolas|courier|menlo)/.test(font)) add('data', 0.85);
    else if (/(serif|georgia|times|song|ming)/.test(font) && !/sans/.test(font)) add('paper', 0.3);
  }

  // —— 内容信号 ——
  const text = (el.textContent || '').slice(0, 600);
  if (text.length > 220) add('paper', 0.3);
  else if (text.length > 60) add('paper', 0.14);
  const digits = (text.match(/\d/g) || []).length;
  if (text.length > 8 && digits / text.length > 0.22) { add('data', 0.3); add('metal', 0.06); }
  if (/[{}();=<>]{4,}/.test(text)) add('data', 0.35);
  const label = `${el.getAttribute('alt') || ''} ${el.getAttribute('aria-label') || ''} ${el.getAttribute('title') || ''}`;
  for (const [m, re, w] of MAT_KEYWORDS) {
    if (re.test(label)) add(m, w + 0.08);
    else if (text.length < 240 && re.test(text)) add(m, w * 0.7);
  }
  if (el.querySelectorAll) {
    const links = el.querySelectorAll('a').length;
    if (links >= 4) add('data', Math.min(0.4, links * 0.05));
    const imgs = el.querySelectorAll('img, video, canvas').length;
    if (imgs >= 1 && tag !== 'IMG') { add('glass', 0.12); add('light', 0.06); }
    if (el.querySelector('pre, code, table')) add('data', 0.3);
  }

  for (const fn of matExtraSignals) {
    try { fn(el, add, { kind, style: st }); } catch (_) {}
  }

  // —— 宠物包偏见（乘数修正）——
  const bias = opts.bias;
  if (bias && typeof bias === 'object') {
    for (const [m, v] of Object.entries(bias)) {
      if (m in scores && Number.isFinite(Number(v))) {
        scores[m] *= Math.max(0.05, Math.min(4, Number(v)));
      }
    }
  }

  let best = 'paper';
  let bestScore = -1;
  let total = 0;
  for (const [m, s] of Object.entries(scores)) {
    total += s;
    if (s > bestScore) { bestScore = s; best = m; }
  }
  const share = total > 0 ? bestScore / total : 0.2;
  const confidence = Math.max(0.16, Math.min(0.9, 0.18 + share * 0.85));
  return { material: best, confidence: Number(confidence.toFixed(3)), props: matProps(best) };
}

// ===== packages/core/src/perception.js =====
/**
 * Pawge Page Perception — DOM 平台与敏感禁区感知模块
 * 从零设计：只依赖标准 DOM 与 CSS 几何信息，零引擎硬编码、零外链依赖。
 *
 * 输出两类核心空间数据（统一以文档坐标 docLeft/docTop 为基准，支持零回流视口投影）：
 * - platforms: 可站立元素集合（heading / image / button / code / quote / card / nav / table / list）
 * - restrictedZones: 敏感输入禁区（password / payment / captcha，永不落脚）
 * - inputExclusions: 所有非敏感普通输入控件外包框（永不落脚且阻止外层容器成为平台）
 */



const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'LINK', 'META', 'BR', 'HR', 'OPTION']);
const INPUT_SELECTOR = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';

const PAYMENT_RE = /(card[-_\s]?num|credit|debit|payment|billing|cvv|cvc|csc|expir|卡号|有效期|安全码|支付|银行卡)/i;
const PASSWORD_RE = /(password|passwd|pwd|passcode|密码|口令)/i;
const CAPTCHA_RE = /(captcha|vcode|seccode|auth[-_\s]?code|verify[-_\s]?code|验证码|校验码|图形码)/i;

function isElementVisible(el, style) {
  if (!el || el.nodeType !== 1) return false;
  const s = style || window.getComputedStyle(el);
  if (s.display === 'none' || s.visibility === 'hidden') return false;
  if (parseFloat(s.opacity) === 0) return false;
  return true;
}

function getAssociatedLabelText(el) {
  const parts = [];
  if (el.id) {
    try {
      const lbl = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
      if (lbl) parts.push(lbl.textContent || '');
    } catch (_) {}
  }
  const wrapLabel = el.closest('label');
  if (wrapLabel) parts.push(wrapLabel.textContent || '');
  const fieldWrap = el.closest('.field, fieldset, [role="group"]');
  if (fieldWrap) {
    const firstLbl = fieldWrap.querySelector('label, legend');
    if (firstLbl) parts.push(firstLbl.textContent || '');
  }
  return parts.join(' ').trim();
}

function getInputHints(el) {
  return [
    el.getAttribute('name') || '',
    el.getAttribute('id') || '',
    el.getAttribute('autocomplete') || '',
    el.getAttribute('placeholder') || '',
    el.getAttribute('aria-label') || '',
    el.getAttribute('alt') || '',
    getAssociatedLabelText(el),
  ].join(' ');
}

function classifyInputKind(el) {
  const type = (el.type || el.getAttribute('type') || '').toLowerCase();
  if (type === 'hidden' || type === 'submit' || type === 'button' || type === 'reset') {
    return null;
  }
  if (type === 'password') return 'password';
  const ac = (el.getAttribute('autocomplete') || '').toLowerCase();
  const hints = getInputHints(el);

  if (ac.includes('cc-') || PAYMENT_RE.test(hints)) return 'payment';
  if (ac.includes('password') || PASSWORD_RE.test(hints)) return 'password';
  if (CAPTCHA_RE.test(hints)) return 'captcha';
  return 'input';
}

function rectIntersects(a, b, pad = 2) {
  return (
    a.left < b.right + pad &&
    a.right > b.left - pad &&
    a.top < b.bottom + pad &&
    a.bottom > b.top - pad
  );
}

function horizontalOverlapRatio(a, b) {
  const left = Math.max(a.left, b.left);
  const right = Math.min(a.right, b.right);
  const overlap = Math.max(0, right - left);
  const minW = Math.min(a.width, b.width);
  return minW > 0 ? overlap / minW : 0;
}

function parseColorLuminance(bg) {
  if (!bg || bg === 'transparent' || bg === 'rgba(0, 0, 0, 0)') return null;
  const m = bg.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/i);
  if (!m) return null;
  const alpha = m[4] !== undefined ? parseFloat(m[4]) : 1;
  if (alpha < 0.35) return null;
  const r = parseFloat(m[1]) / 255;
  const g = parseFloat(m[2]) / 255;
  const b = parseFloat(m[3]) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function detectBackdropDark(el) {
  let cur = el;
  while (cur && cur.nodeType === 1) {
    const s = window.getComputedStyle(cur);
    const lum = parseColorLuminance(s.backgroundColor);
    if (lum !== null) return lum < 0.36;
    cur = cur.parentElement;
  }
  return false;
}

function isInsideFixedSidebar(el) {
  const vw = window.innerWidth || 1280;
  const vh = window.innerHeight || 820;
  let cur = el;
  while (cur && cur.nodeType === 1) {
    const s = window.getComputedStyle(cur);
    if (s.position === 'fixed') {
      const r = cur.getBoundingClientRect();
      return r.width >= 90 && r.width <= 360 && r.height >= vh * 0.35 && (r.left <= 60 || r.right >= vw - 60);
    }
    cur = cur.parentElement;
  }
  return false;
}

function isPinnedStickyHeader(el, rect) {
  const vw = window.innerWidth || 1280;
  const vh = window.innerHeight || 820;
  let cur = el;
  while (cur && cur.nodeType === 1) {
    const s = window.getComputedStyle(cur);
    if (s.position === 'fixed') {
      const r = cur.getBoundingClientRect();
      // 允许固定左侧/右侧栏导航内部成为可用台面，屏蔽固定顶栏/底栏/全屏层
      const isSidebar = r.width >= 90 && r.width <= 360 && r.height >= vh * 0.35 && (r.left <= 60 || r.right >= vw - 60);
      if (isSidebar) return false;
      return true;
    }
    if (s.position === 'sticky') {
      const topVal = parseFloat(s.top);
      if (!Number.isNaN(topVal) && topVal <= 24 && rect.top <= 48) return true;
    }
    cur = cur.parentElement;
  }
  return false;
}

class PagePerception {
  constructor(options = {}) {
    this.root = options.root || document.body;
    this.minPlatformWidth = options.minPlatformWidth ?? 44;
    this.minHeadroomY = options.minHeadroomY ?? 36;
    this.maxPlatforms = options.maxPlatforms ?? 24;
    this.materialBias = options.materialBias || null;
    this.platformSelector = options.platformSelector || null;
    this._guessCache = new WeakMap();

    this.platforms = [];
    this.restrictedZones = [];
    this.inputExclusions = [];
    this.modalState = { active: false, minZIndex: null, topLayer: false, blockerCount: 0 };

    this._elToPlatform = new WeakMap();
    this._nextId = 1;
    this._scanScrollX = 0;
    this._scanScrollY = 0;
    this._resizeObserver = null;
    this._mutationObserver = null;
    this._dirtyRaf = 0;
    this._listeners = new Set();
  }

  onUpdate(cb) {
    this._listeners.add(cb);
    return () => this._listeners.delete(cb);
  }

  _emit() {
    for (const cb of this._listeners) {
      try {
        cb(this);
      } catch (_) {}
    }
  }

  _shouldSkipSubtree(el) {
    if (!el || el.nodeType !== 1) return true;
    if (SKIP_TAGS.has(el.tagName)) return true;
    if (el.hasAttribute('data-pawge-ignore')) return true;
    if (el.getAttribute('aria-hidden') === 'true') return true;
    if (el.closest('[data-pawge-ignore], [aria-hidden="true"]')) return true;
    return false;
  }

  /**
   * 判断平台或 DOM 元素是否允许攀爬（禁止任何表单控件、敏感禁区或其内部元素）
   */
  isClimbablePlatform(platOrEl, side = null) {
    if (!platOrEl) return false;
    const plat = typeof platOrEl === 'object' && platOrEl.nodeType === 1
      ? this.getPlatformByEl(platOrEl)
      : platOrEl;
    if (!plat || !plat.el || !plat.el.isConnected) return false;
    if (!this.platforms.some((p) => p.id === plat.id)) return false;
    // Only a visibly solid side is a wall. Text tops and transparent
    // containers have no climbable side (see visible-surface.js).
    if (side === 'left' && !plat.climbLeft) return false;
    if (side === 'right' && !plat.climbRight) return false;
    if (!side && !plat.climbLeft && !plat.climbRight) return false;

    const el = plat.el;
    if (el.matches('form, fieldset, input, textarea, select, [data-pawge-zone]') || el.querySelector(`${INPUT_SELECTOR}, [data-pawge-zone]`)) {
      return false;
    }
    if (el.closest('[data-pawge-zone]')) return false;
    const formAncestor = el.closest('form');
    if (formAncestor && formAncestor.querySelector(INPUT_SELECTOR)) return false;

    const r = this.getViewportRect(plat, true);
    if (!r || r.width < this.minPlatformWidth || r.height < 14) return false;
    const sx = window.scrollX || 0;
    const sy = window.scrollY || 0;
    const docBox = {
      left: r.left + sx,
      top: r.top + sy,
      right: r.right + sx,
      bottom: r.bottom + sy,
    };
    for (const z of this.restrictedZones) {
      if (rectIntersects(docBox, { left: z.docLeft, top: z.docTop, right: z.docLeft + z.width, bottom: z.docTop + z.height }, 4)) {
        return false;
      }
    }
    for (const ex of this.inputExclusions) {
      if (rectIntersects(docBox, { left: ex.docLeft, top: ex.docTop, right: ex.docLeft + ex.width, bottom: ex.docTop + ex.height }, 4)) {
        return false;
      }
    }
    return true;
  }

  /**
   * 检测垂直攀爬通道 (vpX, vpY1..vpY2) 是否穿过禁区或普通输入区域
   */
  isVerticalSegmentBlocked(vpX, vpY1, vpY2, padX = 20, padY = 12) {
    const sx = window.scrollX || 0;
    const sy = window.scrollY || 0;
    const docBox = {
      left: vpX + sx - padX,
      right: vpX + sx + padX,
      top: Math.min(vpY1, vpY2) + sy - padY,
      bottom: Math.max(vpY1, vpY2) + sy + padY,
    };
    for (const z of this.restrictedZones) {
      if (rectIntersects(docBox, { left: z.docLeft, top: z.docTop, right: z.docLeft + z.width, bottom: z.docTop + z.height }, 0)) {
        return true;
      }
    }
    for (const ex of this.inputExclusions) {
      if (rectIntersects(docBox, { left: ex.docLeft, top: ex.docTop, right: ex.docLeft + ex.width, bottom: ex.docTop + ex.height }, 0)) {
        return true;
      }
    }
    return false;
  }

  /**
   * 检测地面或台沿水平走近路径 (vpX1..vpX2, vpY) 是否穿过禁区或输入区
   */
  isHorizontalSegmentBlocked(vpX1, vpX2, vpY, padX = 16, padY = 18) {
    const sx = window.scrollX || 0;
    const sy = window.scrollY || 0;
    const docBox = {
      left: Math.min(vpX1, vpX2) + sx - padX,
      right: Math.max(vpX1, vpX2) + sx + padX,
      top: vpY + sy - 54 - padY,
      bottom: vpY + sy + padY,
    };
    for (const z of this.restrictedZones) {
      if (rectIntersects(docBox, { left: z.docLeft, top: z.docTop, right: z.docLeft + z.width, bottom: z.docTop + z.height }, 0)) {
        return true;
      }
    }
    for (const ex of this.inputExclusions) {
      if (rectIntersects(docBox, { left: ex.docLeft, top: ex.docTop, right: ex.docLeft + ex.width, bottom: ex.docTop + ex.height }, 0)) {
        return true;
      }
    }
    return false;
  }

  _buildZoneItem(id, kind, el, vpRect, sx, sy) {
    return {
      id,
      kind,
      label: this.getZoneLabel(kind),
      el,
      docLeft: vpRect.left + sx,
      docTop: vpRect.top + sy,
      width: vpRect.width,
      height: vpRect.height,
    };
  }

  getKindLabel(kind) {
    const key = `kind.${kind}`;
    return pawgeI18n.has('core', key) ? pawgeI18n.t('core', key) : kind;
  }

  getZoneLabel(kind) {
    const key = `zone.${kind}`;
    return pawgeI18n.has('core', key) ? pawgeI18n.t('core', key) : pawgeI18n.t('core', 'zone.default');
  }

  scan() {
    if (!this.root) return this;
    const sx = window.scrollX || 0;
    const sy = window.scrollY || 0;
    const vw = window.innerWidth || 1280;
    this._scanScrollX = sx;
    this._scanScrollY = sy;

    // 1. 先扫描显式标注的 [data-pawge-zone] 区域（即使不含任何标准输入控件也独立注册），再扫描所有输入类控件
    const SENSITIVE_ZONE_KINDS = new Set(['password', 'payment', 'captcha']);
    const explicitZoneEls = Array.from(this.root.querySelectorAll('[data-pawge-zone]'));
    const inputNodes = Array.from(this.root.querySelectorAll(INPUT_SELECTOR));
    const claimedInputEls = new Set();
    const restrictedZones = [];
    const inputExclusions = [];
    const restrictedDocRects = [];
    const allInputDocRects = [];

    const addZone = (kind, el, vpRect) => {
      const docRect = {
        left: vpRect.left + sx,
        top: vpRect.top + sy,
        right: vpRect.right + sx,
        bottom: vpRect.bottom + sy,
        width: vpRect.width,
        height: vpRect.height,
      };
      // 检查是否已被同类或更大的禁区包裹
      if (restrictedDocRects.some((r) => rectIntersects(r, docRect, -2) && r.width >= docRect.width && r.height >= docRect.height)) {
        return;
      }
      restrictedDocRects.push(docRect);
      allInputDocRects.push(docRect);
      restrictedZones.push(this._buildZoneItem(`zone-${this._nextId++}`, kind, el, vpRect, sx, sy));
    };

    for (const zEl of explicitZoneEls) {
      if (this._shouldSkipSubtree(zEl)) continue;
      const st = window.getComputedStyle(zEl);
      if (!isElementVisible(zEl, st)) continue;
      const vpRect = zEl.getBoundingClientRect();
      if (vpRect.width < 4 || vpRect.height < 4) continue;

      const zoneKind = (zEl.getAttribute('data-pawge-zone') || '').trim().toLowerCase();
      if (SENSITIVE_ZONE_KINDS.has(zoneKind)) {
        addZone(zoneKind, zEl, vpRect);
        zEl.querySelectorAll(INPUT_SELECTOR).forEach((inp) => claimedInputEls.add(inp));
      } else {
        const docRect = {
          left: vpRect.left + sx,
          top: vpRect.top + sy,
          right: vpRect.right + sx,
          bottom: vpRect.bottom + sy,
          width: vpRect.width,
          height: vpRect.height,
        };
        allInputDocRects.push(docRect);
        inputExclusions.push({
          el: zEl,
          docLeft: docRect.left,
          docTop: docRect.top,
          width: docRect.width,
          height: docRect.height,
        });
      }
    }

    for (const inp of inputNodes) {
      if (this._shouldSkipSubtree(inp)) continue;
      const st = window.getComputedStyle(inp);
      if (!isElementVisible(inp, st)) continue;
      const vpRect = inp.getBoundingClientRect();
      if (vpRect.width < 4 || vpRect.height < 4) continue;

      const kind = classifyInputKind(inp);
      if (!kind) continue;

      allInputDocRects.push({
        left: vpRect.left + sx,
        top: vpRect.top + sy,
        right: vpRect.right + sx,
        bottom: vpRect.bottom + sy,
        width: vpRect.width,
        height: vpRect.height,
      });

      if (kind === 'input') {
        const wrap = inp.closest('.field') || inp;
        const wr = wrap.getBoundingClientRect();
        inputExclusions.push({
          el: wrap,
          docLeft: wr.left + sx,
          docTop: wr.top + sy,
          width: wr.width,
          height: wr.height,
        });
        continue;
      }

      if (claimedInputEls.has(inp)) continue;

      if (kind === 'payment') {
        // 若位于支付分组 fieldset / 专属分组内且未囊括无关表单大块，以组为整体框选禁区
        const fs = inp.closest('fieldset, [class*="pay"], [data-pawge-zone="payment"]');
        let targetEl = inp.closest('.field') || inp;
        if (fs) {
          const allInFs = Array.from(fs.querySelectorAll(INPUT_SELECTOR));
          const allPayLike = allInFs.length > 0 && allInFs.every((x) => {
            const k = classifyInputKind(x);
            return k === 'payment' || k === 'password';
          });
          if (allPayLike) {
            targetEl = fs;
            allInFs.forEach((x) => claimedInputEls.add(x));
          }
        }
        claimedInputEls.add(inp);
        addZone('payment', targetEl, targetEl.getBoundingClientRect());
        continue;
      }

      if (kind === 'captcha') {
        // 验证码输入与示例图形往往并排在同一行容器内（如 .captcha-line），整体纳为验证码禁区
        let targetEl = inp.closest('[class*="captcha"], .field, label') || inp;
        const row = inp.parentElement;
        if (row && row.querySelector('img, canvas, svg') && row.querySelectorAll('input, textarea').length <= 2) {
          targetEl = row;
        }
        claimedInputEls.add(inp);
        addZone('captcha', targetEl, targetEl.getBoundingClientRect());
        continue;
      }

      if (kind === 'password') {
        const targetEl = inp.closest('.field') || inp;
        claimedInputEls.add(inp);
        addZone('password', targetEl, targetEl.getBoundingClientRect());
      }
    }

    // 2. 扫描所有可站立 DOM 候选元素
    const candidates = [];
    const seenEls = new Set();

    const pushCandidate = (el, kind, vpRect, minW = this.minPlatformWidth, minH = 14) => {
      if (!el || seenEls.has(el)) return;
      if (this._shouldSkipSubtree(el)) return;
      const st = window.getComputedStyle(el);
      if (!isElementVisible(el, st)) return;

      const rawRect = vpRect || el.getBoundingClientRect();
      if (rawRect.width < minW || rawRect.height < minH) return;
      if (isPinnedStickyHeader(el, rawRect)) return;

      // Visible-surface gate (shared with the pixel pet): a platform
      // needs a top a human can see. Glyphs may form the top for
      // text kinds but never a climbable wall; transparent wrappers
      // (article/panel/figure/table with no paint of their own) are
      // not platforms — their visible children are.
      const textStand = ['heading', 'quote', 'list', 'nav', 'button', 'code'].includes(kind);
      const surface = assessVisibleSurface(el, { textStand });
      if (!surface) return;

      // 任意含有输入类后代或位于表单/显式标注容器内部的元素，一律不作平台
      if (el.matches('form, fieldset, input, textarea, select, [data-pawge-zone]') || el.querySelector(`${INPUT_SELECTOR}, [data-pawge-zone]`)) {
        return;
      }
      if (el.closest('[data-pawge-zone]')) return;
      const inInputForm = el.closest('form');
      if (inInputForm && inInputForm.querySelector(INPUT_SELECTOR)) {
        return;
      }

      const finalVp = surface.rect;
      if (finalVp.width < minW || finalVp.height < 10) return;

      const docTop = finalVp.top + sy;
      if (docTop < this.minHeadroomY) return;
      if (kind === 'card' && (finalVp.width > vw * 0.9 || finalVp.height > 460)) return;

      const docBox = {
        left: finalVp.left + sx,
        top: docTop,
        right: finalVp.left + sx + finalVp.width,
        bottom: docTop + finalVp.height,
        width: finalVp.width,
        height: finalVp.height,
        tightDeltaX: finalVp.left - rawRect.left,
        tightDeltaY: finalVp.top - rawRect.top,
      };

      // 与任意敏感禁区或普通输入框重叠，禁止成台
      for (const rz of restrictedZones) {
        const rzBox = { left: rz.docLeft, top: rz.docTop, right: rz.docLeft + rz.width, bottom: rz.docTop + rz.height };
        if (rectIntersects(docBox, rzBox, 2)) return;
      }
      for (const ex of inputExclusions) {
        const exBox = { left: ex.docLeft, top: ex.docTop, right: ex.docLeft + ex.width, bottom: ex.docTop + ex.height };
        if (rectIntersects(docBox, exBox, 2)) return;
      }

      seenEls.add(el);
      candidates.push({
        el,
        kind,
        docBox,
        vpRect: finalVp,
        isFixed: isInsideFixedSidebar(el),
        isDark: detectBackdropDark(el),
        climbLeft: surface.climbLeft,
        climbRight: surface.climbRight,
        surface: surface.reason,
      });
    };

    // 按明确优先级依次收集候选元素
    this.root.querySelectorAll('pre, [class*="code-box"], [class*="code-block"]').forEach((el) => {
      // 若 .code-box 已经作为容器加入，跳过其内嵌 <pre> 防止同块双台沿
      if (el.tagName === 'PRE' && el.closest('[class*="code-box"], [class*="code-block"]')) return;
      pushCandidate(el, 'code');
    });

    this.root.querySelectorAll('thead, table tr:first-child').forEach((el) => {
      if (el.tagName === 'TR' && el.closest('thead')) return;
      if (el.tagName === 'TR' && !el.querySelector('th')) return;
      pushCandidate(el, 'table', null, 64, 18);
    });

    this.root.querySelectorAll('h1, h2, h3, h4, [class*="page-title"], [class*="panel-title"]').forEach((el) => {
      if (!/^H[1-4]$/.test(el.tagName) && el.closest('header, footer')) return;
      pushCandidate(el, 'heading');
    });

    this.root.querySelectorAll('blockquote').forEach((el) => pushCandidate(el, 'quote'));
    this.root.querySelectorAll('li').forEach((el) => pushCandidate(el, 'list', null, 64, 20));
    this.root.querySelectorAll('img, figure').forEach((el) => {
      if (el.tagName === 'FIGURE' && el.querySelector('img')) {
        const img = el.querySelector('img');
        const fr = el.getBoundingClientRect();
        const ir = img.getBoundingClientRect();
        if (ir.width >= fr.width * 0.7 && ir.top - fr.top <= 24) return;
      }
      pushCandidate(el, 'image');
    });

    this.root.querySelectorAll('button, [role="button"], a').forEach((el) => {
      if (el.closest('[class*="code-box"], [class*="code-block"]')) return;
      if (el.getAttribute('role') === 'tab' || el.getAttribute('role') === 'menuitem') return; // nav kind below
      if (el.tagName === 'A') {
        const s = window.getComputedStyle(el);
        const cls = el.className || '';
        const looksLikeBtn =
          /\b(btn|button|cta|pill)\b/i.test(String(cls)) ||
          parseColorLuminance(s.backgroundColor) !== null ||
          (parseFloat(s.borderTopWidth) > 0 && parseFloat(s.borderBottomWidth) > 0);
        if (!looksLikeBtn) return;
      }
      pushCandidate(el, 'button');
    });

    // 侧栏与常规导航项（跳过页眉、页脚与代码块选项卡，避免压碎主页回归）
    this.root.querySelectorAll('nav a, aside a, [role="navigation"] a, [role="tab"], [role="menuitem"], [class*="nav-item"], [class*="menu-item"]').forEach((el) => {
      if (el.closest('header, footer, [class*="code-box"], [class*="code-block"]')) return;
      pushCandidate(el, 'nav', null, 52, 22);
    });

    this.root.querySelectorAll('article, [class*="card"], [class*="plate"], [class*="callout"], [class*="panel"], [class*="widget"], [class*="tile"]').forEach((el) => {
      // 若卡片顶部几乎紧贴完整大图或代码块/表头，让位给内部更精准台沿
      const rect = el.getBoundingClientRect();
      const topMedia = el.querySelector('img, pre, [class*="code-box"], thead');
      if (topMedia) {
        const mr = topMedia.getBoundingClientRect();
        if (mr.width >= rect.width * 0.68 && mr.top - rect.top <= 24) return;
      }
      pushCandidate(el, 'card', rect, 56, 30);
    });

    if (this.platformSelector) {
      try {
        this.root.querySelectorAll(this.platformSelector).forEach((el) => {
          const tag = el.tagName;
          const kind = /^H[1-4]$/.test(tag) ? 'heading'
            : tag === 'PRE' ? 'code'
              : tag === 'BLOCKQUOTE' ? 'quote'
                : (tag === 'IMG' || tag === 'FIGURE') ? 'image'
                  : (tag === 'BUTTON' || el.getAttribute('role') === 'button') ? 'button'
                    : (tag === 'LI') ? 'list'
                      : (tag === 'A' || el.getAttribute('role') === 'tab') ? 'nav'
                        : 'card';
          pushCandidate(el, kind, null, 52, 18);
        });
      } catch (_) {}
    }

    // 3. 去重几乎重合的顶部台沿（保留更精准的媒体/代码块/表头/按钮）
    const priority = { code: 7, table: 6, image: 5, button: 4, quote: 3, heading: 3, nav: 2, list: 2, card: 1 };
    candidates.sort((a, b) => (priority[b.kind] || 0) - (priority[a.kind] || 0));

    const kept = [];
    for (const c of candidates) {
      const dup = kept.some((k) => {
        const topDiff = Math.abs(k.docBox.top - c.docBox.top);
        const overlap = horizontalOverlapRatio(k.docBox, c.docBox);
        return topDiff <= 14 && overlap >= 0.7;
      });
      if (!dup) kept.push(c);
    }

    // 4. 密集网格按质量 + 可见性 + 类别多样性择优限流（普通/文章/深色/官网零损直通）
    const vh = window.innerHeight || 820;
    let curated = kept;
    if (kept.length > this.maxPlatforms) {
      const buckets = new Map();
      const cellCounts = new Map();
      for (const c of kept) {
        const vpTop = c.vpRect.top;
        const inViewScore = vpTop >= 48 && vpTop <= vh - 20 ? 3.5 : vpTop > vh - 20 && vpTop <= vh + 520 ? 1.8 : 0.4;
        const widthScore = c.docBox.width >= 90 && c.docBox.width <= 760 ? 2.0 : c.docBox.width >= 64 ? 1.1 : 0.5;
        const heightScore = c.docBox.height >= 26 ? 1.0 : 0.4;
        const kindScore = (priority[c.kind] || 1) * 0.25;
        c._quality = inViewScore + widthScore + heightScore + kindScore;
        if (!buckets.has(c.kind)) buckets.set(c.kind, []);
        buckets.get(c.kind).push(c);
      }
      for (const list of buckets.values()) {
        list.sort((a, b) => b._quality - a._quality);
      }

      const selected = [];
      const selectedSet = new Set();
      const kindOrder = Array.from(buckets.keys());
      let progress = true;
      while (selected.length < this.maxPlatforms && progress) {
        progress = false;
        for (const k of kindOrder) {
          if (selected.length >= this.maxPlatforms) break;
          const list = buckets.get(k);
          if (!list || !list.length) continue;
          // 优先挑不在同一拥挤网格带内的元素，保障空间分散
          let pickIdx = list.findIndex((item) => {
            const cell = `${Math.floor(item.docBox.top / 220)}:${Math.floor(item.docBox.left / 260)}`;
            return (cellCounts.get(cell) || 0) === 0;
          });
          if (pickIdx === -1) pickIdx = 0;
          const chosen = list.splice(pickIdx, 1)[0];
          if (chosen && !selectedSet.has(chosen)) {
            selectedSet.add(chosen);
            selected.push(chosen);
            const cell = `${Math.floor(chosen.docBox.top / 220)}:${Math.floor(chosen.docBox.left / 260)}`;
            cellCounts.set(cell, (cellCounts.get(cell) || 0) + 1);
            progress = true;
          }
        }
      }
      curated = selected;
    }

    // 5. 产出稳定 ID 的平台数据列表（按文档自上而下、从左到右排序）
    curated.sort((a, b) => (a.docBox.top !== b.docBox.top ? a.docBox.top - b.docBox.top : a.docBox.left - b.docBox.left));

    const newWeak = new WeakMap();
    const platforms = curated.map((c) => {
      const existing = this._elToPlatform.get(c.el);
      const id = existing ? existing.id : `plat-${this._nextId++}`;
      const pad = Math.min(22, Math.max(8, c.docBox.width * 0.12));
      const plat = {
        id,
        kind: c.kind,
        kindLabel: this.getKindLabel(c.kind),
        el: c.el,
        docLeft: c.docBox.left,
        docTop: c.docBox.top,
        width: c.docBox.width,
        height: c.docBox.height,
        standMinOffset: pad,
        standMaxOffset: Math.max(pad, c.docBox.width - pad),
        tightDeltaX: c.docBox.tightDeltaX || 0,
        tightDeltaY: c.docBox.tightDeltaY || 0,
        isFixed: Boolean(c.isFixed),
        isDark: c.isDark,
        climbLeft: Boolean(c.climbLeft),
        climbRight: Boolean(c.climbRight),
        surface: c.surface,
        materialGuess: this._materialGuessFor(c.el, c.kind),
      };
      newWeak.set(c.el, plat);
      return plat;
    });

    this.modalState = this.detectModalOverlay();
    this._elToPlatform = newWeak;
    this.platforms = platforms;
    this.restrictedZones = restrictedZones;
    this.inputExclusions = inputExclusions;
    this._emit();
    return this;
  }

  _materialGuessFor(el, kind) {
    const now = performance.now();
    const cached = this._guessCache.get(el);
    if (cached && now - cached.at < 20000) return cached.guess;
    let guess;
    try {
      guess = inferMaterial(el, { kind, bias: this.materialBias });
    } catch (_) {
      guess = { material: 'paper', confidence: 0.2, props: {} };
    }
    this._guessCache.set(el, { guess, at: now });
    return guess;
  }

  /**
   * 检测当前页面是否存在激活的模态弹窗或全屏遮罩层
   */
  detectModalOverlay() {
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 820;
    const rootEl = this.root || document.body;
    if (!rootEl) return { active: false, minZIndex: null, topLayer: false, blockerCount: 0 };

    let active = false;
    let topLayer = false;
    let minZIndex = null;
    let blockerCount = 0;

    const considerZ = (st) => {
      const z = parseInt(st.zIndex, 10);
      if (!Number.isNaN(z) && z >= 0) {
        minZIndex = minZIndex === null ? z : Math.min(minZIndex, z);
      }
    };

    const dialogs = document.querySelectorAll('dialog[open], [aria-modal="true"], [role="dialog"]');
    for (const dlg of dialogs) {
      if (this._shouldSkipSubtree(dlg)) continue;
      const st = window.getComputedStyle(dlg);
      if (!isElementVisible(dlg, st)) continue;
      const r = dlg.getBoundingClientRect();
      if (r.width < 120 || r.height < 80) continue;
      active = true;
      blockerCount += 1;
      if (dlg.tagName === 'DIALOG' && dlg.hasAttribute('open')) topLayer = true;
      considerZ(st);
    }

    // 扫描固定定位的全屏/大面积遮罩背景层
    const candidates = rootEl.querySelectorAll('div, section, aside, [class*="modal"], [class*="backdrop"], [class*="overlay"], [class*="mask"], [class*="drawer"]');
    for (const el of candidates) {
      if (el.hasAttribute('data-pawge-ignore') || el.closest('[data-pawge-ignore]')) continue;
      const st = window.getComputedStyle(el);
      if (st.position !== 'fixed') continue;
      if (!isElementVisible(el, st)) continue;
      if (st.pointerEvents === 'none') continue;
      const r = el.getBoundingClientRect();
      if (r.width < vw * 0.65 || r.height < vh * 0.65) continue;
      const lum = parseColorLuminance(st.backgroundColor);
      const hasBg = lum !== null || (st.backgroundColor && st.backgroundColor !== 'transparent' && st.backgroundColor !== 'rgba(0, 0, 0, 0)');
      const hasBlur = Boolean(st.backdropFilter && st.backdropFilter !== 'none');
      if (!hasBg && !hasBlur) continue;
      active = true;
      blockerCount += 1;
      considerZ(st);
    }

    return { active, minZIndex, topLayer, blockerCount };
  }

  getPlatformByEl(el) {
    return el ? this._elToPlatform.get(el) || null : null;
  }

  /**
   * 仅用算术投影即可获得当前视口下的精确位置（零 DOM 回流）；
   * 若需要锚定元素实时动画位置，传入 liveRead=true 读取单元素 rect。
   */
  getViewportRect(item, liveRead = false) {
    if (!item) return null;
    if ((liveRead || item.isFixed) && item.el) {
      if (!item.el.isConnected) return null;
      const r = item.el.getBoundingClientRect();
      const left = r.left + (item.tightDeltaX || 0);
      const top = r.top + (item.tightDeltaY || 0);
      const width = item.width > 0 ? Math.min(r.width, item.width) : r.width;
      const height = item.height > 0 ? Math.min(r.height, item.height) : r.height;
      return {
        left,
        top,
        right: left + width,
        bottom: top + height,
        width,
        height,
      };
    }
    const sx = window.scrollX || 0;
    const sy = window.scrollY || 0;
    const left = item.docLeft - sx;
    const top = item.docTop - sy;
    return {
      left,
      top,
      right: left + item.width,
      bottom: top + item.height,
      width: item.width,
      height: item.height,
    };
  }

  /**
   * 判断视口坐标 (vpX, vpY) 是否落入禁区或普通输入区域
   */
  isPointBlocked(vpX, vpY, padX = 10, padY = 6) {
    const sx = window.scrollX || 0;
    const sy = window.scrollY || 0;
    const docX = vpX + sx;
    const docY = vpY + sy;
    for (const z of this.restrictedZones) {
      if (docX >= z.docLeft - padX && docX <= z.docLeft + z.width + padX &&
          docY >= z.docTop - padY && docY <= z.docTop + z.height + padY) {
        return true;
      }
    }
    for (const ex of this.inputExclusions) {
      if (docX >= ex.docLeft - padX && docX <= ex.docLeft + ex.width + padX &&
          docY >= ex.docTop - padY && docY <= ex.docTop + ex.height + padY) {
        return true;
      }
    }
    return false;
  }

  /**
   * 判断平台或 DOM 元素是否允许攀爬（禁止任何表单控件、敏感禁区或其内部元素）
   */
  isClimbablePlatform(platOrEl, side = null) {
    if (!platOrEl) return false;
    const plat = typeof platOrEl === 'object' && platOrEl.nodeType === 1
      ? this.getPlatformByEl(platOrEl)
      : platOrEl;
    if (!plat || !plat.el || !plat.el.isConnected) return false;
    if (!this.platforms.some((p) => p.id === plat.id)) return false;
    // Only a visibly solid side is a wall. Text tops and transparent
    // containers have no climbable side (see visible-surface.js).
    if (side === 'left' && !plat.climbLeft) return false;
    if (side === 'right' && !plat.climbRight) return false;
    if (!side && !plat.climbLeft && !plat.climbRight) return false;

    const el = plat.el;
    if (el.matches('form, fieldset, input, textarea, select, [data-pawge-zone]') || el.querySelector(`${INPUT_SELECTOR}, [data-pawge-zone]`)) {
      return false;
    }
    if (el.closest('[data-pawge-zone]')) return false;
    const formAncestor = el.closest('form');
    if (formAncestor && formAncestor.querySelector(INPUT_SELECTOR)) return false;

    const r = this.getViewportRect(plat, true);
    if (!r || r.width < this.minPlatformWidth || r.height < 14) return false;
    const sx = window.scrollX || 0;
    const sy = window.scrollY || 0;
    const docBox = {
      left: r.left + sx,
      top: r.top + sy,
      right: r.right + sx,
      bottom: r.bottom + sy,
    };
    for (const z of this.restrictedZones) {
      if (rectIntersects(docBox, { left: z.docLeft, top: z.docTop, right: z.docLeft + z.width, bottom: z.docTop + z.height }, 4)) {
        return false;
      }
    }
    for (const ex of this.inputExclusions) {
      if (rectIntersects(docBox, { left: ex.docLeft, top: ex.docTop, right: ex.docLeft + ex.width, bottom: ex.docTop + ex.height }, 4)) {
        return false;
      }
    }
    return true;
  }

  /**
   * 检测垂直攀爬通道 (vpX, vpY1..vpY2) 是否穿过禁区或普通输入区域
   */
  isVerticalSegmentBlocked(vpX, vpY1, vpY2, padX = 20, padY = 12) {
    const sx = window.scrollX || 0;
    const sy = window.scrollY || 0;
    const docBox = {
      left: vpX + sx - padX,
      right: vpX + sx + padX,
      top: Math.min(vpY1, vpY2) + sy - padY,
      bottom: Math.max(vpY1, vpY2) + sy + padY,
    };
    for (const z of this.restrictedZones) {
      if (rectIntersects(docBox, { left: z.docLeft, top: z.docTop, right: z.docLeft + z.width, bottom: z.docTop + z.height }, 0)) {
        return true;
      }
    }
    for (const ex of this.inputExclusions) {
      if (rectIntersects(docBox, { left: ex.docLeft, top: ex.docTop, right: ex.docLeft + ex.width, bottom: ex.docTop + ex.height }, 0)) {
        return true;
      }
    }
    return false;
  }

  /**
   * 检测地面或台沿水平走近路径 (vpX1..vpX2, vpY) 是否穿过禁区或输入区
   */
  isHorizontalSegmentBlocked(vpX1, vpX2, vpY, padX = 16, padY = 18) {
    const sx = window.scrollX || 0;
    const sy = window.scrollY || 0;
    const docBox = {
      left: Math.min(vpX1, vpX2) + sx - padX,
      right: Math.max(vpX1, vpX2) + sx + padX,
      top: vpY + sy - 54 - padY,
      bottom: vpY + sy + padY,
    };
    for (const z of this.restrictedZones) {
      if (rectIntersects(docBox, { left: z.docLeft, top: z.docTop, right: z.docLeft + z.width, bottom: z.docTop + z.height }, 0)) {
        return true;
      }
    }
    for (const ex of this.inputExclusions) {
      if (rectIntersects(docBox, { left: ex.docLeft, top: ex.docTop, right: ex.docLeft + ex.width, bottom: ex.docTop + ex.height }, 0)) {
        return true;
      }
    }
    return false;
  }

  /**
   * 自由落体时检测从 prevVpY -> nextVpY 是否穿过某个可站立平台顶部台沿
   */
  findLandingPlatform(vpX, prevVpY, nextVpY, margin = 6, excludeId = null) {
    if (nextVpY < prevVpY) return null;
    let best = null;
    let bestTop = Infinity;

    for (const p of this.platforms) {
      if (excludeId && p.id === excludeId) continue;
      const r = this.getViewportRect(p);
      if (vpX < r.left - margin || vpX > r.right + margin) continue;
      if (prevVpY <= r.top + 8 && nextVpY >= r.top - 2) {
        if (this.isPointBlocked(vpX, r.top, 6, 4)) continue;
        if (r.top < bestTop) {
          bestTop = r.top;
          best = { platform: p, rect: r };
        }
      }
    }
    return best;
  }

  /**
   * 判定聚焦输入控件是否属于敏感隐私区域（密码 / 支付 / 验证码）
   */
  classifyElement(el) {
    if (!el || el.nodeType !== 1) return { kind: null, sensitive: false, zone: null };
    const matchedZone = this.restrictedZones.find(
      (z) => z.el && (z.el === el || z.el.contains(el) || el.contains(z.el))
    );
    if (matchedZone) {
      return { kind: matchedZone.kind, sensitive: true, zone: matchedZone };
    }
    const explicitZoneEl = el.closest('[data-pawge-zone]');
    if (explicitZoneEl && !explicitZoneEl.closest('[data-pawge-ignore]')) {
      const zKind = (explicitZoneEl.getAttribute('data-pawge-zone') || '').trim().toLowerCase();
      if (zKind === 'password' || zKind === 'payment' || zKind === 'captcha') {
        return { kind: zKind, sensitive: true, zone: null };
      }
    }
    const kind = classifyInputKind(el);
    if (kind === 'password' || kind === 'payment' || kind === 'captcha') {
      return { kind, sensitive: true, zone: null };
    }
    const payGroup = el.closest('fieldset, [class*="pay"], [data-pawge-zone="payment"]');
    if (payGroup && payGroup.querySelectorAll(INPUT_SELECTOR).length > 0) {
      const allPay = Array.from(payGroup.querySelectorAll(INPUT_SELECTOR)).every((x) => {
        const k = classifyInputKind(x);
        return k === 'payment' || k === 'password';
      });
      if (allPay) return { kind: 'payment', sensitive: true, zone: null };
    }
    return { kind: kind || 'input', sensitive: false, zone: null };
  }

  /**
   * 当前焦点的输入控件是否属于敏感隐私区域
   */
  isSensitiveFocused() {
    const ae = typeof document !== 'undefined' ? document.activeElement : null;
    if (!ae || ae === document.body) return false;
    return Boolean(this.classifyElement(ae).sensitive);
  }

  scheduleScan() {
    if (this._dirtyRaf) return;
    this._dirtyRaf = requestAnimationFrame(() => {
      this._dirtyRaf = 0;
      this.scan();
    });
  }

  observe() {
    this.scan();
    if (!this._onResize) {
      this._onResize = () => this.scan();
      window.addEventListener('resize', this._onResize, { passive: true });
    }
    if (typeof ResizeObserver !== 'undefined' && !this._resizeObserver && this.root) {
      this._resizeObserver = new ResizeObserver(() => this.scheduleScan());
      this._resizeObserver.observe(this.root);
    }
    if (typeof MutationObserver !== 'undefined' && !this._mutationObserver && this.root) {
      this._mutationObserver = new MutationObserver((mutations) => {
        for (const m of mutations) {
          const target = m.target && m.target.nodeType === 1 ? m.target : null;
          if (target && target.closest('[data-pawge-ignore]')) continue;
          // 技能本体效果逐帧写 transform/filter：忽略被标记目标的 style 自扰
          if (m.type === 'attributes' && m.attributeName === 'style' && target && target.dataset && target.dataset.pawgeFx) continue;
          this.scheduleScan();
          break;
        }
      });
      this._mutationObserver.observe(this.root, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['class', 'style', 'hidden', 'open', 'aria-modal', 'aria-hidden', 'disabled', 'data-pawge-zone'],
      });
    }
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => this.scheduleScan());
    }
    return this;
  }

  destroy() {
    if (this._dirtyRaf) cancelAnimationFrame(this._dirtyRaf);
    this._dirtyRaf = 0;
    if (this._onResize) {
      window.removeEventListener('resize', this._onResize);
      this._onResize = null;
    }
    if (this._resizeObserver) {
      this._resizeObserver.disconnect();
      this._resizeObserver = null;
    }
    if (this._mutationObserver) {
      this._mutationObserver.disconnect();
      this._mutationObserver = null;
    }
    this._listeners.clear();
  }
}

function scanPage(options = {}) {
  return new PagePerception(options).scan();
}

// ===== packages/core/src/reactions.js =====
/**
 * Pawge Reactions — 属性×材质反应表（引擎层物理，作者不可改）
 * 专属规则优先，其次属性向量条件规则，最后按系兜底：10×14 永不返回空 effects。
 * 强度语义：产出 EffectDef.power = 规则 power × ctx.power（技能总强度，链式已含 0.7^depth）
 *           × ctx.confidence（材质置信度）。作者编排效果不经此表、不乘 confidence。
 */

const FX_LAYER = {
  shake: 'body', grow: 'body', attract: 'body', glow: 'body', freeze: 'body', pixelate: 'body',
  burst: 'overlay', ripple: 'overlay', bloom: 'overlay', burn: 'overlay', shock: 'overlay',
  'shadow-stretch': 'overlay', sparkle: 'overlay',
};
const FX_KINDS = Object.keys(FX_LAYER);

// 元素物质身份（呈现层）：每系是一种有形物质，色为低饱和墨色，与珊瑚/炭灰/纸白同调
// fire=纸边余烬 water=墨滴 electric=静电裂纹 ice=霜晶 wind=纸屑
// shadow=折纸飞镖 light=墨迹晕开 gravity=回形针 sound=纸环 data=字形碎片
const ELEMENT_STYLE = {
  fire:     { color: '#C46A50', shape: 'ember-scrap' },
  water:    { color: '#6E8B99', shape: 'ink-drop' },
  electric: { color: '#7A5E28', shape: 'static-scrap' },
  ice:      { color: '#8FA9AE', shape: 'frost' },
  wind:     { color: '#93A98B', shape: 'paper-scrap' },
  shadow:   { color: '#5C565E', shape: 'dart' },
  light:    { color: '#B08D57', shape: 'ink-bloom' },
  gravity:  { color: '#857791', shape: 'clip' },
  sound:    { color: '#B98D7C', shape: 'paper-ring' },
  data:     { color: '#6E8A7A', shape: 'glyph' },
};
const SKILL_ELEMENTS = Object.keys(ELEMENT_STYLE);

function fxDef(kind, power, durationMs, delayMs = 0) {
  return { kind, power, durationMs, delayMs, layer: FX_LAYER[kind] || 'overlay' };
}

// 规则表：[element, material|'*'|prop条件, effects规格, chain?]
// prop 条件写成 'prop:flammable>=0.6'；chain: [element, prop条件?]（邻居须满足才扩散）
const REACTION_RULES = [
  // 火
  ['fire', 'prop:flammable>=0.6', [['burn', 0.9, 1100], ['glow', 0.55, 900]], ['fire', 'flammable>=0.6']],
  ['fire', 'water', [['ripple', 0.8, 900], ['burst', 0.5, 700]]],
  ['fire', 'ice', [['ripple', 0.85, 950], ['glow', 0.4, 800]], ['water', 'buoyant>=0.7']],
  ['fire', 'metal', [['glow', 0.8, 1000], ['shake', 0.25, 500]]],
  ['fire', 'glass', [['glow', 0.6, 900], ['sparkle', 0.5, 800]]],
  ['fire', 'data', [['pixelate', 0.6, 800], ['burn', 0.35, 700]]],
  ['fire', 'shadow', [['burn', 0.55, 900], ['shadow-stretch', 0.5, 900]]],
  // 水
  ['water', 'prop:living>=0.5', [['bloom', 0.9, 1200], ['grow', 0.5, 1000]], ['water', 'living>=0.5']],
  ['water', 'paper', [['ripple', 0.7, 900], ['grow', 0.35, 900]]],
  ['water', 'prop:conductive>=0.5', [['shock', 0.55, 700], ['ripple', 0.6, 850]], ['electric', 'conductive>=0.5']],
  ['water', 'ice', [['ripple', 0.65, 900], ['sparkle', 0.35, 700]]],
  ['water', 'fire', [['ripple', 0.8, 900]]],
  // 电
  ['electric', 'prop:conductive>=0.5', [['shock', 0.9, 800], ['glow', 0.5, 700]], ['electric', 'conductive>=0.5']],
  ['electric', 'glass', [['sparkle', 0.7, 800], ['shake', 0.3, 450]]],
  ['electric', 'paper', [['sparkle', 0.6, 750], ['burn', 0.3, 600]]],
  ['electric', 'plant', [['shock', 0.45, 650], ['shake', 0.35, 500]]],
  // 冰
  ['ice', 'water', [['freeze', 0.9, 1300], ['ripple', 0.5, 900]], ['ice', 'buoyant>=0.7']],
  ['ice', 'prop:living>=0.5', [['freeze', 0.7, 1200], ['sparkle', 0.4, 800]]],
  ['ice', 'glass', [['freeze', 0.65, 1100], ['sparkle', 0.55, 850]]],
  ['ice', 'metal', [['freeze', 0.6, 1100], ['shake', 0.2, 400]]],
  // 风
  ['wind', 'prop:buoyant>=0.5', [['shake', 0.55, 800], ['burst', 0.6, 850]], ['wind', 'buoyant>=0.62']],
  ['wind', 'water', [['ripple', 0.85, 1000], ['burst', 0.35, 700]], ['wind', 'buoyant>=0.6']],
  ['wind', 'shadow', [['shadow-stretch', 0.8, 1000], ['burst', 0.3, 650]]],
  ['wind', 'stone', [['burst', 0.4, 700], ['shake', 0.15, 400]]],
  // 影
  ['shadow', 'light', [['shadow-stretch', 0.9, 1100], ['freeze', 0.45, 1000]], ['shadow', 'material:shadow']],
  ['shadow', 'paper', [['shadow-stretch', 0.75, 1050], ['pixelate', 0.3, 700]]],
  ['shadow', 'glass', [['shadow-stretch', 0.7, 1000], ['sparkle', 0.3, 700]]],
  ['shadow', 'data', [['pixelate', 0.65, 850], ['shadow-stretch', 0.5, 900]]],
  // 光
  ['light', 'glass', [['sparkle', 0.9, 1000], ['glow', 0.6, 900]], ['light', 'material:glass']],
  ['light', 'prop:living>=0.5', [['bloom', 0.85, 1200], ['grow', 0.45, 1000]], ['light', 'living>=0.5']],
  ['light', 'shadow', [['burst', 0.7, 850], ['glow', 0.65, 900]], ['light', 'material:shadow']],
  ['light', 'data', [['sparkle', 0.65, 850], ['pixelate', 0.4, 750]]],
  ['light', 'ice', [['sparkle', 0.8, 950], ['glow', 0.45, 850]]],
  // 重力
  ['gravity', 'prop:magnetic>=0.5', [['attract', 0.9, 950], ['shake', 0.3, 550]], ['gravity', 'magnetic>=0.5']],
  ['gravity', 'stone', [['shake', 0.5, 650], ['attract', 0.4, 800]]],
  ['gravity', 'prop:buoyant>=0.5', [['attract', 0.65, 900], ['shake', 0.3, 550]]],
  ['gravity', 'water', [['ripple', 0.75, 950], ['attract', 0.35, 800]]],
  // 声
  ['sound', 'prop:fragile>=0.7', [['shake', 0.6, 700], ['sparkle', 0.5, 750]], ['sound', 'fragile>=0.7']],
  ['sound', 'metal', [['ripple', 0.65, 950], ['shake', 0.35, 600]], ['sound', 'conductive>=0.5']],
  ['sound', 'water', [['ripple', 0.9, 1100]], ['sound', 'buoyant>=0.7']],
  ['sound', 'stone', [['shake', 0.3, 550], ['burst', 0.3, 600]]],
  // 数据
  ['data', 'data', [['pixelate', 0.9, 1000], ['sparkle', 0.5, 800]], ['data', 'material:data']],
  ['data', 'paper', [['pixelate', 0.65, 900], ['glow', 0.35, 750]]],
  ['data', 'metal', [['pixelate', 0.6, 850], ['shock', 0.35, 600]]],
  ['data', 'glass', [['pixelate', 0.6, 850], ['sparkle', 0.5, 800]]],
  ['data', 'shadow', [['pixelate', 0.7, 900], ['shadow-stretch', 0.4, 850]]],
];

// 按系兜底：[overlayKind, 相关属性]，强度随属性向量缩放，再叠一层轻本体反馈
const ELEMENT_FALLBACK = {
  fire: ['burn', 'flammable'], water: ['ripple', 'buoyant'], electric: ['shock', 'conductive'],
  ice: ['sparkle', 'fragile'], wind: ['burst', 'buoyant'], shadow: ['shadow-stretch', null],
  light: ['sparkle', null], gravity: ['ripple', 'magnetic'], sound: ['ripple', 'fragile'],
  data: ['pixelate', 'conductive'],
};

function fxPropTest(cond, guess) {
  if (!cond) return true;
  if (cond.startsWith('material:')) return guess.material === cond.slice(9);
  const m = cond.match(/^(\w+)>=([\d.]+)$/);
  if (!m) return true;
  return (guess.props[m[1]] || 0) >= parseFloat(m[2]);
}

/**
 * 查反应表。ctx: { power, confidence, target, depth }
 * 返回 { effects: EffectDef[], chain: { element, onNeighbor } | null }，effects 永不为空。
 */
function resolveReaction(element, guess, ctx = {}) {
  const el = SKILL_ELEMENTS.includes(element) ? element : 'wind';
  const g = guess && guess.material ? guess : { material: 'paper', confidence: 0.3, props: matProps('paper') };
  if (!g.props) g.props = matProps(g.material);
  const scale = Math.max(0, Math.min(1.5, Number(ctx.power ?? 0.6)))
    * Math.max(0.05, Math.min(1, Number(ctx.confidence ?? g.confidence ?? 0.5)));

  for (const [rEl, rMat, specs, chainSpec] of REACTION_RULES) {
    if (rEl !== el) continue;
    const hit = rMat.startsWith('prop:')
      ? fxPropTest(rMat.slice(5), g)
      : rMat === '*' || rMat === g.material;
    if (!hit) continue;
    const effects = specs.map(([kind, p, dur], i) => fxDef(kind, p * scale, dur, i * 90));
    let chain = null;
    if (chainSpec && (ctx.depth || 0) < 3) {
      const cond = chainSpec[1] || null;
      chain = {
        element: chainSpec[0],
        onNeighbor: cond ? (ng) => fxPropTest(cond, ng && ng.props ? ng : { material: ng?.material, props: matProps(ng?.material) }) : null,
      };
    }
    return { effects, chain };
  }

  const [kind, prop] = ELEMENT_FALLBACK[el];
  const affinity = prop ? 0.45 + 0.55 * (g.props[prop] || 0) : 0.75;
  const effects = [fxDef(kind, 0.7 * affinity * scale, 900)];
  if (el === 'ice') effects.unshift(fxDef('freeze', 0.55 * scale, 1100));
  else if (el === 'gravity') effects.unshift(fxDef('attract', 0.5 * scale, 850));
  else effects.push(fxDef('shake', 0.22 * scale, 500, 60));
  return { effects, chain: null };
}

// ===== packages/core/src/effects.js =====
/**
 * Pawge Effects — 13 种效果原语执行层（引擎层）
 * 本体层只写 transform/filter：snapshot inline 原值、与原值复合、播完逐字恢复；
 * 外部改写时以外部最新值为准，只撤回我们写入的后缀。overlay 层为自有透明画布，
 * pointer-events:none、打印隐藏、粒子上限 300、rAF 驱动、页面隐藏暂停。
 * 呈现走材料语言（与书签纸精灵同一世界）：纸屑折痕、墨迹晕染、丝带、回形针、
 * 折纸飞镖、字形碎片、纸边余烬、霜晶、静电裂纹、纸环——有形物质而非发光粒子。
 * 炭笔描边 + 暖白纸面 + 珊瑚/炭灰调色板，元素只作低饱和墨色点缀；无霓虹、无光晕、
 * 无通用星芒。粒子更少更大，带翻滚、柔和投影、重量与落地淡出；平滑渐变（闪烁 ≤3 次/秒）。
 */

const FX_MAX_PARTICLES = 300;
let fxCanvas = null;
let fxCtx = null;
let fxRaf = 0;
let fxLastTs = 0;
const fxAnims = new Set();       // overlay 效果 + 投射
const fxBodyStates = new WeakMap(); // el -> 本体效果状态
const fxBodyEls = new Set();      // 正在播本体效果的元素（供大脑避让跳跃目标）

function fxClamp01(v) { return Math.max(0, Math.min(1, v)); }
function fxEase(t) { return t * t * (3 - 2 * t); } // smoothstep
function fxEnvelope(p) { return Math.sin(Math.PI * fxClamp01(p)); }
function fxSeeded(seed, i) {
  const x = Math.sin(seed * 127.1 + i * 311.7) * 43758.5453;
  return x - Math.floor(x);
}

function fxEnsureCanvas() {
  if (fxCanvas && fxCanvas.isConnected) return fxCanvas;
  if (typeof document === 'undefined') return null;
  if (!document.getElementById('pawge-fx-styles')) {
    const style = document.createElement('style');
    style.id = 'pawge-fx-styles';
    style.textContent = '@media print { .pawge-fx-canvas { display: none !important; } }';
    (document.head || document.documentElement).appendChild(style);
  }
  fxCanvas = document.createElement('canvas');
  fxCanvas.className = 'pawge-fx-canvas';
  fxCanvas.setAttribute('data-pawge-ignore', 'true');
  fxCanvas.setAttribute('aria-hidden', 'true');
  fxCanvas.style.cssText = 'position:fixed;inset:0;z-index:998;pointer-events:none;';
  (document.body || document.documentElement).appendChild(fxCanvas);
  fxCtx = fxCanvas.getContext('2d');
  fxResizeCanvas();
  window.addEventListener('resize', fxResizeCanvas, { passive: true });
  document.addEventListener('visibilitychange', fxOnVisibility);
  return fxCanvas;
}
function fxResizeCanvas() {
  if (!fxCanvas) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  fxCanvas.width = Math.round((window.innerWidth || 0) * dpr);
  fxCanvas.height = Math.round((window.innerHeight || 0) * dpr);
  fxCanvas.style.width = `${window.innerWidth || 0}px`;
  fxCanvas.style.height = `${window.innerHeight || 0}px`;
  if (fxCtx) fxCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
function fxOnVisibility() {
  if (document.hidden) {
    if (fxRaf) cancelAnimationFrame(fxRaf);
    fxRaf = 0;
  } else if (fxAnims.size || fxBodyEls.size) {
    fxStartLoop();
  }
}
function fxMaybeTeardown() {
  if (fxAnims.size || fxBodyEls.size) return;
  if (fxRaf) cancelAnimationFrame(fxRaf);
  fxRaf = 0;
  if (fxCanvas) {
    fxCanvas.remove();
    fxCanvas = null;
    fxCtx = null;
    window.removeEventListener('resize', fxResizeCanvas);
    document.removeEventListener('visibilitychange', fxOnVisibility);
  }
}
function fxStartLoop() {
  if (fxRaf || typeof document === 'undefined' || document.hidden) return;
  fxLastTs = performance.now();
  const tick = (now) => {
    fxRaf = 0;
    const dt = Math.min(64, now - fxLastTs);
    fxLastTs = now;
    fxStep(now, dt);
    if (fxAnims.size || fxBodyEls.size) {
      fxRaf = requestAnimationFrame(tick);
    } else {
      fxMaybeTeardown();
    }
  };
  fxRaf = requestAnimationFrame(tick);
}
function fxParticleCount() {
  let n = 0;
  for (const a of fxAnims) n += a.particleCount || 0;
  return n;
}

/* ---------------- 本体层 ---------------- */

function fxIsInteracting(el) {
  if (!el || !el.isConnected) return false;
  const ae = document.activeElement;
  if (ae && ae !== document.body && (ae === el || el.contains(ae))) return true;
  try { return el.matches(':hover') || el.matches(':active'); } catch (_) { return false; }
}
function fxHasFixedDescendant(el) {
  if (window.getComputedStyle(el).position === 'fixed') return true;
  const nodes = el.querySelectorAll ? el.querySelectorAll('*') : [];
  const cap = Math.min(nodes.length, 160);
  for (let i = 0; i < cap; i += 1) {
    if (window.getComputedStyle(nodes[i]).position === 'fixed') return true;
  }
  return false;
}
function fxBodyDegraded(el, effect, opts) {
  if (opts.skillEffects !== 'real') return true;
  if (opts.bodyExemptEls && opts.bodyExemptEls.has(el)) return true;
  if (fxIsInteracting(el)) return true;
  if (el.matches('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [data-pawge-zone]')) return true;
  if (el.closest && el.closest('[data-pawge-zone]')) return true;
  if (el.querySelector && el.querySelector('input, textarea, select, [data-pawge-zone]')) return true;
  if (fxHasFixedDescendant(el)) return true;
  const isFilter = effect.kind === 'glow' || effect.kind === 'freeze' || effect.kind === 'pixelate';
  if (isFilter) {
    const r = el.getBoundingClientRect();
    if (r.width * r.height > 480000 || r.width > (window.innerWidth || 1280) * 0.92) return true;
  }
  return false;
}

let fxNormEl = null;
function fxNormalizeStyleValue(prop, value) {
  if (!value) return '';
  try {
    if (!fxNormEl) fxNormEl = document.createElement('div');
    fxNormEl.style[prop] = '';
    fxNormEl.style[prop] = value;
    return fxNormEl.style[prop] || value;
  } catch (_) {
    return value;
  }
}

function fxRestoreBody(el, state) {
  if (el.isConnected) {
    const strip = (prop, orig, written) => {
      const cur = el.style[prop] || '';
      // 浏览器规范化写入值（尾随零等），比较前先同样规范化
      if (fxNormalizeStyleValue(prop, cur) === fxNormalizeStyleValue(prop, written)) el.style[prop] = orig;
      else if (written && cur.endsWith(written.slice(orig ? orig.length : 0)) && orig !== cur) {
        // 外部已改写：只撤回我们追加的后缀，保留外部最新值
        const suffix = written.slice(orig ? orig.length : 0);
        if (suffix && cur.endsWith(suffix)) el.style[prop] = cur.slice(0, cur.length - suffix.length).trim();
      }
    };
    strip('transform', state.origTransform, state.writtenTransform);
    strip('filter', state.origFilter, state.writtenFilter);
    if (el.style.length === 0) el.removeAttribute('style');
    if (el.dataset) delete el.dataset.pawgeFx;
  }
  fxBodyStates.delete(el);
  fxBodyEls.delete(el);
}

function fxStepBody(el, state, now) {
  if (!el.isConnected) { fxRestoreBody(el, state); return; }
  // 外部动画采样：前两帧比对 computed transform，变化中则整组降级（只撤本体）
  if (state.sampleUntil && now < state.sampleUntil) return;
  if (state.sampleUntil) {
    const cur = window.getComputedStyle(el).transform;
    const animated = (el.getAnimations ? el.getAnimations().some((a) => a.playState === 'running') : false)
      || (state.sampleTransform !== null && cur !== state.sampleTransform);
    state.sampleUntil = 0;
    if (animated) { fxRestoreBody(el, state); return; }
  }
  if (!state.fading && fxIsInteracting(el)) state.fading = now;
  const fadeK = state.fading ? fxClamp01(1 - (now - state.fading) / 160) : 1;
  if (fadeK <= 0) { fxRestoreBody(el, state); return; }

  let tx = 0; let ty = 0; let rot = 0; let scale = 1; let skew = 0;
  let bright = 1; let sat = 1; let hue = 0; let contrast = 1; let sepia = 0; let misreg = 0;
  let alive = false;
  for (const fx of state.effects) {
    const p = (now - fx.start) / fx.durationMs;
    if (p < 0) { alive = true; continue; }
    if (p >= 1) continue;
    alive = true;
    const env = fxEnvelope(p) * fadeK;
    const pw = Math.min(1.2, fx.power || 0.5);
    const t = (now - fx.start) / 1000;
    if (fx.kind === 'shake') {
      // 被风吹的纸：低频摇摆 + 一角掀起（skew），不是高频嗡嗡抖
      const sway = Math.sin(t * Math.PI * 2 * 2.8);
      tx += sway * 5.6 * pw * env;
      ty += -Math.abs(Math.sin(t * Math.PI * 2 * 1.4)) * 1.8 * pw * env;
      rot += sway * 1.5 * pw * env;
      skew += Math.sin(t * Math.PI * 2 * 2.8 + 0.9) * 2.0 * pw * env;
    } else if (fx.kind === 'grow') {
      // 纸面受潮鼓起 / 翘角：微放大 + 倾斜 + 剪切
      scale *= 1 + 0.05 * Math.min(1, pw * 1.7) * env;
      rot += -0.8 * pw * env;
      skew += -1.3 * pw * env;
      ty += -2 * pw * env;
    } else if (fx.kind === 'attract' && fx.fromPt) {
      // 被线牵住拉向宠物：位移 + 朝拉力方向倾斜绷紧
      const r = el.getBoundingClientRect();
      const dx = fx.fromPt.x - (r.left + r.width / 2);
      const dy = fx.fromPt.y - (r.top + r.height / 2);
      const d = Math.hypot(dx, dy) || 1;
      const pull = Math.min(16, d * 0.11) * pw * env;
      tx += (dx / d) * pull;
      ty += (dy / d) * pull * 0.6;
      rot += Math.sign(dx || 1) * 1.6 * pw * env;
      skew += Math.sign(dx || 1) * 2.2 * pw * env;
    } else if (fx.kind === 'glow') {
      // 光透过纸面：提亮 + 暖黄纸色（sepia）+ 降对比，像背光的纸，不是发光
      bright *= 1 + 0.17 * pw * env;
      sepia += 0.3 * pw * env;
      sat *= 1 - 0.1 * pw * env;
      contrast *= 1 - 0.05 * pw * env;
    } else if (fx.kind === 'freeze') {
      // 纸变挺：去饱和泛青 + 僵直微倾定住
      sat *= 1 - 0.38 * pw * env;
      bright *= 1 + 0.05 * pw * env;
      hue += -9 * pw * env;
      contrast *= 1 + 0.05 * pw * env;
      rot += 0.7 * pw * env;
      scale *= 1 - 0.004 * pw * env;
    } else if (fx.kind === 'pixelate') {
      // 印刷错版：珊瑚/青灰双色版错位投影 + 墨色变淡（drop-shadow 仍属 filter）
      contrast *= 1 + 0.2 * pw * env;
      sat *= 1 - 0.28 * pw * env;
      bright *= 1 + 0.03 * pw * env;
      misreg += 2.4 * pw * env;
      tx += Math.sin(t * Math.PI * 2 * 1.2) * 0.8 * pw * env;
    }
  }
  if (!alive) { fxRestoreBody(el, state); return; } // 全部播完立即逐字恢复，不留残值
  tx = Math.max(-6.5, Math.min(6.5, tx)); // 本体抖动上限 ±6px 量级
  ty = Math.max(-4, Math.min(4, ty));
  scale = Math.min(1.06, scale); // 放大上限 +6%
  const parts = [];
  if (Math.abs(tx) > 0.01 || Math.abs(ty) > 0.01) parts.push(`translate(${tx.toFixed(2)}px, ${ty.toFixed(2)}px)`);
  if (Math.abs(rot) > 0.01) parts.push(`rotate(${rot.toFixed(2)}deg)`);
  if (Math.abs(skew) > 0.01) parts.push(`skewX(${skew.toFixed(2)}deg)`);
  if (Math.abs(scale - 1) > 0.0005) parts.push(`scale(${scale.toFixed(4)})`);
  const suffix = parts.length ? ` ${parts.join(' ')}` : '';
  state.writtenTransform = state.origTransform ? state.origTransform + suffix : suffix.trim();
  el.style.transform = state.writtenTransform;
  const fparts = [];
  if (Math.abs(bright - 1) > 0.002) fparts.push(`brightness(${bright.toFixed(3)})`);
  if (Math.abs(sat - 1) > 0.002) fparts.push(`saturate(${sat.toFixed(3)})`);
  if (Math.abs(hue) > 0.2) fparts.push(`hue-rotate(${hue.toFixed(1)}deg)`);
  if (Math.abs(contrast - 1) > 0.002) fparts.push(`contrast(${contrast.toFixed(3)})`);
  if (sepia > 0.002) fparts.push(`sepia(${sepia.toFixed(3)})`);
  if (misreg > 0.05) {
    fparts.push(`drop-shadow(${misreg.toFixed(2)}px 0 rgba(200,75,60,0.42))`);
    fparts.push(`drop-shadow(${(-misreg).toFixed(2)}px 0 rgba(110,140,145,0.42))`);
  }
  const fsuffix = fparts.length ? ` ${fparts.join(' ')}` : '';
  state.writtenFilter = state.origFilter ? state.origFilter + fsuffix : fsuffix.trim();
  el.style.filter = state.writtenFilter;
}

/** 平台/元素当前是否有本体效果在播（大脑据此不选它作跳跃/攀爬目标） */
function hasBodyEffect(el) {
  return Boolean(el && fxBodyEls.has(el));
}


/* ---------------- 材料语言绘制 ----------------
 * 调色板与书签宠物同源：暖白纸面、炭笔描边、珊瑚丝带；元素色只作墨色点缀。
 * 每种元素是一种有形物质，13 种原语都用这套物质说话，不用发光点/星芒/光环。
 */

const FX_PAPER = '#FFFAF0';
const FX_PAPER_SHADE = '#F0E2CE';
const FX_INK = '#3C3633';
const FX_CORAL = '#EA6B58';
const FX_CORAL_DARK = '#C84B3C';
const FX_GLYPHS = ['¶', '§', '†', '‡', '&', 'a', 'g', '頁', '文', '*'];
const FX_MATTER_SHAPES = new Set([
  'paper-scrap', 'ribbon', 'dart', 'clip', 'glyph', 'ink-drop', 'ink-bloom',
  'ember-scrap', 'frost', 'static-scrap', 'paper-ring', 'ash-scrap', 'paper-petal',
]);

function fxElementOf(anim) {
  return anim.element && ELEMENT_STYLE[anim.element] ? anim.element : 'wind';
}
function fxTintOf(anim) {
  return ELEMENT_STYLE[fxElementOf(anim)].color;
}
/** 作者 shape 是新材料名则用之；旧名（petal/spark/dot/shard/ring/drop）按元素物质兜底 */
function fxMatterShape(element, shape) {
  if (shape && FX_MATTER_SHAPES.has(shape)) return shape;
  const style = ELEMENT_STYLE[element] || ELEMENT_STYLE.wind;
  return style.shape;
}
function fxSoftShadow(c, x, y, w, alpha) {
  if (alpha <= 0.01 || w <= 0) return;
  c.save();
  c.fillStyle = FX_INK;
  c.globalAlpha = alpha * 0.16;
  c.beginPath();
  c.ellipse(x, y, w, Math.max(1.6, w * 0.24), 0, 0, Math.PI * 2);
  c.fill();
  c.globalAlpha = alpha * 0.1;
  c.beginPath();
  c.ellipse(x, y, w * 1.5, Math.max(2.2, w * 0.36), 0, 0, Math.PI * 2);
  c.fill();
  c.restore();
}
/** 不规则纸片路径（撕纸边），w/h 为半宽半高，seed 决定撕口形状 */
function fxScrapPath(c, w, h, seed) {
  const j = (i) => (fxSeeded(seed, i) - 0.5) * 0.34;
  const pts = [
    [-w * (1 + j(1)), -h * (0.82 + j(2))],
    [-w * 0.25, -h * (1 + j(3))],
    [w * (0.92 + j(4)), -h * (0.9 + j(5))],
    [w * (1 + j(6)), h * 0.15],
    [w * (0.8 + j(7)), h * (0.95 + j(8))],
    [-w * 0.1, h * (0.85 + j(9))],
    [-w * (0.95 + j(10)), h * (0.7 + j(11))],
  ];
  c.beginPath();
  pts.forEach(([px, py], i) => { if (i === 0) c.moveTo(px, py); else c.lineTo(px, py); });
  c.closePath();
  return pts;
}
/** 纸屑：暖白纸面 + 炭笔描边 + 一道折痕；flip 模拟翻面（背面略暗） */
function fxDrawScrap(c, x, y, size, rot, flip, alpha, tint, seed) {
  const w = size;
  const h = size * (0.62 + fxSeeded(seed, 21) * 0.3);
  const back = flip < 0;
  c.save();
  c.translate(x, y);
  c.rotate(rot);
  c.scale(Math.max(0.22, Math.abs(flip)), 1);
  c.globalAlpha = alpha;
  fxScrapPath(c, w, h, seed);
  c.fillStyle = back ? FX_PAPER_SHADE : FX_PAPER;
  c.fill();
  c.strokeStyle = FX_INK;
  c.globalAlpha = alpha * 0.82;
  c.lineWidth = 1.35;
  c.stroke();
  // 折痕：对角一道浅线 + 折面微暗
  c.globalAlpha = alpha * 0.85;
  c.strokeStyle = tint;
  c.lineWidth = 1;
  c.beginPath();
  c.moveTo(-w * 0.85, h * 0.55);
  c.lineTo(w * 0.55, -h * 0.8);
  c.stroke();
  c.globalAlpha = alpha * 0.16;
  c.fillStyle = tint;
  c.beginPath();
  c.moveTo(-w * 0.85, h * 0.55);
  c.lineTo(w * 0.55, -h * 0.8);
  c.lineTo(w * 0.9, h * 0.7);
  c.closePath();
  c.fill();
  c.restore();
}
/** 丝带段：珊瑚色弯带，尾端 V 形缺口（与宠物尾巴同款） */
function fxDrawRibbon(c, x, y, size, rot, alpha, seed) {
  const bend = (fxSeeded(seed, 31) - 0.5) * size * 0.9;
  c.save();
  c.translate(x, y);
  c.rotate(rot);
  c.globalAlpha = alpha;
  c.beginPath();
  c.moveTo(-size, -size * 0.3);
  c.quadraticCurveTo(0, -size * 0.3 + bend, size, -size * 0.22);
  c.lineTo(size * 0.72, 0);
  c.lineTo(size, size * 0.3);
  c.quadraticCurveTo(0, size * 0.3 + bend, -size, size * 0.3);
  c.closePath();
  c.fillStyle = '#EE7A64';
  c.fill();
  c.strokeStyle = FX_INK;
  c.globalAlpha = alpha * 0.45;
  c.lineWidth = 1.1;
  c.stroke();
  c.globalAlpha = alpha * 0.5;
  c.strokeStyle = FX_CORAL_DARK;
  c.beginPath();
  c.moveTo(-size * 0.9, bend * 0.4);
  c.quadraticCurveTo(0, bend, size * 0.8, bend * 0.3);
  c.stroke();
  c.restore();
}
/** 折纸飞镖：指向 +x，两翼折面一明一暗，鼻尖一点珊瑚 */
function fxDrawDart(c, x, y, size, rot, alpha, tint) {
  c.save();
  c.translate(x, y);
  c.rotate(rot);
  c.globalAlpha = alpha;
  c.beginPath();
  c.moveTo(size, 0);
  c.lineTo(-size * 0.95, -size * 0.58);
  c.lineTo(-size * 0.42, 0);
  c.closePath();
  c.fillStyle = FX_PAPER;
  c.fill();
  c.beginPath();
  c.moveTo(size, 0);
  c.lineTo(-size * 0.42, 0);
  c.lineTo(-size * 0.95, size * 0.58);
  c.closePath();
  c.fillStyle = FX_PAPER_SHADE;
  c.fill();
  c.strokeStyle = FX_INK;
  c.globalAlpha = alpha * 0.6;
  c.lineWidth = 1.2;
  c.lineJoin = 'round';
  c.beginPath();
  c.moveTo(size, 0);
  c.lineTo(-size * 0.95, -size * 0.58);
  c.lineTo(-size * 0.42, 0);
  c.lineTo(-size * 0.95, size * 0.58);
  c.closePath();
  c.stroke();
  c.beginPath();
  c.moveTo(size, 0);
  c.lineTo(-size * 0.42, 0);
  c.stroke();
  c.globalAlpha = alpha * 0.85;
  c.fillStyle = tint || FX_CORAL;
  c.beginPath();
  c.moveTo(size, 0);
  c.lineTo(size * 0.55, -size * 0.13);
  c.lineTo(size * 0.55, size * 0.13);
  c.closePath();
  c.fill();
  c.restore();
}
/** 回形针：双圈钢丝，炭灰线 + 一道纸白高光 */
function fxDrawClip(c, x, y, size, rot, alpha) {
  c.save();
  c.translate(x, y);
  c.rotate(rot);
  c.lineCap = 'round';
  const loop = (w, h, dx, style, lw, a) => {
    c.globalAlpha = a;
    c.strokeStyle = style;
    c.lineWidth = lw;
    c.beginPath();
    c.moveTo(dx - w, h * 0.4);
    c.lineTo(dx - w, -h + w * 0.55);
    c.arc(dx - w + w * 0.55, -h + w * 0.55, w * 0.55, Math.PI, 0);
    c.lineTo(dx + w * 0.1, h);
    c.stroke();
  };
  loop(size * 0.62, size * 0.95, 0, '#6E6862', 2, alpha);
  loop(size * 0.34, size * 0.68, size * 0.16, '#8A837C', 1.7, alpha);
  loop(size * 0.62, size * 0.95, -0.8, FX_PAPER, 0.8, alpha * 0.5);
  c.restore();
}
/** 字形碎片：小纸片上一个印刷字形 */
function fxDrawGlyph(c, x, y, size, rot, alpha, tint, seed) {
  fxDrawScrap(c, x, y, size * 0.92, rot, 1, alpha, tint, seed);
  c.save();
  c.translate(x, y);
  c.rotate(rot);
  c.globalAlpha = alpha * 0.9;
  c.fillStyle = FX_INK;
  c.font = `600 ${Math.round(size * 1.25)}px Georgia, 'Times New Roman', serif`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText(FX_GLYPHS[Math.floor(fxSeeded(seed, 41) * FX_GLYPHS.length) % FX_GLYPHS.length], 0, size * 0.06);
  c.restore();
}
/** 墨滴：不规则泪滴形深墨，一点纸白反光 */
function fxDrawInkDrop(c, x, y, size, rot, alpha, tint) {
  c.save();
  c.translate(x, y);
  c.rotate(rot);
  c.globalAlpha = alpha * 0.92;
  c.fillStyle = tint;
  c.beginPath();
  c.moveTo(0, -size * 1.15);
  c.bezierCurveTo(size * 0.75, -size * 0.25, size * 0.72, size * 0.55, 0, size * 0.78);
  c.bezierCurveTo(-size * 0.72, size * 0.55, -size * 0.75, -size * 0.25, 0, -size * 1.15);
  c.fill();
  c.globalAlpha = alpha * 0.55;
  c.fillStyle = FX_PAPER;
  c.beginPath();
  c.ellipse(-size * 0.24, size * 0.12, size * 0.14, size * 0.24, 0.4, 0, Math.PI * 2);
  c.fill();
  c.restore();
}
/** 墨迹晕开：不规则墨团 + 细须，边缘比中心淡（洇纸感） */
function fxDrawInkBloom(c, x, y, size, alpha, tint, seed, grow) {
  const g = grow === undefined ? 1 : grow;
  c.save();
  c.translate(x, y);
  for (let layer = 0; layer < 2; layer += 1) {
    const rad = size * g * (layer === 0 ? 1 : 0.58);
    c.globalAlpha = alpha * (layer === 0 ? 0.3 : 0.72);
    c.fillStyle = tint;
    c.beginPath();
    for (let i = 0; i <= 14; i += 1) {
      const a = (i / 14) * Math.PI * 2;
      const rr = rad * (0.84 + fxSeeded(seed, i * 3 + layer * 50) * 0.3);
      const px = Math.cos(a) * rr;
      const py = Math.sin(a) * rr * 0.82;
      if (i === 0) c.moveTo(px, py); else c.lineTo(px, py);
    }
    c.closePath();
    c.fill();
  }
  c.globalAlpha = alpha * 0.28;
  c.strokeStyle = tint;
  c.lineWidth = 1;
  for (let i = 0; i < 4; i += 1) {
    const a = fxSeeded(seed, i + 90) * Math.PI * 2;
    c.beginPath();
    c.moveTo(Math.cos(a) * size * g * 0.5, Math.sin(a) * size * g * 0.42);
    c.quadraticCurveTo(
      Math.cos(a + 0.4) * size * g * 0.95, Math.sin(a + 0.4) * size * g * 0.8,
      Math.cos(a + 0.15) * size * g * 1.12, Math.sin(a + 0.15) * size * g * 0.94,
    );
    c.stroke();
  }
  c.restore();
}
/** 纸边余烬：一边焦黑卷起的纸屑，焦边上几点暗红余烬（克制，不画火焰） */
function fxDrawEmberScrap(c, x, y, size, rot, flip, alpha, seed) {
  fxDrawScrap(c, x, y, size, rot, flip, alpha, '#C46A50', seed);
  c.save();
  c.translate(x, y);
  c.rotate(rot);
  c.scale(Math.max(0.22, Math.abs(flip)), 1);
  c.globalAlpha = alpha * 0.9;
  c.fillStyle = '#4A3A33';
  c.beginPath();
  c.moveTo(-size * 0.95, size * 0.62);
  for (let i = 0; i <= 5; i += 1) {
    c.lineTo(-size * 0.95 + (i / 5) * size * 1.85, size * (0.62 - fxSeeded(seed, i + 60) * 0.34));
  }
  c.lineTo(size * 0.9, size * 0.72);
  c.lineTo(-size * 0.9, size * 0.78);
  c.closePath();
  c.fill();
  for (let i = 0; i < 4; i += 1) {
    c.globalAlpha = alpha * (0.55 + fxSeeded(seed, i + 70) * 0.4);
    c.fillStyle = i % 2 ? '#C46A50' : '#A85A44';
    c.beginPath();
    c.arc(-size * 0.7 + i * size * 0.45, size * 0.58, Math.max(0.9, size * 0.1), 0, Math.PI * 2);
    c.fill();
  }
  c.restore();
}
/** 霜晶：六臂枝状冰晶，青灰墨线（不是闪光星） */
function fxDrawFrost(c, x, y, size, rot, alpha, tint, seed) {
  c.save();
  c.translate(x, y);
  c.rotate(rot);
  c.strokeStyle = tint;
  c.lineCap = 'round';
  for (let arm = 0; arm < 6; arm += 1) {
    const a = (arm / 6) * Math.PI * 2 + fxSeeded(seed, arm) * 0.2;
    const len = size * (0.8 + fxSeeded(seed, arm + 10) * 0.35);
    c.globalAlpha = alpha * 0.85;
    c.lineWidth = 1.4;
    c.beginPath();
    c.moveTo(0, 0);
    c.lineTo(Math.cos(a) * len, Math.sin(a) * len);
    c.stroke();
    c.lineWidth = 1;
    for (const f of [0.45, 0.72]) {
      const bx = Math.cos(a) * len * f;
      const by = Math.sin(a) * len * f;
      const bl = len * (0.34 - f * 0.14);
      for (const s of [-1, 1]) {
        const ba = a + s * 0.85;
        c.beginPath();
        c.moveTo(bx, by);
        c.lineTo(bx + Math.cos(ba) * bl, by + Math.sin(ba) * bl);
        c.stroke();
      }
    }
  }
  c.globalAlpha = alpha * 0.9;
  c.fillStyle = FX_PAPER;
  c.beginPath();
  c.arc(0, 0, Math.max(1.2, size * 0.14), 0, Math.PI * 2);
  c.fill();
  c.restore();
}
/** 静电裂纹：干纸静电式的细折线放射，赭石墨色 */
function fxDrawStatic(c, x, y, size, rot, alpha, tint, seed) {
  c.save();
  c.translate(x, y);
  c.rotate(rot);
  c.strokeStyle = tint;
  c.lineCap = 'round';
  c.lineJoin = 'round';
  for (let i = 0; i < 4; i += 1) {
    const a = (i / 4) * Math.PI * 2 + fxSeeded(seed, i + 5) * 0.9;
    const len = size * (0.85 + fxSeeded(seed, i + 15) * 0.5);
    c.globalAlpha = alpha * (0.75 - i * 0.1);
    c.lineWidth = i === 0 ? 1.7 : 1.2;
    c.beginPath();
    let px = 0; let py = 0;
    c.moveTo(0, 0);
    for (let sgm = 1; sgm <= 3; sgm += 1) {
      const f = sgm / 3;
      const off = (fxSeeded(seed, i * 10 + sgm) - 0.5) * size * 0.55 * (sgm < 3 ? 1 : 0.3);
      px = Math.cos(a) * len * f - Math.sin(a) * off;
      py = Math.sin(a) * len * f + Math.cos(a) * off;
      c.lineTo(px, py);
    }
    c.stroke();
  }
  c.restore();
}
/** 纸环：手绘感微颤的同心纸圈（声波是纸面震出来的圈） */
function fxDrawPaperRing(c, x, y, rad, alpha, tint, seed, squash) {
  const sq = squash === undefined ? 0.62 : squash;
  for (let ring = 0; ring < 1; ring += 1) {
    const rr = rad * (ring === 0 ? 1 : 0.78);
    c.save();
    c.globalAlpha = alpha * (ring === 0 ? 0.75 : 0.4);
    c.strokeStyle = ring === 0 ? tint : FX_INK;
    c.lineWidth = ring === 0 ? 1.8 : 1.1;
    c.beginPath();
    for (let i = 0; i <= 36; i += 1) {
      const a = (i / 36) * Math.PI * 2;
      const wob = 1 + Math.sin(a * 3 + seed) * 0.03 + Math.sin(a * 7 + seed * 2) * 0.018;
      const px = x + Math.cos(a) * rr * wob;
      const py = y + Math.sin(a) * rr * sq * wob;
      if (i === 0) c.moveTo(px, py); else c.lineTo(px, py);
    }
    c.closePath();
    c.stroke();
    c.restore();
  }
}
/** 折纸花瓣：尖瓣纸片 + 中折线（bloom 用） */
function fxDrawPaperPetal(c, x, y, size, rot, alpha, tint) {
  c.save();
  c.translate(x, y);
  c.rotate(rot);
  c.globalAlpha = alpha;
  c.beginPath();
  c.moveTo(0, -size);
  c.quadraticCurveTo(size * 0.62, -size * 0.2, 0, size * 0.72);
  c.quadraticCurveTo(-size * 0.62, -size * 0.2, 0, -size);
  c.fillStyle = FX_PAPER;
  c.fill();
  c.strokeStyle = FX_INK;
  c.globalAlpha = alpha * 0.5;
  c.lineWidth = 1.1;
  c.stroke();
  c.globalAlpha = alpha * 0.65;
  c.strokeStyle = tint;
  c.beginPath();
  c.moveTo(0, -size * 0.92);
  c.lineTo(0, size * 0.62);
  c.stroke();
  c.restore();
}
/** 按物质名画一件东西；o: {rot, flip, alpha, tint, seed, grow} */
function fxDrawMatter(c, shape, x, y, size, rot, alphaIn, oIn) {
  const o = oIn || {};
  const flip = o.flip === undefined ? 1 : o.flip;
  const alpha = Math.max(0, Math.min(1, alphaIn === undefined ? 1 : alphaIn));
  if (alpha <= 0.01 || size <= 0.4) return;
  if (!o.noShadow && shape !== 'ink-bloom' && shape !== 'paper-ring' && shape !== 'frost' && shape !== 'static-scrap') {
    fxSoftShadow(c, x + 2, y + size * 0.82, size * 0.72, alpha * 0.85);
  }
  if (shape === 'ribbon') fxDrawRibbon(c, x, y, size, rot, alpha, o.seed || 0);
  else if (shape === 'dart') fxDrawDart(c, x, y, size, rot, alpha, o.tint);
  else if (shape === 'clip') fxDrawClip(c, x, y, size, rot, alpha);
  else if (shape === 'glyph') fxDrawGlyph(c, x, y, size, rot, alpha, o.tint, o.seed || 0);
  else if (shape === 'ink-drop') fxDrawInkDrop(c, x, y, size * 0.72, rot, alpha, o.tint);
  else if (shape === 'ink-bloom') fxDrawInkBloom(c, x, y, size, alpha, o.tint, o.seed || 0, o.grow);
  else if (shape === 'ember-scrap') fxDrawEmberScrap(c, x, y, size, rot, flip, alpha, o.seed || 0);
  else if (shape === 'ash-scrap') fxDrawScrap(c, x, y, size, rot, flip, alpha * 0.85, '#8A837C', o.seed || 0);
  else if (shape === 'frost') fxDrawFrost(c, x, y, size, rot, alpha, o.tint, o.seed || 0);
  else if (shape === 'static-scrap') fxDrawStatic(c, x, y, size, rot, alpha, o.tint, o.seed || 0);
  else if (shape === 'paper-ring') fxDrawPaperRing(c, x, y, size, alpha, o.tint, o.seed || 0, 0.8);
  else if (shape === 'paper-petal') fxDrawPaperPetal(c, x, y, size, rot, alpha, o.tint);
  else fxDrawScrap(c, x, y, size, rot, flip, alpha, o.tint, o.seed || 0);
}
/** 空气纹：几道弯曲细线，风过纸面的痕迹 */
function fxDrawAirStreaks(c, cx, cy, span, p, alpha, tint, seed) {
  c.save();
  c.strokeStyle = tint;
  c.lineCap = 'round';
  for (let i = 0; i < 4; i += 1) {
    const y0 = cy + (i - 1.5) * span * 0.16 + (fxSeeded(seed, i) - 0.5) * 10;
    const x0 = cx - span * (0.55 - p * 0.25) + fxSeeded(seed, i + 8) * span * 0.2;
    const len = span * (0.4 + fxSeeded(seed, i + 16) * 0.3);
    c.globalAlpha = alpha * (0.8 - i * 0.12);
    c.lineWidth = 2.1 - i * 0.25;
    c.beginPath();
    c.moveTo(x0, y0);
    c.quadraticCurveTo(x0 + len * 0.55, y0 - 9 - i * 2, x0 + len, y0 - 2);
    c.stroke();
  }
  c.restore();
}
/** 墨洗晕染：水彩洇边的大团淡墨，边缘一圈深色洇线 */
function fxDrawWashBleed(c, cx, cy, rad, alpha, tint, seed, squash) {
  const sq = squash === undefined ? 0.55 : squash;
  c.save();
  c.translate(cx, cy);
  c.scale(1, sq);
  for (let layer = 0; layer < 2; layer += 1) {
    const rr = rad * (layer === 0 ? 1 : 0.7);
    c.globalAlpha = alpha * (layer === 0 ? 0.2 : 0.16);
    c.fillStyle = tint;
    const pts = [];
    for (let i = 0; i < 14; i += 1) {
      const a = (i / 14) * Math.PI * 2;
      const r2 = rr * (0.82 + fxSeeded(seed, i * 2 + layer * 40) * 0.34);
      pts.push([Math.cos(a) * r2, Math.sin(a) * r2]);
    }
    c.beginPath();
    for (let i = 0; i < pts.length; i += 1) {
      const cur = pts[i];
      const nxt = pts[(i + 1) % pts.length];
      const mxp = (cur[0] + nxt[0]) / 2;
      const myp = (cur[1] + nxt[1]) / 2;
      if (i === 0) c.moveTo(mxp, myp);
      else c.quadraticCurveTo(cur[0], cur[1], mxp, myp);
    }
    c.quadraticCurveTo(pts[0][0], pts[0][1], (pts[0][0] + pts[1][0]) / 2, (pts[0][1] + pts[1][1]) / 2);
    c.closePath();
    c.fill();
    if (layer === 0) {
      c.globalAlpha = alpha * 0.55;
      c.strokeStyle = tint;
      c.lineWidth = 1.6 / sq;
      c.stroke();
    }
  }
  c.restore();
}
/** 纸面透光：暖白纸色的一团柔边（背光的纸），不用发光渐变球 */
function fxDrawTranslucency(c, cx, cy, rad, alpha, seed) {
  c.save();
  for (let i = 3; i >= 1; i -= 1) {
    c.globalAlpha = alpha * 0.1;
    c.fillStyle = '#F6E3C2';
    c.beginPath();
    c.ellipse(cx, cy, rad * (0.55 + i * 0.22), rad * (0.4 + i * 0.16), 0, 0, Math.PI * 2);
    c.fill();
  }
  c.restore();
}
/** 书签剪影：标签形（底 V 缺口）的墨色影子，可拉长 */
function fxDrawTagSilhouette(c, x, y, w, h, alpha, stretch) {
  c.save();
  c.translate(x, y);
  c.scale(stretch || 1, 1);
  c.globalAlpha = alpha;
  c.fillStyle = '#45404A';
  c.beginPath();
  c.moveTo(-w / 2, -h);
  c.lineTo(w / 2, -h);
  c.lineTo(w / 2, 0);
  c.lineTo(0, -h * 0.22);
  c.lineTo(-w / 2, 0);
  c.closePath();
  c.fill();
  c.restore();
}

function fxDrawOverlay(c, anim, now) {
  const el = anim.el;
  if (!el.isConnected) return false;
  const r = el.getBoundingClientRect();
  const p = (now - anim.start) / anim.durationMs;
  if (p < 0) return true;
  if (p >= 1) return false;
  const fadeK = anim.fading ? fxClamp01(1 - (now - anim.fading) / 160) : 1;
  if (fadeK <= 0) return false;
  if (!anim.fading && fxIsInteracting(el)) anim.fading = now;
  const env = fxEnvelope(p) * fadeK;
  const pw = Math.min(1.2, anim.power || 0.5);
  const cx = r.left + r.width / 2;
  const cy = r.top + r.height / 2;
  const element = fxElementOf(anim);
  const tint = fxTintOf(anim);
  const shape = fxMatterShape(element, anim.shape);
  const seed = anim.seed;
  const t = (now - anim.start) / 1000;
  const groundY = r.bottom + 5;

  if (anim.kind === 'burst') {
    // 有形物质迸散：抛出—翻滚—飘落—落地淡出，脚下有影
    if (element === 'wind') fxDrawAirStreaks(c, cx, cy, Math.min(r.width + 70, 330), p, env, tint, seed);
    if (element === 'electric') fxDrawStatic(c, cx, cy, 30 + pw * 22, seed, env * 0.8, tint, seed);
    const n = anim.particleCount;
    for (let i = 0; i < n; i += 1) {
      const a = -Math.PI / 2 + (fxSeeded(seed, i) - 0.5) * Math.PI * 1.7;
      const speed = (52 + fxSeeded(seed, i + 40) * 88) * (0.55 + pw * 0.75);
      const e = fxEase(fxClamp01(p * 1.45));
      const x = cx + Math.cos(a) * (14 + speed * e * 1.45)
        + Math.sin(t * 3.1 + i * 2.3) * 4 * p;
      const rise = Math.sin(Math.PI * fxClamp01(p * 1.05)) * (20 + fxSeeded(seed, i + 60) * 30) * (0.6 + pw * 0.6);
      const fall = Math.pow(fxClamp01((p - 0.45) / 0.55), 2) * (groundY - cy) * 0.85;
      const y = cy + Math.sin(a) * speed * e * 0.42 - rise + fall;
      const landFade = 1 - fxEase(fxClamp01((p - 0.8) / 0.2));
      const alpha = Math.min(1, p * 7) * landFade * fadeK * 0.96;
      const size = 8.5 + fxSeeded(seed, i + 80) * 6.5;
      const flip = Math.cos(t * (5 + fxSeeded(seed, i + 90) * 4) + i * 1.7);
      const rot = a + p * (fxSeeded(seed, i + 100) - 0.5) * 7 + i;
      fxSoftShadow(c, x, groundY, size * 0.8, alpha * (1 - fxClamp01((groundY - y) / 130)) * 0.9);
      // 少数粒子换成同族物质（丝带段/灰烬/墨滴），不全是同一种
      let s = shape;
      if (i % 2 === 1) s = 'paper-scrap';
      if (i % 5 === 4 && element === 'wind') s = 'ribbon';
      else if (i % 5 === 4 && element === 'fire') s = 'ash-scrap';
      else if (i % 5 === 4 && element === 'shadow') s = 'ink-bloom';
      else if (i % 5 === 4 && element === 'data') s = 'paper-scrap';
      fxDrawMatter(c, s, x, y, size, rot, alpha, { flip, tint, seed: seed + i * 13 });
    }
  } else if (anim.kind === 'ripple') {
    const base = Math.max(30, Math.min(150, Math.max(r.width, r.height * 1.6) * 0.5));
    if (element === 'water') {
      // 墨洗洇开 + 几滴墨落下
      fxDrawWashBleed(c, cx, groundY - 16, base * (0.3 + 0.7 * fxEase(p)) * (0.7 + pw * 0.45), env * 0.9, tint, seed, 0.45);
      for (let i = 0; i < 4; i += 1) {
        const dx = (fxSeeded(seed, i) - 0.5) * base * 1.3;
        const dy = -fxEnvelope(fxClamp01(p * 1.2 - i * 0.08)) * (16 + fxSeeded(seed, i + 9) * 18);
        fxDrawMatter(c, 'ink-drop', cx + dx, groundY - 8 + dy, 6, 0.2, env * 0.85, { tint, seed: seed + i });
      }
    } else if (element === 'data') {
      // 翻页纹：一叠页边弧线自左向右扫过 + 右上角掀起
      const sweep = fxEase(p);
      c.save();
      c.strokeStyle = tint;
      c.lineCap = 'round';
      for (let i = 0; i < 5; i += 1) {
        const f = fxClamp01(sweep * 1.25 - i * 0.13);
        if (f <= 0) continue;
        const x0 = r.left + 6 + f * Math.min(r.width - 12, 300);
        c.globalAlpha = env * (0.75 - i * 0.13);
        c.lineWidth = 1.8 - i * 0.2;
        c.beginPath();
        c.moveTo(x0, r.top + 4);
        c.quadraticCurveTo(x0 + 16 * Math.sin(f * Math.PI), cy, x0, r.bottom - 4);
        c.stroke();
      }
      c.restore();
      const lift = Math.sin(Math.PI * fxClamp01(p)) * (0.5 + pw * 0.7);
      if (lift > 0.05) {
        c.save();
        c.globalAlpha = env * 0.95;
        c.beginPath();
        c.moveTo(r.right - 4, r.top + 4);
        c.lineTo(r.right - 4 - 26 * lift, r.top + 4);
        c.lineTo(r.right - 4, r.top + 4 + 26 * lift);
        c.closePath();
        c.fillStyle = FX_PAPER_SHADE;
        c.fill();
        c.strokeStyle = FX_INK;
        c.globalAlpha = env * 0.5;
        c.lineWidth = 1.1;
        c.stroke();
        c.restore();
      }
      for (let i = 0; i < 3; i += 1) {
        const gx = r.left + fxSeeded(seed, i) * Math.min(r.width, 300);
        fxDrawMatter(c, 'glyph', gx, r.top + 12 + fxSeeded(seed, i + 7) * 26 - p * 14,
          7.5, (fxSeeded(seed, i + 3) - 0.5) * 0.9, env * 0.9, { tint, seed: seed + i * 7 });
      }
    } else if (element === 'gravity') {
      // 一圈纸环向内收 + 回形针带着影子被吸向中心（线由 attract 伴随画）
      fxDrawPaperRing(c, cx, cy, base * (1.05 - 0.5 * fxEase(p)) * (0.7 + pw * 0.4),
        env * 0.85, tint, seed, 0.6);
      for (let i = 0; i < 3; i += 1) {
        const a = (i / 3) * Math.PI * 2 + 0.7 + (seed % 1);
        const d0 = base * (1.0 - 0.62 * fxEase(p));
        const x0 = cx + Math.cos(a) * d0;
        const y0 = cy + Math.sin(a) * d0 * 0.6;
        fxDrawMatter(c, 'clip', x0, y0, 11, a + Math.PI / 2, env, { tint, seed: seed + i });
      }
    } else if (element === 'sound') {
      // 同心纸环一圈圈震开
      for (let i = 0; i < 2; i += 1) {
        const rp = fxClamp01(p * 1.35 - i * 0.24);
        if (rp <= 0) continue;
        fxDrawPaperRing(c, cx, cy, base * (0.3 + 1.0 * fxEase(rp)) * (0.7 + pw * 0.45),
          (1 - rp) * 0.95 * fadeK, tint, seed + i * 3, 0.62);
      }
    } else if (element === 'ice') {
      // 霜沿椭圆边缘结晶生长
      fxDrawPaperRing(c, cx, cy, base * (0.4 + 0.75 * fxEase(p)), env * 0.7, tint, seed, 0.6);
      const n = 7;
      for (let i = 0; i < n; i += 1) {
        const f = fxClamp01(p * 1.5 - (i / n) * 0.55);
        if (f <= 0) continue;
        const a = (i / n) * Math.PI * 2 + seed % 2;
        const rr = base * (0.45 + 0.7 * fxEase(p)) * (0.75 + pw * 0.35);
        fxDrawMatter(c, 'frost', cx + Math.cos(a) * rr, cy + Math.sin(a) * rr * 0.6,
          6 + 7 * fxEase(f), a, env * 0.95, { tint, seed: seed + i * 11 });
      }
    } else if (element === 'light') {
      fxDrawTranslucency(c, cx, cy, base * (0.5 + 0.7 * fxEase(p)), env, seed);
      fxDrawPaperRing(c, cx, cy, base * (0.35 + 0.9 * fxEase(p)), env * 0.55, tint, seed, 0.62);
    } else if (element === 'fire') {
      fxDrawWashBleed(c, cx, groundY - 3, base * (0.4 + 0.8 * fxEase(p)), env * 0.8, '#8A5A44', seed);
      for (let i = 0; i < 5; i += 1) {
        const a = (i / 5) * Math.PI * 2 + seed % 2;
        const rr = base * (0.5 + 0.65 * fxEase(p));
        fxDrawMatter(c, 'ember-scrap', cx + Math.cos(a) * rr, groundY - 8 - Math.sin(Math.PI * p) * 14,
          7.5, a + p * 2, env * 0.9, { tint, seed: seed + i * 9, flip: Math.cos(t * 4 + i) });
      }
    } else if (element === 'electric') {
      fxDrawPaperRing(c, cx, cy, base * (0.35 + 0.9 * fxEase(p)), env * 0.6, tint, seed, 0.62);
      for (let i = 0; i < 4; i += 1) {
        const a = (i / 4) * Math.PI * 2 + seed % 2;
        const rr = base * (0.45 + 0.7 * fxEase(p));
        fxDrawMatter(c, 'static-scrap', cx + Math.cos(a) * rr, cy + Math.sin(a) * rr * 0.6,
          11, a, env * 0.9, { tint, seed: seed + i * 17 });
      }
    } else if (element === 'shadow') {
      fxDrawWashBleed(c, cx, groundY - 3, base * (0.4 + 0.9 * fxEase(p)), env * 0.9, '#45404A', seed);
      fxDrawTagSilhouette(c, cx, groundY - 2, Math.min(r.width * 0.5, 90), 30 + pw * 18, env * 0.32, 1 + fxEase(p) * 0.9);
    } else {
      // wind 及其余：空气纹 + 纸环
      fxDrawAirStreaks(c, cx, cy, Math.min(r.width + 80, 340), p, env, tint, seed);
      for (let i = 0; i < 2; i += 1) {
        const rp = fxClamp01(p * 1.3 - i * 0.2);
        if (rp <= 0) continue;
        fxDrawPaperRing(c, cx, groundY - 4, base * (0.35 + 0.95 * fxEase(rp)) * (0.7 + pw * 0.45),
          (1 - rp) * 0.85 * fadeK, tint, seed + i, 0.3);
      }
    }
  } else if (anim.kind === 'bloom') {
    // 折纸花在目标顶边展开，中心一团墨
    const bx = cx;
    const by = r.top + Math.min(16, r.height * 0.3);
    const open = fxEase(fxClamp01(p * 1.7)) * (1 - fxClamp01((p - 0.78) / 0.22));
    if (element === 'light') fxDrawTranslucency(c, bx, by, 44 * open + 8, env * 0.8, seed);
    else fxDrawWashBleed(c, bx, by + 8, 40 * open + 6, env * 0.7, tint, seed, 0.5);
    const petals = Math.max(5, Math.min(8, anim.particleCount));
    for (let i = 0; i < petals; i += 1) {
      const a = -Math.PI / 2 + (i - (petals - 1) / 2) * (2.9 / petals) * open;
      const dist = (10 + 13 * open) * (0.65 + pw * 0.55);
      const px = bx + Math.cos(a) * dist;
      const py = by + Math.sin(a) * dist * 0.85;
      fxSoftShadow(c, px, by + 16, 7 * open, env * 0.6);
      fxDrawMatter(c, 'paper-petal', px, py, (8 + pw * 4) * open + 0.1, a + Math.PI / 2,
        env * 0.97, { tint: i % 2 ? '#D9A08C' : tint, seed: seed + i });
    }
    fxDrawInkBloom(c, bx, by, 8.5 * open + 0.1, env, element === 'light' ? '#8A6D4A' : tint, seed, 1);
  } else if (anim.kind === 'burn') {
    // 纸边余烬：目标底边一条焦黑卷边 + 卷起的焦纸屑 + 灰烬缓升（克制）
    const span = Math.min(r.width * 0.86, 280);
    const x0 = cx - span / 2;
    const grow = fxEase(fxClamp01(p * 1.6));
    c.save();
    c.globalAlpha = env * 0.88;
    c.fillStyle = '#4A3A33';
    c.beginPath();
    c.moveTo(x0, r.bottom + 2);
    for (let i = 0; i <= 12; i += 1) {
      const f = i / 12;
      const hgt = (5 + fxSeeded(seed, i) * 9) * grow * (0.6 + pw * 0.6)
        * (0.8 + 0.2 * Math.sin(t * Math.PI * 2 * 1.1 + i * 1.3));
      c.lineTo(x0 + f * span, r.bottom + 2 - hgt);
    }
    c.lineTo(x0 + span, r.bottom + 3);
    c.closePath();
    c.fill();
    for (let i = 0; i < 9; i += 1) {
      const f = (i + fxSeeded(seed, i + 30)) / 9;
      c.globalAlpha = env * (0.4 + 0.45 * (0.5 + 0.5 * Math.sin(t * Math.PI * 2 * 0.9 + i * 2.1)));
      c.fillStyle = i % 2 ? '#C46A50' : '#A85A44';
      c.beginPath();
      c.arc(x0 + f * span, r.bottom - 1 - fxSeeded(seed, i + 40) * 6 * grow, 2.1 + pw * 1.2, 0, Math.PI * 2);
      c.fill();
    }
    c.restore();
    const n = anim.particleCount;
    for (let i = 0; i < n; i += 1) {
      const fx0 = x0 + fxSeeded(seed, i + 50) * span;
      const rise = (t * 0.45 + fxSeeded(seed, i + 70)) % 1;
      const y = r.bottom - 6 - rise * (34 + pw * 30);
      const x = fx0 + Math.sin(t * 2.2 + i * 1.9) * 5 * rise;
      const s = i % 3 === 0 ? 'ember-scrap' : 'ash-scrap';
      fxDrawMatter(c, s, x, y, 7 + fxSeeded(seed, i + 80) * 4.5,
        i + t * (0.8 + fxSeeded(seed, i) * 0.8), env * (1 - rise) * 0.95,
        { tint, seed: seed + i * 13, flip: Math.cos(t * 3.4 + i * 2) });
    }
  } else if (anim.kind === 'shock') {
    // 纸面静电：细裂纹在目标表面爬开 + 顶边纸毛竖起
    const pulse = 0.6 + 0.4 * Math.sin(t * Math.PI * 2 * 1.5);
    const span = Math.min(r.width * 0.88, 300);
    for (let s = 0; s < 3; s += 1) {
      const y0 = r.top + 8 + s * Math.min(22, Math.max(10, r.height * 0.36));
      const reach = fxEase(fxClamp01(p * 1.5 - s * 0.14));
      if (reach <= 0) continue;
      c.save();
      c.globalAlpha = env * pulse;
      c.strokeStyle = tint;
      c.lineWidth = 2.1;
      c.lineJoin = 'round';
      c.lineCap = 'round';
      c.beginPath();
      const segs = 7;
      for (let i = 0; i <= segs; i += 1) {
        const f = (i / segs) * reach;
        const x = cx - span / 2 + f * span;
        const y = y0 + (i % 2 ? -1 : 1) * (2.5 + fxSeeded(seed, s * 20 + i) * 4.5) * (0.5 + pw * 0.7);
        if (i === 0) c.moveTo(x, y); else c.lineTo(x, y);
      }
      c.stroke();
      c.globalAlpha = env * pulse * 0.4;
      c.strokeStyle = FX_INK;
      c.lineWidth = 0.9;
      c.stroke();
      c.restore();
    }
    for (let i = 0; i < 6; i += 1) {
      const x = cx - span / 2 + (i / 5) * span + (fxSeeded(seed, i + 90) - 0.5) * 14;
      fxDrawMatter(c, 'static-scrap', x, r.top + 4, 8 + pw * 4, -Math.PI / 2 + (fxSeeded(seed, i) - 0.5),
        env * pulse * 0.85, { tint, seed: seed + i * 19 });
    }
  } else if (anim.kind === 'shadow-stretch') {
    // 墨色书签剪影被拉长 + 飞镖影掠过 + 丝带影
    const stretch = fxEase(p) * (0.5 + pw * 0.9);
    fxDrawWashBleed(c, cx + Math.min(r.width, 300) * 0.16 * stretch, groundY - 2,
      Math.min(r.width, 320) * (0.32 + 0.22 * stretch), env * 0.4, '#45404A', seed, 0.2);
    fxDrawTagSilhouette(c, cx + Math.min(r.width, 300) * 0.2 * stretch, groundY - 1,
      Math.min(r.width * 0.44, 92), 24 + pw * 13, env * 0.2, 1 + stretch * 1.15);
    for (let i = 0; i < 3; i += 1) {
      const f = fxClamp01(p * 1.25 - i * 0.16);
      if (f <= 0) continue;
      const x = r.left - 14 + fxEase(f) * (Math.min(r.width, 320) + 40);
      const y = r.top + 12 + i * 13 - Math.sin(f * Math.PI) * 12;
      c.save();
      c.globalAlpha = env * (0.5 - i * 0.13);
      c.translate(x, y + 10);
      c.scale(1, 0.45);
      fxDrawDart(c, 0, 0, 13 - i * 2, 0.06, 1, '#45404A');
      c.restore();
      fxDrawMatter(c, 'dart', x, y, 16 - i * 2.5, 0.06, env * (0.95 - i * 0.22),
        { tint: '#45404A', seed: seed + i });
    }
  } else if (anim.kind === 'sparkle') {
    // 旧名 sparkle，新义：元素物质在目标表面一处处绽开（墨晕/霜晶/静电/字形…），无星芒
    if (element === 'light') fxDrawTranslucency(c, cx, cy, Math.min(r.width, 300) * 0.3, env * 0.7, seed);
    const n = anim.particleCount;
    for (let i = 0; i < n; i += 1) {
      const x = r.left + (0.08 + fxSeeded(seed, i) * 0.84) * Math.min(r.width, 340);
      const y = r.top + fxSeeded(seed, i + 50) * Math.min(r.height, 96);
      const local = fxClamp01(p * 1.45 - fxSeeded(seed, i + 70) * 0.4);
      if (local <= 0) continue;
      const bloomK = Math.sin(Math.PI * fxClamp01(local));
      const size = (7 + fxSeeded(seed, i + 80) * 6) * (0.35 + 0.85 * bloomK) * (0.65 + pw * 0.55);
      fxSoftShadow(c, x, y + size * 0.9, size * 0.7, env * bloomK * 0.7);
      fxDrawMatter(c, shape, x, y - local * 7, size, i * 1.3 + local * 0.8,
        env * (0.35 + bloomK * 0.65),
        { tint: element === 'light' ? '#6B5636' : tint, seed: seed + i * 23, grow: 0.4 + bloomK * 0.8, flip: Math.cos(t * 3 + i * 2) });
    }
  } else if (anim.kind === 'thread') {
    // 绷紧的线：自宠物手边牵到目标，垂度随拉力消失，线上滑着回形针影
    const from = anim.fromPt;
    if (!from) return false;
    const txp = cx - Math.sign(cx - from.x || 1) * Math.min(r.width / 2, 60);
    const typ = r.top + Math.min(r.height / 2, 40);
    const sag = (1 - fxEase(fxClamp01(p * 1.6))) * 26 + Math.sin(Math.PI * p) * 4;
    const mx = (from.x + txp) / 2;
    const my = (from.y + typ) / 2 + sag;
    c.save();
    c.globalAlpha = env * 0.55;
    c.strokeStyle = FX_INK;
    c.lineWidth = 1.1;
    c.beginPath();
    c.moveTo(from.x, from.y);
    c.quadraticCurveTo(mx, my, txp, typ);
    c.stroke();
    c.restore();
    for (let i = 0; i < 2; i += 1) {
      const f = fxClamp01(fxEase(p) * 1.15 - i * 0.22);
      if (f <= 0 || f >= 1) continue;
      const x = (1 - f) * (1 - f) * from.x + 2 * (1 - f) * f * mx + f * f * txp;
      const y = (1 - f) * (1 - f) * from.y + 2 * (1 - f) * f * my + f * f * typ;
      fxSoftShadow(c, x, y + 13, 8, env * 0.8);
      fxDrawMatter(c, 'clip', x, y, 13, Math.atan2(typ - from.y, txp - from.x) + Math.PI / 2,
        env * 0.95, { tint, seed: seed + i });
    }
    fxSoftShadow(c, txp, typ + 14, 12, env);
  } else if (anim.kind === 'wash') {
    // glow 的 overlay 伴随：纸面透光 + 墨晕点亮
    fxDrawTranslucency(c, cx, cy, Math.min(Math.max(r.width, 90), 300) * (0.26 + 0.14 * fxEase(p)), env * 0.85, seed);
  } else if (anim.kind === 'frost-edge') {
    // freeze 的 overlay 伴随：霜晶自四角向内结
    const corners = [[r.left + 8, r.top + 8], [r.right - 8, r.top + 8], [r.left + 8, r.bottom - 6], [r.right - 8, r.bottom - 6]];
    corners.forEach(([x, y], i) => {
      const f = fxClamp01(p * 1.6 - i * 0.14);
      if (f <= 0) return;
      fxDrawMatter(c, 'frost', x, y, (9 + pw * 8) * fxEase(f), i * 1.7, env * 0.95,
        { tint, seed: seed + i * 29 });
    });
  }
  return true;
}

function fxStep(now) {
  for (const el of [...fxBodyEls]) {
    const state = fxBodyStates.get(el);
    if (!state) { fxBodyEls.delete(el); continue; }
    try { fxStepBody(el, state, now); } catch (_) { fxRestoreBody(el, state); }
  }
  if (fxCtx && fxCanvas) {
    fxCtx.clearRect(0, 0, window.innerWidth || 0, window.innerHeight || 0);
    for (const anim of [...fxAnims]) {
      let alive = false;
      try { alive = anim.draw(fxCtx, now); } catch (_) { alive = false; }
      if (!alive) {
        fxAnims.delete(anim);
        if (anim.onDone) { try { anim.onDone(); } catch (_) {} }
      }
    }
  } else {
    for (const anim of [...fxAnims]) {
      if (now >= anim.start + anim.durationMs) fxAnims.delete(anim);
    }
  }
}

const FX_OVERLAY_COUNT = { burst: 11, burn: 8, sparkle: 8, bloom: 7, shock: 6, ripple: 3, 'shadow-stretch': 1 };

/** 命中印记：一圈手绘墨环 + 纸边 + 环上几件物质落下（替代扩散光环） */
function fxDrawHitRing(c, anim, now) {
  const el = anim.el;
  if (!el.isConnected) return false;
  const r = el.getBoundingClientRect();
  const p = (now - anim.start) / anim.durationMs;
  if (p < 0) return true;
  if (p >= 1) return false;
  if (!anim.fading && fxIsInteracting(el)) anim.fading = now;
  const fadeK = anim.fading ? fxClamp01(1 - (now - anim.fading) / 160) : 1;
  if (fadeK <= 0) return false;
  const cx = r.left + r.width / 2;
  const cy = r.top + r.height / 2;
  const element = fxElementOf(anim);
  const tint = fxTintOf(anim);
  const shape = fxMatterShape(element, anim.shape);
  const base = Math.max(30, Math.min(88, Math.max(r.width, r.height) * 0.3));
  const rad = base * (0.35 + 0.85 * fxEase(p));
  fxDrawPaperRing(c, cx, cy, rad, (1 - p) * 0.65 * fadeK, tint, anim.seed, 0.62);
  for (let i = 0; i < 5; i += 1) {
    const a = (i / 5) * Math.PI * 2 + anim.seed % 2;
    const x = cx + Math.cos(a) * rad;
    const y = cy + Math.sin(a) * rad * 0.62 + Math.pow(p, 2) * 16;
    fxSoftShadow(c, x, r.bottom + 5, 6, (1 - p) * fadeK * 0.8);
    fxDrawMatter(c, shape, x, y, 9, a + p * 2.4, (1 - p) * 0.95 * fadeK,
      { tint, seed: anim.seed + i * 31, flip: Math.cos(p * 9 + i * 2) });
  }
  return true;
}

/**
 * 应用一组 EffectDef。opts: { skillEffects, bodyExempt, element, color, shape, fromPt, ring }
 * element 决定物质身份（纸屑/墨/丝带/回形针…）；ring=true 时额外播命中墨环。
 * attract/glow/freeze 附带 overlay 伴随（绷线/透光/霜角），本体降级时仍可读。
 * bodyExempt 为元素/平台（{el}）集合，命中者只播 overlay。cancel() 立即淡出并恢复本体。
 */
function applyEffects(el, effects, opts = {}) {
  const noop = { cancel() {} };
  if (!el || el.nodeType !== 1 || !Array.isArray(effects) || !effects.length) return noop;
  const mode = opts.skillEffects || 'real';
  if (mode === 'off') return noop;
  const exemptEls = new Set();
  const exempt = opts.bodyExempt;
  if (exempt) {
    for (const item of exempt) {
      if (!item) continue;
      exemptEls.add(item.nodeType === 1 ? item : item.el);
    }
  }
  const normOpts = { skillEffects: mode, bodyExemptEls: exemptEls };
  const now = performance.now();
  const handles = [];
  const bodyFx = [];
  const element = opts.element && ELEMENT_STYLE[opts.element] ? opts.element : null;

  const addOverlay = (kind, fx, start, durationMs, count) => {
    fxEnsureCanvas();
    const anim = {
      kind, el, start, durationMs, power: fx ? fx.power : 0.7,
      element: (fx && fx.element) || element,
      color: (fx && fx.color) || opts.color || null,
      shape: (fx && fx.shape) || opts.shape || null,
      fromPt: opts.fromPt || null,
      seed: Math.random() * 1000,
      particleCount: Math.max(1, count),
      fading: 0,
      draw(c, tNow) { return fxDrawOverlay(c, anim, tNow); },
    };
    fxAnims.add(anim);
    handles.push(anim);
    return anim;
  };

  for (const fx of effects) {
    if (!fx || !FX_LAYER[fx.kind]) continue;
    const layer = FX_LAYER[fx.kind];
    const start = now + (fx.delayMs || 0);
    const durationMs = Math.max(120, fx.durationMs || 800);
    if (layer === 'body') {
      if (!fxBodyDegraded(el, fx, normOpts)) {
        bodyFx.push({ kind: fx.kind, power: fx.power, start, durationMs, fromPt: opts.fromPt || null });
      }
      if (fx.kind === 'attract' && opts.fromPt) addOverlay('thread', fx, start, durationMs, 2);
      else if (fx.kind === 'glow') addOverlay('wash', fx, start, durationMs, 1);
      else if (fx.kind === 'freeze') addOverlay('frost-edge', fx, start, durationMs, 4);
    } else {
      const count = Math.min(FX_OVERLAY_COUNT[fx.kind] || 6, Math.max(0, FX_MAX_PARTICLES - fxParticleCount()));
      if (count <= 0 && fx.kind !== 'ripple' && fx.kind !== 'shadow-stretch') continue;
      addOverlay(fx.kind, fx, start, durationMs, count);
    }
  }

  if (opts.ring && fxParticleCount() < FX_MAX_PARTICLES) {
    fxEnsureCanvas();
    const ringAnim = {
      kind: 'hit-ring', el, start: now, durationMs: 700, power: 0.8,
      element, color: opts.color || null, shape: opts.shape || null,
      seed: Math.random() * 1000,
      particleCount: 5, fading: 0,
      draw(c, tNow) { return fxDrawHitRing(c, ringAnim, tNow); },
    };
    fxAnims.add(ringAnim);
    handles.push(ringAnim);
  }

  let bodyState = null;
  if (bodyFx.length) {
    bodyState = fxBodyStates.get(el);
    if (!bodyState) {
      bodyState = {
        origTransform: el.style.transform || '',
        origFilter: el.style.filter || '',
        writtenTransform: el.style.transform || '',
        writtenFilter: el.style.filter || '',
        effects: [],
        fading: 0,
        sampleUntil: now + 40,
        sampleTransform: window.getComputedStyle(el).transform,
      };
      fxBodyStates.set(el, bodyState);
      fxBodyEls.add(el);
      if (el.dataset) el.dataset.pawgeFx = '1'; // 感知自扰防护标记
    }
    bodyState.effects.push(...bodyFx);
  }
  if (handles.length || bodyFx.length) fxStartLoop();

  return {
    cancel() {
      const tNow = performance.now();
      for (const anim of handles) if (!anim.fading) anim.fading = tNow;
      if (bodyState && fxBodyStates.get(el) === bodyState && !bodyState.fading) {
        bodyState.fading = tNow;
      }
      fxStartLoop();
    },
  };
}

/**
 * 物质投射：一件有形的东西（折纸飞镖/纸屑/丝带尖/回形针/字形/墨滴…）沿弧线飞向目标，
 * 身后几件小物质飘落，脚下柔和投影；500–780ms 按距离缩放，慢到看得清是什么。
 * 目标滚出视口/被移除则消散并调 onAbort（不进冷却由调用方处理）。
 */
function project(fromPt, toEl, particle = {}, callbacks = {}) {
  const noop = { cancel() {} };
  if (!fromPt || !toEl || toEl.nodeType !== 1) return noop;
  fxEnsureCanvas();
  const r0 = toEl.getBoundingClientRect();
  const dist = Math.hypot(r0.left + r0.width / 2 - fromPt.x, r0.top + r0.height / 2 - fromPt.y);
  const durationMs = Math.max(500, Math.min(780, 460 + dist * 0.5));
  const element = particle.element && ELEMENT_STYLE[particle.element] ? particle.element : null;
  const shape = fxMatterShape(element || 'wind', particle.shape);
  const tint = particle.color || (element ? ELEMENT_STYLE[element].color : '#B98D7C');
  const trailCount = Math.max(2, Math.min(5, Math.round((particle.count || 6) / 2)));
  const seed = Math.random() * 1000;
  const mainSize = shape === 'dart' ? 22 : shape === 'clip' ? 16 : shape === 'ribbon' ? 20 : 16;
  const anim = {
    kind: 'projectile', el: toEl, start: performance.now(), durationMs,
    particleCount: trailCount + 1, fading: 0, settled: false,
    draw(c, now) {
      if (anim.settled) return false;
      if (!toEl.isConnected) { anim.settle('abort'); return false; }
      const r = toEl.getBoundingClientRect();
      const tx = r.left + r.width / 2;
      const ty = r.top + Math.min(r.height / 2, 42);
      const vw = window.innerWidth || 1280;
      const vh = window.innerHeight || 820;
      if (tx < -30 || tx > vw + 30 || ty < -30 || ty > vh + 30) { anim.settle('abort'); return false; }
      const p = fxClamp01((now - anim.start) / durationMs);
      const lift = Math.min(80, 30 + dist * 0.14);
      const mx = (fromPt.x + tx) / 2;
      const my = Math.min(fromPt.y, ty) - lift;
      const posAt = (e) => ({
        x: (1 - e) * (1 - e) * fromPt.x + 2 * (1 - e) * e * mx + e * e * tx,
        y: (1 - e) * (1 - e) * fromPt.y + 2 * (1 - e) * e * my + e * e * ty,
      });
      const headE = fxEase(p);
      const head = posAt(headE);
      const ahead = posAt(Math.min(1, headE + 0.03));
      const velA = Math.atan2(ahead.y - head.y, ahead.x - head.x);
      const t = (now - anim.start) / 1000;
      // 身后飘落的小物质（不是光点拖尾）：滞后、下落、翻滚、渐淡
      for (let i = trailCount; i >= 1; i -= 1) {
        const lagE = headE - i * 0.075;
        if (lagE <= 0.01) continue;
        const pt = posAt(lagE);
        const drop = i * i * 2.6;
        const alpha = 0.9 * (1 - i / (trailCount + 1)) * Math.min(1, p * 5);
        let s = shape;
        if (shape === 'dart') s = 'paper-scrap';
        else if (shape === 'clip') s = i % 2 ? 'paper-scrap' : 'clip';
        else if (shape === 'ribbon') s = i % 2 ? 'ribbon' : 'paper-scrap';
        fxDrawMatter(c, s, pt.x + Math.sin(t * 4 + i * 2.1) * 3, pt.y + drop,
          Math.max(6, mainSize * 0.62 - i * 1.4),
          velA + i * 0.9 + t * 2, alpha,
          { tint, seed: seed + i * 37, flip: Math.cos(t * 5 + i * 1.8) });
      }
      fxSoftShadow(c, head.x, Math.max(head.y + 16, r.bottom + 4), mainSize * 0.85, 0.85 * Math.min(1, p * 5));
      const oriented = shape === 'dart' || shape === 'ribbon' || shape === 'clip' || shape === 'ink-drop';
      const rot = oriented ? velA + (shape === 'ink-drop' ? Math.PI / 2 : 0)
        : t * 3.2 + seed % 3;
      const flip = shape === 'paper-scrap' || shape === 'ember-scrap' || shape === 'ash-scrap'
        ? Math.cos(t * 6.5) : 1;
      fxDrawMatter(c, shape, head.x, head.y, mainSize, rot, Math.min(1, p * 6) * 0.98, {
        flip, tint, seed, grow: 0.7 + 0.5 * Math.sin(Math.PI * p),
      });
      if (p >= 1) { anim.settle('arrive'); return false; }
      return true;
    },
    settle(how) {
      if (anim.settled) return;
      anim.settled = true;
      const cb = how === 'arrive' ? callbacks.onArrive : callbacks.onAbort;
      if (typeof cb === 'function') { try { cb(); } catch (_) {} }
    },
  };
  fxAnims.add(anim);
  fxStartLoop();
  return {
    cancel() {
      anim.settled = true;
      fxAnims.delete(anim);
      fxMaybeTeardown();
    },
  };
}

// ===== packages/core/src/page-skills.js =====
/**
 * Pawge Page Skills — 页面互动技能执行层（引擎层）
 *
 * 技能不是朝元素扔特效，而是对页面内容做一件看得见、读得懂、能撤销的事：
 * 划重点（荧光笔划过一行字）、折页角、盖章、摘字、放大镜、书签定位，
 * 通用池则是轻敲涟漪、划线、折角。宠物先老老实实走/爬到内容旁边再施放
 *（大脑负责接近），后果落在内容本身并停留数秒，再自行恢复。绝不画宠物
 * 到目标的牵引线——横贯页面的珊瑚弦是 li 明确否掉的红线。
 *
 * 红线：
 * - 绝不改布局 / DOM / 文本；后果画在自有 overlay 画布上，逐帧按目标实时
 *   rect 对齐（滚动时标记跟着内容走），pointer-events:none、打印隐藏。
 * - skillEffects 'real' 时个别技能会短暂触碰目标本体（摘字时原字变淡、
 *   盖章时轻压、折角时微掀），只写 transform/filter/transform-origin，
 *   动前 snapshot 内联原值、播完逐字恢复；外部改写则只撤回我们写入的值。
 *   目标被悬停/聚焦/外部动画驱动/含 fixed 后代/过大/是宠物站立平台时
 *   自动降级为纯 overlay。'visual' 永远纯 overlay（不淡化原内容）；
 *   'off' 由大脑处理（只喊名）。reduced-motion 时无牵引旅行、后果淡入淡出。
 * - 禁区/隐私区/表单目标由大脑选目标时排除，这里再兜底检查；播放中用户
 *   开始与目标交互（悬停/聚焦）或目标被移除/尺寸剧变，立即淡出并恢复。
 * - 所有动画为平滑渐变，闪烁远低于 3 次/秒。
 *
 * 材质推断（materials）与反应表（reactions）仍是底层物理：大脑用材质亲和
 * 参与选目标，元素决定墨色；但呈现层不再是元素粒子命中。
 */


const PAGE_INTERACTIONS = [
  'highlight', 'dog-ear', 'stamp', 'pluck-glyph', 'magnify', 'bookmark-tie',
  'tap-ripple', 'underline', 'corner-fold',
];

// 旧包（只有 element/effects、没有 interaction）按元素映射到页面互动，
// 旧技能定义继续可用，只是呈现从元素特效变成对内容做的事。
const LEGACY_ELEMENT_INTERACTION = {
  fire: 'highlight', water: 'underline', electric: 'tap-ripple', ice: 'magnify',
  wind: 'corner-fold', shadow: 'stamp', light: 'highlight', gravity: 'bookmark-tie',
  sound: 'tap-ripple', data: 'pluck-glyph',
};

function skillInteraction(skill) {
  if (!skill) return null;
  if (PAGE_INTERACTIONS.includes(skill.interaction)) return skill.interaction;
  return LEGACY_ELEMENT_INTERACTION[skill.element] || 'tap-ripple';
}

// durationMs = 后果总时长（可长于施法姿态，标记停留时宠物已回到日常）；
// castMs = 宠物保持施法姿态的时长。
const INTERACTION_TIMING = {
  highlight: { durationMs: 5200, castMs: 1900 },
  'dog-ear': { durationMs: 4800, castMs: 1700 },
  stamp: { durationMs: 4600, castMs: 1600 },
  'pluck-glyph': { durationMs: 3900, castMs: 3400 },
  magnify: { durationMs: 4800, castMs: 3100 },
  'bookmark-tie': { durationMs: 6500, castMs: 2300 },
  'tap-ripple': { durationMs: 2300, castMs: 1500 },
  underline: { durationMs: 4400, castMs: 1700 },
  'corner-fold': { durationMs: 4400, castMs: 1600 },
};

/** 技能时序（大脑据此让施法姿态保持到互动主体完成，而不是 1 秒就站回去）。 */
function skillTiming(skill) {
  return INTERACTION_TIMING[skillInteraction(skill)] || { durationMs: 2400, castMs: 1500 };
}

function psSeg(p, a, b) {
  return fxEase(fxClamp01((p - a) / Math.max(0.0001, b - a)));
}
function psLerp(a, b, t) { return a + (b - a) * t; }
function psArc(a, b, t, lift) {
  const mx = (a.x + b.x) / 2;
  const my = Math.min(a.y, b.y) - lift;
  const u = 1 - t;
  return {
    x: u * u * a.x + 2 * u * t * mx + t * t * b.x,
    y: u * u * a.y + 2 * u * t * my + t * t * b.y,
  };
}
function psIsZoneOrForm(el) {
  if (!el || el.nodeType !== 1) return true;
  if (el.matches('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [data-pawge-zone]')) return true;
  if (el.closest && el.closest('[data-pawge-zone], [data-pawge-ignore]')) return true;
  return false;
}
function psTextOf(el) {
  return ((el && (el.innerText || el.textContent)) || '').replace(/\s+/g, ' ').trim();
}
function psHasImage(el) {
  return el.tagName === 'IMG' || Boolean(el.querySelector && el.querySelector('img'));
}

/**
 * 某个页面互动对这个目标是否成立（0 = 不成立，大脑据此排除；>0 为适配度）。
 * 只做廉价判断（尺寸/文本量/标签），精确几何在 playPageSkill 里准备，
 * 准备失败同样返回 null 由大脑无冷却中止。
 */
function pageSkillSuitability(interaction, el) {
  if (!el || el.nodeType !== 1 || !el.isConnected || psIsZoneOrForm(el)) return 0;
  const r = el.getBoundingClientRect();
  const w = r.width;
  const h = r.height;
  if (w < 24 || h < 12) return 0;
  const textLen = psTextOf(el).length;
  const tag = el.tagName;
  const isHeading = /^H[1-6]$/.test(tag);
  const isCardish = tag === 'ARTICLE' || tag === 'SECTION' || tag === 'BLOCKQUOTE'
    || tag === 'PRE' || tag === 'FIGURE' || /card|panel|callout|tile|widget/i.test(String(el.className || ''));
  // 代码块/等宽文本上划线摘字读起来像坏掉的选中态：文字类互动与折角绕开
  // 它们（盖章/书签落在代码卡上仍然成立）。超大容器（整屏 section）一律
  // 不成立：折角落在页面角落、印章盖在版块边缘都读不出“对这块内容做的事”。
  const isCode = tag === 'PRE' || tag === 'CODE'
    || /code|terminal|console|snippet/i.test(String(el.className || ''));
  switch (interaction) {
    case 'highlight':
    case 'underline':
      if (textLen < 4 || w < 80 || w > 980 || h > 640 || isCode) return 0;
      return 0.62 + (isHeading ? 0.28 : 0) + (tag === 'P' || tag === 'BLOCKQUOTE' ? 0.12 : 0);
    case 'pluck-glyph':
      if (textLen < 2 || w < 50 || w > 980 || h > 640 || isCode) return 0;
      return 0.55 + (isHeading ? 0.4 : 0) + (tag === 'P' ? 0.08 : 0);
    case 'magnify':
      if ((textLen < 4 && !psHasImage(el)) || w < 90 || w > 980 || h < 26 || h > 640 || isCode) return 0;
      // 大标题字已经够大，放大镜罩上去只剩半个字：正文/小标题才是它的主场
      return 0.6 + (tag === 'P' || tag === 'BLOCKQUOTE' ? 0.24 : 0)
        + (/^H[3-6]$/.test(tag) ? 0.14 : 0) + (tag === 'H1' || tag === 'H2' ? -0.34 : 0)
        + (psHasImage(el) ? 0.12 : 0);
    case 'dog-ear':
    case 'corner-fold':
      if (w < 130 || w > 760 || h < 62 || h > 460 || isCode) return 0;
      return 0.6 + (isCardish ? 0.32 : 0);
    case 'stamp':
      if (w < 90 || w > 900 || h < 46 || h > 560) return 0;
      return 0.62 + (isCardish ? 0.24 : 0) + (isHeading ? 0.08 : 0);
    case 'bookmark-tie':
      if (w < 80 || w > 900 || h < 32 || h > 560) return 0;
      return 0.6 + (isHeading ? 0.26 : 0) + (isCardish ? 0.18 : 0);
    case 'tap-ripple':
      if (w < 40 || w > 760 || h < 22 || h > 460) return 0;
      return 0.66;
    default:
      return 0;
  }
}

/* ---------------- 内容几何（文本行 / 字形 / 放大镜克隆） ---------------- */

function psTextNodes(el, cap = 60) {
  const out = [];
  if (!el || typeof document === 'undefined' || !document.createTreeWalker) return out;
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement;
      if (!parent || /^(SCRIPT|STYLE|TEXTAREA|NOSCRIPT)$/.test(parent.tagName)) return NodeFilter.FILTER_REJECT;
      if (parent.closest('[data-pawge-zone], [data-pawge-ignore], [aria-hidden="true"]')) return NodeFilter.FILTER_REJECT;
      if (!node.nodeValue || node.nodeValue.trim().length < 2) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  let node = walker.nextNode();
  while (node && out.length < cap) {
    out.push(node);
    node = walker.nextNode();
  }
  return out;
}

function psFontOf(parentEl) {
  const cs = window.getComputedStyle(parentEl);
  const size = parseFloat(cs.fontSize) || 16;
  return {
    size,
    font: `${cs.fontStyle || 'normal'} ${cs.fontWeight || '400'} ${size}px ${cs.fontFamily || 'sans-serif'}`,
    color: cs.color || FX_INK,
    heading: Boolean(parentEl.closest && parentEl.closest('h1,h2,h3,h4,h5,h6')),
  };
}

function psRangeRects(node, start, end) {
  try {
    const range = document.createRange();
    range.setStart(node, start);
    range.setEnd(node, end);
    return [...range.getClientRects()].filter((r) => r.width > 4 && r.height > 5);
  } catch (_) {
    return [];
  }
}

/** 挑一行最值得划的文字：标题优先、字号大、行宽适中。返回相对目标 rect 的偏移。 */
function psPickTextLine(el, elRect) {
  let best = null;
  for (const node of psTextNodes(el)) {
    const parent = node.parentElement;
    const f = psFontOf(parent);
    for (const r of psRangeRects(node, 0, node.nodeValue.length)) {
      if (r.width < 64 || r.height < 9 || r.height > 72) continue;
      if (r.bottom < 0 || r.top > (window.innerHeight || 820)) continue;
      const score = (f.heading ? 90 : 0) + f.size * 2.2 + Math.min(r.width, 440) / 14
        - Math.abs(r.top - elRect.top) / 60;
      if (!best || score > best.score) {
        best = {
          score,
          dx: r.left - elRect.left,
          dy: r.top - elRect.top,
          w: Math.min(r.width, 540),
          h: r.height,
          fontSize: f.size,
        };
      }
    }
  }
  return best;
}

/** 摘一个字：标题里挑一个实字，拿到它的精确 rect / 字体 / 颜色。 */
function psPickGlyph(el, elRect) {
  const nodes = psTextNodes(el)
    .map((node) => ({ node, f: psFontOf(node.parentElement) }))
    .sort((a, b) => (b.f.heading - a.f.heading) || (b.f.size - a.f.size));
  for (const { node, f } of nodes) {
    const text = node.nodeValue;
    const chars = [];
    let idx = 0;
    for (const ch of text) {
      if (/[\p{L}\p{N}]/u.test(ch)) chars.push({ ch, start: idx, end: idx + ch.length });
      idx += ch.length;
    }
    if (chars.length < 2) continue;
    // 挑靠前三分之一处的一个字（读者一眼能发现少了它，又不摘首字）
    const pick = chars[Math.min(chars.length - 1, Math.max(0, Math.floor(chars.length * 0.34)))];
    const rects = psRangeRects(node, pick.start, pick.end);
    if (!rects.length) continue;
    const r = rects[0];
    if (r.width < 5 || r.height < 9) continue;
    return {
      ch: pick.ch,
      dx: r.left - elRect.left,
      dy: r.top - elRect.top,
      w: r.width,
      h: r.height,
      font: f.font,
      fontSize: f.size,
      color: f.color,
    };
  }
  return null;
}

/** 放大镜克隆素材：逐词 rect + 文本（或图片），偏移相对目标 rect。 */
function psCloneSegments(el, elRect) {
  const img = el.tagName === 'IMG' ? el : (el.querySelector ? el.querySelector('img') : null);
  if (img && img.getBoundingClientRect().width >= elRect.width * 0.55) {
    const r = img.getBoundingClientRect();
    return { image: img, dx: r.left - elRect.left, dy: r.top - elRect.top, w: r.width, h: r.height, segments: [] };
  }
  const segments = [];
  for (const node of psTextNodes(el, 40)) {
    const f = psFontOf(node.parentElement);
    const text = node.nodeValue;
    // CJK 逐字成段（整段中文是一个 token 会跨行、rect 失真），拉丁词整词成段
    const tokens = [];
    {
      let i = 0;
      while (i < text.length) {
        const ch = text[i];
        if (/\s/.test(ch)) { i += 1; continue; }
        if (/[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff]/.test(ch)) {
          tokens.push({ text: ch, index: i });
          i += 1;
        } else {
          let j = i;
          while (j < text.length && !/[\s\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff]/.test(text[j])) j += 1;
          tokens.push({ text: text.slice(i, j), index: i });
          i = j;
        }
      }
    }
    for (const m of tokens) {
      if (segments.length >= 240) break;
      const rects = psRangeRects(node, m.index, m.index + m.text.length);
      if (rects.length) {
        const r = rects[0];
        segments.push({
          text: m.text,
          dx: r.left - elRect.left,
          dy: r.top - elRect.top,
          w: r.width,
          h: r.height,
          font: f.font,
          fontSize: f.size,
          color: f.color,
        });
      }
    }
    if (segments.length >= 240) break;
  }
  return segments.length ? { image: null, segments } : null;
}

function psTransparentOf(color) {
  const m = String(color || '').match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/);
  return m ? `rgba(${m[1]},${m[2]},${m[3]},0)` : 'rgba(255,255,255,0)';
}

function psSampleBg(el) {
  let cur = el;
  while (cur && cur.nodeType === 1) {
    const bg = window.getComputedStyle(cur).backgroundColor;
    if (bg && bg !== 'transparent' && !/rgba\([^)]*,\s*0\)$/.test(bg)) return bg;
    cur = cur.parentElement;
  }
  return FX_PAPER;
}

/* ---------------- 本体触碰（snapshot 逐字恢复） ---------------- */

let psNormEl = null;
function psNormalizeStyleValue(prop, value) {
  if (!value) return '';
  try {
    if (!psNormEl) psNormEl = document.createElement('div');
    psNormEl.style[prop] = '';
    psNormEl.style[prop] = value;
    return psNormEl.style[prop] || value;
  } catch (_) {
    return value;
  }
}

function psBodyTouch(el, opts) {
  if (opts.skillEffects !== 'real' || opts.reducedMotion) return null;
  if (opts.bodyExemptEls && opts.bodyExemptEls.has(el)) return null;
  if (fxIsInteracting(el) || psIsZoneOrForm(el)) return null;
  try {
    if (el.getAnimations && el.getAnimations().some((a) => a.playState === 'running')) return null;
  } catch (_) { /* ignore */ }
  if (fxHasFixedDescendant(el)) return null;
  const r = el.getBoundingClientRect();
  if (r.width * r.height > 620000) return null;
  const orig = {
    transform: el.style.transform || '',
    filter: el.style.filter || '',
    transformOrigin: el.style.transformOrigin || '',
  };
  const written = { ...orig };
  let restored = false;
  return {
    apply(transform, filter, origin) {
      if (restored || !el.isConnected) return;
      written.transform = orig.transform ? `${orig.transform} ${transform}`.trim() : transform;
      written.filter = orig.filter ? `${orig.filter} ${filter}`.trim() : filter;
      written.transformOrigin = origin || orig.transformOrigin;
      el.style.transform = written.transform;
      el.style.filter = written.filter;
      if (origin) el.style.transformOrigin = origin;
      if (el.dataset) el.dataset.pawgeFx = '1';
    },
    restore() {
      if (restored) return;
      restored = true;
      if (!el.isConnected) return;
      for (const prop of ['transform', 'filter', 'transformOrigin']) {
        // 只在当前值仍是我们写入的值时逐字恢复；外部已改写则尊重外部最新值。
        // 浏览器会规范化写入值（-0.380deg -> -0.38deg），比较前先同样规范化。
        if (psNormalizeStyleValue(prop, el.style[prop] || '')
          === psNormalizeStyleValue(prop, written[prop])) {
          el.style[prop] = orig[prop];
        }
      }
      if (el.style.length === 0) el.removeAttribute('style');
      if (el.dataset) delete el.dataset.pawgeFx;
    },
  };
}

/* ---------------- 绘制小件 ---------------- */

/** 背景是否偏暗（决定镜圈/描边用墨色还是纸色）。 */
function psIsDarkColor(color) {
  const m = String(color || '').match(/rgba?\((\d+)[,\s]+(\d+)[,\s]+(\d+)/);
  if (!m) return false;
  const lum = (0.2126 * m[1] + 0.7152 * m[2] + 0.0722 * m[3]) / 255;
  return lum < 0.42;
}

/**
 * 按 range rect 的中心画一行字：canvas 的 middle 基线对 CJK/衬线字会偏高，
 * 用 alphabetic 基线 + 0.36em 把字形中心对回 rect 中心（放大镜克隆与
 * 摘字原位字影都靠这个对齐，否则放大字与原字错位一截）。
 */
function psFillTextCentered(c, text, x, centerY, fontSize) {
  c.textBaseline = 'alphabetic';
  c.fillText(text, x, centerY + fontSize * 0.36);
}

/** 盖章落点：在目标四角里挑文字最少的一角（印章落在留白处，不压字）。 */
function psPickStampSpot(el, elRect, fromPt) {
  const insetX = 40;
  const insetY = 40;
  const cands = [
    { dx: elRect.width - insetX, dy: insetY, pref: 0 },
    { dx: elRect.width - insetX, dy: elRect.height - insetY, pref: 0.08 },
    { dx: insetX, dy: elRect.height - insetY, pref: 0.16 },
    { dx: insetX, dy: insetY, pref: 0.24 },
  ].filter((s) => s.dx > 30 && s.dx < elRect.width - 14 && s.dy > 24 && s.dy < elRect.height - 10);
  if (!cands.length) return { dx: elRect.width - 44, dy: Math.min(40, elRect.height / 2) };
  const lines = [];
  for (const node of psTextNodes(el, 30)) {
    for (const r of psRangeRects(node, 0, node.nodeValue.length)) {
      lines.push({ x: r.left - elRect.left, y: r.top - elRect.top, w: r.width, h: r.height });
    }
  }
  let best = null;
  for (const s of cands) {
    let overlap = 0;
    for (const ln of lines) {
      const ox = Math.max(0, Math.min(s.dx + 30, ln.x + ln.w) - Math.max(s.dx - 30, ln.x));
      const oy = Math.max(0, Math.min(s.dy + 30, ln.y + ln.h) - Math.max(s.dy - 30, ln.y));
      overlap += ox * oy;
    }
    // 印章落在宠物手边的一角：隔着整张卡片飞过去盖章读作隔空施法
    const near = fromPt
      ? Math.hypot(elRect.left + s.dx - fromPt.x, elRect.top + s.dy - fromPt.y) / 480 : 0;
    const score = overlap / 1100 + s.pref + near;
    if (!best || score < best.score) best = { ...s, score };
  }
  return best;
}

function psRoundRect(c, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  c.beginPath();
  c.moveTo(x + rr, y);
  c.lineTo(x + w - rr, y);
  c.quadraticCurveTo(x + w, y, x + w, y + rr);
  c.lineTo(x + w, y + h - rr);
  c.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  c.lineTo(x + rr, y + h);
  c.quadraticCurveTo(x, y + h, x, y + h - rr);
  c.lineTo(x, y + rr);
  c.quadraticCurveTo(x, y, x + rr, y);
  c.closePath();
}

/* ---------------- 主入口 ---------------- */

// 同一元素同时只允许一个页面互动：新技能淡出旧标记。否则两个本体触碰
// 的 snapshot 互相套娃，恢复顺序错了会留 transform/filter 残值。
const psActiveByEl = new Map();

/**
 * 在目标元素上播放一个页面互动技能。
 * opts: { skillEffects, reducedMotion, fromPt, facing, locale, bodyExempt, stampText }
 * 成功返回 { cancel(), durationMs, castMs, interaction }；几何不成立返回 null
 *（调用方据此无冷却中止，如目标没有可摘的字）。
 */
function playPageSkill(el, skill, opts = {}) {
  if (!el || el.nodeType !== 1 || !el.isConnected || psIsZoneOrForm(el)) return null;
  const interaction = skillInteraction(skill);
  if (!interaction || pageSkillSuitability(interaction, el) <= 0) return null;
  const mode = opts.skillEffects || 'real';
  if (mode === 'off') return null;
  const reduced = Boolean(opts.reducedMotion);
  const timing = INTERACTION_TIMING[interaction];
  const durationMs = reduced ? 1300 : timing.durationMs;
  const castMs = reduced ? 800 : timing.castMs;
  const elRect0 = el.getBoundingClientRect();
  // 目标整块在视口外不成立：标记画在屏外只会在滚回时突然出现
  if (elRect0.bottom < 0 || elRect0.top > (window.innerHeight || 820)
    || elRect0.right < 0 || elRect0.left > (window.innerWidth || 1280)) return null;
  const accent = (skill.particle && skill.particle.color)
    || (ELEMENT_STYLE[skill.element] && ELEMENT_STYLE[skill.element].color) || FX_CORAL;
  const fromPt = opts.fromPt || { x: elRect0.left - 40, y: elRect0.bottom + 30 };
  const facing = opts.facing || 1;
  const zh = String(opts.locale || '').startsWith('zh');
  const seed = Math.random() * 1000;

  // 几何准备（失败即不成立）
  let line = null;
  let glyph = null;
  let clone = null;
  if (interaction === 'highlight' || interaction === 'underline' || interaction === 'tap-ripple') {
    line = psPickTextLine(el, elRect0);
    if (!line && interaction !== 'tap-ripple') return null;
  }
  if (interaction === 'pluck-glyph') {
    glyph = psPickGlyph(el, elRect0);
    if (!glyph) return null;
  }
  if (interaction === 'magnify') {
    clone = psCloneSegments(el, elRect0);
    if (!clone) return null;
  }
  const stampSpot = interaction === 'stamp' ? psPickStampSpot(el, elRect0, fromPt) : null;
  const bg = psSampleBg(el);
  // 折角折在宠物手边、且压字少的一角（贴视口缘时让开，避免被切掉）
  let cornerSide = elRect0.right > (window.innerWidth || 1280) - 56 ? -1
    : elRect0.left < 56 ? 1
      : (fromPt.x < elRect0.left + elRect0.width / 2 ? -1 : 1); // 1=右上角 -1=左上角
  if ((interaction === 'dog-ear' || interaction === 'corner-fold')
    && elRect0.left >= 56 && elRect0.right <= (window.innerWidth || 1280) - 56) {
    const foldS = Math.max(26, Math.min(48, Math.min(elRect0.width, elRect0.height) * 0.32));
    const lines = [];
    for (const node of psTextNodes(el, 30)) {
      for (const rr of psRangeRects(node, 0, node.nodeValue.length)) {
        lines.push({ x: rr.left - elRect0.left, y: rr.top - elRect0.top, w: rr.width, h: rr.height });
      }
    }
    const cornerScore = (side) => {
      const cx0 = side > 0 ? elRect0.width - foldS : 0;
      let overlap = 0;
      for (const ln of lines) {
        const ox = Math.max(0, Math.min(cx0 + foldS, ln.x + ln.w) - Math.max(cx0, ln.x));
        const oy = Math.max(0, Math.min(foldS, ln.y + ln.h) - Math.max(0, ln.y));
        overlap += ox * oy;
      }
      const cornerX = elRect0.left + (side > 0 ? elRect0.width : 0);
      return overlap / 700 + Math.abs(cornerX - fromPt.x) / 520;
    };
    cornerSide = cornerScore(1) <= cornerScore(-1) ? 1 : -1;
  }
  const exemptEls = new Set();
  if (opts.bodyExempt) {
    for (const item of opts.bodyExempt) {
      if (item) exemptEls.add(item.nodeType === 1 ? item : item.el);
    }
  }
  // 先撤旧互动的本体触碰，再 snapshot，保证原值干净
  const prevAnim = psActiveByEl.get(el);
  if (prevAnim && !prevAnim.done) prevAnim.fadeOut();
  const body = psBodyTouch(el, { skillEffects: mode, reducedMotion: reduced, bodyExemptEls: exemptEls });
  const stampText = opts.stampText
    || (skill.mark && (zh ? skill.mark['zh-CN'] || skill.mark.en : skill.mark.en || skill.mark['zh-CN']))
    || (zh ? '已阅' : 'READ');

  fxEnsureCanvas();
  const anim = {
    kind: `page-${interaction}`,
    el,
    start: performance.now(),
    durationMs,
    particleCount: 3,
    fading: 0,
    done: false,
    vw0: window.innerWidth || 0,
    vh0: window.innerHeight || 0,
    fadeOut() {
      if (anim.done) return;
      if (!anim.fading) anim.fading = performance.now();
      if (body) body.restore();
      fxStartLoop();
    },
    draw(c, now) {
      if (anim.done) return false;
      const finish = () => {
        anim.done = true;
        if (psActiveByEl.get(el) === anim) psActiveByEl.delete(el);
        if (body) body.restore();
        return false;
      };
      if (!el.isConnected) return finish();
      const r = el.getBoundingClientRect();
      // 目标尺寸剧变（布局重排）时标记已对不齐，淡出恢复
      if (Math.abs(r.width - elRect0.width) > 6 || Math.abs(r.height - elRect0.height) > 6) {
        if (!anim.fading) anim.fading = now;
      }
      if (!anim.fading && (fxIsInteracting(el) || psIsZoneOrForm(el))) anim.fading = now;
      // 视口尺寸变化（resize/旋转）后行/字形/克隆偏移可能已对不齐：淡出，
      // 不留错位残影。目标整块滚出视口同样淡出，不在屏外继续画。
      if (!anim.fading && (Math.abs((window.innerWidth || 0) - anim.vw0) > 2
        || Math.abs((window.innerHeight || 0) - anim.vh0) > 2)) anim.fading = now;
      if (!anim.fading && (r.bottom < -40 || r.top > (window.innerHeight || 820) + 40
        || r.right < -40 || r.left > (window.innerWidth || 1280) + 40)) anim.fading = now;
      let fadeK = 1;
      if (anim.fading) {
        fadeK = fxClamp01(1 - (now - anim.fading) / 200);
        if (body) body.restore();
        if (fadeK <= 0) return finish();
      }
      const p = fxClamp01((now - anim.start) / durationMs);
      if (p >= 1 && !anim.fading) return finish();
      // reduced-motion：后果直接淡入、停留、淡出，无旅行/摆动
      const enter = reduced ? psSeg(p, 0, 0.18) : null;
      const holdAlpha = reduced
        ? Math.min(enter, 1 - psSeg(p, 0.78, 1)) * fadeK
        : fadeK;
      const t = (now - anim.start) / 1000;

      if (interaction === 'highlight' || interaction === 'underline') {
        const lx = r.left + line.dx;
        const ly = r.top + line.dy;
        const sweep = reduced ? 1 : psSeg(p, 0.02, 0.26);
        const out = reduced ? 1 - psSeg(p, 0.78, 1) : 1 - psSeg(p, 0.8, 1);
        const alpha = Math.min(out, reduced ? enter : 1) * fadeK;
        const w = line.w * sweep;
        // 从宠物所在一侧扫起：丝带扫到哪，笔痕长到哪
        const sweepDir = fromPt.x > lx + line.w / 2 ? -1 : 1;
        const sx0 = sweepDir > 0 ? lx : lx + line.w;
        const sx1 = sx0 + sweepDir * w;
        if (w > 2 && alpha > 0.01) {
          c.save();
          if (interaction === 'highlight') {
            const hh = Math.max(9, line.h * 0.78);
            const y = ly + line.h - hh + 1;
            const dark = psIsDarkColor(bg);
            const x0 = Math.min(sx0, sx1);
            // 两遍笔触：先一层宽而淡的晕染（墨渗进纸纹），再一层实芯；
            // 两端收尖（起笔/收笔的斜切），不是方头贴纸条。
            const strokePath = (inset, grow) => {
              c.beginPath();
              const a = x0 - 3 + inset;
              const b = x0 + w + 3 - inset;
              c.moveTo(a, y + hh * 0.32 - grow);
              for (let i = 1; i <= 6; i += 1) {
                c.lineTo(a + (b - a) * (i / 6), y - grow + (fxSeeded(seed, i) - 0.5) * 2.6);
              }
              c.lineTo(b, y + hh * 0.68 + grow);
              for (let i = 5; i >= 0; i -= 1) {
                c.lineTo(a + (b - a) * (i / 6), y + hh + grow + (fxSeeded(seed, i + 20) - 0.5) * 2.6);
              }
              c.closePath();
            };
            c.globalAlpha = alpha * (dark ? 0.16 : 0.2);
            c.fillStyle = '#EFC65C';
            strokePath(-2, 2.2);
            c.fill();
            c.globalAlpha = alpha * (dark ? 0.34 : 0.4);
            strokePath(0, 0);
            c.fill();
            // 墨在下缘积聚的一道深线（荧光笔压痕）
            c.globalAlpha = alpha * 0.22;
            c.strokeStyle = '#C9932F';
            c.lineWidth = 1.6;
            c.lineCap = 'round';
            c.beginPath();
            c.moveTo(x0 + 2, y + hh - 1.5);
            c.lineTo(x0 + Math.max(2, w - 2), y + hh - 2.5);
            c.stroke();
            // 扫动中的湿润笔尖：前端一小段更浓更亮，停下后即成收尾墨点
            c.globalAlpha = alpha * 0.3;
            c.fillStyle = '#D9A83C';
            c.beginPath();
            c.ellipse(sx1, y + hh / 2, 5, hh * 0.4, 0, 0, Math.PI * 2);
            c.fill();
          } else {
            // 划线是铅笔墨线，不是珊瑚红线（红线类已整类清除）
            // 铅笔线：主线 + 一道错开半毫米的淡影（笔尖两次蹭过纸面），
            // 起收笔渐细靠分段描摹实现
            const y = ly + line.h + 3;
            for (const pass of [{ dy: 1.1, a: 0.22, lw: 1.4 }, { dy: 0, a: 0.88, lw: 2.6 }]) {
              c.globalAlpha = alpha * pass.a;
              c.strokeStyle = psIsDarkColor(bg) ? '#D8C9AE' : '#6B5B45';
              c.lineCap = 'round';
              for (let i = 0; i < 8; i += 1) {
                const t0 = i / 8;
                const t1 = (i + 1) / 8;
                c.lineWidth = pass.lw * (0.55 + 0.45 * Math.sin(Math.min(1, t0 * 1.15) * Math.PI * 0.72));
                c.beginPath();
                c.moveTo(sx0 + sweepDir * w * t0, y + pass.dy + Math.sin(i * 1.7 + seed) * 1.1);
                c.lineTo(sx0 + sweepDir * w * t1, y + pass.dy + Math.sin((i + 1) * 1.7 + seed) * 1.1);
                c.stroke();
              }
            }
          }
          c.restore();
        }
        return true;
      }

      if (interaction === 'dog-ear' || interaction === 'corner-fold') {
        const foldIn = reduced ? enter : psSeg(p, 0.04, 0.24);
        const foldOut = reduced ? 1 - psSeg(p, 0.78, 1) : 1 - psSeg(p, 0.82, 1);
        const f = Math.min(foldIn, foldOut) * fadeK;
        if (f <= 0.01) return true;
        const maxS = Math.max(26, Math.min(48, Math.min(r.width, r.height) * 0.32));
        // 折下去时先过冲一点再回弹定住（纸的弹性），不是线性长出来
        const settle = reduced ? fxEase(f)
          : fxEase(f) + Math.sin(Math.min(1, foldIn) * Math.PI) * 0.05 * foldOut;
        const s = maxS * settle;
        const cxr = cornerSide > 0 ? r.right : r.left;
        const dir = cornerSide;
        const A = { x: cxr - dir * s, y: r.top };
        const B = { x: cxr, y: r.top + s };
        const D = { x: cxr - dir * s, y: r.top + s };
        c.save();
        // 折起后露出的“下一页”暗角（带圆角切口，不盖出方角贴纸感）
        c.globalAlpha = 0.22 * f;
        c.fillStyle = '#8A6D4A';
        c.beginPath();
        c.moveTo(A.x, A.y);
        c.lineTo(cxr - dir * 10, r.top);
        c.quadraticCurveTo(cxr, r.top, cxr, r.top + 10);
        c.lineTo(B.x, B.y);
        c.closePath();
        c.fill();
        // 页角投在卡面上的软影
        c.globalAlpha = 0.14 * f;
        c.fillStyle = FX_INK;
        c.beginPath();
        c.moveTo(A.x - dir * 3, A.y + 5);
        c.lineTo(B.x - dir * 3, B.y + 5);
        c.lineTo(D.x - dir * 3, D.y + 5);
        c.closePath();
        c.fill();
        // 翻折的页角（纸背，暖米色与卡面拉开层次）+ 折痕
        c.globalAlpha = 0.98 * f;
        const grad = c.createLinearGradient(A.x, A.y, D.x, D.y);
        grad.addColorStop(0, '#F7EBD4');
        grad.addColorStop(1, '#E4CFA8');
        c.fillStyle = grad;
        c.beginPath();
        c.moveTo(A.x, A.y);
        c.quadraticCurveTo(D.x - dir * s * 0.16, D.y - s * 0.16, B.x, B.y);
        c.lineTo(D.x, D.y);
        c.closePath();
        c.fill();
        // 纸背纤维与透印的字影：折起的页角是纸，不是米色三角贴纸
        c.save();
        c.beginPath();
        c.moveTo(A.x, A.y);
        c.quadraticCurveTo(D.x - dir * s * 0.16, D.y - s * 0.16, B.x, B.y);
        c.lineTo(D.x, D.y);
        c.closePath();
        c.clip();
        c.globalAlpha = 0.1 * f;
        c.strokeStyle = '#8A6D4A';
        c.lineWidth = 2.2;
        for (let i = 0; i < 3; i += 1) {
          const gy = D.y - s * (0.22 + i * 0.2);
          c.beginPath();
          c.moveTo(Math.min(A.x, D.x) + 4, gy);
          c.lineTo(Math.max(A.x, D.x) - 3 - i * 5, gy);
          c.stroke();
        }
        c.globalAlpha = 0.16 * f;
        c.fillStyle = '#FFFDF4';
        for (let i = 0; i < 14; i += 1) {
          const fx = Math.min(A.x, D.x) + fxSeeded(seed, i + 40) * s;
          const fy = r.top + fxSeeded(seed, i + 60) * s;
          c.fillRect(fx, fy, 2.4, 0.9);
        }
        // 卷起的尖端受光
        const tipGrad = c.createRadialGradient(D.x, D.y, 1, D.x, D.y, s * 0.75);
        tipGrad.addColorStop(0, 'rgba(255,253,244,0.55)');
        tipGrad.addColorStop(1, 'rgba(255,253,244,0)');
        c.globalAlpha = f;
        c.fillStyle = tipGrad;
        c.fillRect(Math.min(A.x, D.x) - 2, r.top - 2, s + 6, s + 6);
        c.restore();
        c.globalAlpha = 0.55 * f;
        c.strokeStyle = FX_INK;
        c.lineWidth = 1.15;
        c.beginPath();
        c.moveTo(A.x, A.y);
        c.quadraticCurveTo(D.x - dir * s * 0.16, D.y - s * 0.16, B.x, B.y);
        c.lineTo(D.x, D.y);
        c.closePath();
        c.stroke();
        c.globalAlpha = 0.35 * f;
        c.strokeStyle = '#8A6D4A';
        c.lineWidth = 1.6;
        c.beginPath();
        c.moveTo(A.x, A.y);
        c.lineTo(B.x, B.y);
        c.stroke();
        c.restore();
        if (body && !reduced) {
          body.apply(`rotate(${(-0.38 * dir * f).toFixed(3)}deg) translateY(${(-1.6 * f).toFixed(2)}px)`,
            '', `${cornerSide > 0 ? '100%' : '0%'} 0%`);
        }
        return true;
      }

      if (interaction === 'stamp') {
        const press = reduced ? enter : psSeg(p, 0.06, 0.2);
        const out = reduced ? 1 - psSeg(p, 0.78, 1) : 1 - psSeg(p, 0.82, 1);
        const alpha = Math.min(press * 1.4, reduced ? 1 : psSeg(p, 0.02, 0.13)) * out * fadeK;
        if (alpha <= 0.01) return true;
        const cx = r.left + stampSpot.dx;
        const cy = r.top + stampSpot.dy;
        const travel = reduced ? 1 : psSeg(p, 0.02, 0.18);
        const pos = reduced ? { x: cx, y: cy } : psArc(fromPt, { x: cx, y: cy }, fxEase(travel), 46);
        const squash = !reduced && p > 0.16 && p < 0.34
          ? Math.sin(((p - 0.16) / 0.18) * Math.PI) : 0;
        const scale = psLerp(0.72, 1, fxEase(travel)) * (1 + squash * 0.06);
        const rad = 31;
        c.save();
        c.translate(pos.x, pos.y);
        // 落印后角度微微回正定住（手腕松开的瞬间）
        c.rotate(-0.19 + 0.045 * psSeg(p, 0.2, 0.42));
        c.scale(scale, scale * (1 - squash * 0.13));
        c.globalAlpha = alpha * 0.92;
        const stampInk = psIsDarkColor(bg) ? '#F08A76' : FX_CORAL_DARK;
        // 印泥不是矢量圆：外圈分段描摹，粗细/浓淡随角度起伏，偶有缺口；
        // 底下还有一道错开 1px 的淡影（盖章时手抖的双影）
        const inkRing = (rr, lw, aMul, dx, dy) => {
          c.strokeStyle = stampInk;
          c.lineCap = 'round';
          for (let i = 0; i < 28; i += 1) {
            const a0 = (i / 28) * Math.PI * 2;
            const a1 = ((i + 1.15) / 28) * Math.PI * 2;
            const dens = 0.55 + fxSeeded(seed, i + Math.round(rr)) * 0.6;
            if (fxSeeded(seed, i + 90) < 0.07) continue; // 印泥缺口
            c.globalAlpha = alpha * 0.92 * aMul * Math.min(1, dens);
            c.lineWidth = lw * (0.75 + fxSeeded(seed, i + 30) * 0.55);
            c.beginPath();
            c.arc(dx, dy, rr + (fxSeeded(seed, i + 50) - 0.5) * 1.1, a0, a1);
            c.stroke();
          }
        };
        inkRing(rad, 3, 0.32, 1.1, 0.8);
        inkRing(rad, 3, 1, 0, 0);
        inkRing(rad - 5, 1.4, 0.9, 0, 0);
        c.globalAlpha = alpha * 0.92;
        c.fillStyle = stampInk;
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.font = '700 11px system-ui, sans-serif';
        c.fillText('★', 0, -13);
        c.font = `700 ${stampText.length > 3 ? 11.5 : stampText.length > 2 ? 13 : 17}px system-ui, "PingFang SC", "Microsoft YaHei", sans-serif`;
        try { c.letterSpacing = stampText.length <= 2 ? '3px' : '1px'; } catch (_) { /* older canvas */ }
        c.fillText(stampText, stampText.length <= 2 ? 1.5 : 0, 9);
        try { c.letterSpacing = '0px'; } catch (_) { /* ignore */ }
        // 圈外溅出的小墨点（压印瞬间）
        c.globalAlpha = alpha * 0.5;
        c.fillStyle = stampInk;
        for (let i = 0; i < 9; i += 1) {
          const a = fxSeeded(seed, i + 120) * Math.PI * 2;
          const d = rad + 2.5 + fxSeeded(seed, i + 140) * 5;
          c.beginPath();
          c.arc(Math.cos(a) * d, Math.sin(a) * d, 0.7 + fxSeeded(seed, i + 160) * 1.1, 0, Math.PI * 2);
          c.fill();
        }
        // 印泥不匀：几处浅色斑驳
        c.globalAlpha = alpha * 0.16;
        c.fillStyle = bg; // 斑驳透出的是纸面本身（暗底上不能是白斑）
        for (let i = 0; i < 7; i += 1) {
          const a = fxSeeded(seed, i) * Math.PI * 2;
          const d = fxSeeded(seed, i + 9) * rad * 0.85;
          c.beginPath();
          c.arc(Math.cos(a) * d, Math.sin(a) * d, 2 + fxSeeded(seed, i + 17) * 4, 0, Math.PI * 2);
          c.fill();
        }
        c.restore();
        if (!reduced && squash > 0) {
          // 压印瞬间墨迹微微晕开（柔边光晕，不是手绘圈）
          c.save();
          c.globalAlpha = squash * 0.13 * fadeK;
          c.fillStyle = FX_CORAL_DARK;
          c.beginPath();
          c.ellipse(cx, cy + 2, rad + 6 + squash * 10, rad * 0.82 + squash * 7, -0.16, 0, Math.PI * 2);
          c.fill();
          c.restore();
          if (body) {
            body.apply(`scale(${(1 + squash * 0.005).toFixed(4)}, ${(1 - squash * 0.011).toFixed(4)})`,
              '', '50% 0%');
          }
        } else if (body && p >= 0.34) {
          body.restore();
        }
        return true;
      }

      if (interaction === 'pluck-glyph') {
        const gx = r.left + glyph.dx + glyph.w / 2;
        const gy = r.top + glyph.dy + glyph.h / 2;
        // 字抱在宠物头侧上方玩，不压气泡；大字号标题的字不放大成巨字
        const hand = {
          x: Math.max(54, Math.min((window.innerWidth || 1280) - 54, fromPt.x + facing * 46)),
          y: Math.max(64, Math.min((window.innerHeight || 820) - 48, fromPt.y + 4)),
        };
        const playScale = Math.max(1.05, Math.min(1.34, 35 / Math.max(12, glyph.fontSize)));
        let pos = { x: gx, y: gy };
        let scale = 1;
        let rot = 0;
        let copyAlpha = 1;
        let patchK = 0;
        if (reduced) {
          patchK = holdAlpha;
          pos = { x: gx + glyph.w * 0.9 + 10, y: gy - glyph.h * 0.55 };
          scale = Math.min(1.12, playScale);
          copyAlpha = holdAlpha;
        } else if (p < 0.16) {
          const k = fxEase(psSeg(p, 0.02, 0.16));
          pos = psArc({ x: gx, y: gy }, hand, k, 54);
          scale = psLerp(1, playScale, k);
          patchK = k;
          copyAlpha = k; // 拷贝随原字变淡才显形，避免原位双绘变粗
          rot = Math.sin(k * Math.PI) * 0.24 * facing;
        } else if (p < 0.64) {
          const q = (p - 0.16) / 0.48;
          pos = {
            x: hand.x + Math.sin(q * Math.PI * 3) * 13 * facing,
            y: hand.y - Math.abs(Math.sin(q * Math.PI * 2.5)) * 17 - 4,
          };
          scale = playScale + Math.sin(q * Math.PI * 5) * 0.04;
          rot = Math.sin(q * Math.PI * 3) * 0.24 * facing;
          patchK = 1;
          if (q > 0.15 && q < 0.9) {
            fxDrawPaperRing(c, pos.x, pos.y + 4, 17 + Math.sin(q * Math.PI * 6) * 3,
              0.28 * fadeK, '#8A6D4A', seed, 0.7);
          }
        } else if (p < 0.84) {
          const k = fxEase(psSeg(p, 0.64, 0.84));
          pos = psArc(hand, { x: gx, y: gy }, k, 48);
          scale = psLerp(playScale, 1, k);
          patchK = 1 - psSeg(p, 0.78, 0.9);
          copyAlpha = 1 - psSeg(p, 0.8, 0.92);
          rot = Math.sin(k * Math.PI) * -0.2 * facing;
        } else {
          patchK = 1 - psSeg(p, 0.84, 0.94);
          copyAlpha = 1 - psSeg(p, 0.84, 0.92);
        }
        // 原字位置：纸色补丁 + 淡淡的字影，读作“这个字被摘走了”
        if (patchK > 0.01) {
          c.save();
          const pad = 2.5;
          // 补丁边缘羽化（径向渐变），不留方块贴纸边
          const patchGrad = c.createRadialGradient(gx, gy, 1, gx, gy,
            Math.max(glyph.w, glyph.h) * 0.78 + pad * 2);
          patchGrad.addColorStop(0, bg);
          patchGrad.addColorStop(0.78, bg);
          // 羽化到同色透明（渐变到透明黑会在浅底上留一圈灰边；兼容 rgb 与 rgba）
          patchGrad.addColorStop(1, psTransparentOf(bg));
          c.globalAlpha = patchK * fadeK * (mode === 'visual' ? 0.45 : 0.97);
          c.fillStyle = patchGrad;
          c.fillRect(gx - glyph.w / 2 - pad * 3, gy - glyph.h / 2 - pad * 3,
            glyph.w + pad * 6, glyph.h + pad * 6);
          c.globalAlpha = patchK * fadeK * 0.15;
          c.fillStyle = glyph.color;
          c.font = glyph.font;
          c.textAlign = 'center';
          psFillTextCentered(c, glyph.ch, gx, gy, glyph.fontSize);
          c.restore(); // 不画珊瑚虚线框：字影本身已说明“被摘走了”
        }
        if (body && !reduced) {
          if (p < 0.84) {
            const dim = Math.min(psSeg(p, 0.04, 0.16), 1 - psSeg(p, 0.76, 0.9));
            body.apply('', `opacity(${(1 - dim * 0.13).toFixed(3)}) saturate(${(1 - dim * 0.18).toFixed(3)})`, '');
          } else {
            body.restore();
          }
        }
        // 被摘走的字本体（原字体/原颜色的拷贝）
        if (copyAlpha > 0.01) {
          c.save();
          fxSoftShadow(c, pos.x, pos.y + glyph.fontSize * scale * 0.72, glyph.fontSize * scale * 0.5,
            0.75 * copyAlpha * fadeK);
          c.translate(pos.x, pos.y);
          c.rotate(rot);
          c.scale(scale, scale);
          // 字是连一小片撕纸一起摘下来的：纸片衬底 + 撕口边，材质成立
          const sw = glyph.w * 0.6 + 3.5;
          const sh = glyph.h * 0.52 + 3;
          c.globalAlpha = copyAlpha * fadeK * 0.96;
          c.fillStyle = psIsDarkColor(bg) ? '#EFE6D4' : '#FFFDF6';
          c.strokeStyle = 'rgba(60,54,51,0.38)';
          c.lineWidth = 1 / Math.max(1, scale);
          c.beginPath();
          const j = (i) => (fxSeeded(seed, i + 200) - 0.5) * 3.2;
          c.moveTo(-sw + j(1), -sh + j(2));
          c.lineTo(-sw * 0.2, -sh + j(3));
          c.lineTo(sw + j(4), -sh * 0.9 + j(5));
          c.lineTo(sw * 0.94 + j(6), sh * 0.2);
          c.lineTo(sw * 0.8 + j(7), sh + j(8));
          c.lineTo(-sw * 0.1, sh * 0.9 + j(9));
          c.lineTo(-sw + j(10), sh * 0.6);
          c.closePath();
          c.fill();
          c.stroke();
          c.globalAlpha = copyAlpha * fadeK;
          c.fillStyle = psIsDarkColor(bg) ? '#3C3633' : glyph.color;
          c.font = glyph.font;
          c.textAlign = 'center';
          psFillTextCentered(c, glyph.ch, 0, 0, glyph.fontSize);
          c.restore();
        }
        return true;
      }

      if (interaction === 'magnify') {
        // 时序（li 指出“放大镜提前显字”）：回形针环先以小闭环从宠物手边
        // 飞到焦点——飞行途中镜内什么都不画；到达后环才展开，克隆文字随
        // 展开淡入、倍率从 1 长到目标倍率。克隆只在镜心已落在焦点上时出现。
        const vw = window.innerWidth || 1280;
        const vh = window.innerHeight || 820;
        const radFull = Math.max(50, Math.min(78, vw * 0.165, Math.max(r.height * 0.66, 60)));
        const travel = reduced ? 1 : psSeg(p, 0.02, 0.2);
        const reveal = reduced ? enter : psSeg(p, 0.2, 0.32);
        const scan = reduced ? 0.5 : psSeg(p, 0.32, 0.82);
        const out = reduced ? 1 - psSeg(p, 0.78, 1) : 1 - psSeg(p, 0.86, 1);
        const ringAlpha = Math.min(reduced ? enter : travel * 2, 1) * out * fadeK;
        const cloneAlpha = reveal * out * fadeK;
        if (ringAlpha <= 0.01) return true;
        const rad = radFull * (0.3 + 0.7 * fxEase(reveal));
        const focusSeg = clone.segments && clone.segments.length
          ? clone.segments[Math.floor(clone.segments.length / 3)] : null;
        // 焦点沿真实文字行扫描（取同一行的字段位置插值），镜心下永远有字，
        // 不会出现一面空镜子罩在段落留白上。
        let focus;
        if (focusSeg) {
          const lineSegs = clone.segments
            .filter((s) => Math.abs(s.dy - focusSeg.dy) < 5)
            .sort((a, b) => a.dx - b.dx);
          let a = lineSegs[Math.floor(lineSegs.length * 0.22)] || focusSeg;
          let b = lineSegs[Math.floor(lineSegs.length * 0.72)] || focusSeg;
          // 从宠物所在一侧扫起，镜子不横穿整行才开始工作
          if (fromPt.x > r.left + r.width / 2) { const tmp = a; a = b; b = tmp; }
          focus = {
            x: r.left + psLerp(a.dx + a.w / 2, b.dx + b.w / 2, fxEase(scan)),
            y: r.top + focusSeg.dy + focusSeg.h / 2,
          };
        } else {
          focus = {
            x: r.left + r.width * psLerp(0.38, 0.6, fxEase(scan)),
            y: r.top + Math.min(r.height * psLerp(0.38, 0.62, fxEase(scan)), r.height - 8),
          };
        }
        // 飞行终点是扫描起点；展开后镜心才跟随扫描焦点
        const arrivePt = { x: focus.x, y: focus.y };
        if (!reduced && travel < 1) {
          // 扫描尚未开始时 focus 即扫描起点（scan=0），直接飞向它
          arrivePt.x = focus.x; arrivePt.y = focus.y;
        }
        let center = reduced ? focus : psArc(fromPt, arrivePt, fxEase(travel), 40);
        if (!reduced && travel >= 1) center = focus;
        // 镜心钳在视口内，环与回形针不被视口边缘切掉
        center = {
          x: vw > radFull * 2 + 16 ? Math.max(radFull + 6, Math.min(vw - radFull - 6, center.x)) : center.x,
          y: vh > radFull * 2 + 40 ? Math.max(radFull + 22, Math.min(vh - radFull - 8, center.y)) : center.y,
        };
        // 放大倍率按字号收敛：正文放大约 1.7 倍，大字只轻放大，不罩出半个字
        const avgFont = focusSeg ? focusSeg.fontSize : 16;
        const zoomFull = Math.max(1.2, Math.min(1.6, 27 / Math.max(11, avgFont)));
        const zoom = psLerp(1, zoomFull, fxEase(reveal));
        if (cloneAlpha > 0.01) {
          c.save();
          fxSoftShadow(c, center.x, center.y + rad + 8, rad * 0.8, 0.8 * cloneAlpha);
          // 镜内：放大的内容克隆（真映射：焦点内容放大到镜心），严格裁剪在环内
          c.beginPath();
          c.arc(center.x, center.y, Math.max(1, rad - 1.5), 0, Math.PI * 2);
          c.clip();
          c.globalAlpha = cloneAlpha * 0.98;
          c.fillStyle = bg;
          c.fillRect(center.x - rad, center.y - rad, rad * 2, rad * 2);
          // 暖色玻璃微 tint（纸面反光的温度，不是冷蓝镜面）
          c.globalAlpha = cloneAlpha * 0.07;
          c.fillStyle = '#FFF3DC';
          c.fillRect(center.x - rad, center.y - rad, rad * 2, rad * 2);
          if (clone.image && clone.image.complete && clone.image.naturalWidth) {
            const ix = r.left + clone.dx;
            const iy = r.top + clone.dy;
            c.globalAlpha = cloneAlpha;
            c.drawImage(clone.image,
              center.x + (ix - focus.x) * zoom, center.y + (iy - focus.y) * zoom,
              clone.w * zoom, clone.h * zoom);
          } else {
            for (const seg of clone.segments) {
              const sx = r.left + seg.dx;
              const sy = r.top + seg.dy + seg.h / 2;
              const dx = center.x + (sx - focus.x) * zoom;
              const dy = center.y + (sy - focus.y) * zoom;
              if (dx < center.x - rad - seg.w * zoom || dx > center.x + rad + 10
                || dy < center.y - rad - 24 || dy > center.y + rad + 24) continue;
              c.save();
              c.translate(dx, dy);
              c.scale(zoom, zoom);
              c.globalAlpha = cloneAlpha;
              c.fillStyle = seg.color;
              c.font = seg.font;
              c.textAlign = 'left';
              psFillTextCentered(c, seg.text, 0, 0, seg.fontSize);
              c.restore();
            }
          }
          // 镜圈内侧的压影：玻璃坐在纸上的一圈接触阴影
          c.globalAlpha = cloneAlpha * (psIsDarkColor(bg) ? 0.05 : 0.16);
          c.strokeStyle = FX_INK;
          c.lineWidth = 5;
          c.beginPath();
          c.arc(center.x, center.y, rad - 3.5, Math.PI * 0.55, Math.PI * 1.35);
          c.stroke();
          // 镜面微光（纸面反光，不是发光）
          c.globalAlpha = cloneAlpha * (psIsDarkColor(bg) ? 0.05 : 0.1);
          c.fillStyle = '#FFFFFF';
          c.beginPath();
          c.ellipse(center.x - rad * 0.36, center.y - rad * 0.44, rad * 0.42, rad * 0.18, -0.6, 0, Math.PI * 2);
          c.fill();
          c.restore();
        }
        // 回形针弯成的镜圈：双股铁丝 + 顶部小环（暗底上换纸色铁丝）
        c.save();
        c.globalAlpha = ringAlpha;
        c.strokeStyle = psIsDarkColor(bg) ? '#E8DFD2' : FX_INK;
        c.lineWidth = 2.4;
        c.beginPath();
        c.arc(center.x, center.y, rad, 0, Math.PI * 2);
        c.stroke();
        if (rad > 26) {
          c.lineWidth = 1.6;
          c.globalAlpha = ringAlpha * 0.75;
          c.beginPath();
          c.arc(center.x + 2.5, center.y - 2, rad - 4.5, Math.PI * 0.15, Math.PI * 1.72);
          c.stroke();
        }
        c.restore();
        fxDrawClip(c, center.x, center.y - rad - 6, 7 + 6 * fxEase(reveal), 0.12, ringAlpha);
        return true;
      }

      if (interaction === 'bookmark-tie') {
        // 系在宠物手边的上缘位置，不是固定 78% 处隔空出现
        const knotX = Math.max(r.left + 34, Math.min(r.left + r.width - 34, fromPt.x + facing * 74));
        const knotY = r.top;
        const grow = reduced ? enter : psSeg(p, 0.05, 0.22);
        const untie = reduced ? 1 - psSeg(p, 0.78, 1) : 1 - psSeg(p, 0.86, 1);
        const f = Math.min(grow, untie) * fadeK;
        if (f <= 0.01) return true;
        const sway = reduced ? 0 : Math.sin(t * 2.1) * 5 * (1 - psSeg(p, 0.3, 0.8) * 0.55);
        const len = 60 * fxEase(f);
        const wHalf = 8;
        c.save();
        fxSoftShadow(c, knotX + sway * 0.5, knotY + len + 6, 15, 0.7 * f);
        // 垂在内容上缘的书签丝带（V 形缺口尾，与宠物尾巴同款）
        const grad = c.createLinearGradient(knotX, knotY, knotX, knotY + len);
        grad.addColorStop(0, '#EE7A64');
        grad.addColorStop(1, FX_CORAL);
        c.globalAlpha = 0.97 * f;
        c.fillStyle = grad;
        c.beginPath();
        c.moveTo(knotX - wHalf, knotY - 3);
        c.quadraticCurveTo(knotX - wHalf + sway * 0.4, knotY + len * 0.55, knotX - wHalf + sway, knotY + len);
        c.lineTo(knotX + sway, knotY + len - 11);
        c.lineTo(knotX + wHalf + sway, knotY + len);
        c.quadraticCurveTo(knotX + wHalf + sway * 0.4, knotY + len * 0.55, knotX + wHalf, knotY - 3);
        c.closePath();
        c.fill();
        c.globalAlpha = 0.5 * f;
        c.strokeStyle = FX_CORAL_DARK;
        c.lineWidth = 1.3;
        c.stroke();
        // 丝带织纹：两道沿边缝线 + 横向细纹，垂着的是布不是红纸条
        if (len > 14) {
          c.globalAlpha = 0.35 * f;
          c.strokeStyle = '#FFF1E4';
          c.lineWidth = 1;
          c.setLineDash([3, 3]);
          for (const off of [-wHalf + 2.6, wHalf - 2.6]) {
            c.beginPath();
            c.moveTo(knotX + off, knotY + 2);
            c.quadraticCurveTo(knotX + off + sway * 0.4, knotY + len * 0.55,
              knotX + off + sway, knotY + len - 8);
            c.stroke();
          }
          c.setLineDash([]);
          c.globalAlpha = 0.12 * f;
          c.strokeStyle = FX_CORAL_DARK;
          for (let i = 1; i <= 4; i += 1) {
            const wy = knotY + (len * i) / 5;
            const wx = knotX + sway * (i / 5) * 0.8;
            c.beginPath();
            c.moveTo(wx - wHalf + 1, wy);
            c.lineTo(wx + wHalf - 1, wy);
            c.stroke();
          }
        }
        // 系在上缘的结：两个小环 + 中心压点，不是深红椭圆盖子
        c.globalAlpha = f;
        c.fillStyle = FX_CORAL;
        c.strokeStyle = FX_CORAL_DARK;
        c.lineWidth = 1.2;
        for (const dirS of [-1, 1]) {
          c.beginPath();
          c.ellipse(knotX + dirS * 7.5, knotY - 4, 7.5, 4.2, dirS * -0.5, 0, Math.PI * 2);
          c.fill();
          c.stroke();
        }
        c.fillStyle = FX_CORAL_DARK;
        c.beginPath();
        c.ellipse(knotX, knotY - 3, 4.6, 3.6, 0, 0, Math.PI * 2);
        c.fill();
        c.restore();
        // 回形针夹住结心（与结同点，不悬空飘在旁边）
        fxDrawClip(c, knotX + 3, knotY - 9, 11, 0.42, f);
        return true;
      }

      // tap-ripple：轻敲内容两下，涟漪从敲点扩散
      const px = line
        ? Math.max(r.left + line.dx + 24, Math.min(r.left + line.dx + line.w - 24, fromPt.x))
        : r.left + r.width / 2;
      const py = line ? r.top + line.dy + line.h / 2 : r.top + r.height / 2;
      for (let i = 0; i < 2; i += 1) {
        const q = reduced ? psSeg(p, 0.05 + i * 0.3, 0.55 + i * 0.3) : psSeg(p, 0.08 + i * 0.3, 0.62 + i * 0.3);
        if (q <= 0 || q >= 1) continue;
        fxDrawPaperRing(c, px, py, 9 + q * 36, (1 - q) * 0.7 * fadeK,
          psIsDarkColor(bg) ? '#D8C9AE' : '#8A6D4A', seed + i * 13, 0.82);
      }
      const tapK = reduced ? 0 : Math.max(
        Math.sin(psSeg(p, 0.04, 0.2) * Math.PI),
        Math.sin(psSeg(p, 0.34, 0.5) * Math.PI),
      );
      if (tapK > 0.02) {
        c.save();
        c.globalAlpha = 0.2 * tapK * fadeK;
        c.fillStyle = FX_INK;
        c.beginPath();
        c.ellipse(px, py + 8, 20, 5, 0, 0, Math.PI * 2);
        c.fill();
        c.restore();
      }
      return true;
    },
  };
  psActiveByEl.set(el, anim);
  fxAnims.add(anim);
  fxStartLoop();
  return {
    interaction,
    durationMs,
    castMs,
    cancel() { anim.fadeOut(); },
  };
}

// ===== packages/core/src/pixel-skills.js =====
/**
 * Pawge Pixel Skills Performer — 像素变色龙 6 项专属技能演出器（脱离 renderer-pixel，由统一 Brain 编排）
 * 包含：舌弹抓取 / 变色伪装秀 / 尾巴卷握荡 / 眼塔搜索 / 叶伞遮阳 / 蜕皮闪鳞
 */

const FALLBACK_STAMPS = {
  chip: ['0110', '1111', '1110', '0110'],
  drop: ['010', '111', '111', '010'],
};

const pxClamp = (v, a, b) => Math.max(a, Math.min(b, v));
const pxEaseOut = (k) => 1 - Math.pow(1 - k, 3);
const pxHash2 = (x, y) => {
  let n = (x * 73856093) ^ (y * 19349663);
  n = (n ^ (n >> 13)) * 1274126177;
  return ((n ^ (n >> 16)) >>> 0) % 100;
};

const PIXEL_SKILL_ALIASES = {
  'tongue-grab': 'grab',
  'camo-show': 'camo',
  'tail-wrap': 'tailwrap',
  'turret-search': 'search',
  'leaf-shade': 'shade',
  'skin-shed': 'shed',
  grab: 'grab',
  camo: 'camo',
  tailwrap: 'tailwrap',
  search: 'search',
  shade: 'shade',
  shed: 'shed',
};

class PixelSkillPerformer {
  constructor({ actor, walker, perception, bubble }) {
    this.actor = actor;
    this.walker = walker;
    this.perception = perception;
    this.bubble = bubble;
    this._activeTouches = new Set();
    this._active = null;
    this._raf = 0;
    this._lastNow = 0;
  }

  _canTouchHostEl(el, fxMode, reduced) {
    if (fxMode !== 'real' || reduced || !el || !el.isConnected) return false;
    const ae = typeof document !== 'undefined' ? document.activeElement : null;
    if (ae && ae !== document.body && (ae === el || el.contains(ae))) return false;
    try { if (el.matches(':hover, :active')) return false; } catch (_) {}
    if (el.closest('form, [data-pawge-zone], [data-pawge-ignore]')) return false;
    if (el.querySelector && el.querySelector('input, textarea, select, [data-pawge-zone]')) return false;
    return true;
  }

  _touchHostStyle(el, prop, value, transitionCss, restoreDelayMs, fxMode, reduced) {
    if (!this._canTouchHostEl(el, fxMode, reduced)) return null;
    const origProp = el.style[prop] || '';
    const origTrans = el.style.transition || '';
    let restored = false;
    let timer = 0;
    let transTimer = 0;
    const restore = () => {
      if (restored) return;
      restored = true;
      clearTimeout(timer);
      clearTimeout(transTimer);
      this._activeTouches.delete(entry);
      if (!el.isConnected) return;
      el.style[prop] = origProp;
      transTimer = setTimeout(() => {
        if (!el.isConnected) return;
        el.style.transition = origTrans;
        if (el.style.length === 0) el.removeAttribute('style');
      }, 260);
    };
    const entry = { restore };
    this._activeTouches.add(entry);
    el.style.transition = transitionCss;
    el.style[prop] = value;
    if (restoreDelayMs > 0) timer = setTimeout(restore, restoreDelayMs);
    return entry;
  }

  restoreAllTouches() {
    for (const t of [...this._activeTouches]) t.restore();
  }

  cancel() {
    if (this._raf && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(this._raf);
    this._raf = 0;
    this.restoreAllTouches();
    if (this._active) {
      if (this._active.tugTouch) this._active.tugTouch.restore();
      this._active = null;
    }
    this.actor.setCastVisual(null);
  }

  _makeShedSprites() {
    const src = this.actor.renderer?.sprite;
    const gw = this.actor.metrics?.gw || 88;
    const gh = this.actor.metrics?.gh || 56;
    if (!src || typeof document === 'undefined') return { shedCanvas: null, shedOutline: null };
    const shedCanvas = document.createElement('canvas');
    shedCanvas.width = gw;
    shedCanvas.height = gh;
    const sg2 = shedCanvas.getContext('2d');
    sg2.drawImage(src, 0, 0);
    sg2.globalCompositeOperation = 'source-atop';
    sg2.fillStyle = 'rgba(232,245,238,0.82)';
    sg2.fillRect(0, 0, gw, gh);

    const shedOutline = document.createElement('canvas');
    shedOutline.width = gw;
    shedOutline.height = gh;
    const og = shedOutline.getContext('2d');
    og.drawImage(src, 0, 0);
    og.globalCompositeOperation = 'source-atop';
    og.fillStyle = 'rgba(38,50,56,0.42)';
    og.fillRect(0, 0, gw, gh);
    return { shedCanvas, shedOutline };
  }

  _visiblePlats() {
    const sx = typeof window !== 'undefined' ? (window.scrollX || 0) : 0;
    const sy = typeof window !== 'undefined' ? (window.scrollY || 0) : 0;
    const vh = typeof window !== 'undefined' ? (window.innerHeight || 820) : 820;
    const all = this.walker._platforms();
    const vis = all.filter((p) => p.y + p.h > sy && p.y < sy + vh);
    return vis.length ? vis : all;
  }

  /**
   * 对 PixelSkill 进行本地释放。返回值：{ started, needTravelPlat?, finish() }
   */
  cast(skill, cand, opts = {}) {
    const verb = PIXEL_SKILL_ALIASES[skill.verb || skill.id] || 'camo';
    const fxMode = opts.fxMode || 'real';
    const reduced = Boolean(opts.reduced);
    const speechOn = opts.speech !== false;
    const lineText = opts.line || skill.id;
    const onComplete = typeof opts.onComplete === 'function' ? opts.onComplete : null;
    const onSettle = typeof opts.onSettle === 'function' ? opts.onSettle : null;
    const onCancel = typeof opts.onCancel === 'function' ? opts.onCancel : null;

    this.cancel();

    const curPlat = this.walker._freshPlat(this.walker.anchorPlatform);
    const petH = this.actor.metrics?.h || 112;
    const anchorAnchor = () => ({
      x: this.walker.feetX - (window.scrollX || 0),
      y: this.walker.feetY - (window.scrollY || 0) - petH - 12,
    });
    if (speechOn && this.bubble) this.bubble.show(lineText, anchorAnchor(), 1650);

    if (fxMode === 'off' || reduced) {
      if (verb === 'camo') {
        const el = (cand && cand.el) || (curPlat && curPlat.el) || document.body;
        this.actor.setColorTarget(sampleElementColor(el, this.actor.naturalColor));
        if (reduced) this.actor.color = this.actor.colorTarget.slice();
      }
      this.actor.setPose('cast').setExpression(verb === 'camo' ? 'display' : 'happy');
      if (onSettle) onSettle(verb, cand?.plat || curPlat);
      const timer = setTimeout(() => {
        this.actor.setPose('stand');
        if (onComplete) onComplete(verb, cand?.plat || curPlat);
      }, 620);
      this._active = { id: verb, cancel: () => clearTimeout(timer) };
      return true;
    }

    const state = {
      id: verb,
      phase: verb,
      t: 0,
      target: cand?.plat || curPlat || null,
      fxMode,
      reduced,
      speechOn,
      getLocale: opts.getLocale || (() => 'zh-CN'),
    };

    if (verb === 'camo') {
      const targetEl = (cand && cand.el) || (curPlat && curPlat.el) || document.body;
      state.sampledRgb = sampleElementColor(targetEl, this.actor.naturalColor);
      this.actor.setColorTarget(state.sampledRgb);
      this.actor.setFlash(2600, 0.12).setExpression('display').setPose('cast');
      if (curPlat) {
        this.actor.addStain(this.walker.feetX, curPlat.y + 4, 48, rgbCss(this.actor.colorTarget), 0.34);
      }
      this.actor.spawnParticles(this.walker.feetX, this.walker.feetY - 22, 'bit', 10, 1.8, [rgbCss(this.actor.colorTarget), '#fff']);
    } else if (verb === 'shed') {
      const { shedCanvas, shedOutline } = this._makeShedSprites();
      state.shedCanvas = shedCanvas;
      state.shedOutline = shedOutline;
      this.actor.setExpression('happy').setPose('cast');
    } else if (verb === 'shade') {
      this.actor.setExpression('happy').setPose('cast');
    } else if (verb === 'tailwrap') {
      const plats = this._visiblePlats();
      const sx = window.scrollX || 0;
      const sy = window.scrollY || 0;
      const vw = window.innerWidth || 1280;
      const vh = window.innerHeight || 820;
      const corners = [];
      for (const q of plats) {
        const xs = [];
        if (q.climbLeft) xs.push(q.x + 10);
        if (q.climbRight) xs.push(q.x + q.w - 10);
        for (const cx of xs) {
          const d = Math.hypot(cx - this.walker.feetX, q.y - (this.walker.feetY - 78));
          if (d > 80 && d < 340 && q.y < this.walker.feetY + 60
            && cx > sx + 110 && cx < sx + vw - 110
            && q.y > sy + 64 && q.y < sy + vh - 60) {
            corners.push({ q, cx, cy: q.y + 8, d });
          }
        }
      }
      corners.sort((a, b) => (a.d + Math.abs(a.cx - (sx + vw / 2)) * 0.55) - (b.d + Math.abs(b.cx - (sx + vw / 2)) * 0.55));
      const pick = corners[0];
      if (!pick) {
        if (speechOn && this.bubble) this.bubble.show('…', anchorAnchor(), 700);
        return false;
      }
      this.walker.facing = pick.cx > this.walker.feetX ? 1 : -1;
      this.actor.setFacing(this.walker.facing).setExpression('focused').setPose('cast');
      state.phase = 'reach';
      state.target = pick.q;
      state.anchor = { x: pick.cx, y: pick.cy };
      state.fromX = this.walker.feetX;
      state.fromY = this.walker.feetY;
    } else if (verb === 'search') {
      const sx = window.scrollX || 0;
      const vw = window.innerWidth || 1280;
      const plats = this._visiblePlats().filter((p) => p.el.tagName !== 'BUTTON');
      const cands = plats.map((q) => {
        const side = (q.x + q.w / 2) >= this.walker.feetX ? 1 : -1;
        const pad = Math.min(40, Math.max(8, q.w * 0.25));
        const tx = pxClamp(this.walker.feetX + side * 400, q.x + pad, q.x + q.w - pad);
        const ty = q.y + Math.min(40, q.h / 2);
        return { q, tx, ty, d: Math.hypot(tx - (this.walker.feetX + side * 46), ty - (this.walker.feetY - 64)) };
      }).filter((c) => c.tx > sx + 44 && c.tx < sx + vw - 44);
      const far = cands.filter((c) => c.d > 240 && c.d < 680)
        .sort((a, b) => (Math.abs(a.d - 410) + (curPlat && a.q.el === curPlat.el ? 160 : 0))
          - (Math.abs(b.d - 410) + (curPlat && b.q.el === curPlat.el ? 160 : 0)));
      const pick = far[0] || cands.sort((a, b) => b.d - a.d)[0];
      if (!pick) return false;
      this.walker.facing = pick.tx > this.walker.feetX ? 1 : -1;
      this.actor.setFacing(this.walker.facing).setExpression('focused').setPose('cast');
      state.phase = 'search';
      state.target = pick.q;
      state.tx = pick.tx;
      state.ty = pick.ty;
    } else {
      // grab
      const sx = window.scrollX || 0;
      const vw = window.innerWidth || 1280;
      const allPlats = this._visiblePlats();
      const plats = allPlats.filter((p) => !curPlat || p.el !== curPlat.el);
      const cands = plats.map((q) => {
        const side = (q.x + q.w / 2) >= this.walker.feetX ? 1 : -1;
        const pad = Math.min(26, Math.max(6, q.w * 0.22));
        const tx = pxClamp(this.walker.feetX + side * 460, q.x + pad, q.x + q.w - pad);
        const ty = q.y + Math.min(30, q.h / 2);
        return { q, tx, ty, d: Math.hypot(tx - (this.walker.feetX + side * 71), ty - (this.walker.feetY - 50)) };
      }).filter((c) => c.tx > sx + 36 && c.tx < sx + vw - 36);
      const far = cands.filter((c) => c.d > 280 && c.d < 700)
        .sort((a, b) => Math.abs(a.d - 470) - Math.abs(b.d - 470));
      const pick = far[0] || cands.sort((a, b) => b.d - a.d)[0];
      if (!pick) return false;
      this.walker.facing = pick.tx > this.walker.feetX ? 1 : -1;
      this.actor.setFacing(this.walker.facing).setExpression('focused').setPose('cast');
      state.phase = 'aim';
      state.target = pick.q;
      state.tx = pick.tx;
      state.ty = pick.ty;
    }

    this._active = state;
    this._startLoop(onComplete, onCancel);
    return true;
  }

  _startLoop(onComplete, onCancel) {
    if (typeof requestAnimationFrame !== 'function') return;
    this._lastNow = performance.now();
    const tick = (now) => {
      const c = this._active;
      if (!c) return;
      const dt = Math.min(3, (now - this._lastNow) / 16.7);
      this._lastNow = now;
      c.t += dt;

      const x = this.walker.feetX;
      const y = this.walker.feetY;
      const dir = this.walker.facing;

      // phase progression
      if (c.phase === 'aim' && c.t > 22) { c.phase = 'extend'; c.t = 0; }
      else if (c.phase === 'extend' && c.t >= 6) {
        c.phase = 'hold'; c.t = 0;
        const cols = ['#58b368', '#8fd07a', '#3e8e4f', rgbCss(this.actor.color)];
        this.actor.spawnParticles(c.tx, c.ty, 'leaf', 4, 1.7, cols, 2.0);
        this.actor.spawnParticles(c.tx, c.ty, 'chip', 4, 1.9, cols);
        const pull = Math.max(-26, Math.min(26, (x - c.tx) * 0.12));
        this._touchHostStyle(
          c.target?.el, 'transform', `translate(${pull}px, 3px) scale(0.994)`,
          'transform .14s cubic-bezier(.2,2.2,.4,1)', 190, c.fxMode, c.reduced,
        );
        c.grabbed = { x: c.tx, y: c.ty, kind: 'chip', color: rgbCss(sampleElementColor(c.target?.el, this.actor.naturalColor)) };
        this.actor.setExpression('happy');
      } else if (c.phase === 'hold' && c.t > 16) { c.phase = 'retract'; c.t = 0; }
      else if (c.phase === 'retract' && c.t >= 13) { c.phase = 'gulp'; c.t = 0; }
      else if (c.phase === 'gulp' && c.t > 22) { return this._finish(onComplete); }
      else if (c.phase === 'camo' && c.t > 176) { return this._finish(onComplete); }
      else if (c.phase === 'shade' && c.t > 205) { return this._finish(onComplete); }
      else if (c.phase === 'shed') {
        if (c.t >= 20 && c.t - dt < 20) {
          this.actor.spawnParticles(x, y - 48, 'speck', 18, 2.1, ['#d6eadf', '#ffffff', rgbCss(this.actor.color)], 1.2);
          this.actor.spawnParticles(x, y - 48, 'bit', 10, 1.7, ['#ffffff', '#c8e4d4'], 1.4);
          this.actor.setFlash(800, 0.18);
        }
        if (c.t > 178) return this._finish(onComplete);
      } else if (c.phase === 'search') {
        if (c.t > 114) {
          c.phase = 'lock'; c.t = 0;
          this.actor.spawnParticles(c.tx, c.ty, 'star', 5, 1.5, ['#ffb020', '#ff6b5e'], 1.5);
          this.actor.setExpression('happy');
          if (c.speechOn && this.bubble) {
            const petH2 = this.actor.metrics?.h || 112;
            this.bubble.show(c.getLocale() === 'zh-CN' ? '找到了！' : 'Found it!', {
              x: x - (window.scrollX || 0),
              y: y - (window.scrollY || 0) - petH2 - 12,
            }, 1300);
          }
        }
      } else if (c.phase === 'lock' && c.t > 38) {
        return this._finish(onComplete);
      } else if (c.phase === 'reach' && c.t > 38) {
        c.phase = 'grip'; c.t = 0;
        const a = c.anchor;
        this.actor.spawnParticles(a.x, a.y, 'leaf', 6, 1.9, ['#58b368', '#8fd07a', '#3e8e4f'], 2.0);
        this.actor.addStain(a.x, a.y + 10, 40, rgbCss(mixColor(this.actor.color, [255, 255, 255], 0.3)), 0.22);
        c.tugTouch = this._touchHostStyle(
          c.target?.el, 'transform', 'translateY(4px)', 'transform .25s ease-out', 0, c.fxMode, c.reduced,
        );
      } else if (c.phase === 'grip' && c.t > 16) {
        c.phase = 'hang'; c.t = 0;
        const a = c.anchor;
        c.R = Math.max(150, Math.min(255, Math.hypot(c.fromX - a.x, c.fromY - 40 - a.y), (window.scrollY || 0) + window.innerHeight - 70 - a.y));
        c.th0 = Math.atan2(c.fromX - a.x, (c.fromY - 40) - a.y);
        c.th0 = Math.max(-0.82, Math.min(0.82, c.th0));
        if (Math.abs(c.th0) < 0.5) c.th0 = (c.th0 < 0 ? -1 : 1) * 0.5;
        this.actor.setExpression('happy');
      } else if (c.phase === 'hang') {
        const DUR = 190;
        const kk = Math.min(1, c.t / DUR);
        const liftRaw = Math.min(1, c.t / 46);
        const lift = liftRaw * liftRaw * (3 - 2 * liftRaw);
        const th = c.th0 * Math.cos(kk * Math.PI * 1.15) * (0.35 + 0.65 * lift);
        const a = c.anchor;
        const hangX = a.x + Math.sin(th) * c.R;
        const hangY = a.y + Math.cos(th) * c.R + 42;
        const prevX = this.walker.feetX;
        const prevY = this.walker.feetY;
        this.walker.feetX = c.fromX + (hangX - c.fromX) * lift;
        this.walker.feetY = c.fromY + (hangY - c.fromY) * lift + Math.sin(lift * Math.PI) * 14;
        this.walker._vx = (this.walker.feetX - prevX) / Math.max(dt, 0.01);
        this.walker._vy = (this.walker.feetY - prevY) / Math.max(dt, 0.01);
        this.walker.facing = this.walker._vx >= 0 ? 1 : -1;
        this.walker._syncActor();
        if (kk >= 1) {
          if (c.tugTouch) c.tugTouch.restore();
          this.actor.spawnParticles(a.x, a.y, 'leafB', 7, 1.8, ['#58b368', '#8fd07a'], 1.6);
          const doneTarget = c.target;
          this.actor.setCastVisual(null);
          this._active = null;
          this.walker._fallFromY = this.walker.feetY - 30;
          this.walker._enterFall(this.walker._vx * 1.1, Math.min(this.walker._vy, 2));
          if (c.speechOn && this.bubble) {
            const petH3 = this.actor.metrics?.h || 112;
            this.bubble.show('♪', { x: this.walker.feetX - (window.scrollX || 0), y: this.walker.feetY - (window.scrollY || 0) - petH3 - 12 }, 800);
          }
          if (onComplete) onComplete('tailwrap', doneTarget);
          return;
        }
      }

      // push visual frame to pure PixelPuppetActor
      this._pushVisualFrame(c, now);
      if (this.bubble && this.bubble.isActive()) {
        const lift = c.phase === 'shade' ? 74 : 24;
        const petH4 = this.actor.metrics?.h || 112;
        this.bubble.position({
          x: this.walker.feetX - (window.scrollX || 0),
          y: this.walker.feetY - (window.scrollY || 0) - petH4 - lift,
        });
      }
      this._raf = requestAnimationFrame(tick);
    };
    this._raf = requestAnimationFrame(tick);
  }

  _finish(onComplete) {
    const c = this._active;
    this._active = null;
    this._raf = 0;
    this.actor.setCastVisual(null).setPose('stand');
    if (c && onComplete) onComplete(c.id, c.target);
  }

  _pushVisualFrame(c, now) {
    const camoing = c.phase === 'camo';
    const shading = c.phase === 'shade';
    const hanging = ['hang', 'reach', 'grip'].includes(c.phase);
    const searching = ['search', 'lock'].includes(c.phase);
    const shedding = c.phase === 'shed';
    const aimK = c.phase === 'aim' ? Math.min(1, c.t / 22) : 0;
    const gulpK = c.phase === 'gulp' ? Math.sin(Math.min(1, c.t / 20) * Math.PI) : 0;
    const shiverK = shedding && c.t < 24 ? Math.sin(c.t * 2.4) * (1 - c.t / 24) : 0;
    const lockK = c.phase === 'lock' ? Math.min(1, c.t / 10) : 0;

    let lookA = null;
    let lookB = null;
    if (searching) {
      const k = c.phase === 'lock' ? 1 : Math.min(1, c.t / 112);
      const sweep = Math.sin(c.t / 11) * (1 - k * 0.8);
      const lockX = Math.max(-1, Math.min(1, (c.tx - this.walker.feetX) / 240)) * this.walker.facing;
      const lockY = Math.max(-0.8, Math.min(0.8, (c.ty - (this.walker.feetY - 64)) / 200));
      lookA = { x: sweep + lockX * k * k, y: Math.cos(c.t / 15) * 0.5 * (1 - k) + lockY * k };
      lookB = { x: -sweep * 0.92 + lockX * k * k, y: -Math.cos(c.t / 13) * 0.55 * (1 - k) + lockY * k };
    } else if (['aim', 'extend', 'hold'].includes(c.phase)) {
      const lx = Math.max(-1, Math.min(1, (c.tx - this.walker.feetX) / 240)) * this.walker.facing;
      const ly = Math.max(-0.8, Math.min(0.8, (c.ty - (this.walker.feetY - 66)) / 200));
      lookA = { x: lx, y: ly };
      lookB = { x: lx * 0.9, y: ly };
    }

    this.actor.setCastVisual({
      t: c.t,
      sit: shading,
      armUp: shading,
      armMode: shading ? 'leaf' : null,
      armK: shading ? Math.min(1, c.t / 22) : 1,
      headX: -aimK * 1.6 + lockK * 1.8 + shiverK * 0.7,
      gulp: gulpK,
      aimDip: aimK * 1.1,
      bob: aimK ? aimK * 1.7 : c.phase === 'extend' ? -0.9 : gulpK ? -gulpK * 0.7 : ['reach', 'grip'].includes(c.phase) ? 2.2 : 0,
      rock: searching ? Math.sin(c.t / 13) * 0.55 : null,
      mouthOpen: ['aim', 'extend', 'hold', 'retract'].includes(c.phase),
      blush: shading,
      lidDroop: shading ? 0.42 : null,
      ripple: camoing ? (c.t % 58) / 58 : null,
      rippleOffsetHue: camoing ? [0, 24, -20][Math.floor(c.t / 58) % 3] : null,
      pattern: camoing ? (Math.floor(c.t / 58) % 2) : 0,
      puff: camoing ? Math.sin(Math.min(1, c.t / 176) * Math.PI) : null,
      hang: c.phase === 'hang',
      tailHide: hanging,
      anchorX: c.anchor ? c.anchor.x : 0,
      anchorY: c.anchor ? c.anchor.y : 0,
      shedCanvas: shedding ? c.shedCanvas : null,
      shedOutline: shedding ? c.shedOutline : null,
      lookA,
      lookB,
      renderOverlay: (ctx, frameCtx) => {
        const { sx, sy, dir, scrollX, scrollY, palette: P, drawStamp } = frameCtx;
        const stamps = this.actor.stamps || FALLBACK_STAMPS;
        const tongueCol = this.actor.colors?.tongue || '#e2547a';
        const tongueDark = this.actor.colors?.tongueDark || '#b93a5c';
        const petH5 = this.actor.metrics?.h || 112;
        if (shading) {
          const unfurl = Math.min(1, c.t / 24);
          const grow = unfurl < 1 ? (1 + 2.7 * Math.pow(unfurl - 1, 3) + 1.7 * Math.pow(unfurl - 1, 2)) : 1;
          const swayA = Math.sin(now / 640) * 0.045 + dir * -0.16;
          const cxp = sx + dir * 40;
          const cyp = Math.max(76, sy - petH5 - 4) + Math.sin(now / 520) * 2;
          ctx.fillStyle = 'rgba(38,50,56,0.22)';
          for (let ry = 0; ry < 3; ry++) {
            for (let rx = -72; rx < 72; rx += 6) {
              if (Math.abs(rx) > 72 - ry * 16) continue;
              if (((rx / 6 + ry) | 0) % 2 === 0) ctx.fillRect(sx + rx, sy - 5 + ry * 3, 6, 3);
            }
          }
          ctx.save();
          ctx.translate(cxp, cyp);
          ctx.rotate(swayA);
          ctx.scale(dir * grow, grow);
          const LW = 148, LH = 56;
          for (let ry = 0; ry < LH; ry += 3) {
            const v = ry / LH;
            const half = Math.pow(Math.sin(Math.pow(v, 0.62) * Math.PI * 0.94), 0.72) * LW / 2;
            const curl = Math.pow(Math.abs(v - 0.45), 2) * 26;
            for (let rx = -half; rx < half; rx += 3) {
              const edgeK = Math.abs(rx) / Math.max(1, half);
              const ly = ry - LH / 2 - edgeK * edgeK * 13 + curl * 0.3;
              const edge = edgeK > 0.93 || ry < 5 || ry > LH - 8;
              const vein = Math.abs(rx) < 3 || (Math.abs(Math.abs(rx) - (LH - ry) * 1.35) < 3 && ry > 10);
              ctx.fillStyle = edge ? '#1f5c33' : vein ? '#9bd984' : ((rx / 3 + ry / 3) | 0) % 2 ? '#58b368' : '#4da65e';
              if (pxHash2(rx | 0, ry | 0) < 7) ctx.fillStyle = '#3e8e4f';
              ctx.fillRect(rx, ly, 3, 3);
            }
          }
          ctx.fillStyle = '#2f7a44'; ctx.fillRect(-2.5, LH / 2 - 4, 5, 24);
          ctx.fillStyle = '#58b368'; ctx.fillRect(-2.5, LH / 2 - 4, 2, 24);
          ctx.restore();
        }
        if (hanging && c.anchor) {
          const a = c.anchor;
          const reachK = c.phase === 'reach' ? pxEaseOut(Math.min(1, c.t / 38)) : 1;
          const gripK = c.phase === 'grip' ? Math.min(1, c.t / 16) : c.phase === 'hang' ? 1 : 0;
          const rear = { x: this.walker.feetX - dir * 50, y: this.walker.feetY - 40 };
          const tipX = rear.x + (a.x - rear.x) * reachK;
          const tipY = rear.y + (a.y - rear.y) * reachK;
          const sag = Math.sin(reachK * Math.PI) * 58;
          const n = Math.max(6, Math.round(Math.hypot(tipX - rear.x, tipY - rear.y) / 4));
          const tube = (px2, py2, w, i) => {
            ctx.fillStyle = P.outline; ctx.fillRect(px2 - w / 2 - 1, py2 - w / 2 - 1, w + 2, w * 0.86 + 2);
            ctx.fillStyle = (i % 7 === 3 || i % 7 === 4) ? P.bar : P.body;
            ctx.fillRect(px2 - w / 2, py2 - w / 2, w, w * 0.86);
            ctx.fillStyle = P.light; ctx.fillRect(px2 - w / 2, py2 - w / 2, w, 2.2);
          };
          for (let i = 0; i <= n; i++) {
            const kk = i / n;
            const px2 = rear.x + (tipX - rear.x) * kk - scrollX;
            const py2 = rear.y + (tipY - rear.y) * kk + Math.sin(kk * Math.PI) * sag * (c.phase === 'reach' ? 1 : 0.22) - scrollY + Math.sin(now / 90 + kk * 7) * 1.3 * kk;
            tube(px2, py2, 11.5 - kk * 8, i);
          }
          if (reachK > 0.8) {
            const coilK = Math.min(1, (reachK - 0.8) / 0.2) * 0.7 + gripK * 0.3;
            const steps = Math.round(52 * coilK);
            for (let st = 0; st < steps; st++) {
              const kk2 = st / 52;
              const ang = -Math.PI / 2 - kk2 * Math.PI * 4.1;
              const rr = (29 - kk2 * 19) * (1 - gripK * 0.16);
              tube(a.x - scrollX + Math.cos(ang) * rr, a.y - scrollY + Math.sin(ang) * rr * 0.74, 8.5 - kk2 * 5.2, st + 7);
            }
          }
        }
        if (searching) {
          const locking = c.phase === 'lock';
          const k = locking ? 1 : Math.min(1, c.t / 112);
          const sweep = Math.sin(c.t / 11) * 130 * (1 - k * 0.85);
          const fx = c.tx + sweep * 0.55;
          const fy = c.ty + Math.cos(c.t / 14) * 30 * (1 - k);
          const br = locking ? 34 - Math.min(1, c.t / 12) * 9 : 50 - k * 14;
          const bx = (locking ? c.tx : fx) - scrollX;
          const byy = (locking ? c.ty : fy) - scrollY;
          const L = 20, T = 6;
          ctx.fillStyle = locking ? '#ff6b5e' : '#ffb020';
          for (const [cx0, cy0, sx2, sy2] of [[-1, -1, 1, 1], [1, -1, -1, 1], [-1, 1, 1, -1], [1, 1, -1, -1]]) {
            const x0 = bx + cx0 * br;
            const y0 = byy + cy0 * br;
            ctx.fillRect(x0 - (sx2 < 0 ? L : 0), y0 - (sy2 < 0 ? T : 0), L, T);
            ctx.fillRect(x0 - (sx2 < 0 ? T : 0), y0 - (sy2 < 0 ? L : 0), T, L);
          }
        }
        if (c.phase === 'aim') {
          const pulse = 1 + Math.sin(now / 90) * 0.15;
          drawStamp({
            x: c.tx - scrollX,
            y: c.ty - scrollY - 8,
            stamp: stamps.chip,
            color: rgbCss(sampleElementColor(c.target?.el, this.actor.naturalColor)),
            size: 8 * pulse,
            rot: 0.2,
            life: 1,
          });
        }
        if (['extend', 'hold', 'retract'].includes(c.phase)) {
          const m = { x: this.walker.feetX + dir * 71, y: this.walker.feetY - 50 };
          let k = 1;
          if (c.phase === 'extend') { const u = Math.min(1, c.t / 6); k = 1 - Math.pow(1 - u, 2.4); }
          else if (c.phase === 'retract') { const u = Math.min(1, c.t / 13); k = 1 - (u * u * (3 - 2 * u)); }
          const tipX = m.x + (c.tx - m.x) * k;
          const tipY = m.y + (c.ty - m.y) * k - Math.sin(k * Math.PI) * 10;
          const n = Math.max(4, Math.round(Math.hypot(tipX - m.x, tipY - m.y) / 3));
          for (let i = 0; i <= n; i++) {
            const kk = i / n;
            const px2 = m.x + (tipX - m.x) * kk - scrollX;
            const py2 = m.y + (tipY - m.y) * kk - Math.sin(kk * Math.PI) * 10 * k - scrollY + Math.sin(now / 55 + kk * 9) * 1.5 * kk;
            const w = 10.5 - kk * 6;
            ctx.fillStyle = tongueDark; ctx.fillRect(px2 - w / 2 - 1, py2 - w / 2 - 0.5, w + 2, w * 0.8 + 1.5);
            ctx.fillStyle = tongueCol; ctx.fillRect(px2 - w / 2, py2 - w / 2, w, w * 0.8);
            ctx.fillStyle = 'rgba(255,214,224,0.85)'; ctx.fillRect(px2 - w / 2, py2 - w / 2, w, 2.2);
          }
          drawStamp({ x: tipX - scrollX, y: tipY - scrollY, stamp: stamps.drop, color: tongueCol, size: 7, rot: 0, life: 1 });
          if (c.grabbed && c.phase !== 'extend') {
            const swing = c.phase === 'retract' ? Math.sin(c.t / 3.2) * 7 : 0;
            drawStamp({
              x: tipX - scrollX + swing,
              y: tipY - scrollY + 18,
              stamp: stamps[c.grabbed.kind] || stamps.chip,
              color: c.grabbed.color || '#ffb020',
              size: 10,
              rot: Math.sin(now / 90) * 0.4,
              life: 1,
            });
          }
        }
      },
    });
  }
}

// ===== packages/core/src/walker.js =====
/**
 * Pawge Page Walker — 页面平台站立 / 行走 / 跳跃 / 边缘掉落 / 滚动跟随控制器
 * 严格只通过通用木偶引擎 (PetPuppet) 公开 API 驱动，零入侵引擎内部状态。
 *
 * 移动纪律（li：“想去哪就老老实实的走”）：一切长距离移动必须沿地面/
 * 台面行走或沿侧边攀爬连续完成；跳跃只允许短间隙（横向 ≤170px、
 * 上升 ≤150px、下落 ≤240px），且必须先走近起跳点。跨平台先诚实下降
 * 到地面再走/爬过去；回地面/回视口/隐私避让同样不许瞬移钳位或长跳。
 * 所有入口（自主、技能接近、公开 goToPlatform、点击台沿）共用这套路由。
 * 攀爬只沿看得见的侧边段：透明文字/容器没有墙面，元素底边以下
 * 没有墙面延长线——够不着底边就短跳抓墙或换目标，爬下到底边松手落下。
 */
const JUMP_MAX_DX = 170;
const JUMP_MAX_RISE = 150;
const JUMP_MAX_DROP = 240;
const CLIMB_PREFER_RISE = 105;

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function samplePointDark(vpX, vpY, ignoreEl) {
  let prevPtr = null;
  if (ignoreEl) {
    prevPtr = ignoreEl.style.pointerEvents;
    ignoreEl.style.pointerEvents = 'none';
  }
  const under = document.elementFromPoint(clamp(vpX, 2, window.innerWidth - 2), clamp(vpY, 2, window.innerHeight - 2));
  if (ignoreEl) {
    ignoreEl.style.pointerEvents = prevPtr;
  }
  let cur = under;
  while (cur && cur.nodeType === 1) {
    const bg = window.getComputedStyle(cur).backgroundColor;
    if (bg && bg !== 'transparent' && bg !== 'rgba(0, 0, 0, 0)') {
      const m = bg.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i);
      if (m) {
        const lum = (0.2126 * +m[1] + 0.7152 * +m[2] + 0.0722 * +m[3]) / 255;
        return lum < 0.36;
      }
    }
    cur = cur.parentElement;
  }
  return false;
}

class PageWalker {
  constructor({
    slotEl,
    pet,
    petPack,
    perception,
    onStateChange = null,
    autoPatrol = true,
    onUserInteract = null,
    spawn = 'bottom-right',
  }) {
    this.slotEl = slotEl;
    this.pet = pet;
    this.petPack = petPack;
    this.perception = perception;
    this.onStateChange = onStateChange;
    this.autoPatrol = Boolean(autoPatrol);
    this.onUserInteract = onUserInteract;
    this.spawn = spawn ?? 'bottom-right';

    this.mode = 'ground'; // 'ground' | 'platform' | 'climb' | 'drag' | 'air' | 'jump'
    this.anchorPlatform = null;
    this.platformOffsetX = 0;
    this.platformRatio = 0.5;
    this.walkingOffEdge = false;
    this.walkOffDir = 1;

    this.feetX = 0;
    this.feetY = 0;
    this.facing = -1;

    this._vy = 0;
    this._vx = 0;
    this._ignorePlatformsDuringFall = false;
    this._ignorePlatformId = null;
    this._walkTarget = null; // { type: 'ground' | 'platform', target: number, speed: number }
    this._walkPoseOverride = null; // 持续状态（如隐私捂眼）行走期间保持的 pose，brain 设置
    this._slotW = 116;
    this._slotH = 116;
    this._motionMql = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    this._reducedMotion = Boolean(this._motionMql && this._motionMql.matches);
    this._idleMode = 'stand';
    this._modeTimer = 2.2;
    this._lastBackdrop = 'light';
    this._modalYieldActive = false;
    this._savedStageZ = '';
    this._savedSlotOpacity = '';
    this._savedSlotPointer = '';

    // 跳跃、攀爬与接近状态机
    this._approach = null; // { platform, targetOffsetX, afterWalk: 'jump' }
    this._jump = null;     // { startX, startY, targetPlatform, targetOffsetX, duration, crouchDur, elapsed, peakLift }
    this._climb = null;    // { phase, platform, side, dir, lastDir, offsetY, ... }
    this._pendingClimb = null;
    this._pendingTravel = null; // { plat, opts } 下降到地面后继续前往的目标台
    this._scrollWaitTimer = null;

    // 拖拽态
    this._dragMoved = false;
    this._downZone = 'body';
    this._dragStartMouse = { x: 0, y: 0 };
    this._dragStartFeet = { x: 0, y: 0 };
    this._lastDragMouse = { x: 0, y: 0, t: 0 };
    this._dragVx = 0;
    this._dragVy = 0;

    // 点击 / 连点 / 落地缓冲 / 边缘回收 / 急滚反馈状态
    this._clickTimes = [];
    this._clickDizzyUntil = 0;
    this._clickResetTimer = null;
    this._clickWaveTimer = null;
    this._clickHop = null;
    this._wasCoverEyesBeforeDrag = false;
    this._lastPointerClient = null;
    this._landLockUntil = 0;
    this._edgeRecoverTimer = null;
    this._scrollReactActive = false;
    this._scrollReactUntil = 0;
    this._scrollReactCooldownUntil = 0;
    this._lastScrollY = typeof window !== 'undefined' ? window.scrollY || 0 : 0;
    this._lastScrollAt = 0;
    this._scrollBurstSamples = [];
    this._preDragMode = 'ground';
    this._preDragPlatform = null;
    this._preDragPlatOffset = 0;
    this._dragPeakVx = 0;
    this._dragPeakVy = 0;

    this._raf = 0;
    this._lastTs = performance.now();
    this._blinkTimer = 0;
    this._unsubPerception = null;
    this._bound = [];
  }

  _refreshSlotSize() {
    this._slotW = this.slotEl.clientWidth || 116;
    this._slotH = this.slotEl.clientHeight || 116;
  }

  _getMetrics() {
    const vb = this.petPack?.viewBox || { width: 260, height: 260, originX: 130, originY: 224 };
    const slotW = this._slotW;
    const slotH = this._slotH;
    const feetXInSlot = slotW * ((vb.originX ?? vb.width * 0.5) / vb.width);
    const feetYInSlot = slotH * ((vb.originY ?? vb.height * 0.86) / vb.height);
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 820;
    const safeMarginX = Math.min(Math.max(44, Math.round(slotW * 0.38)), Math.max(24, Math.round(vw * 0.14)));
    const dragMinY = Math.max(96, Math.round(slotH * 0.84));
    const airMinY = Math.max(84, Math.round(slotH * 0.72));
    return {
      slotW,
      slotH,
      feetXInSlot,
      feetYInSlot,
      vw,
      vh,
      minGroundX: safeMarginX,
      maxGroundX: Math.max(safeMarginX + 16, vw - safeMarginX),
      dragMinX: safeMarginX,
      dragMaxX: Math.max(safeMarginX + 16, vw - safeMarginX),
      dragMinY,
      airMinY,
      groundY: vh - Math.max(2, slotH - feetYInSlot),
    };
  }

  getMetrics() {
    return this._getMetrics();
  }

  /** 短间隙跳跃是否成立（移动纪律的硬上限，所有起跳点共用） */
  _jumpFeasible(fromX, fromY, landX, landY) {
    return Math.abs(landX - fromX) <= JUMP_MAX_DX
      && (fromY - landY) <= JUMP_MAX_RISE
      && (landY - fromY) <= JUMP_MAX_DROP;
  }

  /** 取消一切待执行的跨台行程（拖拽/打断/显式回地面时） */
  cancelTravel() {
    this._pendingTravel = null;
    this._pendingClimb = null;
    this._approach = null;
    if (this._scrollWaitTimer) {
      clearTimeout(this._scrollWaitTimer);
      this._scrollWaitTimer = null;
    }
  }

  /**
   * 从当前台面诚实下降到地面：能爬就沿侧边爬下；不能爬就走到边缘落下；
   * 只有矮台（≤240px）才允许原地轻落。绝不瞬移钳位 feetY。
   */
  _descendToGround() {
    if (this.mode === 'ground') return true;
    if (this.mode === 'climb' && this._climb) {
      if (this._climb.phase === 'approach_ground') return this.abortClimbApproach();
      if (this._climb.phase === 'climb') return this.resumeClimb(1);
      return true; // latch/crest/step_to_edge 进行中，落地后由 pending 接管
    }
    if (this.mode !== 'platform' || !this.anchorPlatform) return false;
    const m = this._getMetrics();
    const rect = this.perception.getViewportRect(this.anchorPlatform, true);
    const height = rect ? m.groundY - rect.top : 0;
    if (this.climbDownFromPlatform()) return true;
    if (height > JUMP_MAX_DROP) return this.walkOffEdge();
    this._enterAir(0, 45, true);
    return true;
  }

  setAutoPatrol(enabled) {
    this.autoPatrol = Boolean(enabled);
  }

  // 持续状态行走 pose 覆盖：如敏感聚焦期间逃逸行走仍保持 cover_eyes，不被 stand 抢占
  setWalkPoseOverride(pose) {
    this._walkPoseOverride = pose || null;
  }

  _walkPose() {
    return this._walkPoseOverride || 'stand';
  }

  isLanding() {
    return performance.now() < this._landLockUntil;
  }

  isBusy() {
    return (
      this.mode === 'drag' ||
      this.mode === 'air' ||
      this.mode === 'jump' ||
      this.mode === 'climb' ||
      Boolean(this._approach) ||
      Boolean(this._clickHop) ||
      this.isLanding() ||
      performance.now() < this._clickDizzyUntil ||
      this.walkingOffEdge ||
      Boolean(this._scrollWaitTimer)
    );
  }

  // ---- 统一 LocomotionAdapter 公共契约（供 BehaviourBrain 无耦合调用）----

  isPlatformOnly() {
    return false;
  }

  hasWalkTarget() {
    return Boolean(this._walkTarget);
  }

  hasPendingTransit() {
    return Boolean(this._approach || this._clickHop || this.walkingOffEdge);
  }

  isTransitBusy() {
    return (
      this.mode === 'drag' ||
      this.mode === 'air' ||
      this.mode === 'jump' ||
      this.mode === 'climb' ||
      Boolean(this._approach) ||
      Boolean(this._clickHop)
    );
  }

  isInFlightTransit() {
    return this.isTransitBusy() || this.walkingOffEdge || Boolean(this._walkTarget);
  }

  clearApproach() {
    if (this._approach) this.cancelWalk(true);
  }

  isManualClimbHold() {
    const c = this._climb;
    return this.mode === 'climb' && c?.phase === 'climb' && c.dir === 0 && !(c.holdTimer > 0);
  }

  tryMidClimbPause(maxRatio = 0.62, chance = 0.25, durationSec = 0.85) {
    const c = this._climb;
    if (this.mode !== 'climb' || !c || c.phase !== 'climb' || !(c.dir < 0)) return false;
    const vr = this.perception?.getViewportRect(c.platform, true);
    if (!(c.offsetY < (vr?.height ?? 0) * maxRatio)) return false;
    if (Math.random() >= chance) return false;
    this.pauseClimb(durationSec);
    return true;
  }

  getWallGapPx() {
    return this._getWallGapPx();
  }

  syncModalOverlay() {
    this._syncModalOverlay();
  }

  getActivePlatformRefs() {
    return [
      this.anchorPlatform,
      this._climb ? this._climb.platform : null,
      this._approach ? this._approach.platform : null,
      this._jump ? this._jump.targetPlatform : null,
      this._pendingClimb ? this._pendingClimb.platform : null,
    ].filter(Boolean);
  }

  cancelWalk(clearApproach = false) {
    this._walkTarget = null;
    if (clearApproach) {
      this._approach = null;
      if (this._scrollWaitTimer) {
        clearTimeout(this._scrollWaitTimer);
        this._scrollWaitTimer = null;
      }
      this.pet.setSpeed(0);
    }
  }

  walkToGroundX(targetX, speed = 38) {
    if (this.mode !== 'ground' || this.isBusy()) return false;
    const m = this._getMetrics();
    const goal = clamp(targetX, m.minGroundX, m.maxGroundX);
    if (Math.abs(goal - this.feetX) <= 6) {
      this._walkTarget = null;
      this.pet.setSpeed(0).setPose(this._walkPose());
      return true;
    }
    this.facing = goal >= this.feetX ? 1 : -1;
    this._walkTarget = { type: 'ground', target: goal, speed };
    this.pet.setFacing(this.facing).setPose(this._walkPose()).setSpeed(speed);
    return true;
  }

  walkOnPlatformTo(offsetX, speed = 28) {
    if (this.mode !== 'platform' || !this.anchorPlatform || this.isBusy()) return false;
    const goal = clamp(offsetX, this.anchorPlatform.standMinOffset, this.anchorPlatform.standMaxOffset);
    if (Math.abs(goal - this.platformOffsetX) <= 5) {
      this._walkTarget = null;
      this.pet.setSpeed(0).setPose(this._walkPose());
      return true;
    }
    this.facing = goal >= this.platformOffsetX ? 1 : -1;
    this._walkTarget = { type: 'platform', target: goal, speed };
    this.pet.setFacing(this.facing).setPose(this._walkPose()).setSpeed(speed);
    return true;
  }

  _notifyState() {
    if (typeof this.onStateChange === 'function') {
      try {
        this.onStateChange(this.getSnapshot());
      } catch (_) {}
    }
  }

  getSnapshot() {
    return {
      mode: this.mode,
      feetX: Math.round(this.feetX),
      feetY: Math.round(this.feetY),
      platformId: this.anchorPlatform ? this.anchorPlatform.id : (this._climb ? this._climb.platform.id : null),
      platformKind: this.anchorPlatform ? this.anchorPlatform.kind : (this._climb ? this._climb.platform.kind : null),
      platformLabel: this.anchorPlatform ? this.anchorPlatform.kindLabel : (this._climb ? this._climb.platform.kindLabel : null),
      walkingOffEdge: this.walkingOffEdge,
      climbPhase: this._climb ? this._climb.phase : null,
      climbDir: this._climb ? this._climb.dir : 0,
      climbSide: this._climb ? this._climb.side : null,
    };
  }

  _getWallGapPx() {
    return Math.max(12, Math.round(this._slotW * 0.14));
  }

  _getWallFeetX(rect, side) {
    const gap = this._getWallGapPx();
    return side === 'left' ? rect.left - gap : rect.right + gap;
  }

  _getWallFacing(side) {
    return side === 'left' ? 1 : -1;
  }

  _pickClimbSide(plat, rect, preferredSide = null, direction = 'up', fromY = null) {
    if (!plat || !rect || !this.perception.isClimbablePlatform(plat)) return null;
    const m = this._getMetrics();
    const midX = rect.left + rect.width * 0.5;
    const closer = this.feetX <= midX ? 'left' : 'right';
    const order = preferredSide === 'left' || preferredSide === 'right'
      ? [preferredSide, preferredSide === 'left' ? 'right' : 'left']
      : [closer, closer === 'left' ? 'right' : 'left'];

    for (const side of order) {
      if (!this.perception.isClimbablePlatform(plat, side)) continue;
      // Up from the ground, the wall segment itself must be reachable:
      // its bottom edge within a short latch jump of the ground. Below
      // the bottom edge there is no wall to climb.
      if (direction === 'up' && (fromY ?? m.groundY) - rect.bottom > JUMP_MAX_RISE) continue;
      const wallX = this._getWallFeetX(rect, side);
      // 墙面落脚点必须在地面可达范围内（approach_ground 的行走被钳在
      // [minGroundX, maxGroundX]，到达容差 6px）：贴视口边缘的平台外侧
      // 墙面超出可达界时永远走不到，会卡死在 approach_ground。
      if (wallX < m.minGroundX - 6 || wallX > m.maxGroundX + 6) continue;

      const bottomCap = Math.min(rect.bottom, m.groundY);
      if (this.perception.isVerticalSegmentBlocked(wallX, rect.top, bottomCap, 20, 10)) {
        continue;
      }

      if (direction === 'up') {
        if (this.mode === 'ground' && this.perception.isHorizontalSegmentBlocked(this.feetX, wallX, m.groundY, 14, 16)) {
          continue;
        }
      } else if (direction === 'down') {
        const dropCheckY = Math.min(rect.bottom + 14, m.groundY);
        if (this.perception.isPointBlocked(wallX, dropCheckY, 16, 16)) {
          continue;
        }
        // 确保沿该侧爬到末端时，底下要么有非禁区的下层平台接住，要么通往地面路径不穿禁区
        const lowerCatch = this.perception.findLandingPlatform(wallX, rect.bottom - 2, m.groundY - 4, 4, plat.id);
        const stopY = lowerCatch ? lowerCatch.rect.top : m.groundY - 6;
        if (stopY > rect.bottom && this.perception.isVerticalSegmentBlocked(wallX, rect.bottom, stopY, 16, 10)) {
          continue;
        }
      }
      return side;
    }
    return null;
  }

  canClimbToPlatform(target, preferredSide = null) {
    const plat = this._resolvePlatformArg(target);
    if (!plat || !this.perception.isClimbablePlatform(plat)) return false;
    const rect = this.perception.getViewportRect(plat, true);
    const fromY = this.mode === 'platform' ? this.feetY : null;
    return Boolean(rect && this._pickClimbSide(plat, rect, preferredSide, 'up', fromY));
  }

  /** Honest leg between two perch rects: drop, short jump, or climb
   *  a visibly solid wall whose bottom is within latch reach. */
  _legKind(aRect, bPlat, bRect) {
    if (!aRect || !bRect) return null;
    const overlap = Math.min(aRect.right, bRect.right) - Math.max(aRect.left, bRect.left);
    if (bRect.top > aRect.top + 46) return overlap > -170 ? 'drop' : null;
    const spanGap = Math.max(bRect.left - aRect.right, aRect.left - bRect.right);
    if (aRect.top - bRect.top <= JUMP_MAX_RISE && spanGap <= JUMP_MAX_DX) return 'jump';
    if (bRect.top < aRect.top - 20 && aRect.top - bRect.bottom <= JUMP_MAX_RISE) {
      for (const side of ['left', 'right']) {
        if (!this.perception.isClimbablePlatform(bPlat, side)) continue;
        const wallX = this._getWallFeetX(bRect, side);
        if (wallX >= aRect.left - 175 && wallX <= aRect.right + 175) return 'climb';
      }
    }
    return null;
  }

  _startRect() {
    const m = this._getMetrics();
    if (this.mode === 'platform' && this.anchorPlatform) {
      return { plat: this.anchorPlatform, rect: this.perception.getViewportRect(this.anchorPlatform, true) };
    }
    return { plat: null, rect: { left: m.minGroundX, right: m.maxGroundX, top: m.groundY, bottom: m.groundY, width: m.maxGroundX - m.minGroundX, height: 0 } };
  }

  /** BFS over platforms; returns the first perch on an honest route. */
  _nextPerch(target, fromGround = false) {
    if (!target) return null;
    const m = this._getMetrics();
    const start = fromGround
      ? { plat: null, rect: { left: m.minGroundX, right: m.maxGroundX, top: m.groundY, bottom: m.groundY, width: m.maxGroundX - m.minGroundX, height: 0 } }
      : this._startRect();
    if (start.plat && start.plat.id === target.id) return target;
    const nodes = this.perception.platforms
      .map((plat) => ({ plat, rect: this.perception.getViewportRect(plat, true) }))
      .filter((n) => n.rect && n.rect.width >= 28);
    const prev = new Map();
    const queue = [{ plat: start.plat, rect: start.rect, id: start.plat ? start.plat.id : '__ground' }];
    const startId = queue[0].id;
    const seen = new Set([startId]);
    while (queue.length) {
      const a = queue.shift();
      for (const b of nodes) {
        if (seen.has(b.plat.id)) continue;
        const kind = a.plat === null && b.rect.top > m.groundY + 46
          ? null // ground is the viewport floor; below it is offscreen
          : this._legKind(a.rect, b.plat, b.rect);
        if (!kind) continue;
        seen.add(b.plat.id);
        prev.set(b.plat.id, a.id);
        if (b.plat.id === target.id) {
          let node = b.plat.id;
          while (prev.get(node) && prev.get(node) !== startId
            && !(start.plat && prev.get(node) === start.plat.id)) node = prev.get(node);
          return nodes.find((n) => n.plat.id === node)?.plat || target;
        }
        queue.push({ plat: b.plat, rect: b.rect, id: b.plat.id });
      }
    }
    return null;
  }

  canReachPlatform(target) {
    const plat = this._resolvePlatformArg(target);
    if (!plat) return false;
    if (this.mode === 'platform' && this.anchorPlatform?.id === plat.id) return true;
    return Boolean(this._nextPerch(plat) || this._nextPerch(plat, true));
  }

  canClimbDownFromPlatform(preferredSide = null) {
    if (this.mode !== 'platform' || !this.anchorPlatform) return false;
    const rect = this.perception.getViewportRect(this.anchorPlatform, true);
    return Boolean(rect && this._pickClimbSide(this.anchorPlatform, rect, preferredSide, 'down'));
  }

  _syncFromClimb() {
    if (this.mode !== 'climb' || !this._climb) return false;
    const c = this._climb;
    const updated = this.perception.getPlatformByEl(c.platform.el) || c.platform;
    if (!this.perception.isClimbablePlatform(updated, c.side)) {
      this._enterAir(0, 12);
      return false;
    }
    c.platform = updated;
    const rect = this.perception.getViewportRect(updated, true);
    const m = this._getMetrics();
    if (!rect || rect.width < 28) {
      this._enterAir(0, 12);
      return false;
    }

    const wallX = this._getWallFeetX(rect, c.side);
    if (c.phase === 'climb') {
      // The wall is only the element's visible side segment
      // [top, bottom]. Never climb its extension into empty air.
      c.offsetY = clamp(c.offsetY, 0, Math.max(8, rect.height));
      const nextY = rect.top + c.offsetY;
      if (this.perception.isPointBlocked(wallX, clamp(nextY - 24, rect.top, m.groundY), 14, 14)) {
        this._enterAir(c.side === 'left' ? -45 : 45, 16, true);
        return false;
      }
      this.feetX = wallX;
      this.feetY = Math.min(nextY, m.groundY);
      if (nextY >= m.groundY && c.dir > 0) {
        this._landOnGround(80);
        return false;
      }
    } else if (c.phase === 'step_to_edge') {
      this.feetY = rect.top;
    } else if (c.phase === 'approach_platform') {
      this.feetY = c.fromTop;
    } else if (c.phase === 'approach_ground') {
      this.feetY = m.groundY;
    } else if (c.phase === 'latch_hop' || c.phase === 'descend_latch' || c.phase === 'crest') {
      // 位置由 _step 按实时 rect.left/top 插值更新
      this.feetY = clamp(this.feetY, -80, m.groundY);
    }
    return true;
  }

  _syncBackdrop() {
    let dark = false;
    if (this.mode === 'platform' && this.anchorPlatform) {
      dark = Boolean(this.anchorPlatform.isDark);
      if (!dark) {
        const probeY = clamp(this.feetY - 26, 4, window.innerHeight - 4);
        dark = samplePointDark(this.feetX, probeY, this.slotEl);
      }
    } else {
      dark = samplePointDark(this.feetX, this.feetY - 28, this.slotEl);
    }
    const mode = dark ? 'dark' : 'light';
    if (mode !== this._lastBackdrop) {
      this._lastBackdrop = mode;
      this.pet.setBackdropMode(mode);
    }
  }

  _renderPosition() {
    const m = this._getMetrics();
    const sx = this.feetX - m.feetXInSlot;
    const sy = this.feetY - m.feetYInSlot;
    this.slotEl.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0)`;
    this._syncBackdrop();
  }

  _clampDragBounds(m = this._getMetrics()) {
    const vb = this.petPack?.viewBox || { width: 260, height: 260 };
    const sx = m.slotW / (vb.width || 260);
    const sy = m.slotH / (vb.height || 260);
    const rp = this.pet.currentPose?.root || { x: 0, y: 0, rot: 0 };
    const ribbonSide = this.petPack?.rig?.ribbonSide ?? 1;
    const smoothFacing = this.pet.facingSpring?.value ?? this.facing;
    const visualFacing = ribbonSide > 0 ? -smoothFacing : smoothFacing;
    const flipSign = visualFacing < 0 ? -1 : 1;

    const rootXpx = (rp.x || 0) * sx;
    const rotRad = (((rp.rot || 0) * Math.PI) / 180) * flipSign;
    const headSinPx = 148 * Math.sin(rotRad) * sx;
    const halfBodyPx = Math.max(30, m.slotW * 0.28);

    // 悬吊摆动时 root.x 与旋转角会把身体推向摆动侧，按实际视口投影动态扩边防止头部或手臂剪出画框外
    const leftReach = Math.max(m.dragMinX, Math.max(-rootXpx, -(rootXpx + headSinPx)) + halfBodyPx);
    const rightReach = Math.max(m.dragMinX, Math.max(rootXpx, rootXpx + headSinPx) + halfBodyPx);
    const topReach = Math.max(m.dragMinY, (-(rp.y || 0) + 152 * Math.abs(Math.cos(rotRad))) * sy + 18);

    const minX = Math.min(leftReach, m.vw * 0.45);
    const maxX = Math.max(minX + 8, m.vw - Math.min(rightReach, m.vw * 0.45));
    const minY = Math.min(topReach, m.groundY - 8);

    this.feetX = clamp(this.feetX, minX, maxX);
    this.feetY = clamp(this.feetY, minY, m.groundY);
  }

  _syncFromAnchorPlatform() {
    if (this.mode !== 'platform' || !this.anchorPlatform) return false;
    const rect = this.perception.getViewportRect(this.anchorPlatform, true);
    if (!rect || rect.width < 28) {
      this._enterAir(this.facing * 40, 10);
      return false;
    }
    if (!this.walkingOffEdge) {
      this.platformOffsetX = clamp(this.platformOffsetX, this.anchorPlatform.standMinOffset, this.anchorPlatform.standMaxOffset);
    }
    this.platformRatio = rect.width > 0 ? clamp(this.platformOffsetX / rect.width, 0, 1) : 0.5;
    this.feetX = rect.left + this.platformOffsetX;
    this.feetY = rect.top;
    return true;
  }

  _enterAir(vx = 0, vy = 0, ignorePlatforms = false, ignorePlatformId = null) {
    this.mode = 'air';
    this.anchorPlatform = null;
    this.walkingOffEdge = false;
    this._approach = null;
    this._jump = null;
    this._climb = null;
    this._ignorePlatformsDuringFall = Boolean(ignorePlatforms);
    this._ignorePlatformId = ignorePlatformId || null;
    this._vx = vx;
    this._vy = vy;
    this.pet.setVelocity(0, 0).setSpeed(0).setPose('fall');
    this._notifyState();
  }

  _landOnPlatform(platform, rect, landingVpX, vy = 280) {
    const m = this._getMetrics();
    const minOff = rect.left + platform.standMinOffset;
    const maxOff = rect.left + platform.standMaxOffset;
    const clampedMin = Math.max(minOff, m.minGroundX);
    const clampedMax = Math.min(maxOff, m.maxGroundX);
    const clampedX = clampedMin <= clampedMax
      ? clamp(landingVpX, clampedMin, clampedMax)
      : clamp(clamp(landingVpX, minOff, maxOff), m.minGroundX, m.maxGroundX);

    this.mode = 'platform';
    this.anchorPlatform = platform;
    this.platformOffsetX = clamp(clampedX - rect.left, platform.standMinOffset, platform.standMaxOffset);
    this.platformRatio = rect.width > 0 ? this.platformOffsetX / rect.width : 0.5;
    this.walkingOffEdge = false;
    this._approach = null;
    this._jump = null;
    this._climb = null;
    this._clickHop = null;
    this._vx = 0;
    this._vy = 0;
    this.feetX = rect.left + this.platformOffsetX;
    this.feetY = rect.top;

    const impact = clamp(Math.round(Math.max(vy, Math.abs(this._vx) * 0.45) / 7.5), 40, 98);
    this._landLockUntil = performance.now() + Math.round(lerp(430, 680, (impact - 40) / 58));
    this.pet.setVelocity(0, 0).setSpeed(0).triggerLand(impact).setExpression('neutral');
    this._idleMode = 'stand';
    this._modeTimer = 2.2;
    this._renderPosition();
    this._notifyState();
    // 下降途中落到下层台：行程未完，落地缓冲后继续下降/前往
    if ((this._pendingTravel && this._pendingTravel.plat.id !== platform.id)
      || (this._pendingClimb && this._pendingClimb.plat.id !== platform.id)) {
      setTimeout(() => {
        if (this.mode !== 'platform') return;
        if (this._pendingTravel) {
          const t = this._pendingTravel;
          if (this.anchorPlatform?.id === t.plat.id) { this._pendingTravel = null; return; }
          this._pendingTravel = null;
          this.goToPlatform(t.plat, { ...t.opts, allowScroll: false, allowOffscreen: true });
        } else if (this._pendingClimb) {
          const t = this._pendingClimb;
          this._pendingClimb = null;
          this.climbToPlatform(t.plat, t.opts);
        }
      }, 520);
      return;
    }
    this._pendingTravel = null;
    this._pendingClimb = null;
    this._scheduleEdgeVisibilityRecovery();
  }

  _landOnGround(vy = 280) {
    const m = this._getMetrics();
    const effVx = Math.abs(this._vx);
    this.mode = 'ground';
    this.anchorPlatform = null;
    this.walkingOffEdge = false;
    this._approach = null;
    this._jump = null;
    this._climb = null;
    this._clickHop = null;
    this._vx = 0;
    this._vy = 0;
    this.feetX = clamp(this.feetX, m.minGroundX, m.maxGroundX);
    this.feetY = m.groundY;

    const impact = clamp(Math.round(Math.max(vy, effVx * 0.55) / 7.5), 42, 98);
    this._landLockUntil = performance.now() + Math.round(lerp(450, 700, (impact - 42) / 56));
    this.pet.setVelocity(0, 0).setSpeed(0).triggerLand(impact).setExpression('neutral');
    this._idleMode = 'stand';
    this._modeTimer = 2.4;
    this._renderPosition();
    this._notifyState();

    if (this._pendingTravel) {
      const pending = this._pendingTravel;
      this._pendingTravel = null;
      // 落地缓冲后继续走/爬过去（不抢滚动条）
      setTimeout(() => {
        if (this.mode === 'ground') {
          this.goToPlatform(pending.plat,
            { ...pending.opts, allowScroll: false, allowOffscreen: true });
        }
      }, 380);
    } else if (this._pendingClimb) {
      const pending = this._pendingClimb;
      this._pendingClimb = null;
      this.climbToPlatform(pending.plat, pending.opts);
    } else {
      this._scheduleEdgeVisibilityRecovery();
    }
  }

  _scheduleEdgeVisibilityRecovery() {
    if (this._edgeRecoverTimer) {
      clearTimeout(this._edgeRecoverTimer);
      this._edgeRecoverTimer = null;
    }
    const m = this._getMetrics();
    const curMin = m.minGroundX + 8;
    const curMax = m.maxGroundX - 8;
    if (this.feetX >= curMin && this.feetX <= curMax) return;

    const waitMs = Math.max(460, this._landLockUntil - performance.now() + 40);
    this._edgeRecoverTimer = setTimeout(() => {
      this._edgeRecoverTimer = null;
      if (this.mode === 'drag' || this.isBusy()) return;
      const nm = this._getMetrics();
      if (this.mode === 'ground') {
        const target = clamp(this.feetX, nm.minGroundX + 16, nm.maxGroundX - 16);
        if (Math.abs(target - this.feetX) > 6) this.walkToGroundX(target, 42);
      } else if (this.mode === 'platform' && this.anchorPlatform) {
        const rect = this.perception.getViewportRect(this.anchorPlatform, true);
        if (rect && (this.feetX < nm.minGroundX + 4 || this.feetX > nm.maxGroundX - 4)) {
          const safeOffset = clamp(
            clamp(this.feetX, nm.minGroundX + 14, nm.maxGroundX - 14) - rect.left,
            this.anchorPlatform.standMinOffset,
            this.anchorPlatform.standMaxOffset
          );
          if (Math.abs(safeOffset - this.platformOffsetX) > 6) {
            this.walkOnPlatformTo(safeOffset, 32);
          } else {
            this.returnToGround(false);
          }
        }
      }
    }, waitMs);
  }

  _syncModalOverlay() {
    if (!this.slotEl) return;
    const ms = this.perception?.modalState;
    const stage = this.slotEl.parentElement;
    if (ms && ms.active) {
      if (!this._modalYieldActive) {
        this._modalYieldActive = true;
        this._savedStageZ = stage ? (stage.style.zIndex || '') : '';
        this._savedSlotOpacity = this.slotEl.style.opacity || '';
        this._savedSlotPointer = this.slotEl.style.pointerEvents || '';
      }
      if (stage) {
        stage.style.zIndex = ms.minZIndex !== null ? String(Math.max(0, ms.minZIndex - 1)) : '0';
      }
      this.slotEl.style.opacity = '0.28';
      this.slotEl.style.pointerEvents = 'none';
    } else if (this._modalYieldActive) {
      this._modalYieldActive = false;
      if (stage) stage.style.zIndex = this._savedStageZ;
      this.slotEl.style.opacity = this._savedSlotOpacity;
      this.slotEl.style.pointerEvents = this._savedSlotPointer;
    }
  }

  _enterReducedMotionQuiet() {
    this._walkTarget = null;
    this._approach = null;
    this._jump = null;
    this._climb = null;
    this._pendingClimb = null;
    this._pendingTravel = null;
    this._clickHop = null;
    this.walkingOffEdge = false;
    const m = this._getMetrics();
    this.mode = 'ground';
    this.anchorPlatform = null;
    this.feetX = clamp(this.feetX || m.maxGroundX - 20, m.minGroundX, m.maxGroundX);
    this.feetY = m.groundY;
    this.pet.setVelocity(0, 0).setSpeed(0).setPose('stand').setExpression('neutral').setLook(0, 0);
    this._renderPosition();
    this._notifyState();
  }

  _onLayoutUpdate() {
    this._refreshSlotSize();
    this._syncModalOverlay();
    const m = this._getMetrics();
    if (this.mode === 'platform' && this.anchorPlatform) {
      const updated = this.perception.getPlatformByEl(this.anchorPlatform.el);
      if (!updated || updated.width < 28) {
        this._enterAir(0, 12);
      } else {
        this.anchorPlatform = updated;
        this.platformOffsetX = clamp(
          this.platformRatio * updated.width,
          updated.standMinOffset,
          updated.standMaxOffset
        );
        const r = this.perception.getViewportRect(updated, true);
        if (!r) {
          this._enterAir(0, 12);
          return;
        }
        this.feetX = r.left + this.platformOffsetX;
        this.feetY = r.top;
        this._renderPosition();
      }
    } else if (this.mode === 'climb' && this._climb) {
      if (this._syncFromClimb()) {
        this._renderPosition();
      }
    } else if (this.mode === 'ground') {
      this.feetX = clamp(this.feetX, m.minGroundX, m.maxGroundX);
      this.feetY = m.groundY;
      this._renderPosition();
    }
    this._notifyState();
  }

  _resolvePlatformArg(target) {
    if (!target) return null;
    if (typeof target === 'object' && target.id && target.el) {
      return this.perception.getPlatformByEl(target.el) || target;
    }
    if (typeof target === 'object' && target.nodeType === 1) {
      return this.perception.getPlatformByEl(target);
    }
    if (typeof target === 'string') {
      const list = this.perception.platforms.filter((p) => p.kind === target);
      if (!list.length) return null;
      const vh = window.innerHeight || 820;
      const inView = list.filter((p) => {
        const r = this.perception.getViewportRect(p);
        return r.top >= 96 && r.top <= vh - 36;
      });
      if (inView.length) {
        inView.sort((a, b) => {
          const ra = this.perception.getViewportRect(a);
          const rb = this.perception.getViewportRect(b);
          return Math.abs(ra.left + ra.width * 0.5 - this.feetX) - Math.abs(rb.left + rb.width * 0.5 - this.feetX);
        });
        return inView[0];
      }
      return list[0];
    }
    return null;
  }

  /**
   * 前往指定平台（移动纪律路由）：同台走过去；短间隙先走近再跳；
   * 高台沿侧边爬；跨台先诚实下降到地面，再走/爬过去。目标不可达
   * （太高又不可爬）返回 false，绝不长跳硬凑。
   */
  goToPlatform(target, opts = {}) {
    const plat = this._resolvePlatformArg(target);
    if (!plat) return false;
    if (this.mode === 'drag' || this.mode === 'air' || this.mode === 'jump') return false;

    const allowScroll = opts.allowScroll !== false;
    const allowOffscreen = Boolean(opts.allowOffscreen);
    this._approach = null;
    this._pendingClimb = null;
    this._pendingTravel = null;
    this._walkTarget = null;
    this.walkingOffEdge = false;
    this.pet.setVelocity(0, 0);
    if (this._scrollWaitTimer) {
      clearTimeout(this._scrollWaitTimer);
      this._scrollWaitTimer = null;
    }

    const r = this.perception.getViewportRect(plat, true);
    if (!r || r.width < 28) return false;
    const vh = window.innerHeight || 820;

    // 已在目标台上：沿台面走过去
    if (this.mode === 'platform' && this.anchorPlatform?.id === plat.id) {
      const goal = clamp(r.width * 0.5, plat.standMinOffset, plat.standMaxOffset);
      if (Math.abs(goal - this.platformOffsetX) > 6) this.walkOnPlatformTo(goal, 44);
      return true;
    }

    // 确保落地台沿处在可见窗口内（自主决策 allowScroll=false 不抢滚动条；
    // allowOffscreen 的越屏探索也必须走/爬过去，不许跳出视口）
    if (r.top < 110 || r.top > vh - 56) {
      if (!allowScroll) {
        if (!allowOffscreen && (r.top < 72 || r.top > vh - 40)) return false;
        if (allowOffscreen && (r.top < -360 || r.top > vh + 720)) return false;
      } else {
        const targetTopInVp = Math.round(vh * 0.48);
        const scrollTargetY = Math.max(0, plat.docTop - targetTopInVp);
        window.scrollTo({ top: scrollTargetY, behavior: 'smooth' });
        this._scrollWaitTimer = setTimeout(() => {
          this._scrollWaitTimer = null;
          this.goToPlatform(this.perception.getPlatformByEl(plat.el) || plat,
            { ...opts, allowScroll: false, allowOffscreen: true });
        }, 420);
        return true;
      }
    }
    return this._routeToPlatform(plat, opts);
  }

  _routeToPlatform(plat, opts = {}) {
    if ((this.mode === 'ground' || this.mode === 'platform')
      && this.anchorPlatform?.id !== plat.id) {
      const next = this._nextPerch(plat);
      if (next && next.id !== plat.id) {
        this._pendingTravel = { plat, opts };
        if (this._routeDirect(next, opts)) return true;
        this._pendingTravel = null;
        return false;
      }
      if (!next && this.mode === 'platform' && this._nextPerch(plat, true)) {
        this._pendingTravel = { plat, opts };
        if (!this._descendToGround()) { this._pendingTravel = null; return false; }
        return true;
      }
      if (!next) return false;
    }
    return this._routeDirect(plat, opts);
  }

  /** goToPlatform 的单段路由主体（视口检查已过） */
  _routeDirect(plat, opts = {}) {
    const r = this.perception.getViewportRect(plat, true);
    if (!r || r.width < 28) return false;
    const m = this._getMetrics();
    const targetOffsetX = clamp(r.width * 0.5, plat.standMinOffset, plat.standMaxOffset);
    const landVpX = r.left + targetOffsetX;

    if (this.mode === 'platform' && this.anchorPlatform?.id !== plat.id) {
      // 跨台：只有短间隙（相邻台沿）才允许直接跳；否则先下降到地面，
      // 落地后由 _pendingTravel 继续走/爬过去。
      const takeoff = this._takeoffPoint(landVpX, r.top);
      if (takeoff && this._jumpFeasible(takeoff.x, this.feetY, landVpX, r.top)
        && Math.abs(takeoff.x - this.feetX) <= 260) {
        return this._startApproachOrJump(plat);
      }
      const curRect = this.perception.getViewportRect(this.anchorPlatform, true);
      const leg = this._legKind(curRect, plat, r);
      if (leg === 'climb') return this._beginClimbFromPlatform(plat, opts);
      if (leg === 'drop') {
        const dir = (r.left + r.width / 2) >= this.feetX ? 1 : -1;
        return this.walkOffEdge(dir);
      }
      if (!this._pendingTravel) this._pendingTravel = { plat, opts };
      if (!this._descendToGround()) { this._pendingTravel = null; return false; }
      return true;
    }

    if (this.mode === 'climb') {
      // 墙上：先爬下到地面，落地后继续前往
      this._pendingTravel = { plat, opts };
      if (!this._descendToGround()) { this._pendingTravel = null; return false; }
      return true;
    }

    // 地面出发
    const rise = m.groundY - r.top;
    if (rise > CLIMB_PREFER_RISE && this.perception.isClimbablePlatform(plat)
      && this.canClimbToPlatform(plat)) {
      return this.climbToPlatform(plat, { allowScroll: false });
    }
    if (rise > JUMP_MAX_RISE) {
      // 太高又爬不了：不成立（调用方换目标），绝不长跳
      if (this.perception.isClimbablePlatform(plat)) {
        return this.climbToPlatform(plat, { allowScroll: false });
      }
      return false;
    }
    return this._startApproachOrJump(plat);
  }

  /** 当前站立面内可达的起跳点（距落点约 95px，钳在地面/台面范围内） */
  _takeoffPoint(landVpX, landY) {
    const m = this._getMetrics();
    const dir = this.feetX < landVpX ? -1 : 1;
    let x = landVpX + dir * 95;
    if (this.mode === 'ground') {
      x = clamp(x, m.minGroundX, m.maxGroundX);
    } else if (this.mode === 'platform' && this.anchorPlatform) {
      const cur = this.perception.getViewportRect(this.anchorPlatform, true);
      if (!cur) return null;
      x = clamp(x, cur.left + this.anchorPlatform.standMinOffset,
        cur.left + this.anchorPlatform.standMaxOffset);
    } else {
      return null;
    }
    return { x, y: this.feetY };
  }

  /**
   * 演示从地面上到可达的低矮平台：走近起跳点再短跳（或爬），
   * 若当前滚动位置无低平台，先卷动使最近平台进入可达高度带。
   */
  hopNearestLowPlatform() {
    if (this.mode !== 'ground') {
      this.returnToGround();
      this._scrollWaitTimer = setTimeout(() => {
        this._scrollWaitTimer = null;
        this.hopNearestLowPlatform();
      }, 900);
      return true;
    }

    const m = this._getMetrics();
    const reachable = this.perception.platforms.filter((p) => {
      const r = this.perception.getViewportRect(p);
      const rise = m.groundY - r.top;
      return rise >= 38 && rise <= JUMP_MAX_RISE;
    });

    if (reachable.length) {
      reachable.sort((a, b) => {
        const ra = this.perception.getViewportRect(a);
        const rb = this.perception.getViewportRect(b);
        return Math.abs(ra.left + ra.width * 0.5 - this.feetX) - Math.abs(rb.left + rb.width * 0.5 - this.feetX);
      });
      return this.goToPlatform(reachable[0], { allowScroll: false });
    }

    const minScrollableDocTop = m.groundY - 160;
    const candidates = this.perception.platforms.filter((p) => p.docTop >= minScrollableDocTop);
    const fallback =
      candidates.find((p) => p.kind === 'button' || p.kind === 'code' || p.kind === 'heading' || p.kind === 'quote') ||
      candidates[0] ||
      this.perception.platforms[this.perception.platforms.length - 1];
    if (!fallback) return false;
    const desiredScrollY = Math.max(0, fallback.docTop - (m.groundY - 120));
    window.scrollTo({ top: desiredScrollY, behavior: 'smooth' });
    this._scrollWaitTimer = setTimeout(() => {
      this._scrollWaitTimer = null;
      this.goToPlatform(this.perception.getPlatformByEl(fallback.el) || fallback,
        { allowScroll: false, allowOffscreen: true });
    }, 460);
    return true;
  }

  _startApproachOrJump(plat) {
    if (!plat) return false;
    const r = this.perception.getViewportRect(plat, true);
    if (!r || r.width < 28) return false;
    const targetOffsetX = clamp(r.width * 0.5, plat.standMinOffset, plat.standMaxOffset);
    const landVpX = r.left + targetOffsetX;

    // 先老老实实走到起跳点（距落点约 95px），再短跳；起跳点在当前
    // 站立面内不可达或跳跃超限时改走下降+地面路由，绝不原地长跳。
    const takeoff = this._takeoffPoint(landVpX, r.top);
    if (!takeoff || !this._jumpFeasible(takeoff.x, this.feetY, landVpX, r.top)) {
      if (this.mode === 'platform') {
        this._pendingTravel = { plat, opts: { allowScroll: false, allowOffscreen: true } };
        if (this._descendToGround()) return true;
        this._pendingTravel = null;
      }
      return false;
    }
    if (Math.abs(takeoff.x - this.feetX) > 12) {
      this._approach = { platform: plat, targetOffsetX, takeoffX: takeoff.x };
      this._notifyState();
      return true;
    }
    return this._launchJump(plat, targetOffsetX);
  }

  _launchJump(plat, targetOffsetX) {
    const r = this.perception.getViewportRect(plat, true);
    if (!r) return false;
    const landVpX = r.left + targetOffsetX;
    // 硬守卫：任何调用方都不能突破短间隙上限
    if (!this._jumpFeasible(this.feetX, this.feetY, landVpX, r.top)) return false;
    this.facing = landVpX >= this.feetX ? 1 : -1;
    this.pet.setFacing(this.facing).setSpeed(0).setPose('jump').setExpression('happy');

    const rise = Math.max(0, this.feetY - r.top);
    const dx = Math.abs(landVpX - this.feetX);
    const totalDur = clamp(0.62 + dx / 520 + rise / 900, 0.62, 0.95);
    const crouchDur = 0.19;
    const peakLift = clamp(38 + rise * 0.16 + dx * 0.08, 38, 84);

    this.mode = 'jump';
    this.anchorPlatform = null;
    this.walkingOffEdge = false;
    this._ignorePlatformsDuringFall = false;
    this._approach = null;
    this._jump = {
      startX: this.feetX,
      startY: this.feetY,
      targetPlatform: plat,
      targetOffsetX,
      duration: totalDur,
      crouchDur,
      elapsed: 0,
      peakLift,
    };
    this._notifyState();
    return true;
  }

  /**
   * 在当前平台上主动向前走到边缘外，触发重力坠落与自然落地
   */
  walkOffEdge(preferredDir = null) {
    if (this.mode !== 'platform' || !this.anchorPlatform) return false;
    this._climb = null; // _pendingTravel/_pendingClimb 由调用方管理，下降后继续
    this.pet.setVelocity(0, 0);
    const r = this.perception.getViewportRect(this.anchorPlatform, true);
    const m = this._getMetrics();
    // 优先往指定方向或屏幕内部更开阔、不会贴着视口外边的一侧走下去
    const roomRight = m.vw - r.right;
    const roomLeft = r.left;
    let dir = preferredDir === 1 || preferredDir === -1 ? preferredDir : this.facing;
    if (dir > 0 && roomRight < 52 && roomLeft >= 52) dir = -1;
    if (dir < 0 && roomLeft < 52 && roomRight >= 52) dir = 1;

    this.facing = dir;
    this.walkingOffEdge = true;
    this.walkOffDir = dir;
    this._approach = null;
    this._walkTarget = null;
    this.pet.setFacing(dir).setPose('stand').setSpeed(46).setExpression('neutral');
    this._notifyState();
    return true;
  }

  /**
   * 回到地面：诚实下降（爬下/走下边缘/矮台轻落），urgentVisible 也
   * 不许瞬移钳位——离屏时沿墙爬下或走下边缘自然进入视口。
   */
  returnToGround(urgentVisible = false) {
    void urgentVisible;
    this._pendingClimb = null;
    this._pendingTravel = null;
    if (this.mode === 'ground') return true;
    if (this.mode === 'air' || this.mode === 'jump' || this.mode === 'drag') return true;
    return this._descendToGround();
  }

  /**
   * 沿可站立元素的左/右侧边从地面垂直爬到顶部并翻身上台站立
   */
  climbToPlatform(target, opts = {}) {
    const plat = this._resolvePlatformArg(target);
    if (!plat || !this.perception.isClimbablePlatform(plat)) return false;

    if (this.mode === 'platform' && this.anchorPlatform?.id === plat.id) return true;

    const allowScroll = opts.allowScroll !== false;
    this._approach = null;
    this._jump = null;
    this._climb = null;
    this._walkTarget = null;
    this.walkingOffEdge = false;
    this.pet.setVelocity(0, 0);
    if (this._scrollWaitTimer) {
      clearTimeout(this._scrollWaitTimer);
      this._scrollWaitTimer = null;
    }

    if (this.mode === 'platform' && this.anchorPlatform?.id !== plat.id
      && this.canClimbToPlatform(plat)) {
      return this._beginClimbFromPlatform(plat, opts);
    }
    if (this.mode === 'platform' || this.mode === 'climb') {
      // 先诚实下降到地面，落地后由 _pendingClimb 继续爬目标台
      this._pendingTravel = null;
      this._pendingClimb = { plat, opts };
      if (!this._descendToGround()) { this._pendingClimb = null; return false; }
      return true;
    }
    this._pendingClimb = null;

    const r = this.perception.getViewportRect(plat, true);
    const m = this._getMetrics();
    if (!r) return false;

    if (r.top < 84 || r.bottom > m.groundY - 12 || m.groundY - r.bottom > JUMP_MAX_RISE) {
      if (!allowScroll) {
        if (r.top < 64 || r.top >= m.groundY - 40) return false;
        if (m.groundY - r.bottom > JUMP_MAX_RISE) return false;
      } else {
        // Scroll so the visible wall's bottom edge is within a short
        // latch jump of the ground — no climbing air below the element.
        const desiredTop = clamp(m.groundY - 110 - r.height, 88, Math.max(88, m.groundY - r.height - 48));
        const scrollTargetY = Math.max(0, plat.docTop - desiredTop);
        window.scrollTo({ top: scrollTargetY, behavior: 'smooth' });
        this._scrollWaitTimer = setTimeout(() => {
          this._scrollWaitTimer = null;
          this._beginClimbUp(this.perception.getPlatformByEl(plat.el) || plat, opts);
        }, 360);
        return true;
      }
    }

    return this._beginClimbUp(plat, opts);
  }

  _beginClimbUp(plat, opts = {}) {
    if (!plat) return false;
    const rect = this.perception.getViewportRect(plat, true);
    const side = this._pickClimbSide(plat, rect, opts.side || null, 'up');
    if (!side) return false;

    const m = this._getMetrics();
    const wallX = this._getWallFeetX(rect, side);
    const latchOffsetY = clamp(Math.min(m.groundY, rect.bottom - 6) - rect.top, 16, 6000);
    const alreadyNearWall = Math.abs(wallX - this.feetX) <= 10;

    this.mode = 'climb';
    this.anchorPlatform = null;
    this._approach = null;
    this._jump = null;
    this._walkTarget = null;
    this.walkingOffEdge = false;

    this._climb = {
      phase: alreadyNearWall ? 'latch_hop' : 'approach_ground',
      platform: plat,
      side,
      dir: -1,
      lastDir: -1,
      offsetY: latchOffsetY,
      elapsed: 0,
      duration: 0.36,
      startX: this.feetX,
      startY: this.feetY,
      latchOffsetY,
      targetOffsetX: side === 'left' ? plat.standMinOffset : plat.standMaxOffset,
      holdTimer: 0,
      nextDir: -1,
    };

    if (alreadyNearWall) {
      this._startLatchHopOrClimb(rect, m);
    } else {
      this.facing = wallX >= this.feetX ? 1 : -1;
      this.pet.setVelocity(0, 0).setFacing(this.facing).setPose('stand').setSpeed(76).setExpression('neutral');
    }
    this._notifyState();
    return true;
  }

  _beginClimbFromPlatform(plat, opts = {}) {
    const rect = this.perception.getViewportRect(plat, true);
    const side = this._pickClimbSide(plat, rect, opts.side || null, 'up', this.feetY);
    if (!side || !this.anchorPlatform) return false;
    const curRect = this.perception.getViewportRect(this.anchorPlatform, true);
    const wallX = this._getWallFeetX(rect, side);
    const destX = clamp(wallX,
      curRect.left + this.anchorPlatform.standMinOffset,
      curRect.left + this.anchorPlatform.standMaxOffset);
    this.mode = 'climb';
    this._approach = null;
    this._jump = null;
    this._walkTarget = null;
    this.walkingOffEdge = false;
    this._climb = {
      phase: 'approach_platform',
      platform: plat,
      side,
      dir: -1,
      lastDir: -1,
      offsetY: clamp(this.feetY - rect.top, 12, Math.max(12, rect.height)),
      elapsed: 0,
      duration: 0.38,
      startX: this.feetX,
      startY: this.feetY,
      fromTop: this.feetY,
      fromPlat: this.anchorPlatform,
      destX,
      latchOffsetY: clamp(Math.min(this.feetY, rect.bottom - 6) - rect.top, 12, Math.max(12, rect.height)),
      targetOffsetX: side === 'left' ? plat.standMinOffset : plat.standMaxOffset,
      holdTimer: 0,
      nextDir: -1,
    };
    this._notifyState();
    return true;
  }

  _startLatchHopOrClimb(rect, m) {
    const c = this._climb;
    if (!c) return;
    const wallX = this._getWallFeetX(rect, c.side);
    const wallFacing = this._getWallFacing(c.side);
    // 移动纪律：只爬看得见的侧边段。底边贴地直接抓墙；底边悬空
    // （已由 _pickClimbSide 保证在短跳范围内）先短跳抓到底边，
    // 绝不沿墙面延长线爬空气。
    this.facing = wallFacing;
    const fromY = c.fromTop ?? m.groundY;
    this.anchorPlatform = null;
    if (fromY - rect.bottom > 10) {
      c.phase = 'latch_hop';
      c.elapsed = 0;
      c.duration = 0.38;
      c.startX = this.feetX;
      c.startY = fromY;
      c.latchOffsetY = clamp(rect.bottom - 8 - rect.top, 12, Math.max(12, rect.height - 4));
      c.dir = -1;
      c.lastDir = -1;
      this.pet.setVelocity(0, 0).setFacing(wallFacing).setPose('jump').setSpeed(62).setExpression('neutral');
      this._renderPosition();
      this._notifyState();
      return;
    }
    this.feetX = wallX;
    this.feetY = Math.min(this.feetY, fromY);
    c.phase = 'climb';
    c.dir = -1;
    c.lastDir = -1;
    c.offsetY = clamp(this.feetY - rect.top, 4, Math.max(8, rect.height));
    this.pet.setFacing(wallFacing).setPose('climb_edge').setSpeed(72).setVelocity(0, -120).setExpression('neutral');
    this._renderPosition();
    this._notifyState();
  }

  /**
   * 站在台上时，主动走到安全边缘并沿垂直侧边攀爬而下（至地面或下层平台）
   */
  climbDownFromPlatform(preferredSide = null, opts = {}) {
    if (this.mode !== 'platform' || !this.anchorPlatform) return false;
    const plat = this.anchorPlatform;
    const allowScroll = Boolean(opts.allowScroll);
    const rect = this.perception.getViewportRect(plat, true);
    const m = this._getMetrics();
    if (!rect) return false;

    if (allowScroll && (rect.top < 64 || rect.bottom > m.groundY - 10)) {
      const minTop = rect.height + 190 <= m.groundY ? 150 : 88;
      const desiredTop = rect.height <= m.vh - 180
        ? clamp(Math.round((m.vh - rect.height) * 0.68), minTop, Math.max(minTop, m.groundY - rect.height - 48))
        : 96;
      const scrollTargetY = Math.max(0, plat.docTop - desiredTop);
      if (this._scrollWaitTimer) clearTimeout(this._scrollWaitTimer);
      window.scrollTo({ top: scrollTargetY, behavior: 'smooth' });
      this._scrollWaitTimer = setTimeout(() => {
        this._scrollWaitTimer = null;
        this._beginClimbDown(preferredSide);
      }, 360);
      return true;
    }

    return this._beginClimbDown(preferredSide);
  }

  _beginClimbDown(preferredSide = null) {
    if (this.mode !== 'platform' || !this.anchorPlatform) return false;
    const plat = this.anchorPlatform;
    const rect = this.perception.getViewportRect(plat, true);
    const side = this._pickClimbSide(plat, rect, preferredSide, 'down');
    if (!side) return false;

    const topEdgeOffsetX = side === 'left'
      ? Math.max(4, plat.standMinOffset - 4)
      : Math.min(Math.max(4, rect.width - 4), plat.standMaxOffset + 4);

    this.mode = 'climb';
    this.anchorPlatform = null;
    this.walkingOffEdge = false;
    this._approach = null;
    this._jump = null;
    this._walkTarget = null;
    // _pendingTravel/_pendingClimb 保留：爬下是跨台行程的一段

    this._climb = {
      phase: 'step_to_edge',
      platform: plat,
      side,
      dir: 1,
      lastDir: 1,
      offsetY: clamp(16, 4, Math.max(6, rect.height - 6)),
      elapsed: 0,
      duration: 0.26,
      startX: this.feetX,
      startY: rect.top,
      latchOffsetY: clamp(16, 4, Math.max(6, rect.height - 6)),
      targetOffsetX: topEdgeOffsetX,
      holdTimer: 0,
      nextDir: 1,
    };

    const destX = rect.left + topEdgeOffsetX;
    this.facing = destX >= this.feetX ? 1 : -1;
    this.pet.setVelocity(0, 0).setFacing(this.facing).setPose('stand').setSpeed(48).setExpression('neutral');
    this._notifyState();
    return true;
  }

  /**
   * 攀爬中途停顿（dir -> 0，抓墙呼吸观望；传 durationSec > 0 时到点自动继续）
   */
  pauseClimb(durationSec = 0) {
    if (this.mode !== 'climb' || !this._climb || this._climb.phase !== 'climb') return false;
    const c = this._climb;
    if (c.dir !== 0) c.lastDir = c.dir;
    c.dir = 0;
    c.holdTimer = durationSec > 0 ? durationSec : 0;
    c.nextDir = c.lastDir;
    this.pet.setSpeed(0).setVelocity(0, 0).setPose('climb_hold');
    this._notifyState();
    return true;
  }

  /**
   * 恢复攀爬（可指定方向 -1 上 / 1 下，或沿用暂停前方向）
   */
  resumeClimb(dir = null) {
    if (this.mode !== 'climb' || !this._climb || this._climb.phase !== 'climb') return false;
    const c = this._climb;
    const nextDir = dir === 1 || dir === -1 ? dir : (c.lastDir || -1);
    c.dir = nextDir;
    c.lastDir = nextDir;
    c.holdTimer = 0;
    const wallFacing = this._getWallFacing(c.side);
    this.facing = wallFacing;
    this.pet.setFacing(wallFacing).setPose('climb_edge').setSpeed(nextDir < 0 ? 62 : 56).setVelocity(0, nextDir < 0 ? -95 : 95);
    this._notifyState();
    return true;
  }

  /**
   * 攀爬中途上下转向反悔（上爬 ↔ 下爬）
   */
  reverseClimb() {
    if (this.mode !== 'climb' || !this._climb || this._climb.phase !== 'climb') return false;
    const prev = this._climb.dir !== 0 ? this._climb.dir : (this._climb.lastDir || -1);
    return this.resumeClimb(prev < 0 ? 1 : -1);
  }

  /**
   * 表单避让或紧急取消时安全退出地面起爬准备阶段
   */
  abortClimbApproach() {
    if (this.mode === 'climb' && this._climb && this._climb.phase === 'approach_ground') {
      const m = this._getMetrics();
      this.mode = 'ground';
      this._climb = null;
      this.feetY = m.groundY;
      this.pet.setVelocity(0, 0).setSpeed(0).setPose('stand');
      this._renderPosition();
      this._notifyState();
      return true;
    }
    return false;
  }

  /**
   * 安全放弃一切在途移动（攀爬/跳跃走近/走下边缘/待滚动），回到可决策状态：
   * 在台上则留在台上，地面则原地站立，空中/墙面则自然落回地面。
   * 供大脑 transit 看门狗在移动长时间无进展时兜底，保证状态必终止。
   */
  abortTransit() {
    this._approach = null;
    this._pendingClimb = null;
    this._pendingTravel = null;
    this._walkTarget = null;
    this.walkingOffEdge = false;
    if (this._scrollWaitTimer) {
      clearTimeout(this._scrollWaitTimer);
      this._scrollWaitTimer = null;
    }
    if (this.mode === 'platform' && this.anchorPlatform) {
      this._climb = null;
      this._jump = null;
      this.pet.setVelocity(0, 0).setSpeed(0).setPose('stand');
      this._syncFromAnchorPlatform();
      this._renderPosition();
      this._notifyState();
      return this.mode;
    }
    if (this.mode === 'ground') {
      const m = this._getMetrics();
      this._climb = null;
      this._jump = null;
      this.feetX = clamp(this.feetX, m.minGroundX, m.maxGroundX);
      this.feetY = m.groundY;
      this.pet.setVelocity(0, 0).setSpeed(0).setPose('stand');
      this._renderPosition();
      this._notifyState();
      return this.mode;
    }
    // 墙上：沿墙爬下（不许松手长落）；jump/air 已在空中，自然落地
    if (this.mode === 'climb' && this._climb?.phase === 'climb') {
      this.resumeClimb(1);
      return this.mode;
    }
    this._enterAir(0, 45, true);
    return this.mode;
  }

  _handleScrollReaction() {
    const now = performance.now();
    const curY = window.scrollY || window.pageYOffset || 0;
    const dy = curY - this._lastScrollY;
    const dtSec = this._lastScrollAt > 0 ? Math.max(0.016, (now - this._lastScrollAt) / 1000) : 0.05;
    this._lastScrollY = curY;
    this._lastScrollAt = now;
    if (Math.abs(dy) < 2) return;

    // 统计 280ms 滚动窗内的累计位移与速率，区分慢速阅读与快速滑屏
    this._scrollBurstSamples = this._scrollBurstSamples.filter((s) => now - s.t <= 280);
    this._scrollBurstSamples.push({ t: now, dy });
    let burstSum = 0;
    let netBurst = 0;
    for (const s of this._scrollBurstSamples) {
      burstSum += Math.abs(s.dy);
      netBurst += s.dy;
    }
    const firstT = this._scrollBurstSamples[0]?.t ?? now;
    const spanSec = Math.max(0.05, (now - firstT) / 1000);
    const burstRate = burstSum / spanSec;
    const instRate = Math.abs(dy) / dtSec;

    const isRapid =
      (burstSum >= 240 && burstRate >= 1050) ||
      (Math.abs(dy) >= 180 && instRate >= 1200);
    if (!isRapid) return;

    const curState = typeof this.pet.getState === 'function' ? this.pet.getState() : null;
    const curPose = curState?.pose;
    if (
      this._reducedMotion ||
      this._modalYieldActive ||
      this.mode === 'drag' ||
      this.mode === 'air' ||
      this.mode === 'jump' ||
      curPose === 'cover_eyes' ||
      curPose === 'sleep' ||
      curPose === 'sleep_enter' ||
      curPose === 'drag' ||
      now < this._clickDizzyUntil ||
      now < this._scrollReactCooldownUntil
    ) {
      return;
    }

    const dir = (Math.abs(netBurst) >= 10 ? netBurst : dy) >= 0 ? 1 : -1;
    this._scrollBurstSamples = [];
    this._scrollReactActive = true;
    this._scrollReactUntil = now + 950;
    this._scrollReactCooldownUntil = now + 1200;

    if (this.mode === 'climb') {
      this.pet.setExpression('surprised');
      return;
    }

    this.cancelWalk(true);
    this._clickHop = null;
    if (this._clickWaveTimer) {
      clearTimeout(this._clickWaveTimer);
      this._clickWaveTimer = null;
    }
    if (this._clickResetTimer) {
      clearTimeout(this._clickResetTimer);
      this._clickResetTimer = null;
    }
    this.pet
      .setSpeed(0)
      .setPose('startle', { immediate: true })
      .setExpression('surprised')
      .setVelocity(0, dir > 0 ? -520 : 480);
    if (typeof this.onUserInteract === 'function') {
      try { this.onUserInteract({ phase: 'scroll_react', direction: dir }); } catch (_) {}
    }
    this._notifyState();
  }

  _resolveSpawn(m) {
    let sp = typeof this.spawn === 'function' ? this.spawn(m) : this.spawn;
    const defaultX = m.maxGroundX - Math.min(28, m.maxGroundX * 0.04);
    const leftX = m.minGroundX + Math.min(28, m.maxGroundX * 0.04);
    const centerX = clamp(Math.round(m.vw * 0.5), m.minGroundX, m.maxGroundX);

    if (sp && typeof sp === 'object' && sp.platformSelector && this.perception?.platforms?.length) {
      const plat = this.perception.platforms.find(
        (p) => p.el && typeof p.el.matches === 'function' && p.el.matches(sp.platformSelector)
      );
      const rect = plat ? this.perception.getViewportRect(plat, true) : null;
      const minTop = Math.max(sp.minHeadroom ?? 68, Math.round(m.slotH * 0.72));
      if (rect && rect.width >= 40 && rect.height >= 12 && rect.top >= minTop && rect.top <= m.groundY - 36) {
        const ratio = clamp(typeof sp.align === 'number' ? sp.align : 0.72, 0.1, 0.9);
        const offsetX = clamp(
          Math.round(lerp(plat.standMinOffset, plat.standMaxOffset, ratio)),
          plat.standMinOffset,
          plat.standMaxOffset
        );
        const candX = clamp(rect.left + offsetX, m.minGroundX, m.maxGroundX);
        const adjOffset = clamp(candX - rect.left, plat.standMinOffset, plat.standMaxOffset);
        if (!this.perception.isPointBlocked(candX, rect.top - 24, 16, 16)) {
          const pf = sp.facing === 1 || sp.facing === -1 ? sp.facing : (candX < m.vw * 0.45 ? 1 : -1);
          return { x: candX, y: rect.top, facing: pf, platform: plat, platformOffsetX: adjOffset };
        }
      }
      sp = sp.fallback ?? 'bottom-center';
    }

    let x = defaultX;
    let y = m.groundY;
    let facing = -1;

    if (typeof sp === 'string') {
      if (sp === 'bottom-left' || sp === 'left') {
        x = leftX;
        facing = 1;
      } else if (sp === 'bottom-center' || sp === 'center') {
        x = centerX;
        facing = -1;
      }
    } else if (sp && typeof sp === 'object') {
      if (sp.side === 'left') {
        x = leftX;
        facing = 1;
      } else if (sp.side === 'center') {
        x = centerX;
        facing = -1;
      } else if (sp.side === 'right') {
        x = defaultX;
        facing = -1;
      }

      if (typeof sp.x === 'number' && Number.isFinite(sp.x)) {
        x = clamp(sp.x, m.minGroundX, m.maxGroundX);
        if (sp.facing !== 1 && sp.facing !== -1) {
          facing = x < m.vw * 0.4 ? 1 : -1;
        }
      }
      if (typeof sp.y === 'number' && Number.isFinite(sp.y)) {
        y = clamp(sp.y, 48, m.groundY);
      }
      if (sp.facing === 1 || sp.facing === -1) {
        facing = sp.facing;
      }
    }

    if (this.perception && this.perception.isPointBlocked(x, y - 24, 16, 16)) {
      const candidates = [defaultX, leftX, centerX];
      const safe = candidates.find((cx) => !this.perception.isPointBlocked(cx, m.groundY - 24, 16, 16));
      x = safe ?? defaultX;
      y = m.groundY;
    }
    return { x, y, facing };
  }

  start() {
    this._refreshSlotSize();
    this._lastScrollY = window.scrollY || window.pageYOffset || 0;
    this._lastScrollAt = performance.now();
    this._scrollBurstSamples = [];
    const m = this._getMetrics();
    const initPos = this._resolveSpawn(m);
    this.feetX = initPos.x;
    this.feetY = initPos.y;
    this.facing = initPos.facing;
    if (initPos.platform) {
      this.mode = 'platform';
      this.anchorPlatform = initPos.platform;
      this.platformOffsetX = initPos.platformOffsetX;
      this._syncFromAnchorPlatform();
      this.pet.setFacing(this.facing).setPose('stand', { immediate: true }).setSpeed(0).setExpression('neutral');
      if (typeof this.pet.step === 'function') {
        for (let i = 0; i < 36; i++) this.pet.step(1 / 60);
      }
      this._renderPosition();
      this._notifyState();
    } else if (initPos.y < m.groundY - 8) {
      this.pet.setFacing(this.facing);
      if (typeof this.pet.step === 'function') {
        for (let i = 0; i < 36; i++) this.pet.step(1 / 60);
      }
      this._renderPosition();
      this._enterAir(0, 12);
    } else {
      this.pet.setFacing(this.facing).setPose('stand', { immediate: true }).setSpeed(0).setExpression('neutral');
      if (typeof this.pet.step === 'function') {
        for (let i = 0; i < 36; i++) this.pet.step(1 / 60);
      }
      this._renderPosition();
      this._notifyState();
    }

    this._unsubPerception = this.perception.onUpdate(() => this._onLayoutUpdate());
    this._syncModalOverlay();

    const onMotionChange = (e) => {
      this._reducedMotion = Boolean(e.matches);
      if (this._reducedMotion) {
        this._enterReducedMotionQuiet();
      }
    };
    if (this._motionMql) {
      if (typeof this._motionMql.addEventListener === 'function') {
        this._motionMql.addEventListener('change', onMotionChange);
      } else if (typeof this._motionMql.addListener === 'function') {
        this._motionMql.addListener(onMotionChange);
      }
    }

    const onScroll = () => {
      if (this.mode === 'platform') {
        this._syncFromAnchorPlatform();
        this._renderPosition();
      } else if (this.mode === 'climb') {
        if (this._syncFromClimb()) {
          this._renderPosition();
        }
      } else {
        this._syncBackdrop();
      }
      this._handleScrollReaction();
    };
    const onResize = () => this._onLayoutUpdate();

    const onPointerMove = (e) => {
      this._lastPointerClient = { x: e.clientX, y: e.clientY };
      if (this.mode === 'drag') {
        const now = performance.now();
        const dt = Math.max(0.008, (now - this._lastDragMouse.t) / 1000);
        const rvx = (e.clientX - this._lastDragMouse.x) / dt;
        const rvy = (e.clientY - this._lastDragMouse.y) / dt;
        this._dragVx = this._dragVx * 0.6 + rvx * 0.4;
        this._dragVy = this._dragVy * 0.6 + rvy * 0.4;
        if (Math.abs(this._dragVx) >= Math.abs(this._dragPeakVx)) this._dragPeakVx = this._dragVx;
        else this._dragPeakVx *= 0.88;
        if (Math.abs(this._dragVy) >= Math.abs(this._dragPeakVy)) this._dragPeakVy = this._dragVy;
        else this._dragPeakVy *= 0.88;
        this._lastDragMouse = { x: e.clientX, y: e.clientY, t: now };
        this.pet.setVelocity(this._dragVx, this._dragVy);

        const dx = e.clientX - this._dragStartMouse.x;
        const dy = e.clientY - this._dragStartMouse.y;
        if (Math.hypot(dx, dy) > 5) {
          if (!this._dragMoved && this._wasCoverEyesBeforeDrag) {
            this.pet.setSpeed(0).setPose('drag');
          }
          this._dragMoved = true;
        }

        const curM = this._getMetrics();
        this.feetX = this._dragStartFeet.x + dx;
        this.feetY = this._dragStartFeet.y + dy;
        this._clampDragBounds(curM);
        this._renderPosition();
        return;
      }

      const rect = this.slotEl.getBoundingClientRect();
      const cx = rect.left + rect.width * 0.5;
      const cy = rect.top + rect.height * 0.48;
      const lx = clamp(((e.clientX - cx) / 260) * 100, -100, 100);
      const ly = clamp(((e.clientY - cy) / 200) * 100, -100, 100);
      if (this._reducedMotion) {
        this.pet.setLook(lx * 0.18, ly * 0.18);
      } else {
        this.pet.setLook(lx, ly);
      }
    };

    const onPointerDown = (e) => {
      e.preventDefault();
      this._lastPointerClient = { x: e.clientX, y: e.clientY };
      const curState = typeof this.pet.getState === 'function' ? this.pet.getState() : null;
      this._wasSleepingBeforeDrag = Boolean(
        curState && (curState.pose === 'sleep' || curState.pose === 'sleep_enter')
      );
      this._wasCoverEyesBeforeDrag = Boolean(curState && curState.pose === 'cover_eyes');
      this._preDragMode = this.mode;
      this._preDragPlatform = this.anchorPlatform;
      this._preDragPlatOffset = this.platformOffsetX;
      this._clickHop = null;
      this._scrollReactActive = false;
      this._landLockUntil = 0;
      if (this._edgeRecoverTimer) {
        clearTimeout(this._edgeRecoverTimer);
        this._edgeRecoverTimer = null;
      }
      if (this._clickWaveTimer) {
        clearTimeout(this._clickWaveTimer);
        this._clickWaveTimer = null;
      }
      if (this._clickResetTimer) {
        clearTimeout(this._clickResetTimer);
        this._clickResetTimer = null;
      }

      this.mode = 'drag';
      this.anchorPlatform = null;
      this.walkingOffEdge = false;
      this._ignorePlatformsDuringFall = false;
      this._walkTarget = null;
      this._approach = null;
      this._jump = null;
      this._climb = null;
      this._pendingClimb = null;
      this._pendingTravel = null;
      this._dragMoved = false;
      this._dragVx = 0;
      this._dragVy = 0;
      this._dragPeakVx = 0;
      this._dragPeakVy = 0;

      const rect = this.slotEl.getBoundingClientRect();
      this._downZone = (e.clientY - rect.top) < rect.height * 0.42 ? 'head' : 'body';
      this.slotEl.classList.add('dragging');
      this.slotEl.setPointerCapture(e.pointerId);

      this._dragStartMouse = { x: e.clientX, y: e.clientY };
      this._dragStartFeet = { x: this.feetX, y: this.feetY };
      this._lastDragMouse = { x: e.clientX, y: e.clientY, t: performance.now() };
      if (!this._wasCoverEyesBeforeDrag) {
        this.pet.setSpeed(0).setPose('drag');
      }
      if (typeof this.onUserInteract === 'function') {
        try { this.onUserInteract({ phase: 'start', type: 'drag' }); } catch (_) {}
      }
      this._notifyState();
    };

    const finishDrag = () => {
      if (this.mode !== 'drag') return;
      this.slotEl.classList.remove('dragging');
      this.pet.setVelocity(0, 0);
      const curM = this._getMetrics();
      const now = performance.now();

      if (!this._dragMoved) {
        // 原地点击互动：先稳妥恢复点击前所在的台面或地面，绝不因点击掉下平台
        const wasSleeping = Boolean(this._wasSleepingBeforeDrag);
        const wasCoverEyes = Boolean(this._wasCoverEyesBeforeDrag);
        this._wasSleepingBeforeDrag = false;
        this._wasCoverEyesBeforeDrag = false;
        const prePlat = this._preDragMode === 'platform' && this._preDragPlatform
          ? (this.perception.getPlatformByEl(this._preDragPlatform.el) || this._preDragPlatform)
          : null;
        const preRect = prePlat ? this.perception.getViewportRect(prePlat, true) : null;
        if (prePlat && preRect && preRect.width >= 28) {
          this.mode = 'platform';
          this.anchorPlatform = prePlat;
          this.platformOffsetX = clamp(this._preDragPlatOffset, prePlat.standMinOffset, prePlat.standMaxOffset);
          this._syncFromAnchorPlatform();
        } else {
          const underPlat = this.perception.findLandingPlatform(this.feetX, this.feetY - 14, this.feetY + 18);
          if (underPlat) {
            this.mode = 'platform';
            this.anchorPlatform = underPlat.platform;
            this.platformOffsetX = clamp(this.feetX - underPlat.rect.left, underPlat.platform.standMinOffset, underPlat.platform.standMaxOffset);
            this._syncFromAnchorPlatform();
          } else {
            this.mode = 'ground';
            this.anchorPlatform = null;
            this.feetX = clamp(this.feetX, curM.minGroundX, curM.maxGroundX);
            this.feetY = curM.groundY;
          }
        }
        this._renderPosition();

        if (wasCoverEyes) {
          this._clickHop = null;
          this.pet.setSpeed(0).setPose('cover_eyes').setExpression('neutral');
        } else if (wasSleeping) {
          this._clickTimes = [];
          this._clickDizzyUntil = 0;
          this.pet.setSpeed(0).setExpression('surprised');
          if (typeof this.pet.wake === 'function') this.pet.wake();
          if (!this._reducedMotion) this.pet.triggerInteract('poke');
        } else if (this._reducedMotion) {
          // 减少动态效果模式：原地保持安静站立 + 温和微笑眨眼，绝不弹跳或剧烈晃动
          this._clickTimes = [];
          this._clickHop = null;
          this.pet.setSpeed(0).setPose('stand').setExpression('happy');
          if (typeof this.pet.triggerBlink === 'function') this.pet.triggerBlink();
          this._clickResetTimer = setTimeout(() => {
            this._clickResetTimer = null;
            if (this.mode !== 'drag') {
              this.pet.setExpression('neutral');
            }
          }, 1200);
        } else {
          this._clickTimes = this._clickTimes.filter((t) => now - t <= 2200);
          this._clickTimes.push(now);

          if (now < this._clickDizzyUntil) {
            // 已处于连点上限晕眩恢复期：仅微幅互动提示并续期恢复定时器，绝不叠加抽搐
            this.pet.setSpeed(0).setPose('sit').setExpression('dizzy');
            this._clickResetTimer = setTimeout(() => {
              this._clickResetTimer = null;
              if (this.mode !== 'drag') {
                this.pet.setSpeed(0).setPose('stand').setExpression('neutral');
                this._notifyState();
              }
            }, Math.max(120, this._clickDizzyUntil - now + 40));
          } else if (this._clickTimes.length >= 5) {
            this._clickTimes = [];
            this._clickHop = null;
            this._clickDizzyUntil = now + 1700;
            this.pet.setSpeed(0).setPose('sit').setExpression('dizzy');
            if (!this.pet.activeInteract) this.pet.triggerInteract('poke');
            this._clickResetTimer = setTimeout(() => {
              this._clickResetTimer = null;
              if (this.mode !== 'drag') {
                this.pet.setSpeed(0).setPose('stand').setExpression('neutral');
                this._notifyState();
              }
            }, 1720);
          } else {
            // 亲和回应：面向访客侧轻转、安全范围内微微靠近一两步，接着开心跳跃 + 持续招手致意后自然回稳
            const ptrX = this._lastPointerClient?.x ?? this._dragStartMouse.x;
            const dxPtr = ptrX - this.feetX;
            const targetFacing = Math.abs(dxPtr) > 5 ? (dxPtr >= 0 ? 1 : -1) : this.facing;
            const stepDist = Math.abs(dxPtr) > 5 ? clamp(Math.abs(dxPtr) * 0.7 + 10, 12, 26) : 16;

            let stepMode = 'ground';
            let startPos = this.feetX;
            let targetPos = this.feetX;
            if (this.mode === 'platform' && this.anchorPlatform) {
              stepMode = 'platform';
              startPos = this.platformOffsetX;
              const pRect = this.perception.getViewportRect(this.anchorPlatform, true);
              const candOffset = clamp(
                this.platformOffsetX + targetFacing * stepDist,
                this.anchorPlatform.standMinOffset,
                this.anchorPlatform.standMaxOffset
              );
              const candX = pRect ? pRect.left + candOffset : this.feetX;
              if (
                pRect &&
                candX >= curM.minGroundX &&
                candX <= curM.maxGroundX &&
                !this.perception.isPointBlocked(candX, pRect.top - 24, 16, 16)
              ) {
                targetPos = candOffset;
              } else {
                targetPos = this.platformOffsetX;
              }
            } else {
              const candX = clamp(this.feetX + targetFacing * stepDist, curM.minGroundX, curM.maxGroundX);
              if (
                !this.perception.isPointBlocked(candX, curM.groundY - 24, 16, 16) &&
                !this.perception.isHorizontalSegmentBlocked(this.feetX, candX, curM.groundY, 14, 16)
              ) {
                targetPos = candX;
              }
            }

            this.facing = targetFacing;
            this.pet
              .setFacing(this.facing)
              .setSpeed(0)
              .setPose('happy_hop', { immediate: true })
              .setExpression('happy')
              .setLook(clamp(dxPtr * 1.4, -45, 45), -24);
            if (!this.pet.activeInteract) {
              this.pet.triggerInteract(this._downZone === 'head' ? 'pet' : 'poke');
            }
            this._clickHop = {
              elapsed: 0,
              duration: 0.42,
              height: 22,
              stepMode,
              startPos,
              targetPos,
            };
            this._clickWaveTimer = setTimeout(() => {
              this._clickWaveTimer = null;
              const st = typeof this.pet.getState === 'function' ? this.pet.getState() : null;
              if (
                this.mode !== 'drag' &&
                !this._scrollReactActive &&
                st?.pose !== 'cover_eyes' &&
                performance.now() >= this._clickDizzyUntil
              ) {
                this.pet.setSpeed(0).setPose('wave').setExpression('happy').setLook(0, -18);
                this._notifyState();
              }
            }, 520);
            this._clickResetTimer = setTimeout(() => {
              this._clickResetTimer = null;
              const st = typeof this.pet.getState === 'function' ? this.pet.getState() : null;
              if (
                this.mode !== 'drag' &&
                !this._scrollReactActive &&
                st?.pose !== 'cover_eyes' &&
                performance.now() >= this._clickDizzyUntil
              ) {
                this.pet.setSpeed(0).setPose('stand').setExpression('neutral').setLook(0, 0);
                this._notifyState();
              }
            }, 2750);
          }
        }
        this._idleMode = 'stand';
        this._modeTimer = 2.6;
        if (typeof this.onUserInteract === 'function') {
          try { this.onUserInteract({ phase: 'end', type: 'click', wasSleeping, wasCoverEyes }); } catch (_) {}
        }
        this._notifyState();
        return;
      }
      this._wasSleepingBeforeDrag = false;
      this._wasCoverEyesBeforeDrag = false;
      this._clickTimes = [];

      const recentRelease = now - this._lastDragMouse.t < 110;
      const rawVx = Math.abs(this._dragVx) >= 40 ? this._dragVx : (recentRelease ? this._dragPeakVx * 0.72 : 0);
      const rawVy = Math.abs(this._dragVy) >= 40 ? this._dragVy : (recentRelease ? this._dragPeakVy * 0.72 : 0);
      const throwVx = clamp(rawVx * 0.36, -430, 430);
      const throwVy = clamp(rawVy * 0.32, -520, 480);

      if (this._reducedMotion) {
        this.mode = 'ground';
        this.anchorPlatform = null;
        this.feetX = clamp(this.feetX, curM.minGroundX, curM.maxGroundX);
        this.feetY = curM.groundY;
        this.pet.setVelocity(0, 0).setSpeed(0).setPose('stand').setExpression('neutral');
        this._renderPosition();
        this._notifyState();
      } else if (this.feetY < curM.groundY - 8 || throwVy < -70) {
        this._enterAir(throwVx, throwVy);
      } else {
        this._landOnGround(Math.max(360, Math.abs(throwVx) * 0.85, throwVy));
      }
      if (typeof this.onUserInteract === 'function') {
        try { this.onUserInteract({ phase: 'end', type: 'drag' }); } catch (_) {}
      }
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onResize, { passive: true });
    window.addEventListener('pointermove', onPointerMove);
    this.slotEl.addEventListener('pointerdown', onPointerDown);
    this.slotEl.addEventListener('pointerup', finishDrag);
    this.slotEl.addEventListener('pointercancel', finishDrag);

    this._bound = [
      () => window.removeEventListener('scroll', onScroll),
      () => window.removeEventListener('resize', onResize),
      () => window.removeEventListener('pointermove', onPointerMove),
      () => this.slotEl.removeEventListener('pointerdown', onPointerDown),
      () => this.slotEl.removeEventListener('pointerup', finishDrag),
      () => this.slotEl.removeEventListener('pointercancel', finishDrag),
      () => {
        if (this._motionMql) {
          if (typeof this._motionMql.removeEventListener === 'function') this._motionMql.removeEventListener('change', onMotionChange);
          else if (typeof this._motionMql.removeListener === 'function') this._motionMql.removeListener(onMotionChange);
        }
      },
    ];

    const scheduleBlink = () => {
      this._blinkTimer = setTimeout(() => {
        if (this.mode !== 'drag' && this.mode !== 'air' && this.mode !== 'jump' && !this.pet.getTelemetry().eyesSuppressed) {
          if (Math.random() < 0.2) this.pet.triggerDoubleBlink();
          else this.pet.triggerBlink();
        }
        scheduleBlink();
      }, 2400 + Math.random() * 3400);
    };
    scheduleBlink();

    this._lastTs = performance.now();
    const tick = (now) => {
      const dt = Math.min((now - this._lastTs) / 1000, 0.05);
      this._lastTs = now;
      this._step(dt);
      this._raf = requestAnimationFrame(tick);
    };
    this._raf = requestAnimationFrame(tick);
    return this;
  }

  _stepClimb(dt, m) {
    const c = this._climb;
    if (!c) return;
    const plat = this.perception.getPlatformByEl(c.platform.el) || c.platform;
    if (!this.perception.isClimbablePlatform(plat, c.side)) {
      this._enterAir(0, 12);
      return;
    }
    c.platform = plat;
    const rect = this.perception.getViewportRect(plat, true);
    if (!rect || rect.width < 28) {
      this._enterAir(0, 12);
      return;
    }

    const wallX = this._getWallFeetX(rect, c.side);
    const wallFacing = this._getWallFacing(c.side);

    if (c.phase === 'approach_ground') {
      // 与 _pickClimbSide 同一可达界：布局变化把墙面推出地面可达范围时
      // 立即放弃（行走钳制使目标不可达，继续走只会原地卡死）
      if (wallX < m.minGroundX - 6 || wallX > m.maxGroundX + 6 || this.perception.isHorizontalSegmentBlocked(this.feetX, wallX, m.groundY, 12, 16)) {
        this.mode = 'ground';
        this._climb = null;
        this.pet.setVelocity(0, 0).setSpeed(0).setPose('stand');
        this._notifyState();
        return;
      }
      const diff = wallX - this.feetX;
      if (Math.abs(diff) <= 6) {
        this.feetX = wallX;
        this._startLatchHopOrClimb(rect, m);
        return;
      }
      this.facing = diff >= 0 ? 1 : -1;
      this.pet.setFacing(this.facing).setPose('stand').setSpeed(76);
      const step = this.facing * 98 * dt;
      if (Math.abs(step) >= Math.abs(diff)) {
        this.feetX = wallX;
        this._startLatchHopOrClimb(rect, m);
      } else {
        this.feetX = clamp(this.feetX + step, m.minGroundX, m.maxGroundX);
        this.feetY = m.groundY;
        this._renderPosition();
      }
      return;
    }

    if (c.phase === 'approach_platform') {
      const diff = c.destX - this.feetX;
      this.feetY = c.fromTop;
      if (Math.abs(diff) <= 6) {
        this.feetX = c.destX;
        this._startLatchHopOrClimb(rect, m);
        return;
      }
      this.facing = diff >= 0 ? 1 : -1;
      this.pet.setFacing(this.facing).setPose('stand').setSpeed(76);
      const step = this.facing * 98 * dt;
      this.feetX = Math.abs(step) >= Math.abs(diff) ? c.destX : this.feetX + step;
      this._renderPosition();
      return;
    }

    if (c.phase === 'latch_hop') {
      c.elapsed += dt;
      const u = clamp(c.elapsed / Math.max(0.16, c.duration), 0, 1);
      const endY = Math.min(m.groundY, rect.top + c.latchOffsetY);
      const topY = Math.min(c.startY, endY) - 24;
      const ctrlY = 2 * topY - 0.5 * (c.startY + endY);
      this.feetX = lerp(c.startX, wallX, u);
      this.feetY = (1 - u) * (1 - u) * c.startY + 2 * (1 - u) * u * ctrlY + u * u * endY;
      this._renderPosition();

      if (u >= 1) {
        c.phase = 'climb';
        c.dir = -1;
        c.lastDir = -1;
        c.offsetY = clamp(endY - rect.top, 8, Math.max(12, rect.height - 4));
        this.facing = wallFacing;
        this.feetX = wallX;
        this.feetY = endY;
        this.pet.setFacing(wallFacing).setPose('climb_edge').setSpeed(62).setVelocity(0, -95).setExpression('neutral');
        this._renderPosition();
        this._notifyState();
      }
      return;
    }

    if (c.phase === 'step_to_edge') {
      const destX = rect.left + clamp(c.targetOffsetX, 2, Math.max(2, rect.width - 2));
      const diff = destX - this.feetX;
      if (Math.abs(diff) <= 5) {
        this.feetX = destX;
        this.feetY = rect.top;
        c.phase = 'descend_latch';
        c.elapsed = 0;
        c.duration = 0.26;
        this.facing = wallFacing;
        this.pet.setFacing(wallFacing).setPose('climb_hold').setSpeed(0).setVelocity(0, 0).setExpression('neutral');
        this._renderPosition();
        this._notifyState();
        return;
      }
      this.facing = diff >= 0 ? 1 : -1;
      this.pet.setFacing(this.facing).setPose('stand').setSpeed(48);
      const step = this.facing * 62 * dt;
      this.feetX = Math.abs(step) >= Math.abs(diff) ? destX : this.feetX + step;
      this.feetY = rect.top;
      this._renderPosition();
      return;
    }

    if (c.phase === 'descend_latch') {
      c.elapsed += dt;
      const u = clamp(c.elapsed / Math.max(0.16, c.duration), 0, 1);
      const ease = 1 - Math.pow(1 - u, 2);
      const topX = rect.left + clamp(c.targetOffsetX, 2, Math.max(2, rect.width - 2));
      this.feetX = lerp(topX, wallX, ease);
      this.feetY = rect.top + lerp(0, c.latchOffsetY, ease);
      this._renderPosition();

      if (u >= 1) {
        if (this.feetY >= m.groundY) {
          this.feetX = wallX;
          this._landOnGround(80);
          return;
        }
        c.phase = 'climb';
        c.dir = 1;
        c.lastDir = 1;
        c.offsetY = c.latchOffsetY;
        this.facing = wallFacing;
        this.pet.setFacing(wallFacing).setPose('climb_edge').setSpeed(56).setVelocity(0, 95);
        this._renderPosition();
        this._notifyState();
      }
      return;
    }

    if (c.phase === 'climb') {
      if (c.dir === 0) {
        if (c.holdTimer > 0) {
          c.holdTimer -= dt;
          if (c.holdTimer <= 0) {
            this.resumeClimb(c.nextDir || c.lastDir);
          }
        }
        if (this._syncFromClimb()) this._renderPosition();
        return;
      }

      if (c.dir < 0) {
        c.offsetY -= 178 * dt;
        if (c.offsetY <= 4) {
          c.phase = 'crest';
          c.elapsed = 0;
          c.duration = 0.40;
          c.offsetY = 4;
          this.feetX = wallX;
          this.feetY = rect.top + 4;
          this.pet.setVelocity(0, 0).setSpeed(0).setFacing(wallFacing).setPose('climb_crest').setExpression('happy');
          this._renderPosition();
          this._notifyState();
          return;
        }
        if (this._syncFromClimb()) this._renderPosition();
        return;
      }

      c.offsetY += 168 * dt;
      const nextY = rect.top + c.offsetY;
      if (nextY >= m.groundY) {
        this.feetX = wallX;
        this._landOnGround(90);
        return;
      }
      if (c.offsetY >= rect.height - 4) {
        // Bottom of the visible wall: let go and drop honestly
        // instead of climbing the wall's invisible extension.
        this.feetX = wallX;
        this.feetY = rect.bottom - 4;
        this._enterAir(c.side === 'left' ? -30 : 30, 40, false, plat.id);
        return;
      }
      if (this._syncFromClimb()) this._renderPosition();
      return;
    }

    if (c.phase === 'crest') {
      c.elapsed += dt;
      const u = clamp(c.elapsed / Math.max(0.2, c.duration), 0, 1);
      const ease = 1 - Math.pow(1 - u, 2);
      const endX = rect.left + clamp(c.targetOffsetX, plat.standMinOffset, plat.standMaxOffset);
      this.feetX = lerp(wallX, endX, ease);
      this.feetY = lerp(rect.top + 4, rect.top, ease) - Math.sin(u * Math.PI) * 10;
      this._renderPosition();

      if (u >= 1) {
        this._landOnPlatform(plat, rect, endX, 80);
      }
    }
  }

  _step(dt) {
    const m = this._getMetrics();

    if (this._scrollReactActive && performance.now() >= this._scrollReactUntil) {
      this._scrollReactActive = false;
      const curState = typeof this.pet.getState === 'function' ? this.pet.getState() : null;
      const p = curState?.pose;
      if (
        this.mode !== 'drag' &&
        p !== 'cover_eyes' &&
        p !== 'sleep' &&
        p !== 'sleep_enter' &&
        performance.now() >= this._clickDizzyUntil
      ) {
        this.pet.setVelocity(0, 0).setExpression('neutral');
        if (p === 'startle' || p === 'land') {
          this.pet.setPose('stand');
        }
        this._notifyState();
      }
    }

    if (this.mode === 'jump' && this._jump) {
      const j = this._jump;
      j.elapsed += dt;
      const targetRect = this.perception.getViewportRect(j.targetPlatform, true);
      if (!targetRect) {
        this._enterAir(0, 10);
        return;
      }

      const endX = targetRect.left + clamp(j.targetOffsetX, j.targetPlatform.standMinOffset, j.targetPlatform.standMaxOffset);
      const endY = targetRect.top;

      if (j.elapsed < j.crouchDur) {
        this.pet.setVelocity(0, 0);
        this._renderPosition();
        return;
      }

      const airDur = Math.max(0.25, j.duration - j.crouchDur);
      const u = clamp((j.elapsed - j.crouchDur) / airDur, 0, 1);
      const topPointY = Math.min(j.startY, endY) - j.peakLift;
      const controlY = 2 * topPointY - 0.5 * (j.startY + endY);

      const vx = (endX - j.startX) / airDur;
      const dYdU = 2 * (1 - u) * (controlY - j.startY) + 2 * u * (endY - controlY);
      const vy = dYdU / airDur;
      this.pet.setVelocity(vx, vy);
      if (j.elapsed >= 0.72 && u < 0.94 && this.pet.getState?.().pose !== 'fall') {
        this.pet.setPose('fall');
      }

      this.feetX = lerp(j.startX, endX, u);
      this.feetY = (1 - u) * (1 - u) * j.startY + 2 * (1 - u) * u * controlY + u * u * endY;
      this._renderPosition();

      if (u >= 1) {
        this._landOnPlatform(j.targetPlatform, targetRect, endX, 240);
      }
      return;
    }

    if (this._clickHop) {
      const ch = this._clickHop;
      ch.elapsed += dt;
      const u = clamp(ch.elapsed / ch.duration, 0, 1);
      const lift = Math.sin(u * Math.PI) * ch.height;
      if (typeof ch.startPos === 'number' && typeof ch.targetPos === 'number') {
        const curPos = lerp(ch.startPos, ch.targetPos, u);
        if (ch.stepMode === 'platform' && this.mode === 'platform' && this.anchorPlatform) {
          this.platformOffsetX = curPos;
        } else {
          this.feetX = curPos;
        }
        const vx = (ch.targetPos - ch.startPos) / ch.duration;
        const vy = -Math.cos(u * Math.PI) * ch.height * (Math.PI / ch.duration);
        this.pet.setVelocity(vx * 0.45, vy * 0.35);
      }
      if (this.mode === 'platform' && this.anchorPlatform) {
        this._syncFromAnchorPlatform();
        this.feetY -= lift;
      } else {
        this.feetY = m.groundY - lift;
      }
      this._renderPosition();
      if (u >= 1) {
        this._clickHop = null;
        if (this.mode === 'platform' && this.anchorPlatform) {
          this._syncFromAnchorPlatform();
        } else {
          this.feetX = clamp(this.feetX, m.minGroundX, m.maxGroundX);
          this.feetY = m.groundY;
        }
        this._renderPosition();
        this.pet.setVelocity(0, 0).setSpeed(0).triggerLand(26);
        this._landLockUntil = performance.now() + 260;
        this._notifyState();
      }
      return;
    }

    if (this.mode === 'air') {
      const prevY = this.feetY;
      this._vy = Math.min(1150, this._vy + 1550 * dt);
      let nextY = prevY + this._vy * dt;
      const nextX = clamp(this.feetX + this._vx * dt, m.minGroundX, m.maxGroundX);
      if (nextX <= m.minGroundX || nextX >= m.maxGroundX) {
        this._vx = 0;
      }
      this.feetX = nextX;
      this._vx *= Math.pow(0.28, dt);

      if (nextY < m.airMinY) {
        nextY = m.airMinY;
        if (this._vy < 0) this._vy = 0;
      }

      if (this._vy > 0 && !this._ignorePlatformsDuringFall) {
        const hit = this.perception.findLandingPlatform(this.feetX, prevY, nextY, 6, this._ignorePlatformId);
        if (hit) {
          this._ignorePlatformId = null;
          this._landOnPlatform(hit.platform, hit.rect, this.feetX, this._vy);
          return;
        }
      }

      if (nextY >= m.groundY) {
        this._ignorePlatformsDuringFall = false;
        this._ignorePlatformId = null;
        this._landOnGround(this._vy);
        return;
      }

      this.feetY = nextY;
      this.pet.setVelocity(this._vx * 0.45, Math.min(this._vy, 900));
      this._renderPosition();
      return;
    }

    if (this.mode === 'climb' && this._climb) {
      this._stepClimb(dt, m);
      return;
    }

    if (this.mode === 'drag') {
      this._clampDragBounds(m);
      this._renderPosition();
      return;
    }

    // 平台走近目标准备起跳
    if (this._approach) {
      const ap = this._approach;
      const dx = ap.takeoffX - this.feetX;
      if (Math.abs(dx) <= 10) {
        this._approach = null;
        if (!this._launchJump(ap.platform, ap.targetOffsetX)) {
          // 目标在走近途中移远/升高：重新路由（走/爬/下降），不长跳
          this.goToPlatform(ap.platform, { allowScroll: false, allowOffscreen: true });
        }
        return;
      }
      this.facing = dx >= 0 ? 1 : -1;
      const speed = Math.abs(dx) > 160 ? 88 : 76;
      this.pet.setFacing(this.facing).setPose('stand').setSpeed(speed);
      const stepX = this.facing * (speed * 1.3) * dt;
      if (this.mode === 'platform' && this.anchorPlatform) {
        this.platformOffsetX += stepX;
        this._syncFromAnchorPlatform();
      } else {
        this.feetX = clamp(this.feetX + stepX, m.minGroundX, m.maxGroundX);
        this.feetY = m.groundY;
      }
      this._renderPosition();
      return;
    }

    if (this.mode === 'platform' && this.anchorPlatform) {
      const rect = this.perception.getViewportRect(this.anchorPlatform, true);
      if (!rect || rect.width < 28) {
        this._enterAir(0, 12);
        return;
      }

      if (this.walkingOffEdge) {
        const spd = this.pet.getState().speed || 46;
        this.platformOffsetX += this.walkOffDir * spd * 1.35 * dt;
        this.feetX = rect.left + this.platformOffsetX;
        this.feetY = rect.top;
        this._renderPosition();

        // 双脚完全走出平台左/右边缘后立即断开支撑进入自由落体（排除刚走出的同一平台防挂边）
        if (this.platformOffsetX < -8 || this.platformOffsetX > rect.width + 8) {
          const leftId = this.anchorPlatform ? this.anchorPlatform.id : null;
          this._enterAir(this.walkOffDir * 95, 22, false, leftId);
        }
        return;
      }

      if (this._walkTarget && this._walkTarget.type === 'platform') {
        const wt = this._walkTarget;
        const diff = wt.target - this.platformOffsetX;
        if (Math.abs(diff) <= 4) {
          this.platformOffsetX = wt.target;
          this._walkTarget = null;
          this.pet.setSpeed(0).setPose(this._walkPose());
        } else {
          this.facing = diff >= 0 ? 1 : -1;
          this.pet.setFacing(this.facing).setPose(this._walkPose()).setSpeed(wt.speed);
          const step = this.facing * wt.speed * 1.25 * dt;
          if (Math.abs(step) >= Math.abs(diff)) {
            this.platformOffsetX = wt.target;
            this._walkTarget = null;
            this.pet.setSpeed(0).setPose(this._walkPose());
          } else {
            this.platformOffsetX += step;
          }
        }
        this._syncFromAnchorPlatform();
        this._renderPosition();
        return;
      }

      if (!this._reducedMotion && this.autoPatrol) {
        this._modeTimer -= dt;
        if (this._modeTimer <= 0) {
          if (this._idleMode === 'walk') {
            this._idleMode = 'stand';
            this._modeTimer = 2.6 + Math.random() * 2.4;
            this.pet.setPose('stand').setSpeed(0);
          } else {
            const span = this.anchorPlatform.standMaxOffset - this.anchorPlatform.standMinOffset;
            if (span > 24) {
              this._idleMode = 'walk';
              this._modeTimer = 1.6 + Math.random() * 1.8;
              this.facing =
                this.platformOffsetX <= this.anchorPlatform.standMinOffset + 10
                  ? 1
                  : this.platformOffsetX >= this.anchorPlatform.standMaxOffset - 10
                    ? -1
                    : Math.random() < 0.5 ? -1 : 1;
              this.pet.setFacing(this.facing).setPose('stand').setSpeed(30);
            } else {
              this._modeTimer = 3.0;
            }
          }
        }

        if (this._idleMode === 'walk') {
          const spd = this.pet.getState().speed;
          this.platformOffsetX += this.facing * spd * 1.25 * dt;
          if (this.platformOffsetX >= this.anchorPlatform.standMaxOffset) {
            this.platformOffsetX = this.anchorPlatform.standMaxOffset;
            this.facing = -1;
            this.pet.setFacing(-1);
          } else if (this.platformOffsetX <= this.anchorPlatform.standMinOffset) {
            this.platformOffsetX = this.anchorPlatform.standMinOffset;
            this.facing = 1;
            this.pet.setFacing(1);
          }
        }
      }

      this._syncFromAnchorPlatform();
      this._renderPosition();
      return;
    }

    // 地面行走目标或常规地面巡逻
    this.feetY = m.groundY;
    if (this._walkTarget && this._walkTarget.type === 'ground') {
      const wt = this._walkTarget;
      const diff = wt.target - this.feetX;
      if (Math.abs(diff) <= 5) {
        this.feetX = wt.target;
        this._walkTarget = null;
        this.pet.setSpeed(0).setPose(this._walkPose());
      } else {
        this.facing = diff >= 0 ? 1 : -1;
        this.pet.setFacing(this.facing).setPose(this._walkPose()).setSpeed(wt.speed);
        const step = this.facing * wt.speed * 1.25 * dt;
        if (Math.abs(step) >= Math.abs(diff)) {
          this.feetX = wt.target;
          this._walkTarget = null;
          this.pet.setSpeed(0).setPose(this._walkPose());
        } else {
          this.feetX += step;
        }
      }
      this._renderPosition();
      return;
    }

    if (!this._reducedMotion && this.autoPatrol) {
      const rightZoneMin = Math.max(m.minGroundX, m.maxGroundX - Math.min(340, m.maxGroundX * 0.45));
      this._modeTimer -= dt;
      if (this._modeTimer <= 0) {
        if (this._idleMode === 'walk') {
          this._idleMode = 'stand';
          this._modeTimer = 3.2 + Math.random() * 2.8;
          this.pet.setPose('stand').setSpeed(0).setExpression('neutral');
        } else {
          this._idleMode = 'walk';
          this._modeTimer = 2.2 + Math.random() * 2.0;
          this.facing = this.feetX <= rightZoneMin + 24 ? 1 : this.feetX >= m.maxGroundX - 18 ? -1 : Math.random() < 0.5 ? -1 : 1;
          const speed = 34 + Math.round(Math.random() * 14);
          this.pet.setFacing(this.facing).setPose('stand').setSpeed(speed).setExpression('neutral');
        }
      }

      if (this._idleMode === 'walk') {
        const speed = this.pet.getState().speed;
        this.feetX += this.facing * speed * 1.25 * dt;
        if (this.feetX >= m.maxGroundX) {
          this.feetX = m.maxGroundX;
          this.facing = -1;
          this.pet.setFacing(-1);
        } else if (this.feetX <= rightZoneMin) {
          this.feetX = rightZoneMin;
          this.facing = 1;
          this.pet.setFacing(1);
        }
        this._renderPosition();
      }
    }
  }

  destroy() {
    if (this._modalYieldActive && this.slotEl) {
      const stage = this.slotEl.parentElement;
      if (stage) stage.style.zIndex = this._savedStageZ;
      this.slotEl.style.opacity = this._savedSlotOpacity;
      this.slotEl.style.pointerEvents = this._savedSlotPointer;
      this._modalYieldActive = false;
    }
    if (this._raf) cancelAnimationFrame(this._raf);
    if (this._blinkTimer) clearTimeout(this._blinkTimer);
    if (this._scrollWaitTimer) clearTimeout(this._scrollWaitTimer);
    if (this._clickWaveTimer) clearTimeout(this._clickWaveTimer);
    if (this._clickResetTimer) clearTimeout(this._clickResetTimer);
    if (this._edgeRecoverTimer) clearTimeout(this._edgeRecoverTimer);
    if (this._unsubPerception) this._unsubPerception();
    for (const off of this._bound) off();
    this._bound = [];
  }
}

// ===== packages/core/src/pixel-walker.js =====
/**
 * Pawge Pixel Walker — Pixel 宠物的诚实平台物理行走 / 爬墙 / 短跳 / 拖拽 / 滚屏受惊控制器
 * 消费 PagePerception 平台与禁区数据，通过纯木偶 PixelPuppetActor API 驱动绘制，零大脑决策逻辑。
 */
const pwClamp = (v, a, b) => Math.max(a, Math.min(b, v));
const pwInsetOf = (w, maxPad = 44) => Math.min(maxPad, Math.max(8, w * 0.28));

class PixelWalker {
  constructor({
    pet,
    petPack,
    perception,
    onStateChange = null,
    onUserInteract = null,
    spawnSelector = null,
  }) {
    this.pet = pet; // PixelPuppetActor
    this.petPack = petPack;
    this.perception = perception;
    this.onStateChange = typeof onStateChange === 'function' ? onStateChange : null;
    this.onUserInteract = typeof onUserInteract === 'function' ? onUserInteract : null;
    this.spawnSelector = spawnSelector || null;

    this.mode = 'platform'; // 'ground' | 'platform' | 'climb' | 'drag' | 'air' | 'jump'
    this.anchorPlatform = null;
    this.platformOffsetX = 0;
    this.walkingOffEdge = false;
    this.walkOffDir = 1;

    this.feetX = 320;
    this.feetY = 240;
    this.facing = -1;
    this.groundY = 240;

    this._vx = 0;
    this._vy = 0;
    this._gait = 0;
    this._state = 'idle'; // 'idle' | 'turn' | 'walk' | 'crouch' | 'jump' | 'fall' | 'climb' | 'drag'
    this._t = 0;
    this._dur = 0;
    this._fromX = 0;
    this._fromY = 0;
    this._toX = 0;
    this._toY = 0;
    this._targetX = 0;
    this._walkV = 0;
    this._turnT = 0;
    this._turnTo = null;
    this._legAfter = null;
    this._pendingJump = null;
    this._jumpAfter = null;
    this._jumpPlat = null;
    this._jumpH = 60;
    this._climbPlat = null;
    this._climbPhase = null;
    this._climbDir = 0;
    this._climbSide = null;
    this._fallFromY = null;
    this._route = null; // { dest, destX, onArrive }
    this._routeResumeAt = 0;
    this._landLockUntil = 0;
    this._walkPoseOverride = null;
    this._drag = null;
    this._hoverPetLastAt = 0;
    this._pokeTimes = [];
    this._lastStateKey = '';

    this._motionMql = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)')
      : null;
    this._reducedMotion = Boolean(this._motionMql && this._motionMql.matches);
    this._abort = typeof AbortController !== 'undefined' ? new AbortController() : null;
    this._raf = 0;
    this._lastNow = typeof performance !== 'undefined' ? performance.now() : 0;
    this._destroyed = false;
  }

  _platforms() {
    if (!this.perception || !Array.isArray(this.perception.platforms)) return [];
    const sx = typeof window !== 'undefined' ? (window.scrollX || 0) : 0;
    const sy = typeof window !== 'undefined' ? (window.scrollY || 0) : 0;
    const out = [];
    for (const p of this.perception.platforms) {
      if (!p || !p.el || !p.el.isConnected || p.width < 52 || p.height < 16) continue;
      const r = p.isFixed ? this.perception.getViewportRect(p, true) : null;
      out.push({
        id: p.id,
        kind: p.kind,
        kindLabel: p.kindLabel,
        el: p.el,
        x: r ? r.left + sx : p.docLeft,
        y: r ? r.top + sy : p.docTop,
        w: r ? r.width : p.width,
        h: r ? r.height : p.height,
        climbLeft: p.climbLeft,
        climbRight: p.climbRight,
        surface: p.surface,
        materialGuess: p.materialGuess,
        standMinOffset: p.standMinOffset,
        standMaxOffset: p.standMaxOffset,
        _raw: p,
      });
    }
    return out;
  }

  _freshPlat(plat) {
    if (!plat) return null;
    const targetEl = plat.el || plat;
    return this._platforms().find((q) => q.el === targetEl) || null;
  }

  _visibleWalls(dest) {
    const walls = [];
    if (dest.climbLeft) walls.push(dest.x - 16);
    if (dest.climbRight) walls.push(dest.x + dest.w + 16);
    return walls;
  }

  _legFeasible(a, b) {
    if (a.el === b.el) return true;
    const overlap = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
    if (b.y > a.y + 46) return overlap > -140;
    if (b.y < a.y - 46) {
      const spanGap = Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w));
      if (a.y - b.y <= 165 && spanGap <= 165) return true;
      if (a.y - (b.y + b.h) > 165) return false;
      return this._visibleWalls(b).some((w) => w >= a.x - 175 && w <= a.x + a.w + 175);
    }
    const gap = Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w));
    return gap <= 165;
  }

  _nextPerch(cur, dest) {
    if (!cur || !dest) return null;
    if (cur.el === dest.el) return dest;
    const plats = this._platforms();
    const byEl = new Map(plats.map((q) => [q.el, q]));
    const prev = new Map([[cur.el, null]]);
    const queue = [cur];
    while (queue.length) {
      const a = queue.shift();
      if (a.el === dest.el) break;
      for (const b of plats) {
        if (!prev.has(b.el) && this._legFeasible(a, b)) {
          prev.set(b.el, a.el);
          queue.push(b);
        }
      }
    }
    if (!prev.has(dest.el)) return null;
    let node = dest.el;
    while (prev.get(node) && prev.get(node) !== cur.el) node = prev.get(node);
    return byEl.get(node) || dest;
  }

  getMetrics() {
    const vw = typeof window !== 'undefined' ? (window.innerWidth || 1280) : 1280;
    const vh = typeof window !== 'undefined' ? (window.innerHeight || 820) : 820;
    const sx = typeof window !== 'undefined' ? (window.scrollX || 0) : 0;
    const sy = typeof window !== 'undefined' ? (window.scrollY || 0) : 0;
    return {
      vw,
      vh,
      scrollX: sx,
      scrollY: sy,
      minGroundX: sx + 56,
      maxGroundX: sx + vw - 56,
      groundY: sy + vh - 24,
    };
  }

  /**
   * 供 BehaviourBrain 检查目前在视口内当前平台（在像素模式中 feetX/feetY 为文档坐标，转换为视口坐标）
   */
  getViewportFeet() {
    const sx = typeof window !== 'undefined' ? (window.scrollX || 0) : 0;
    const sy = typeof window !== 'undefined' ? (window.scrollY || 0) : 0;
    return { x: this.feetX - sx, y: this.feetY - sy };
  }

  getSnapshot() {
    return {
      mode: this.mode,
      feetX: Math.round(this.feetX),
      feetY: Math.round(this.feetY),
      x: Math.round(this.feetX),
      y: Math.round(this.feetY),
      dir: this.facing,
      platformId: this.anchorPlatform ? this.anchorPlatform.id : (this._climbPlat ? this._climbPlat.id : null),
      platformKind: this.anchorPlatform ? this.anchorPlatform.kind : (this._climbPlat ? this._climbPlat.kind : null),
      platformLabel: this.anchorPlatform ? this.anchorPlatform.kindLabel : (this._climbPlat ? this._climbPlat.kindLabel : null),
      platformEl: this.anchorPlatform ? this.anchorPlatform.el : null,
      walkingOffEdge: this.walkingOffEdge,
      climbPhase: this._climbPhase,
      climbDir: this._climbDir,
      climbSide: this._climbSide,
    };
  }

  isLanding() {
    return (typeof performance !== 'undefined' ? performance.now() : 0) < this._landLockUntil;
  }

  isBusy() {
    return (
      this.mode === 'drag'
      || this.mode === 'air'
      || this.mode === 'jump'
      || this.mode === 'climb'
      || Boolean(this._route)
      || this._state === 'turn'
      || this._state === 'crouch'
      || this.isLanding()
    );
  }

  // ---- 统一 LocomotionAdapter 公共契约（与 PageWalker 对齐，供 BehaviourBrain 调用）----

  isPlatformOnly() {
    return true;
  }

  hasWalkTarget() {
    return this._state === 'walk' || this._state === 'turn';
  }

  hasPendingTransit() {
    return Boolean(this._route || this._legAfter || this._pendingJump || this.walkingOffEdge);
  }

  isTransitBusy() {
    return (
      this.mode === 'drag'
      || this.mode === 'air'
      || this.mode === 'jump'
      || this.mode === 'climb'
      || Boolean(this._route)
      || Boolean(this._pendingJump)
    );
  }

  isInFlightTransit() {
    return this.isTransitBusy() || this.walkingOffEdge || this.hasWalkTarget();
  }

  clearApproach() {
    if (this._route) {
      this._route = null;
      this.cancelWalk(true);
    }
  }

  isManualClimbHold() {
    return false;
  }

  tryMidClimbPause() {
    return false;
  }

  getWallGapPx() {
    return 16;
  }

  syncModalOverlay() {}

  getActivePlatformRefs() {
    return [
      this.anchorPlatform?._raw || this.anchorPlatform,
      this._climbPlat?._raw || this._climbPlat,
      this._jumpPlat?._raw || this._jumpPlat,
      this._route?.dest?._raw || this._route?.dest,
    ].filter(Boolean);
  }

  setAutoPatrol() {}

  setWalkPoseOverride(pose) {
    this._walkPoseOverride = pose || null;
  }

  cancelWalk(keepPose = false) {
    this._targetX = this.feetX;
    this._turnTo = null;
    this._legAfter = null;
    if (this._state === 'walk' || this._state === 'turn') {
      this._state = 'idle';
      this.mode = this.anchorPlatform ? 'platform' : 'ground';
      if (!keepPose && this.pet) {
        this.pet.setTurnRatio(null).setSpeed(0).setPose(this._walkPoseOverride || 'stand');
      }
    }
  }

  cancelTravel() {
    this._route = null;
    this._legAfter = null;
    this._pendingJump = null;
    this._turnTo = null;
    this._jumpPlat = null;
    this._jumpAfter = null;
  }

  abortTransit() {
    this.cancelTravel();
    if (this._state === 'climb' || this._state === 'crouch' || this._state === 'jump') {
      this._enterFall(0, 0.8);
    } else if (this._state === 'walk' || this._state === 'turn') {
      this.cancelWalk(false);
    }
  }

  abortClimbApproach() {
    this.cancelTravel();
  }

  canReachPlatform(plat) {
    const target = this._freshPlat(plat);
    if (!target) return false;
    const cur = this._freshPlat(this.anchorPlatform);
    if (!cur) return true;
    return Boolean(this._nextPerch(cur, target));
  }

  canClimbToPlatform(plat) {
    const target = this._freshPlat(plat);
    if (!target) return false;
    return Boolean(target.climbLeft || target.climbRight);
  }

  climbToPlatform(plat) {
    return this.goToPlatform(plat);
  }

  walkToGroundX(targetDocX, speed = 42) {
    const cur = this._freshPlat(this.anchorPlatform);
    if (cur) {
      const pad = pwInsetOf(cur.w, 44);
      const clampedX = pwClamp(targetDocX, cur.x + pad, cur.x + cur.w - pad);
      if (Math.abs(clampedX - this.feetX) < 8) return false;
      this._walkLeg(clampedX, null, speed);
      return true;
    }
    return false;
  }

  walkOnPlatformTo(offsetX, speed = 34) {
    const cur = this._freshPlat(this.anchorPlatform);
    if (!cur) return false;
    const pad = pwInsetOf(cur.w, 44);
    const tx = pwClamp(cur.x + offsetX, cur.x + pad, cur.x + cur.w - pad);
    if (Math.abs(tx - this.feetX) < 8) return false;
    this._walkLeg(tx, null, speed);
    return true;
  }

  returnToGround() {
    // Pixel 宠物栖息于页面平台；若在悬空/爬墙态则诚实落下，否则站稳在最靠近底部/安全可视平台
    if (this._state === 'climb' || this._state === 'jump') {
      this._enterFall(0, 1);
      return true;
    }
    const plats = this._platforms();
    const cur = this._freshPlat(this.anchorPlatform);
    if (!cur && plats.length) {
      this.goToPlatform(plats[plats.length - 1]);
      return true;
    }
    return false;
  }

  goToPlatform(target, opts = {}) {
    let dest = null;
    if (typeof target === 'string') {
      const q = document.querySelector(target);
      dest = q ? this._freshPlat(q) : this._platforms().find((p) => p.kind === target);
    } else if (target && target.nodeType === 1) {
      dest = this._freshPlat(target) || this._platforms().find((q) => q.el.contains(target));
    } else if (target) {
      dest = this._freshPlat(target);
    }
    if (!dest || this._state === 'drag') return false;
    if (this.anchorPlatform && this.anchorPlatform.el === dest.el && Math.abs(this.feetX - (dest.x + dest.w / 2)) < 12) {
      if (typeof opts.onArrive === 'function') opts.onArrive();
      return true;
    }
    const cur = this._freshPlat(this.anchorPlatform);
    if (cur && !this._nextPerch(cur, dest)) return false;

    const pad = pwInsetOf(dest.w, 44);
    const destX = pwClamp(
      opts.targetX != null ? opts.targetX : this.feetX,
      dest.x + pad,
      dest.x + dest.w - pad,
    );
    this._route = { dest, destX, onArrive: opts.onArrive || null };
    if (this._reducedMotion) {
      this.anchorPlatform = dest;
      this.feetX = destX;
      this.feetY = dest.y;
      this.groundY = dest.y;
      this.mode = 'platform';
      this._state = 'idle';
      this._route = null;
      this._syncActor();
      this._notifyState();
      if (typeof opts.onArrive === 'function') opts.onArrive();
      return true;
    }
    this._planLeg();
    return true;
  }

  _walkLeg(tx, after = null, speed = 44) {
    const wantDir = tx >= this.feetX ? 1 : -1;
    if (Math.abs(tx - this.feetX) >= 7 && wantDir !== this.facing && this._state !== 'turn') {
      this._state = 'turn';
      this._t = 0;
      this._turnT = 0;
      this._turnTo = { tx, after, speed, dir: wantDir };
      this.pet.setPose(this._walkPoseOverride || 'turn').setSpeed(10);
      return;
    }
    this._state = 'walk';
    this._t = 0;
    this._targetX = tx;
    this._legAfter = after;
    this.facing = wantDir;
    this.pet.setTurnRatio(null).setFacing(wantDir).setPose(this._walkPoseOverride || 'walk').setSpeed(speed);
    if (Math.abs(tx - this.feetX) < 7) this._finishWalkLeg();
  }

  _finishWalkLeg() {
    const after = this._legAfter;
    this._legAfter = null;
    if (!after) {
      this._legDone();
      return;
    }
    if (after.kind === 'drop') this._enterFall(after.vx || 0, 0.6);
    else if (after.kind === 'climb') this._startClimb(after.dest);
    else if (after.kind === 'jump') this._startCrouch(after);
    else this._legDone();
  }

  _legDone() {
    this._state = 'idle';
    this.mode = this.anchorPlatform ? 'platform' : 'ground';
    this._climbPhase = null;
    this._climbDir = 0;
    this._climbSide = null;
    this._legAfter = null;
    this.pet.setTurnRatio(null).setSpeed(0).setPose(this._walkPoseOverride || 'stand');
    if (this._route) {
      const cur = this._freshPlat(this.anchorPlatform);
      if (cur && this._route.dest && cur.el === this._route.dest.el && Math.abs(this.feetX - this._route.destX) < 10) {
        const doneCb = this._route.onArrive;
        this._route = null;
        if (typeof doneCb === 'function') doneCb();
      } else {
        this._routeResumeAt = performance.now() + 220;
      }
    }
    this._notifyState();
  }

  _enterFall(vx, vy) {
    this._state = 'fall';
    this.mode = 'air';
    this._t = 0;
    this.anchorPlatform = null;
    this._vx = vx || 0;
    this._vy = vy || 0.6;
    this._fallFromY = this.feetY;
    this.groundY = this.feetY + 320;
    this.pet.setTurnRatio(null).setPose('fall').setExpression('surprised');
    this._notifyState();
  }

  _startCrouch(j) {
    this._state = 'crouch';
    this.mode = 'jump';
    this._t = 0;
    this._pendingJump = j;
    this.facing = j.tx >= this.feetX ? 1 : -1;
    this.pet.setTurnRatio(null).setFacing(this.facing).setPose('crouch').setExpression('focused');
    this._notifyState();
  }

  _startJump() {
    const j = this._pendingJump;
    this._pendingJump = null;
    if (!j) {
      this._legDone();
      return;
    }
    this._state = 'jump';
    this.mode = 'jump';
    this._t = 0;
    this._fromX = this.feetX;
    this._fromY = this.feetY;
    this._toX = j.tx;
    this._toY = j.ty;
    this._jumpAfter = j.after;
    this._jumpPlat = j.plat || null;
    const dist = Math.hypot(j.tx - this.feetX, j.ty - this.feetY);
    this._dur = pwClamp(dist / 5.2, 24, 42);
    this._jumpH = pwClamp(30 + dist * 0.24, 36, 86);
    this.anchorPlatform = null;
    this.pet.setPose('jump').setExpression('surprised');
    this._notifyState();
  }

  _startClimb(dest) {
    this.feetY = pwClamp(this.feetY, dest.y, dest.y + dest.h);
    this._state = 'climb';
    this.mode = 'climb';
    this._t = 0;
    this._climbPlat = dest;
    this._climbPhase = 'climb';
    this._climbDir = -1;
    this._fromX = this.feetX;
    this._fromY = this.feetY;
    this._toX = this.feetX;
    this._toY = dest.y;
    this._dur = pwClamp(Math.abs(dest.y - this.feetY) / 2.0, 36, 460);
    const side = this.feetX < dest.x + dest.w / 2 ? 1 : -1;
    this.facing = side;
    this._climbSide = side > 0 ? 'left' : 'right';
    this.anchorPlatform = null;
    this.pet.setFacing(side).setClimbSide(side).setPose('climb').setExpression('focused');
    this._notifyState();
  }

  _planLeg() {
    if (!this._route) { this._legDone(); return; }
    const finalDest = this._freshPlat(this._route.dest);
    if (!finalDest) { this._route = null; this._legDone(); return; }
    this._route.dest = finalDest;
    const cur = this._freshPlat(this.anchorPlatform);
    if (!cur) { this._route = null; this._legDone(); return; }
    this.anchorPlatform = cur;

    const dest = this._nextPerch(cur, finalDest);
    if (!dest) { this._route = null; this._legDone(); return; }

    const dPad = pwInsetOf(dest.w, 44);
    const destX = dest.el === finalDest.el
      ? pwClamp(this._route.destX, dest.x + dPad, dest.x + dest.w - dPad)
      : pwClamp(this.feetX, dest.x + dPad, dest.x + dest.w - dPad);
    if (dest.el === finalDest.el) this._route.destX = destX;

    if (cur.el === dest.el) {
      if (Math.abs(this.feetX - destX) < 9) {
        const cb = this._route.onArrive;
        this._route = null;
        if (typeof cb === 'function') cb();
        this._legDone();
      } else {
        this._walkLeg(destX);
      }
      return;
    }

    const cPad = pwInsetOf(cur.w, 36);
    const spanLo = cur.x + cPad;
    const spanHi = cur.x + cur.w - cPad;

    if (dest.y > this.feetY + 46) {
      const dropPad = pwInsetOf(dest.w, 40);
      const dropX = pwClamp(this.feetX, dest.x + dropPad, dest.x + dest.w - dropPad);
      const walkTo = pwClamp(dropX, spanLo, spanHi);
      const vx = pwClamp((dest.x + dest.w / 2 - walkTo) * 0.0035, -1.9, 1.9);
      if (Math.abs(this.feetX - walkTo) > 10) this._walkLeg(walkTo, { kind: 'drop', vx });
      else this._enterFall(vx, 0.6);
      return;
    }

    if (dest.y < this.feetY - 46) {
      const walls = this._visibleWalls(dest);
      const bottomGap = this.feetY - (dest.y + dest.h);
      const spanGap = Math.max(dest.x - (cur.x + cur.w), cur.x - (dest.x + dest.w));
      if ((!walls.length || bottomGap > 165) && this.feetY - dest.y <= 165 && spanGap <= 165) {
        const landPad = pwInsetOf(dest.w, 46);
        const landX = pwClamp(this.feetX, dest.x + landPad, dest.x + dest.w - landPad);
        const edgeX = pwClamp(landX, spanLo, spanHi);
        const jump = { kind: 'jump', tx: landX, ty: dest.y, after: 'replan', plat: dest };
        if (Math.abs(this.feetX - edgeX) > 10) this._walkLeg(edgeX, jump);
        else this._startCrouch(jump);
        return;
      }
      if (!walls.length || bottomGap > 165) { this._route = null; this._legDone(); return; }
      const walkable = walls.filter((w) => w >= spanLo - 6 && w <= spanHi + 6);
      const wallX = (walkable.length ? walkable : walls)
        .sort((a, b) => Math.abs(a - this.feetX) - Math.abs(b - this.feetX))[0];
      if (walkable.length) {
        if (bottomGap > 10) {
          const jump = { kind: 'jump', tx: wallX, ty: dest.y + dest.h - 10, after: 'climb', plat: dest };
          const edgeX = pwClamp(wallX, spanLo, spanHi);
          if (Math.abs(this.feetX - edgeX) > 10) this._walkLeg(edgeX, jump);
          else this._startCrouch(jump);
        } else if (Math.abs(this.feetX - wallX) > 11) {
          this._walkLeg(pwClamp(wallX, spanLo, spanHi), { kind: 'climb', dest });
        } else {
          this._startClimb(dest);
        }
      } else {
        const edgeX = pwClamp(wallX, spanLo, spanHi);
        const gap = Math.abs(wallX - edgeX);
        if (gap <= 175) {
          const jump = {
            kind: 'jump',
            tx: wallX,
            ty: pwClamp(this.feetY - 16, dest.y + 30, dest.y + dest.h - 8),
            after: 'climb',
            plat: dest,
          };
          if (Math.abs(this.feetX - edgeX) > 10) this._walkLeg(edgeX, jump);
          else this._startCrouch(jump);
        } else {
          const vx = pwClamp((wallX - edgeX) * 0.0035, -1.9, 1.9);
          if (Math.abs(this.feetX - edgeX) > 10) this._walkLeg(edgeX, { kind: 'drop', vx });
          else this._enterFall(vx, 0.6);
        }
      }
      return;
    }

    const destCenter = dest.x + dest.w / 2;
    const edgeX = this.feetX < destCenter ? spanHi : spanLo;
    const landPad = pwInsetOf(dest.w, 46);
    const landX = this.feetX < destCenter ? dest.x + landPad : dest.x + dest.w - landPad;
    const gap = Math.abs(landX - edgeX);
    if (gap <= 165) {
      const jump = { kind: 'jump', tx: landX, ty: dest.y, after: 'replan', plat: dest };
      if (Math.abs(this.feetX - edgeX) > 10) this._walkLeg(edgeX, jump);
      else this._startCrouch(jump);
    } else {
      const vx = pwClamp((destCenter - edgeX) * 0.0035, -1.9, 1.9);
      if (Math.abs(this.feetX - edgeX) > 10) this._walkLeg(edgeX, { kind: 'drop', vx });
      else this._enterFall(vx, 0.6);
    }
  }

  _settleInitial() {
    const plats = this._platforms();
    const spawnEl = this.spawnSelector && typeof document !== 'undefined'
      ? document.querySelector(this.spawnSelector)
      : null;
    const h1 = plats.find((p) => spawnEl && p.el === spawnEl)
      || plats.find((p) => p.el.tagName === 'H1')
      || plats[0];
    if (h1) {
      this.anchorPlatform = h1;
      const vw = typeof window !== 'undefined' ? (window.innerWidth || 1280) : 1280;
      const cx = h1.w > 190 ? Math.min(h1.x + h1.w - 96, vw - 104) : (h1.x + h1.w * 0.5);
      const pad = pwInsetOf(h1.w, 44);
      this.feetX = pwClamp(cx, h1.x + pad, h1.x + h1.w - pad);
      this.feetY = h1.y;
      this.groundY = h1.y;
      this.platformOffsetX = this.feetX - h1.x;
      this.mode = 'platform';
    } else {
      this.mode = 'ground';
    }
    this._syncActor();
    this._notifyState();
  }

  _syncActor() {
    if (!this.pet) return;
    this.pet.setPosition(this.feetX, this.feetY, this.groundY);
    this.pet.setFacing(this.facing);
    this.pet.setVelocity(this._vx, this._vy);
    this.pet.setGait(this._gait);
  }

  _notifyState() {
    const snap = this.getSnapshot();
    const key = `${snap.mode}|${snap.platformId || ''}|${this._state}`;
    if (key !== this._lastStateKey) {
      this._lastStateKey = key;
      if (this.onStateChange) {
        try { this.onStateChange(snap); } catch (_) {}
      }
    }
  }

  _stepPhysics(dtSec, now) {
    if (this._destroyed) return;
    const dt = Math.min(3, (dtSec * 1000) / 16.7);

    // Sync y with live platform position in idle/walk
    if (this.anchorPlatform && (this._state === 'idle' || this._state === 'walk' || this._state === 'turn')) {
      const fresh = this._freshPlat(this.anchorPlatform);
      if (fresh) {
        this.anchorPlatform = fresh;
        this.feetY = fresh.y;
        this.groundY = fresh.y;
        this.platformOffsetX = this.feetX - fresh.x;
      }
    }

    if (this._route && this._state === 'idle' && now >= this._routeResumeAt && !this.isLanding()) {
      this._planLeg();
    }

    if (this._state === 'turn' && this._turnTo) {
      this._turnT += dt;
      this._gait += dt * 0.028;
      this.pet.setTurnRatio(Math.min(1, this._turnT / 15));
      if (this._turnT >= 7) {
        this.facing = this._turnTo.dir;
        this.pet.setFacing(this.facing);
      }
      if (this._turnT >= 15) {
        const { tx, after, speed } = this._turnTo;
        this._turnTo = null;
        this.pet.setTurnRatio(null);
        this._walkLeg(tx, after, speed);
      }
    } else if (this._state === 'walk') {
      const remain = this._targetX - this.feetX;
      const cruise = 1.85;
      const want = Math.min(cruise, Math.max(0.55, Math.abs(remain) / 26));
      this._walkV += Math.max(-0.09 * dt, Math.min(0.07 * dt, want - this._walkV));
      let dx = this.facing * this._walkV * dt;
      if (Math.abs(dx) >= Math.abs(remain)) dx = remain;
      this.feetX += dx;
      this._vx = dx / Math.max(dt, 0.01);
      const stride = (this.pet && this.pet.metrics && this.pet.metrics.stride) || 36;
      this._gait += Math.abs(dx) / stride;
      if (dx === remain) {
        this._walkV = Math.min(this._walkV, 0.6);
        this._finishWalkLeg();
      }
    } else if (this._state === 'crouch') {
      this._t += dt;
      if (this._t > 13) this._startJump();
    } else if (this._state === 'jump') {
      this._t += dt;
      const kk = Math.min(1, this._t / Math.max(1, this._dur));
      const e = kk < 0.5 ? 2 * kk * kk : 1 - Math.pow(-2 * kk + 2, 2) / 2;
      this.feetX = this._fromX + (this._toX - this._fromX) * e;
      this.feetY = this._fromY + (this._toY - this._fromY) * kk - Math.sin(kk * Math.PI) * (this._jumpH || 60);
      if (kk >= 1) {
        this.groundY = this.feetY;
        const landedPlat = this._freshPlat(this._jumpPlat) || this._jumpPlat;
        if (this._jumpAfter === 'climb' && landedPlat) {
          this.pet.spawnParticles(this.feetX, this.feetY - 8, 'leafB', 5, 1.3, ['#58b368', '#8fd07a'], 1.5);
          this._startClimb(landedPlat);
        } else {
          this.anchorPlatform = landedPlat;
          this.mode = landedPlat ? 'platform' : 'ground';
          this._landLockUntil = now + 260;
          this.pet.triggerLand(55);
          this.pet.setExpression('happy');
          this._legDone();
        }
        this._jumpAfter = null;
        this._jumpPlat = null;
      }
    } else if (this._state === 'fall') {
      this._vy = Math.min(13, this._vy + 0.62 * dt);
      if (this._route && this._route.dest) {
        const dc = this._route.dest.x + this._route.dest.w / 2;
        this._vx += pwClamp((dc - this.feetX) * 0.0006, -0.03, 0.03) * dt;
        this._vx = pwClamp(this._vx, -2.6, 2.6);
      }
      const prevY = this.feetY;
      this.feetX += this._vx * dt;
      this.feetY += this._vy * dt;
      const docW = typeof document !== 'undefined' ? (document.documentElement.scrollWidth || 1280) : 1280;
      const docH = typeof document !== 'undefined' ? (document.documentElement.scrollHeight || 900) : 900;
      this.feetX = pwClamp(this.feetX, 40, docW - 40);
      const plats = this._platforms().filter((q) => (
        this.feetX > q.x - 12 && this.feetX < q.x + q.w + 12
        && q.y > (this._fallFromY == null ? -1e9 : this._fallFromY + 6)
      ));
      plats.sort((a, b) => a.y - b.y);
      const ground = plats.find((q) => prevY <= q.y + 2 && this.feetY >= q.y);
      if (ground) {
        const dropH = Math.max(0, ground.y - (this._fallFromY || ground.y));
        this.feetY = ground.y;
        this.anchorPlatform = ground;
        this.groundY = ground.y;
        this._vx = 0;
        this._vy = 0;
        this.mode = 'platform';
        this._landLockUntil = now + 280;
        this.pet.triggerLand(dropH > 220 ? 85 : 58);
        this.pet.setExpression(dropH > 260 ? 'dizzy' : 'happy');
        this._legDone();
      } else if (this.feetY > docH + 240) {
        const all = this._platforms().sort((a, b) => b.y - a.y);
        if (all.length) {
          const bot = all[0];
          const pad = pwInsetOf(bot.w, 50);
          this.anchorPlatform = bot;
          this.feetX = pwClamp(this.feetX, bot.x + pad, bot.x + bot.w - pad);
          this.feetY = bot.y;
          this.groundY = bot.y;
          this._vx = 0;
          this._vy = 0;
          this.mode = 'platform';
          this._route = null;
          this._legDone();
        }
      }
    } else if (this._state === 'climb') {
      this._t += dt;
      const kk = Math.min(1, this._t / Math.max(1, this._dur));
      const prevY = this.feetY;
      this.feetY = this._fromY + (this._toY - this._fromY) * kk;
      const stride = (this.pet && this.pet.metrics && this.pet.metrics.stride) || 36;
      this._gait += Math.abs(this.feetY - prevY) / (stride * 0.92);
      this.feetX = this._toX + Math.sin(this._gait * Math.PI * 2) * 1.3;
      if (kk >= 1) {
        const dest = this._freshPlat(this._climbPlat) || this._climbPlat;
        this.anchorPlatform = dest;
        this.feetY = dest ? dest.y : this.feetY;
        this.groundY = this.feetY;
        this.mode = 'platform';
        this._climbPlat = null;
        this._climbPhase = null;
        this._climbDir = 0;
        this._landLockUntil = now + 200;
        this.pet.triggerLand(35);
        this.pet.setExpression('content');
        if (dest) {
          const pad = pwInsetOf(dest.w, 44);
          const destX = this._route ? this._route.destX : dest.x + dest.w / 2;
          this._walkLeg(pwClamp(destX, dest.x + pad, dest.x + dest.w - pad));
        } else {
          this._legDone();
        }
      }
    } else if (this._state === 'drag' && this._drag) {
      const sx = window.scrollX || 0;
      const sy = window.scrollY || 0;
      const d = this._drag;
      d.x = Math.max(sx + 86, Math.min(sx + window.innerWidth - 86, d.x));
      d.y = Math.max(sy + 110, Math.min(sy + window.innerHeight - 30, d.y));
      this._vx = (d.x - this.feetX) * 0.32;
      this._vy = (d.y + 46 - this.feetY) * 0.32;
      this.feetX += this._vx * dt;
      this.feetY += this._vy * dt;
      d.moved = Math.max(d.moved, Math.hypot(d.x - d.sx, d.y - d.sy));
      this.facing = this._vx >= 0 ? 1 : -1;
    }

    // Modal z-index / opacity yield synced cleanly via PagePerception
    if (this.perception && this.perception.modalState) {
      const ms = this.perception.modalState;
      const z = ms.active ? Math.max(1, (ms.minZIndex ?? 1000) - 1) : 998;
      this.pet.setLayer(z, ms.active ? 0.28 : 1);
    }

    this._syncActor();
  }

  start() {
    this._settleInitial();
    if (typeof window === 'undefined' || !this._abort) return this;
    const signal = this._abort.signal;

    let lastSy = window.scrollY || 0;
    window.addEventListener('scroll', () => {
      const sy = window.scrollY || 0;
      const dy = sy - lastSy;
      lastSy = sy;
      if (Math.abs(dy) > 36 && !this._reducedMotion && this._state !== 'drag' && this._state !== 'climb') {
        this.pet.setStartle(520, dy > 0 ? 1 : -1);
      }
    }, { passive: true, signal });

    window.addEventListener('pointermove', (e) => {
      const sx = window.scrollX || 0;
      const sy = window.scrollY || 0;
      if (this._drag) {
        this._drag.x = e.clientX + sx;
        this._drag.y = e.clientY + sy;
        return;
      }
      if (!this._reducedMotion && this.pet.hitTest(e.clientX, e.clientY)) {
        const now = performance.now();
        if (now - this._hoverPetLastAt > 900) {
          this._hoverPetLastAt = now;
          this.pet.triggerInteract('pet');
          if (this.onUserInteract) this.onUserInteract({ phase: 'tick', type: 'pet' });
        }
      }
    }, { passive: true, signal });

    document.addEventListener('pointerdown', (e) => {
      if (this._reducedMotion || !this.pet.hitTest(e.clientX, e.clientY)) return;
      const sx = window.scrollX || 0;
      const sy = window.scrollY || 0;
      this.cancelTravel();
      this._state = 'drag';
      this.mode = 'drag';
      this.anchorPlatform = null;
      this._drag = { x: e.clientX + sx, y: e.clientY + sy, moved: 0, sx: e.clientX + sx, sy: e.clientY + sy };
      this.pet.setPose('drag').setExpression('surprised').setFlash(500, 0.3);
      if (this.onUserInteract) this.onUserInteract({ phase: 'start', type: 'drag' });
      this._notifyState();
    }, { signal });

    document.addEventListener('pointerup', () => {
      if (!this._drag) return;
      const d = this._drag;
      this._drag = null;
      if (d.moved < 8) {
        const now = performance.now();
        this._pokeTimes = this._pokeTimes.filter((t) => now - t < 4200);
        this._pokeTimes.push(now);
        const multi = this._pokeTimes.length >= 3;
        if (multi) this._pokeTimes = [];
        this.mode = this.anchorPlatform ? 'platform' : 'ground';
        this._state = 'idle';
        this.pet.triggerInteract('poke');
        if (this.onUserInteract) this.onUserInteract({ phase: 'end', type: 'click', annoyed: multi });
      } else {
        this._enterFall(this._vx * 0.6, 1);
        if (this.onUserInteract) this.onUserInteract({ phase: 'end', type: 'drag' });
      }
    }, { signal });

    if (typeof requestAnimationFrame === 'function') {
      this._lastNow = performance.now();
      const tick = (now) => {
        if (this._destroyed) return;
        this._raf = requestAnimationFrame(tick);
        const dtSec = Math.min(0.05, Math.max(0.001, (now - this._lastNow) / 1000));
        this._lastNow = now;
        this._stepPhysics(dtSec, now);
      };
      this._raf = requestAnimationFrame(tick);
    }
    return this;
  }

  destroy() {
    if (this._destroyed) return;
    this._destroyed = true;
    if (this._raf && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(this._raf);
    this._raf = 0;
    if (this._abort) this._abort.abort();
  }
}

// ===== packages/core/src/brain.js =====
/**
 * Pawge Behaviour Brain — 自主行为决策引擎
 * - 浏览范围与多样性：滑动防重复记忆（衰减最近访问平台与动作，消除 A-B-A-B 往复），
 *   以视口及近视口平台为主、偶尔短暂探索更远平台（含首屏下方）后主动回到视野，地面巡逻覆盖全宽度；
 * - 昼夜节律睡眠：结合本地时间安排作息——白天（06:00–23:00）保持清醒活力，仅极长闲置时偶发短暂小憩；
 *   深夜（23:00–06:00）进入主要睡眠周期；支持测试/调试时段覆盖钩子；
 * - 活气动作串联：按情境自然衔接动作（eat→groom、wake→yawn_stretch、平台read/peek/look_around、地面pounce/bounce等）；
 * - 隐私礼貌与可见避让：聚焦表单时确保位于用户可视边缘安全区；普通输入礼貌让开移开视线；
 *   敏感区域（密码/支付/验证码）背转过去捂住双眼（cover_eyes），失焦后快速自然恢复；
 * - 外置决策边界：内置 getDecisionContext / applyDecisionIntent 轻量纯离线接口（绝不旁路硬纪律）。
 */

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function randRange(min, max) {
  return min + Math.random() * (max - min);
}

function pickRandom(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function pickWeighted(entries) {
  if (!entries || !entries.length) return null;
  let total = 0;
  for (const e of entries) total += Math.max(0, e.weight || 0);
  if (total <= 0) return entries[0].item;
  let roll = Math.random() * total;
  for (const e of entries) {
    roll -= Math.max(0, e.weight || 0);
    if (roll <= 0) return e.item;
  }
  return entries[entries.length - 1].item;
}

const EDITABLE_SELECTOR = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';

function isEditableElement(el) {
  if (!el || el.nodeType !== 1) return false;
  if (!el.matches(EDITABLE_SELECTOR)) return false;
  const t = (el.type || el.getAttribute('type') || '').toLowerCase();
  if (t === 'hidden' || t === 'button' || t === 'submit' || t === 'reset') return false;
  return !el.disabled;
}

function isMarkedZoneElement(el) {
  if (!el || el.nodeType !== 1 || typeof el.closest !== 'function') return false;
  const zoneEl = el.closest('[data-pawge-zone]');
  if (!zoneEl || zoneEl.closest('[data-pawge-ignore]')) return false;
  return true;
}

function isFormOrZoneTarget(el) {
  return isEditableElement(el) || isMarkedZoneElement(el);
}





const ACTIVE_BRAINS = new Set();

function readPetMemory(petId) {
  if (!petId || typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(`pawge:memory:${petId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch (_) {
    return null;
  }
}

function writePetMemory(petId, data) {
  if (!petId || typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(`pawge:memory:${petId}`, JSON.stringify(data));
  } catch (_) {}
}

const coreT = (key, params) => pawgeI18n.t('core', key, params);

const IDLE_DETAIL_KEYS = {
  stand: 'brain.idleStand',
  look_around: 'brain.idleLook',
  sit: 'brain.idleSit',
  groom: 'brain.idleGroom',
  eat: 'brain.idleEat',
  bounce: 'brain.idleBounce',
  pounce: 'brain.idlePounce',
  read: 'brain.idleRead',
  yawn_stretch: 'brain.idleStretch',
  wave: 'brain.idleWave',
};

const PLATFORM_ACT_KEYS = {
  sit: 'brain.actSit',
  read: 'brain.actRead',
  groom: 'brain.actGroom',
  peek: 'brain.actPeek',
  look_around: 'brain.actLook',
  wave: 'brain.actWave',
  bounce: 'brain.actBounce',
};

const RECENT_PLATFORM_WINDOW = 5;
const RECENT_KIND_WINDOW = 5;
const RECENT_ACTION_WINDOW = 6;
const DAYTIME_IDLE_FOR_NAP_SEC = 480; // 白天连续 8 分钟无任何用户交互才允许极低概率短暂小憩
const OFFSCREEN_WATCHDOG_SEC = 3.0;   // 离屏（含慢滚出视口）最大滞留时限，超时后自然回归视口
const OFFSCREEN_SCROLL_RETURN_SEC = 1.5; // 持续滚动中离屏超过此值提前回归，不等看门狗（长页连续滚动体感）
const SCROLL_FOLLOW_DELAY_SEC = 0.8;  // 停滚后多久开始随行回归
const TRANSIT_STILL_WATCHDOG_SEC = 4.0; // visiting_*/leaving_plat 移动无进展上限，超时放弃在途移动（状态必终止）

// 通用技能池：pack 未声明 skills 时兜底。技能是页面互动（对内容做一件事），
// element 只决定墨色与材质亲和，不再是朝目标扔的元素特效。
const GENERIC_SKILLS = [
  {
    id: 'gentle-tap', interaction: 'tap-ripple', element: 'sound', power: 0.5, cooldownMs: 45000, pose: 'cast', weight: 1,
    castPose: { variant: 'tap', amplitude: 1, wind: 0.6 },
    name: { en: 'Gentle Tap', 'zh-CN': '轻敲' },
    description: { en: 'Taps the content twice; ripples spread from the tapped spot.', 'zh-CN': '在内容上轻轻敲两下，涟漪从敲点扩散开来。' },
    line: { en: 'Tap, tap.', 'zh-CN': '笃、笃。' },
    particle: { color: '#B98D7C', shape: 'paper-ring', count: 5 },
  },
  {
    id: 'underline-sweep', interaction: 'underline', element: 'light', power: 0.55, cooldownMs: 60000, pose: 'cast', weight: 1,
    castPose: { variant: 'sweep', amplitude: 0.9, wind: 0.9 },
    name: { en: 'Underline', 'zh-CN': '划线' },
    description: { en: 'Sweeps a pencil line under a line of text, then it fades away.', 'zh-CN': '在一段文字下划出一条铅笔线，停留片刻后淡去。' },
    line: { en: 'This line.', 'zh-CN': '这一行。' },
    particle: { color: '#EA6B58', shape: 'ribbon', count: 6 },
  },
  {
    id: 'corner-fold', interaction: 'corner-fold', element: 'wind', power: 0.5, cooldownMs: 55000, pose: 'cast', weight: 1,
    castPose: { variant: 'reach', amplitude: 0.9, wind: 0.7 },
    name: { en: 'Corner Fold', 'zh-CN': '折角' },
    description: { en: 'Folds down the corner of a card, then smooths it back flat.', 'zh-CN': '把卡片一角折下来，停留片刻再抚平回去。' },
    line: { en: 'Mark this page.', 'zh-CN': '记下这一页。' },
    particle: { color: '#D9C6A5', shape: 'paper-scrap', count: 5 },
  },
];

const SKILL_FREQ_FACTOR = { low: 0.5, normal: 1, high: 2.5 };
const SKILL_HOURLY_CAP = { low: 10, normal: 20, high: 40 };

function skillAffinity(element, guess) {
  const pr = guess.props || {};
  switch (element) {
    case 'fire': return pr.flammable || 0;
    case 'water': return (pr.living || 0) * 0.7 + (pr.buoyant || 0) * 0.3;
    case 'electric': return pr.conductive || 0;
    case 'ice': return (pr.buoyant || 0) * 0.6 + (pr.fragile || 0) * 0.4;
    case 'wind': return (pr.buoyant || 0) * 0.7 + (pr.fragile || 0) * 0.3;
    case 'shadow': return guess.material === 'shadow' ? 1 : guess.material === 'light' ? 0.85 : 0.35;
    case 'light': return (pr.living || 0) * 0.5 + (guess.material === 'glass' || guess.material === 'light' ? 0.5 : 0.15);
    case 'gravity': return (pr.magnetic || 0) * 0.8 + (guess.material === 'stone' ? 0.3 : 0);
    case 'sound': return pr.fragile || 0;
    case 'data': return guess.material === 'data' ? 1 : (pr.conductive || 0) * 0.5;
    default: return 0.3;
  }
}

class BehaviourBrain {
  constructor({
    perception,
    walker,
    pet,
    onStateChange = null,
    autonomy = true,
    getLocalHour = null,
    decisionProvider = null,
    skills = true,
    speech = true,
    skillFrequency = 'normal',
    skillEffects = 'real',
    onSkill = null,
    onCastChange = null,
    skillPerformer = null,
    platformOnly = false,
    bubble = null,
  }) {
    this.perception = perception;
    this.walker = walker;
    this.pet = pet;
    this.onStateChange = onStateChange;
    this.getLocalHour = typeof getLocalHour === 'function' ? getLocalHour : null;
    this.decisionProvider = typeof decisionProvider === 'function' ? decisionProvider : null;
    this.skillsEnabled = skills !== false;
    this.speechEnabled = speech !== false;
    this.skillFrequency = SKILL_FREQ_FACTOR[skillFrequency] ? skillFrequency : 'normal';
    this.skillEffects = ['real', 'visual', 'off'].includes(skillEffects) ? skillEffects : 'real';
    this.onSkill = typeof onSkill === 'function' ? onSkill : null;
    this.onCastChange = typeof onCastChange === 'function' ? onCastChange : null;
    this.skillPerformer = skillPerformer || null;
    this.platformOnly = Boolean(platformOnly);
    this.bubble = bubble || new SpeechBubble();
    this._ownsBubble = !bubble;
    this._casting = null;
    this._queuedManualCast = null;
    this._skillCooldownUntil = new Map();
    this._recentCastPlatformIds = [];
    this._skillCastTimes = [];
    this._lastCastAt = -999;
    this._nextSkillAt = 30 + randRange(0, 40); // 挂载后先安顿半分钟，再考虑第一次自主施法
    this._clickCastTimer = 0;
    this._petClickTimes = [];
    this._activeFxHandles = new Set();
    this.localHourOverride = null;

    this.enabled = true;
    this.autonomy = Boolean(autonomy);
    this.state = walker?.mode === 'platform' ? 'platform_stay' : 'ground_idle';
    this.stateDetail = coreT(this.autonomy ? 'brain.idleRest' : 'brain.standBy');

    const petId = walker?.petPack?.id || 'default';
    const savedMem = readPetMemory(petId);
    const pCfg = walker?.petPack?.personality || {};
    this._petId = petId;
    this.personality = {
      curious: clamp(Number(pCfg.curious ?? 0.65), 0.1, 1),
      playful: clamp(Number(pCfg.playful ?? 0.6), 0.1, 1),
      studious: clamp(Number(pCfg.studious ?? 0.55), 0.1, 1),
      social: clamp(Number(pCfg.social ?? 0.6), 0.1, 1),
    };

    // 四维内在驱动（精力 / 好奇 / 心情 / 亲密度）+ 本地轻记忆
    this._energy = 0.78;
    this.drives = {
      energy: 0.78,
      curiosity: clamp(0.55 + this.personality.curious * 0.2, 0, 1),
      mood: 0.72,
      affinity: clamp(Number(savedMem?.affinity ?? 0.42), 0, 1),
    };
    this._interactionsCount = Number(savedMem?.interactions || 0);
    this._prevLastSeenAt = Number(savedMem?.lastSeenAt || 0);
    this._kindMemory = savedMem?.kindCounts && typeof savedMem.kindCounts === 'object' ? { ...savedMem.kindCounts } : {};
    this._favoriteKind = typeof savedMem?.favoriteKind === 'string' ? savedMem.favoriteKind : null;
    this._moodPhysBand = 'normal';
    this._lastMemFlushAt = 0;
    this._afterglowTimer = 0;
    this._afterglowExpr = 'neutral';
    this._routineQueue = [];
    this._lastPeerGreetAt = -999;
    this._lastWalkerMode = walker?.mode || 'ground';
    this._stateTimer = 2.8;
    this._elapsed = 0;

    // 滑动防重复与上下文记忆
    this._lastGroundPose = null;
    this._lastPlatformId = null;
    this._lastPlatformKind = null;
    this._lastActionKey = null;
    this._recentPlatformIds = [];
    this._recentPlatformKinds = [];
    this._recentActions = [];
    this._platformVisitCounts = new Map();
    this._kindVisitCounts = new Map();
    this._actionCounts = new Map();
    this._consecutiveGroundBeats = 0;
    this._returningToViewport = false;
    this._returnStartedAt = null;
    this._lastVisitAt = -6;
    this._lastExcursionAt = -30;
    this._lastDaytimeNapAt = -300;
    this._cooldownUntil = 1.2;
    this._climbPausedOnce = false;
    this._transitStillSince = null;
    this._transitLastX = null;
    this._transitLastY = null;
    this._platformPhase = 'pose';
    this._platformSubTimer = 0;
    this._sleepSubPhase = 'approach'; // 'approach' | 'yawn' | 'sleeping' | 'waking'
    this._sleepDuration = 19;
    this._sleepElapsed = 0;
    this._isAmbientDayNap = false;
    this._happyWakeTimer = 0;
    this._justWoke = false;

    // 越屏探索防丢失看门狗与滚动跟随状态
    this._excursionActive = false;
    this._offscreenSince = null;
    this._groundBandVisits = [0, 0, 0];
    this._lastScrollY = typeof window !== 'undefined' ? window.scrollY || 0 : 0;
    this._userScrolledAt = -999;
    this._lastPointerX = null;
    this._lastPointerY = null;

    // 用户活动与表单聚焦状态
    this._lastUserActivityAt = performance.now();
    this._userIdleTime = 0;
    this._focusedInput = null;
    this._focusedFormSensitive = false;
    this._focusedFormKind = null;
    this._focusGraceUntil = 0;

    this._log = [];
    this._modalCheckAccum = 0;
    this._motionMql = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    this._reducedMotion = Boolean(this._motionMql && this._motionMql.matches);
    if (this._reducedMotion) this.stateDetail = coreT('brain.calmIdle');
    this._raf = 0;
    this._lastTs = performance.now();
    this._bound = [];
  }

  /**
   * 调试/验证钩子：覆盖本地小时 (0-23)，传 null 恢复读取真实系统时间
   */
  setLocalHourOverride(hourOrNull) {
    if (hourOrNull === null || hourOrNull === undefined || Number.isNaN(Number(hourOrNull))) {
      this.localHourOverride = null;
    } else {
      const h = Number(hourOrNull) % 24;
      this.localHourOverride = h < 0 ? h + 24 : h;
    }
    return this;
  }

  _getCurrentHour() {
    if (typeof this.localHourOverride === 'number' && Number.isFinite(this.localHourOverride)) {
      return this.localHourOverride;
    }
    if (typeof window !== 'undefined' && typeof window.__PAWGE_LOCAL_HOUR__ === 'number' && Number.isFinite(window.__PAWGE_LOCAL_HOUR__)) {
      const h = window.__PAWGE_LOCAL_HOUR__ % 24;
      return h < 0 ? h + 24 : h;
    }
    if (this.getLocalHour) {
      const h = Number(this.getLocalHour()) % 24;
      return Number.isFinite(h) ? (h < 0 ? h + 24 : h) : new Date().getHours();
    }
    return new Date().getHours();
  }

  _getSleepProfile() {
    const hour = this._getCurrentHour();
    const isNight = hour >= 23 || hour < 6;
    if (isNight) {
      return {
        hour,
        isNight: true,
        canSleep: true,
        idleDrain: 0.022,
        activeDrain: 0.036,
        energyFloor: 0.05,
        sleepThreshold: 0.24,
        sleepDurMin: 24,
        sleepDurMax: 38,
        ambientNapOnly: false,
      };
    }

    // 白天时段 (06:00 - 23:00)：正常漫游保持清醒活力；仅极长时间无人交互才可能极小概率小憩
    const deepIdle = this._userIdleTime >= DAYTIME_IDLE_FOR_NAP_SEC && this._elapsed - this._lastDaytimeNapAt >= 240;
    return {
      hour,
      isNight: false,
      canSleep: deepIdle,
      idleDrain: deepIdle ? 0.008 : 0.003,
      activeDrain: deepIdle ? 0.011 : 0.004,
      energyFloor: deepIdle ? 0.16 : 0.54,
      sleepThreshold: deepIdle ? 0.20 : -1,
      sleepDurMin: 8,
      sleepDurMax: 12,
      ambientNapOnly: true,
    };
  }

  _record(action, detail) {
    this._log.push({
      sec: Number(this._elapsed.toFixed(1)),
      state: this.state,
      action,
      detail,
    });
    if (this._log.length > 80) this._log.shift();
  }

  _recordPlatformVisit(plat) {
    if (!plat || !plat.id) return;
    this._lastPlatformId = plat.id;
    this._lastPlatformKind = plat.kind || null;
    this._platformVisitCounts.set(plat.id, (this._platformVisitCounts.get(plat.id) || 0) + 1);
    if (plat.kind) {
      this._kindVisitCounts.set(plat.kind, (this._kindVisitCounts.get(plat.kind) || 0) + 1);
      this._kindMemory[plat.kind] = (this._kindMemory[plat.kind] || 0) + 1;
      let topKind = this._favoriteKind;
      let topCount = topKind ? (this._kindMemory[topKind] || 0) : 0;
      for (const [k, cnt] of Object.entries(this._kindMemory)) {
        if (cnt > topCount) {
          topCount = cnt;
          topKind = k;
        }
      }
      this._favoriteKind = topKind;
      this._recentPlatformKinds.push(plat.kind);
      while (this._recentPlatformKinds.length > RECENT_KIND_WINDOW) {
        this._recentPlatformKinds.shift();
      }
    }
    const filtered = this._recentPlatformIds.filter((id) => id !== plat.id);
    filtered.push(plat.id);
    while (filtered.length > RECENT_PLATFORM_WINDOW) filtered.shift();
    this._recentPlatformIds = filtered;
  }

  _recordAction(actionKey) {
    if (!actionKey) return;
    this._lastActionKey = actionKey;
    this._actionCounts.set(actionKey, (this._actionCounts.get(actionKey) || 0) + 1);
    this._recentActions.push(actionKey);
    while (this._recentActions.length > RECENT_ACTION_WINDOW) this._recentActions.shift();
  }

  getLog() {
    return this._log.slice();
  }

  _actorPose() {
    return this.pet?.inputs?.pose || (typeof this.pet?.getState === 'function' ? this.pet.getState()?.pose : null) || 'stand';
  }

  _actorExpr() {
    return this.pet?.inputs?.expression || (typeof this.pet?.getState === 'function' ? this.pet.getState()?.expression : null) || 'neutral';
  }

  _actorFacing() {
    return this.pet?.inputs?.facing ?? this.pet?.facing ?? this.walker.facing ?? 1;
  }

  /**
   * 情绪余韵微表情设置：强烈情绪结束先滑向柔和过渡态，再归于平静
   */
  _setMoodExpr(expr, holdSec = 0, afterglow = null) {
    if (!this.pet || typeof this.pet.setExpression !== 'function') return;
    this.pet.setExpression(expr);
    if (holdSec > 0) {
      this._afterglowTimer = holdSec;
      this._afterglowExpr = afterglow || (expr === 'happy' || expr === 'display' ? 'content' : expr === 'surprised' ? 'thinking' : 'neutral');
    } else {
      this._afterglowTimer = 0;
    }
  }

  getDrives() {
    return {
      energy: Number(this.drives.energy.toFixed(3)),
      curiosity: Number(this.drives.curiosity.toFixed(3)),
      mood: Number(this.drives.mood.toFixed(3)),
      affinity: Number(this.drives.affinity.toFixed(3)),
    };
  }

  _flushMemory(force = false) {
    if (!force && this._elapsed - this._lastMemFlushAt < 12) return;
    this._lastMemFlushAt = this._elapsed;
    writePetMemory(this._petId, {
      affinity: Number(this.drives.affinity.toFixed(3)),
      interactions: this._interactionsCount,
      lastSeenAt: Date.now(),
      favoriteKind: this._favoriteKind,
      kindCounts: this._kindMemory,
    });
  }

  _syncMoodPhysics() {
    const band = (this.drives.mood > 0.78 && this._energy >= 0.45)
      ? 'high'
      : (this.drives.mood < 0.38 || this._energy < 0.35)
        ? 'low'
        : 'normal';
    if (band === this._moodPhysBand) return;
    this._moodPhysBand = band;
    if (typeof this.pet.setBlinkSpeed === 'function') {
      this.pet.setBlinkSpeed(band === 'low' ? 'slow' : band === 'high' ? 'fast' : 'normal');
    }
    if (typeof this.pet.setPhysicsConfig === 'function') {
      const base = this.walker?.petPack?.chains?.ribbon;
      if (base) {
        const baseStiff = Number(base.restStiffness ?? 30);
        const baseAmp = Number(base.waveAmp ?? 32);
        const cfg = band === 'high'
          ? { restStiffness: baseStiff * 1.25, waveAmp: baseAmp * 1.3 }
          : band === 'low'
            ? { restStiffness: baseStiff * 0.72, waveAmp: baseAmp * 0.65 }
            : { restStiffness: baseStiff, waveAmp: baseAmp };
        this.pet.setPhysicsConfig('ribbon', cfg);
      }
    }
  }

  _updateDrives(dt, sleepProfile) {
    if (this.state === 'sleeping') {
      this._energy = clamp(this._energy + (sleepProfile.isNight ? 0.032 : 0.065) * dt, 0, 1);
      this.drives.mood = clamp(this.drives.mood + 0.008 * dt, 0.2, 1);
    } else if (this.state === 'platform_stay' || this.state === 'ground_idle' || this.state === 'yielding_form') {
      this._energy = clamp(this._energy - sleepProfile.idleDrain * dt, sleepProfile.energyFloor, 1);
      this.drives.curiosity = clamp(this.drives.curiosity + 0.014 * this.personality.curious * dt, 0.1, 1);
      this.drives.mood = clamp(this.drives.mood + (0.65 - this.drives.mood) * 0.03 * dt, 0.15, 1);
    } else if (this.state !== 'paused') {
      this._energy = clamp(this._energy - sleepProfile.activeDrain * dt, sleepProfile.energyFloor, 1);
      this.drives.curiosity = clamp(this.drives.curiosity - 0.008 * dt, 0.1, 1);
    }
    this.drives.energy = this._energy;
    this._syncMoodPhysics();

    if (this._afterglowTimer > 0) {
      this._afterglowTimer -= dt;
      if (this._afterglowTimer <= 0 && !this._casting && this.state !== 'sleeping' && this.state !== 'yielding_form') {
        const nextExpr = this._afterglowExpr;
        if (nextExpr && nextExpr !== 'neutral') {
          this._afterglowExpr = 'neutral';
          this._afterglowTimer = 1.6;
          this.pet.setExpression(nextExpr);
        } else {
          this.pet.setExpression('neutral');
        }
      }
    }
  }

  _maybeGreetPeer() {
    if (ACTIVE_BRAINS.size < 2 || this._casting || this._reducedMotion || !this.autonomy) return;
    if (this._elapsed - this._lastPeerGreetAt < 45) return;
    if (this.state !== 'platform_stay' && this.state !== 'ground_idle') return;
    const myVp = typeof this.walker.getViewportFeet === 'function'
      ? this.walker.getViewportFeet()
      : { x: this.walker.feetX, y: this.walker.feetY };
    for (const peer of ACTIVE_BRAINS) {
      if (peer === this || !peer.enabled || peer._casting || peer._reducedMotion) continue;
      if (peer.state !== 'platform_stay' && peer.state !== 'ground_idle') continue;
      if (this._elapsed - (peer._lastPeerGreetAt || -999) < 45) continue;
      const pVp = typeof peer.walker.getViewportFeet === 'function'
        ? peer.walker.getViewportFeet()
        : { x: peer.walker.feetX, y: peer.walker.feetY };
      const dx = pVp.x - myVp.x;
      const dy = pVp.y - myVp.y;
      if (Math.hypot(dx, dy) > 260) continue;

      this._lastPeerGreetAt = this._elapsed;
      peer._lastPeerGreetAt = peer._elapsed;
      const myDir = dx >= 0 ? 1 : -1;
      this.walker.facing = myDir;
      this.pet.setFacing(myDir).setSpeed(0);
      this.pet.setPose(this._pickSupportedPose(['wave', 'puff', 'look_around', 'look']) || 'stand');
      this._setMoodExpr('happy', 2.0, 'content');
      this.drives.mood = clamp(this.drives.mood + 0.08, 0, 1);
      this.drives.affinity = clamp(this.drives.affinity + 0.02, 0, 1);

      peer.walker.facing = -myDir;
      peer.pet.setFacing(-myDir).setSpeed(0);
      peer.pet.setPose(peer._pickSupportedPose(['wave', 'puff', 'look_around', 'look']) || 'stand');
      peer._setMoodExpr('happy', 2.0, 'content');
      if (this.speechEnabled && this.bubble) {
        const anchor = this.walker.slotEl || { x: myVp.x, y: myVp.y - 104 };
        this.bubble.show('♪', anchor, 1100);
      }
      return;
    }
  }

  _pickSupportedPose(preferred = []) {
    const supported = Array.isArray(this.walker?.petPack?.supportedPoses) ? this.walker.petPack.supportedPoses : null;
    for (const p of preferred) {
      if (!supported || supported.includes(p)) return p;
    }
    return preferred[0] || 'stand';
  }

  getState() {
    return {
      state: this.state,
      detail: this.stateDetail,
      formFocused: this._isFormActive(),
      formSensitive: this._isFormActive() ? this._focusedFormSensitive : false,
      localHour: Number(this._getCurrentHour().toFixed(2)),
      casting: Boolean(this._casting),
      drives: this.getDrives(),
      visitedPlatforms: Array.from(this._platformVisitCounts.keys()),
      actionCounts: Object.fromEntries(this._actionCounts),
      elapsedSec: Number(this._elapsed.toFixed(1)),
    };
  }

  /**
   * 导出标准化外置大脑输入快照（供 docs/BRAIN_PLUGIN_SPEC.md 外部决策插件读取）
   */
  getDecisionContext() {
    const m = this.walker.getMetrics();
    const snap = this.walker.getSnapshot();
    const platforms = [];
    for (const p of this.perception.platforms) {
      const r = this.perception.getViewportRect(p, true);
      if (!r || r.width < 28) continue;
      platforms.push({
        id: p.id,
        kind: p.kind,
        kindLabel: p.kindLabel,
        docTop: p.docTop,
        rect: { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height },
        inViewport: r.top >= 40 && r.top <= m.vh - 10,
        climbable: this.perception.isClimbablePlatform(p),
        material: p.materialGuess ? p.materialGuess.material : null,
        materialConfidence: p.materialGuess ? p.materialGuess.confidence : null,
        recentVisits: this._platformVisitCounts.get(p.id) || 0,
      });
    }
    return {
      perception: {
        viewport: { vw: m.vw, vh: m.vh, scrollX: window.scrollX || 0, scrollY: window.scrollY || 0, minGroundX: m.minGroundX, maxGroundX: m.maxGroundX, groundY: m.groundY },
        platforms,
        restrictedZones: this.perception.restrictedZones.map((z) => ({ id: z.id, kind: z.kind, docLeft: z.docLeft, docTop: z.docTop, width: z.width, height: z.height })),
        inputExclusions: this.perception.inputExclusions.map((ex) => ({ docLeft: ex.docLeft, docTop: ex.docTop, width: ex.width, height: ex.height })),
      },
      pet: {
        mode: snap.mode,
        feetX: snap.feetX,
        feetY: snap.feetY,
        facing: this.walker.facing,
        pose: this._actorPose(),
        expression: this._actorExpr(),
        energy: Number(this._energy.toFixed(3)),
        drives: this.getDrives(),
        recentPlatforms: this._recentPlatformIds.slice(),
        recentActions: this._recentActions.slice(),
      },
      skills: this.getSkills().map((sk) => ({ id: sk.id, element: sk.element, interaction: skillInteraction(sk), cooldownReady: sk.cooldownReady })),
      userActivity: {
        idleSec: Number(this._userIdleTime.toFixed(1)),
        formActive: this._isFormActive(),
        formSensitive: this._isFormActive() ? this._focusedFormSensitive : false,
        sensitiveKind: this._isFormActive() ? this._focusedFormKind : null,
        localHour: this._getCurrentHour(),
      },
    };
  }

  /**
   * 尝试执行外置决策意图（外部接口入口；硬性学科边界仍由本脑在外层强约束，绝不突破禁区与表单避让）
   */
  applyDecisionIntent(intent) {
    if (!intent || typeof intent !== 'object') return false;
    if (this._isFormActive() || this.walker.isBusy() || !this.autonomy) return false;

    const m = this.walker.getMetrics();
    const formBox = this._getFocusedFormBox();

    if (intent.type === 'walk_ground' && this.walker.mode === 'ground' && Number.isFinite(intent.targetX)) {
      const tx = clamp(intent.targetX, m.minGroundX, m.maxGroundX);
      if (this.perception.isPointBlocked(tx, m.groundY - 24, 16, 16)) return false;
      if (this.perception.isHorizontalSegmentBlocked(this.walker.feetX, tx, m.groundY, 14, 16)) return false;
      if (formBox && this._isXInsideBox(tx, formBox)) return false;
      const spd = clamp(Number(intent.speed) || 38, 20, 75);
      if (this.walker.walkToGroundX(tx, spd)) {
        if (intent.expression) this.pet.setExpression(intent.expression);
        this._recordAction('walk');
        this._setState('ground_walk', intent.reason || coreT('brain.stroll'), randRange(3.5, 6.5));
        return true;
      }
      return false;
    }

    if (intent.type === 'jump_platform' && intent.platformId) {
      const target = this.perception.platforms.find((p) => p.id === intent.platformId);
      if (!target) return false;
      const vr = this.perception.getViewportRect(target, true);
      if (!vr || !this.perception.isClimbablePlatform(target)) return false;
      const cx = vr.left + vr.width * 0.5;
      if (this.perception.isPointBlocked(cx, vr.top, 12, 8)) return false;
      if (formBox && (this._doesRectOverlapBox(vr, formBox) || this._isXInsideBox(cx, formBox))) return false;
      return this._beginVisitPlatform(target, vr, Boolean(intent.preferClimb));
    }

    if (intent.type === 'walk_platform' && this.walker.mode === 'platform' && this.walker.anchorPlatform && Number.isFinite(intent.offsetX)) {
      const plat = this.walker.anchorPlatform;
      const clampedOffset = clamp(intent.offsetX, plat.standMinOffset, plat.standMaxOffset);
      const spd = clamp(Number(intent.speed) || 28, 18, 48);
      if (this.walker.walkOnPlatformTo(clampedOffset, spd)) {
        if (intent.expression) this.pet.setExpression(intent.expression);
        this._recordAction('walk');
        this._platformPhase = 'stroll';
        this._platformSubTimer = randRange(2.0, 3.4);
        return true;
      }
      return false;
    }

    if (intent.type === 'leave_platform' && this.walker.mode === 'platform') {
      this._excursionActive = false;
      this.walker.returnToGround();
      this._setState('leaving_plat', intent.reason || coreT('brain.backToGround'), 0);
      return true;
    }

    if (intent.type === 'idle_action' && intent.pose) {
      const pose = intent.pose;
      if (!this.pet.poseRegistry?.has(pose) || pose === 'sleep' || pose === 'drag') return false;
      const dur = clamp(Number(intent.durationSec) || 3.4, 1.5, 7);
      if (this.walker.mode === 'ground') {
        this.pet.setSpeed(0).setPose(pose).setExpression(intent.expression || 'neutral');
        this._lastGroundPose = pose;
        this._recordAction(pose);
        this._setState('ground_idle', intent.reason || pose, dur);
        return true;
      }
      if (this.walker.mode === 'platform') {
        const platAllowed = ['sit', 'read', 'peek', 'look_around', 'groom', 'wave', 'bounce'];
        if (!platAllowed.includes(pose)) return false;
        this.pet.setSpeed(0).setPose(pose).setExpression(intent.expression || 'neutral');
        this._recordAction(pose);
        this._platformPhase = 'pose';
        this._platformSubTimer = dur;
        return true;
      }
      return false;
    }

    if (intent.type === 'cast_skill') {
      if (this._elapsed - this._lastCastAt < 30) return false;
      const cap = SKILL_HOURLY_CAP[this.skillFrequency];
      this._skillCastTimes = this._skillCastTimes.filter((t) => this._elapsed - t < 3600);
      if (this._skillCastTimes.length >= cap) return false;
      const target = intent.platformId
        ? this.perception.platforms.find((p) => p.id === intent.platformId) || null
        : null;
      if (intent.platformId && !target) return false;
      return this.castSkill(intent.skillId || null, target, { source: 'intent' });
    }

    return false;
  }

  _emitChange() {
    if (typeof this.onStateChange === 'function') {
      try {
        this.onStateChange(this.getState());
      } catch (_) {}
    }
  }

  _setState(nextState, detail, timer = 0) {
    const changed = this.state !== nextState || this.stateDetail !== detail;
    this.state = nextState;
    this.stateDetail = detail;
    this._stateTimer = timer;
    if (changed) {
      this._record(nextState, detail);
      this._emitChange();
    }
  }

  _isFormActive() {
    if (isFormOrZoneTarget(document.activeElement)) {
      this._focusedInput = document.activeElement;
      return true;
    }
    if (this._focusedInput && this._focusedInput.isConnected && document.activeElement === this._focusedInput) {
      return true;
    }
    return performance.now() < this._focusGraceUntil;
  }

  _inspectActiveForm() {
    const el = this._focusedInput && this._focusedInput.isConnected ? this._focusedInput : null;
    const active = el || (isFormOrZoneTarget(document.activeElement) ? document.activeElement : null);
    if (!active) return null;

    const m = this.walker.getMetrics();
    const container = active.closest('form') || active.closest('[data-pawge-zone], .demo-card, fieldset, .field') || active;
    const rowEl = active.closest('[data-pawge-zone], .field, fieldset, .form-row, .form-group, .row, label') || active;
    const fr = container.getBoundingClientRect();
    const rr = rowEl.getBoundingClientRect();
    const ir = active.getBoundingClientRect();
    if (ir.width <= 0 && fr.width <= 0) return null;

    const r = fr.width > 0 ? fr : ir;
    const row = rr.width > 0 ? rr : ir;
    const cls = this.perception.classifyElement
      ? this.perception.classifyElement(active)
      : { kind: 'input', sensitive: false, zone: null };

    this._focusedFormSensitive = Boolean(cls.sensitive);
    this._focusedFormKind = cls.kind;

    const isLongOrWideForm =
      r.width >= m.vw * 0.72 ||
      r.height >= m.vh * 0.65 ||
      (r.left - 44 < 52 && m.vw - (r.right + 44) < 52);

    return {
      active,
      sensitive: Boolean(cls.sensitive),
      kind: cls.kind || 'input',
      formRect: r,
      inputRect: ir.width > 0 ? ir : r,
      isLongOrWideForm,
      box: {
        left: r.left - 44,
        top: r.top - 30,
        right: r.right + 44,
        bottom: r.bottom + 30,
      },
      rowBox: {
        left: row.left - 48,
        top: row.top - 26,
        right: row.right + 48,
        bottom: row.bottom + 26,
      },
      inputBox: {
        left: ir.left - 38,
        top: ir.top - 24,
        right: ir.right + 38,
        bottom: ir.bottom + 24,
      },
      midX: ir.width > 0 ? ir.left + ir.width * 0.5 : r.left + r.width * 0.5,
    };
  }

  _getFocusedFormBox() {
    const info = this._inspectActiveForm();
    return info ? info.box : null;
  }

  _isXInsideBox(x, box) {
    return Boolean(box && x >= box.left && x <= box.right);
  }

  _doesRectOverlapBox(r, box) {
    if (!r || !box) return false;
    return r.left < box.right && r.right > box.left && r.top < box.bottom && r.bottom > box.top;
  }

  _isPetInViewport(padY = 16, minFeetY = 56) {
    const m = this.walker.getMetrics();
    const vp = typeof this.walker.getViewportFeet === 'function'
      ? this.walker.getViewportFeet()
      : { x: this.walker.feetX, y: this.walker.feetY };
    return (
      vp.x >= 10 &&
      vp.x <= m.vw - 10 &&
      vp.y >= minFeetY &&
      vp.y <= m.vh + padY
    );
  }

  _pickSafeGroundX(preferredMargin = 20, minDistFromCurrent = 120) {
    const m = this.walker.getMetrics();
    const minX = m.minGroundX + preferredMargin;
    const maxX = Math.max(minX + 10, m.maxGroundX - 18);
    const span = maxX - minX;
    const formBox = this._getFocusedFormBox();

    // 分成左 / 中 / 右三段均衡采样，优先大跨度散步，避免始终蜗居于屏幕一侧
    const bands = [
      [minX, minX + span * 0.34],
      [minX + span * 0.32, minX + span * 0.68],
      [minX + span * 0.66, maxX],
    ];
    // 偏好当前不在的那两个区段
    const curRatio = span > 0 ? (this.walker.feetX - minX) / span : 0.5;
    const curBand = curRatio < 0.34 ? 0 : curRatio < 0.67 ? 1 : 2;
    const bandEntries = [0, 1, 2]
      .filter((b) => b !== curBand)
      .map((b) => ({ item: b, weight: 1 / (1 + (this._groundBandVisits[b] || 0) * 1.4) }));

    for (let attempt = 0; attempt < 18; attempt++) {
      const bandIdx = attempt < 12 ? (pickWeighted(bandEntries) ?? 0) : Math.floor(Math.random() * 3);
      const [bMin, bMax] = bands[bandIdx];
      const candidate = randRange(bMin, bMax);
      if (attempt < 11 && Math.abs(candidate - this.walker.feetX) < minDistFromCurrent) continue;
      if (this.perception.isPointBlocked(candidate, m.groundY - 24, 16, 16)) continue;
      if (this.perception.isHorizontalSegmentBlocked(this.walker.feetX, candidate, m.groundY, 14, 16)) continue;
      if (formBox && m.groundY >= formBox.top && m.groundY - 110 <= formBox.bottom && this._isXInsideBox(candidate, formBox)) {
        continue;
      }
      this._groundBandVisits[bandIdx] = (this._groundBandVisits[bandIdx] || 0) + 1;
      return candidate;
    }

    if (formBox) {
      if (m.vw - formBox.right >= 60) return clamp(formBox.right + 42, minX, maxX);
      if (formBox.left >= 60) return clamp(formBox.left - 42, minX, maxX);
    }
    return clamp(this.walker.feetX < m.vw * 0.5 ? maxX - 24 : minX + 24, minX, maxX);
  }

  _collectCandidatePlatforms(includeExcursion = false) {
    const m = this.walker.getMetrics();
    const formBox = this._getFocusedFormBox();
    const inView = [];
    const excursion = [];

    for (const p of this.perception.platforms) {
      const r = this.perception.getViewportRect(p, true);
      if (!r || r.width < 56) continue;
      const cx = r.left + r.width * 0.5;
      if (cx < m.minGroundX || cx > m.maxGroundX) continue;
      if (this.perception.isPointBlocked(cx, r.top, 12, 8)) continue;
      if (formBox && (this._doesRectOverlapBox(r, formBox) || this._isXInsideBox(cx, formBox))) continue;

      if (r.top >= 72 && r.top <= m.vh - 42) {
        // Reachable honestly from the ground: climb a visible wall
        // whose bottom is in latch range, or a short jump onto the
        // top. Text tops qualify by jump/drop only, never by climbing
        // an invisible side.
        if (!this.walker.canReachPlatform(p)) continue;
        inView.push({ plat: p, rect: r, isExcursion: false });
      } else if (includeExcursion && ((r.top > m.vh - 42 && r.top <= m.vh + 680) || (r.top >= -340 && r.top < 72))) {
        excursion.push({ plat: p, rect: r, isExcursion: true });
      }
    }

    return { inView, excursion };
  }

  _pickVisitablePlatform(options = {}) {
    const { allowExcursion = false, forceInViewOnly = false } = options;
    const sleepProfile = this._getSleepProfile();

    // 若视口外（以下方为主）仍有尚未见过的台沿类型，适当提高外出探索机会以覆盖全页多样台沿
    const canExploreFar =
      !forceInViewOnly &&
      !sleepProfile.isNight &&
      !this._excursionActive &&
      this._platformVisitCounts.size >= 1 &&
      this._elapsed - this._lastExcursionAt >= 16 &&
      (allowExcursion || this._kindVisitCounts.size < 4 || Math.random() < 0.42);

    const { inView, excursion } = this._collectCandidatePlatforms(canExploreFar);

    let pool = inView.slice();
    if (canExploreFar && excursion.length) {
      const m = this.walker.getMetrics();
      const belowExcursion = excursion.filter((x) => x.rect && x.rect.top > m.vh - 42);
      const farPool = belowExcursion.length ? belowExcursion : excursion;
      const unvisitedKindFar = farPool.filter((x) => (this._kindVisitCounts.get(x.plat.kind) || 0) === 0);
      const unvisitedFar = farPool.filter((x) => (this._platformVisitCounts.get(x.plat.id) || 0) === 0);
      if (unvisitedKindFar.length) {
        pool = pool.concat(unvisitedKindFar);
      } else if (unvisitedFar.length) {
        pool = pool.concat(unvisitedFar);
      } else if (inView.length <= 4) {
        pool = pool.concat(farPool);
      }
    }

    if (!pool.length) return null;

    // 强防重复与 A-B-A-B 往复消除（同时作用于具体平台 ID 与平台类型 kind）
    const recentIds = this._recentPlatformIds;
    const recentLen = recentIds.length;
    const lastId = recentLen >= 1 ? recentIds[recentLen - 1] : null;
    const prevId = recentLen >= 2 ? recentIds[recentLen - 2] : null;

    const recentKinds = this._recentPlatformKinds;
    const kindLen = recentKinds.length;
    const lastKind = kindLen >= 1 ? recentKinds[kindLen - 1] : null;
    const prevKind = kindLen >= 2 ? recentKinds[kindLen - 2] : null;

    const nonRepeatPool = pool.length > 1 && lastId ? pool.filter((x) => x.plat.id !== lastId) : pool;
    const nonAbabIdPool = prevId ? nonRepeatPool.filter((x) => x.plat.id !== prevId) : nonRepeatPool;
    const idCandidates = nonAbabIdPool.length ? nonAbabIdPool : nonRepeatPool;

    // 当可选池中有可打破 kindA -> kindB -> kindA 或连续同类的平台时，先排除会形成类型两点往复的候选
    const kindAltCandidates = idCandidates.filter((x) => x.plat.kind !== lastKind && x.plat.kind !== prevKind);
    const kindDiffLastCandidates = idCandidates.filter((x) => x.plat.kind !== lastKind);
    const activePool =
      kindAltCandidates.length
        ? kindAltCandidates
        : kindDiffLastCandidates.length
          ? kindDiffLastCandidates
          : idCandidates;

    const totalVisits = Array.from(this._platformVisitCounts.values()).reduce((a, b) => a + b, 0);
    const hasLowShareAlt = activePool.some((x) => {
      const v = this._platformVisitCounts.get(x.plat.id) || 0;
      return totalVisits < 4 || v / totalVisits < 0.21;
    });
    const scored = [];

    for (const item of activePool) {
      const { plat, isExcursion } = item;
      const idx = recentIds.lastIndexOf(plat.id);

      let weight = 1.0;
      if (idx !== -1) {
        const distFromMostRecent = recentLen - 1 - idx;
        if (distFromMostRecent === 1) weight *= 0.02;
        else if (distFromMostRecent === 2) weight *= 0.14;
        else if (distFromMostRecent === 3) weight *= 0.36;
        else weight *= 0.65;
      }

      const visits = this._platformVisitCounts.get(plat.id) || 0;
      const share = totalVisits >= 4 ? visits / totalVisits : 0;
      weight /= 1 + visits * 2.2;
      if (visits === 0) weight *= 3.6;
      if (hasLowShareAlt && visits >= 2 && share >= 0.21) {
        weight *= 0.015;
      } else if (visits >= 2 && share >= 0.16) {
        weight *= 0.2;
      }

      // 类型维度强多样化：未去过的类型大幅加权，最近高频类型按访问数与近度衰减
      const kindVisits = this._kindVisitCounts.get(plat.kind) || 0;
      if (kindVisits === 0) {
        weight *= 6.5;
      } else {
        weight /= 1 + kindVisits * 1.4;
      }
      if (lastKind && plat.kind === lastKind) {
        weight *= 0.12;
      } else if (prevKind && plat.kind === prevKind) {
        weight *= 0.28;
      }

      // 轻量伴读好奇心：用户鼠标近期在某安全元素附近阅读停留时，微幅倾向探访该区域未访问平台
      if (
        this._lastPointerX !== null &&
        this._lastPointerY !== null &&
        this._userIdleTime >= 1.5 &&
        this._userIdleTime <= 28 &&
        !isExcursion &&
        item.rect
      ) {
        const pCx = item.rect.left + item.rect.width * 0.5;
        if (Math.abs(pCx - this._lastPointerX) <= 220 && Math.abs(item.rect.top - this._lastPointerY) <= 160 && (visits === 0 || idx === -1)) {
          weight *= 1.65;
        }
      }

      if (isExcursion && kindVisits === 0) weight *= 1.4;
      else if (isExcursion) weight *= 0.85;
      if (this._favoriteKind && plat.kind === this._favoriteKind) weight *= 1.28;
      scored.push({ item, weight: Math.max(0.01, weight) });
    }

    if (!scored.length) {
      return activePool[0];
    }
    return pickWeighted(scored);
  }

  _isPlatformOverused(platId, platKind = null) {
    if (!platId) return false;
    const visits = this._platformVisitCounts.get(platId) || 0;
    const total = Array.from(this._platformVisitCounts.values()).reduce((a, b) => a + b, 0);
    const share = total >= 4 ? visits / total : 0;
    if (this._recentPlatformIds.slice(-4).includes(platId) || (visits >= 2 && share >= 0.2)) {
      return true;
    }
    if (platKind) {
      const kLen = this._recentPlatformKinds.length;
      const lastK = kLen >= 1 ? this._recentPlatformKinds[kLen - 1] : null;
      const prevK = kLen >= 2 ? this._recentPlatformKinds[kLen - 2] : null;
      if (platKind === lastK || platKind === prevK) return true;
    }
    return false;
  }

  _pickSafeClimbDownSide(plat, rect) {
    const m = this.walker.getMetrics();
    const gap = typeof this.walker.getWallGapPx === 'function' ? this.walker.getWallGapPx() : 16;
    const cleanSides = [];

    for (const side of ['left', 'right']) {
      if (!this.walker.canClimbDownFromPlatform(side)) continue;
      const wallX = side === 'left' ? rect.left - gap : rect.right + gap;
      const catchLanding = this.perception.findLandingPlatform(wallX, rect.bottom - 2, m.groundY - 4, 8, plat.id);
      const catchPlat = catchLanding?.platform || null;
      const catchId = catchPlat?.id || null;
      if (!catchId || !this._isPlatformOverused(catchId, catchPlat.kind)) {
        cleanSides.push(side);
      }
    }
    return cleanSides.length ? pickRandom(cleanSides) : null;
  }

  _pickSafeEdgeDir(plat, rect) {
    const m = this.walker.getMetrics();
    const formBox = this._getFocusedFormBox();
    const options = [];

    for (const dir of [-1, 1]) {
      const dropX = dir > 0 ? rect.right + 16 : rect.left - 16;
      if (dropX < m.minGroundX || dropX > m.maxGroundX) continue;
      if (this.perception.isPointBlocked(dropX, rect.top + 80, 14, 18)) continue;
      if (this.perception.isPointBlocked(dropX, m.groundY - 20, 14, 18)) continue;
      if (formBox && this._isXInsideBox(dropX, formBox)) continue;

      // 检查走下该侧边缘是否直接落在近期高频反复踩中的下方台面上（如 Hero 大图）
      const catchLanding = this.perception.findLandingPlatform(dropX, rect.top + 4, m.groundY - 4, 8, plat.id);
      const catchPlat = catchLanding?.platform || null;
      options.push({ dir, catchPlat, catchOverused: Boolean(catchPlat && this._isPlatformOverused(catchPlat.id, catchPlat.kind)) });
    }
    if (!options.length) return null;
    const clean = options.filter((o) => !o.catchOverused);
    if (clean.length) return pickRandom(clean);
    return pickRandom(options);
  }

  /**
   * 外部通知：用户手动触发拖拽/点击
   */
  notifyUserInteract(phase, type = 'drag', meta = null) {
    this._lastUserActivityAt = performance.now();
    this._userIdleTime = 0;
    if (phase === 'tick' && type === 'pet') {
      if (this._isFormActive() || this.state === 'yielding_form' || this.state === 'yielding_modal' || this.state === 'sleeping') return;
      this.drives.mood = clamp(this.drives.mood + 0.04, 0, 1);
      this.drives.affinity = clamp(this.drives.affinity + 0.015, 0, 1);
      this._setMoodExpr(this.drives.affinity > 0.65 ? 'shy' : 'happy', 1.8, 'content');
      return;
    }
    if (phase === 'scroll_react') {
      if (this._isFormActive() || this.state === 'yielding_form' || this.state === 'yielding_modal' || this.state === 'sleeping') {
        return;
      }
      this.drives.curiosity = clamp(this.drives.curiosity + 0.08, 0, 1);
      this._setMoodExpr('surprised', 0.9, 'thinking');
      if (this.state === 'platform_stay' || this.state === 'ground_idle' || this.state === 'ground_walk') {
        this._cooldownUntil = Math.max(this._cooldownUntil, this._elapsed + 1.05);
        this._setState('paused', coreT('brain.afterInteract'), 1.05);
      }
      return;
    }
    if (phase === 'start') {
      this.walker.cancelWalk();
      if (this.state === 'sleeping') {
        this._sleepSubPhase = 'approach';
      }
      if (!this._isFormActive() && this.state !== 'yielding_form') {
        this._setMoodExpr('surprised', 1.2, 'neutral');
        this._setState('paused', coreT('brain.beingHeld'), 0);
      }
      return;
    }
    if (this._isFormActive() || meta?.wasCoverEyes) {
      if (this.state !== 'yielding_form') {
        this._onFormFocused();
      } else {
        this._stepYieldingForm();
      }
      return;
    }
    this._interactionsCount += 1;
    if (meta?.annoyed) {
      this.drives.mood = clamp(this.drives.mood - 0.14, 0.1, 1);
      this._setMoodExpr('display', 2.4, 'angry');
      if (this.speechEnabled && this.bubble) {
        const vp = typeof this.walker.getViewportFeet === 'function'
          ? this.walker.getViewportFeet()
          : { x: this.walker.feetX, y: this.walker.feetY };
        this.bubble.show('…！', this.walker.slotEl || { x: vp.x, y: vp.y - 104 }, 1100);
      }
    } else {
      this.drives.mood = clamp(this.drives.mood + 0.08, 0, 1);
      this.drives.affinity = clamp(this.drives.affinity + 0.025, 0, 1);
      this._setMoodExpr(type === 'click' ? 'happy' : 'content', 2.0, 'content');
    }
    this._flushMemory();
    if (meta?.wasSleeping) {
      this._sleepSubPhase = 'approach';
      this._energy = Math.max(this._energy, 0.56);
      this._happyWakeTimer = 2.0;
      this._justWoke = true;
      this._routineQueue = ['yawn_stretch', 'look_around'];
    }
    const cool = type === 'click' ? 3.0 : 3.2;
    this._cooldownUntil = this._elapsed + cool;
    this._setState('paused', coreT(meta?.wasSleeping ? 'brain.wokenByTap' : 'brain.afterInteract'), cool);
    if (type === 'click' && this.skillsEnabled && !this._reducedMotion) {
      const nowMs = performance.now();
      this._petClickTimes = this._petClickTimes.filter((t) => nowMs - t <= 2500);
      this._petClickTimes.push(nowMs);
      if (this._petClickTimes.length >= 3 && Math.random() < 0.35) {
        this._petClickTimes = [];
        clearTimeout(this._clickCastTimer);
        this._clickCastTimer = setTimeout(() => this.castSkill(null, null, { source: 'click' }), 380);
      }
    }
  }

  /**
   * 外部通知：用户点击页脚指引按钮或点击绿色平台（手动命令绝对优先）
   */
  notifyManualCommand(label = coreT('brain.manualDefault'), holdSec = 4.6) {
    this._lastUserActivityAt = performance.now();
    this._userIdleTime = 0;
    this.walker.cancelWalk(true);
    this.walker.abortClimbApproach();
    this._excursionActive = false;
    this._offscreenSince = null;
    this._cooldownUntil = this._elapsed + holdSec;
    this._lastVisitAt = this._elapsed;
    this._setState('paused', coreT('brain.runningCmd', { label }), holdSec);
  }

  start() {
    this.walker.setAutoPatrol(false);

    const markUserActive = () => {
      this._lastUserActivityAt = performance.now();
      this._userIdleTime = 0;
      // 若白天仅因长时无人操作准备或正在小憩，用户一有交互即温和恢复清醒
      if (this.state === 'sleeping' && this._isAmbientDayNap && this._sleepSubPhase === 'sleeping') {
        this._sleepSubPhase = 'waking';
        this._stateTimer = 1.0;
        this.pet.wake();
      } else if (this.state === 'going_to_sleep' && !this._getSleepProfile().isNight) {
        this.walker.cancelWalk(true);
        this._sleepSubPhase = 'approach';
        this._isAmbientDayNap = false;
        this._enterGroundIdle(2.2);
      }
    };

    const onPointerMove = (e) => {
      this._lastPointerX = e.clientX;
      this._lastPointerY = e.clientY;
      markUserActive();
    };

    const onScroll = () => {
      const curSy = window.scrollY || 0;
      if (Math.abs(curSy - this._lastScrollY) >= 48) {
        this._lastScrollY = curSy;
        this._userScrolledAt = this._elapsed;
      }
      // 滚走页面时保持原有交互活跃更新，但不清零已累计的离线看门狗，避免慢速连续滚动拖延回归
      this._lastUserActivityAt = performance.now();
      this._userIdleTime = 0;
    };

    const onFocusIn = (e) => {
      markUserActive();
      if (!isFormOrZoneTarget(e.target)) return;
      this._focusedInput = e.target;
      this._focusGraceUntil = performance.now() + 260;
      this._onFormFocused();
    };

    const onFocusOut = (e) => {
      const next = e.relatedTarget;
      if (next && isFormOrZoneTarget(next)) {
        this._focusedInput = next;
        this._focusGraceUntil = performance.now() + 220;
      } else if (this._focusedInput) {
        this._focusedInput = null;
        this._focusGraceUntil = performance.now() + 180;
      }
    };

    const onMotionChange = (e) => {
      this._reducedMotion = Boolean(e.matches);
      if (this._reducedMotion) {
        this.walker.cancelWalk(true);
        this.walker.abortClimbApproach();
        this._excursionActive = false;
        this._offscreenSince = null;
        this.pet.setSpeed(0).setPose('stand').setExpression('neutral');
        this._setState('ground_idle', coreT('brain.calmIdle'), 0);
      } else {
        this._enterGroundIdle(2.2);
      }
    };
    if (this._motionMql) {
      if (typeof this._motionMql.addEventListener === 'function') {
        this._motionMql.addEventListener('change', onMotionChange);
      } else if (typeof this._motionMql.addListener === 'function') {
        this._motionMql.addListener(onMotionChange);
      }
    }

    document.addEventListener('focusin', onFocusIn, true);
    document.addEventListener('focusout', onFocusOut, true);
    window.addEventListener('pointerdown', markUserActive, { passive: true });
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('wheel', markUserActive, { passive: true });
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('keydown', markUserActive, { passive: true });

    this._bound = [
      () => document.removeEventListener('focusin', onFocusIn, true),
      () => document.removeEventListener('focusout', onFocusOut, true),
      () => window.removeEventListener('pointerdown', markUserActive),
      () => window.removeEventListener('pointermove', onPointerMove),
      () => window.removeEventListener('wheel', markUserActive),
      () => window.removeEventListener('scroll', onScroll),
      () => window.removeEventListener('keydown', markUserActive),
      () => {
        if (this._motionMql) {
          if (typeof this._motionMql.removeEventListener === 'function') this._motionMql.removeEventListener('change', onMotionChange);
          else if (typeof this._motionMql.removeListener === 'function') this._motionMql.removeListener(onMotionChange);
        }
      },
    ];

    ACTIVE_BRAINS.add(this);
    this._lastTs = performance.now();
    this._record('init', coreT('brain.brainReady'));
    if (this.walker.mode === 'platform' && this.autonomy && !this._reducedMotion) {
      this._enterPlatformStay();
    }
    if (this._prevLastSeenAt > 0 && Date.now() - this._prevLastSeenAt >= 3600_000 && !this._reducedMotion) {
      this.drives.mood = clamp(this.drives.mood + 0.08, 0.2, 1);
      this._setMoodExpr('happy', 3.4);
      this.pet.setPose(this.platformOnly ? 'puff' : 'wave');
      if (this.speechEnabled && this.bubble) {
        const vp = typeof this.walker.getViewportFeet === 'function'
          ? this.walker.getViewportFeet()
          : { x: this.walker.feetX, y: this.walker.feetY };
        this.bubble.show('♪', this.walker.slotEl || { x: vp.x, y: vp.y - 104 }, 1400);
      }
    }
    this._flushMemory(true);

    const tick = (now) => {
      const dt = Math.min((now - this._lastTs) / 1000, 0.05);
      this._lastTs = now;
      this.step(dt);
      this._raf = requestAnimationFrame(tick);
    };
    this._raf = requestAnimationFrame(tick);
    return this;
  }

  _pickVisibleFormYieldX(info, m) {
    const box = info.isLongOrWideForm ? info.rowBox : info.box;
    const minX = m.minGroundX;
    const maxX = m.maxGroundX;
    const rightSpace = m.vw - box.right;
    const leftSpace = box.left;

    const candidates = [];
    if (rightSpace >= 52) {
      const rx = clamp(box.right + 44, minX, maxX);
      if (!this.perception.isPointBlocked(rx, m.groundY - 24, 16, 16)) candidates.push(rx);
    }
    if (leftSpace >= 52) {
      const lx = clamp(box.left - 44, minX, maxX);
      if (!this.perception.isPointBlocked(lx, m.groundY - 24, 16, 16)) candidates.push(lx);
    }

    if (candidates.length) {
      candidates.sort((a, b) => Math.abs(a - this.walker.feetX) - Math.abs(b - this.walker.feetX));
      return candidates[0];
    }

    // 若整行也几乎占满屏幕宽度，退到当前聚焦输入框之外、视口边缘清晰可见的一侧
    const ib = info.inputBox;
    const rEdge = clamp(ib.right + 44, minX, maxX);
    const lEdge = clamp(ib.left - 44, minX, maxX);
    const rOk = !this.perception.isPointBlocked(rEdge, m.groundY - 24, 14, 16);
    const lOk = !this.perception.isPointBlocked(lEdge, m.groundY - 24, 14, 16);
    if (rOk && lOk) return Math.abs(rEdge - this.walker.feetX) <= Math.abs(lEdge - this.walker.feetX) ? rEdge : lEdge;
    if (rOk) return rEdge;
    if (lOk) return lEdge;
    return this.walker.feetX <= info.midX ? minX + 12 : maxX - 12;
  }

  _isFormThreatAtGround(info, m) {
    if (this.perception.isPointBlocked(this.walker.feetX, m.groundY - 24, 16, 16)) return true;
    const avoidBox = info.isLongOrWideForm ? info.rowBox : info.box;
    const verticalClear = info.isLongOrWideForm && (m.groundY - 96 > info.inputRect.bottom);
    if (verticalClear) return false;
    return this._isXInsideBox(this.walker.feetX, avoidBox);
  }

  _applyPrivacyPose(info) {
    const vp = typeof this.walker.getViewportFeet === 'function'
      ? this.walker.getViewportFeet()
      : { x: this.walker.feetX, y: this.walker.feetY };
    const awayFacing = vp.x < info.midX ? -1 : 1;
    const facingChanged = this.walker.facing !== awayFacing || this._actorFacing() !== awayFacing;
    this.walker.facing = awayFacing;
    if (facingChanged) {
      this.pet.setFacing(awayFacing);
    }
    this.pet.setSpeed(0);

    const targetPose = info.sensitive ? 'cover_eyes' : 'sit';
    if (this._actorPose() !== targetPose) {
      this.pet.setPose(targetPose);
    }
    if (this._actorExpr() !== 'neutral') {
      this.pet.setExpression('neutral');
    }
    if (!info.sensitive) {
      this.pet.setLook(awayFacing * 86, -18);
    }
    this._setState(
      'yielding_form',
      coreT(info.sensitive ? 'brain.yieldPrivacy' : 'brain.yieldInput'),
      1.2
    );
  }

  _onFormFocused() {
    if (this.walker.mode === 'drag') return;
    this.walker.cancelWalk(true);
    this.walker.abortClimbApproach();
    this._excursionActive = false;
    this._offscreenSince = null;

    const info = this._inspectActiveForm();
    if (!info) return;
    // 敏感聚焦全程捂眼：逃逸行走也保持 cover_eyes，不被 stand 抢占（任务 31）
    this.walker.setWalkPoseOverride(info.sensitive ? 'cover_eyes' : null);

    const m = this.walker.getMetrics();
    const vp = typeof this.walker.getViewportFeet === 'function'
      ? this.walker.getViewportFeet()
      : { x: this.walker.feetX, y: this.walker.feetY };
    if (this.walker.mode === 'platform') {
      const plat = this.walker.anchorPlatform;
      const vr = plat ? this.perception.getViewportRect(plat, true) : null;
      const offscreen = !vr || vr.top < 44 || vr.top > m.vh - 10;
      const overlapsForm = vr && (this._doesRectOverlapBox(vr, info.box) || this._isXInsideBox(vp.x, info.box));

      // 若之前留在视口外或重叠表单区域，回归可见安全侧
      if (offscreen || overlapsForm) {
        if (this.platformOnly) {
          const safe = this.perception.platforms.find((p) => {
            const pr = this.perception.getViewportRect(p, true);
            return pr && pr.top >= 60 && pr.top <= m.vh - 30 && !this._doesRectOverlapBox(pr, info.box) && this.walker.canReachPlatform(p);
          });
          if (safe) this.walker.goToPlatform(safe);
          this._applyPrivacyPose(info);
          return;
        }
        this.walker.returnToGround(true);
        this._setState('yielding_form', coreT(info.sensitive ? 'brain.yieldAsideCover' : 'brain.yieldAside'), 1.2);
        return;
      }

      this._applyPrivacyPose(info);
      return;
    }

    if (this.walker.mode === 'ground') {
      if (!this._reducedMotion && this._isFormThreatAtGround(info, m)) {
        const escapeX = this._pickVisibleFormYieldX(info, m);
        if (Math.abs(escapeX - this.walker.feetX) > 12) {
          this.walker.walkToGroundX(escapeX, 94);
          this._setState('yielding_form', coreT(info.sensitive ? 'brain.yieldAwayCover' : 'brain.yieldFormInput'), 1.2);
          return;
        }
      }
      this._applyPrivacyPose(info);
      return;
    }

    this._setState('yielding_form', coreT(info.sensitive ? 'brain.yieldPrepPrivacy' : 'brain.yieldFormInput'), 1.2);
  }

  _stepYieldingForm() {
    if (this.walker.mode === 'drag') return;
    if (typeof this.walker.clearApproach === 'function') this.walker.clearApproach();
    if (
      typeof this.walker.isTransitBusy === 'function'
        ? this.walker.isTransitBusy()
        : (this.walker.mode === 'air' || this.walker.mode === 'jump' || this.walker.mode === 'climb')
    ) {
      return;
    }
    const info = this._inspectActiveForm();
    if (!info) return;
    this.walker.setWalkPoseOverride(info.sensitive ? 'cover_eyes' : null);

    const m = this.walker.getMetrics();
    const vp = typeof this.walker.getViewportFeet === 'function'
      ? this.walker.getViewportFeet()
      : { x: this.walker.feetX, y: this.walker.feetY };
    if (this.walker.mode === 'platform') {
      const plat = this.walker.anchorPlatform;
      const vr = plat ? this.perception.getViewportRect(plat, true) : null;
      const offscreen = !vr || vr.top < 44 || vr.top > m.vh - 10;
      const overlaps = vr && (this._doesRectOverlapBox(vr, info.box) || this._isXInsideBox(vp.x, info.box));
      if (offscreen || overlaps) {
        if (!this.platformOnly) {
          this.walker.returnToGround(true);
          return;
        }
      }
      const hasWalk = typeof this.walker.hasWalkTarget === 'function' && this.walker.hasWalkTarget();
      if (!hasWalk) {
        this._applyPrivacyPose(info);
      }
      return;
    }

    if (this.walker.mode === 'ground') {
      if (typeof this.walker.hasWalkTarget === 'function' && this.walker.hasWalkTarget()) return;
      if (!this._reducedMotion && this._isFormThreatAtGround(info, m)) {
        const escapeX = this._pickVisibleFormYieldX(info, m);
        if (Math.abs(escapeX - this.walker.feetX) > 14 && this.walker.walkToGroundX(escapeX, 94)) {
          return;
        }
      }
      this._applyPrivacyPose(info);
    }
  }

  _recoverFromFormYield() {
    this.walker.setWalkPoseOverride(null);
    this._focusedFormSensitive = false;
    this._focusedFormKind = null;
    this.walker.cancelWalk();
    if (!this.autonomy) {
      this.pet.setSpeed(0).setPose('stand').setExpression('neutral');
      this._setState('ground_idle', coreT('brain.standBy'), 0);
    } else if (this.walker.mode === 'platform') {
      this._enterPlatformStay();
    } else {
      this.pet.setSpeed(0).setPose('stand').setExpression('neutral');
      this._setState('ground_idle', coreT('brain.resumeNormal'), randRange(1.6, 2.8));
    }
  }

  _beginReturnToViewport(forceGround = false) {
    void forceGround;
    this._excursionActive = false;
    this._returningToViewport = true;
    this._returnStartedAt = this._elapsed;
    if (this.platformOnly) {
      const inViewChoice = this._pickVisitablePlatform({ forceInViewOnly: true });
      if (inViewChoice && this.walker.goToPlatform(inViewChoice.plat)) {
        this._setState('visiting_jump', coreT('brain.returnViewportGround'), 0);
        return true;
      }
      this._returningToViewport = false;
      return false;
    }
    // 移动纪律：回视口也老老实实走——在台上/墙上就爬下或走下边缘到
    // 地面（地面永远在视口内），绝不朝可见台长跳或瞬移钳位。
    if (this.walker.mode === 'platform' || this.walker.mode === 'climb') {
      this.walker.returnToGround(true);
      this._setState('leaving_plat', coreT('brain.returnViewportGround'), 0);
      return true;
    }
    if (this.walker.mode === 'ground') {
      const m = this.walker.getMetrics();
      const target = clamp(this.walker.feetX, m.minGroundX + 16, m.maxGroundX - 16);
      if (Math.abs(target - this.walker.feetX) > 6) this.walker.walkToGroundX(target, 72);
      this._setState('ground_walk', coreT('brain.returnViewportGround'), 2.4);
      return true;
    }
    // air/jump 已在空中，自然落地即回视口
    this._setState('leaving_plat', coreT('brain.returnViewportGround'), 0);
    return true;
  }

  step(dt) {
    if (!this.enabled || dt <= 0) return;
    this._elapsed += dt;
    this._userIdleTime = Math.max(0, (performance.now() - this._lastUserActivityAt) / 1000);

    // 定期同步页面模态遮罩层状态（兼容 CSS class / 无 mutation 的浮层切换）
    this._modalCheckAccum += dt;
    if (this._modalCheckAccum >= 0.35 && this.perception?.detectModalOverlay) {
      this._modalCheckAccum = 0;
      const ms = this.perception.detectModalOverlay();
      const prev = this.perception.modalState || { active: false, minZIndex: null };
      if (ms.active !== prev.active || ms.minZIndex !== prev.minZIndex) {
        this.perception.modalState = ms;
        if (typeof this.walker.syncModalOverlay === 'function') {
          this.walker.syncModalOverlay();
        }
      }
    }

    // 施法中：只响应打断（表单/弹窗/拖拽让路优先），其余行为暂停；
    // 接近阶段驱动宠物走/爬到目标旁边再释放
    if (this._casting) {
      if (this._isFormActive() || this.perception?.modalState?.active || this.walker.mode === 'drag') {
        this._cancelCast();
      } else if (this._casting.transit) {
        this._stepCastTransit(this._casting);
      }
      return;
    }

    // 减少动态效果模式：安分停在原地/角落，不漫游不跳跃，仍响应聚焦密码框捂眼礼貌
    if (this._reducedMotion) {
      if (this._isFormActive()) {
        if (this.state !== 'yielding_form') this._onFormFocused();
        else this._stepYieldingForm();
      } else if (this.state === 'yielding_form') {
        this._recoverFromFormYield();
      }
      return;
    }

    // 模态弹窗/全屏遮罩激活时：停止漫游、安静退守遮罩之下，弹窗关闭后恢复
    if (this.perception?.modalState?.active) {
      if (this.state !== 'yielding_modal') {
        this.walker.cancelWalk(true);
        this.walker.abortClimbApproach();
        this._setState('yielding_modal', coreT('brain.yieldModal'), 0);
      }
      // 持续状态 pose 每步重应用：进入时 busy（落地缓冲等）不再导致 sit 永久缺失
      if (!this.walker.isBusy() && this._actorPose() !== 'sit') {
        this.pet.setSpeed(0).setPose('sit').setExpression('neutral');
      }
      return;
    } else if (this.state === 'yielding_modal') {
      if (!this.autonomy) {
        this.pet.setSpeed(0).setPose('stand').setExpression('neutral');
        this._setState('ground_idle', coreT('brain.standBy'), 0);
      } else if (this.walker.mode === 'platform') {
        this._enterPlatformStay();
      } else {
        this._enterGroundIdle(randRange(2.0, 3.4));
      }
      return;
    }

    // 昼夜节律动态更新四维内驱 + 微表情余韵 + 同屏同伴社交感知
    const sleepProfile = this._getSleepProfile();
    this._updateDrives(dt, sleepProfile);
    if (this.walker.mode !== this._lastWalkerMode) {
      this._lastWalkerMode = this.walker.mode;
      if (this.walker.mode === 'jump') this._setMoodExpr('surprised', 0.55, 'focused');
      else if (this.walker.mode === 'climb') this._setMoodExpr('focused', 0.7, 'neutral');
    }
    this._maybeGreetPeer();
    this._flushMemory();

    // 越屏看门狗 & 慢/快滚随行回归：无论快滚还是慢滚阅读，宠物离屏超过阈值即自然回视口，但在打字/拖拽/让位/暂停时不打断
    const scrollAge = this._elapsed - this._userScrolledAt;
    const canReturnNow =
      !this._isFormActive() &&
      this.walker.mode !== 'drag' &&
      this.state !== 'yielding_form' &&
      this.state !== 'yielding_modal' &&
      this.state !== 'paused' &&
      this.state !== 'going_to_sleep' &&
      this.state !== 'sleeping';
    const scrolledOutToFollow =
      this.walker.mode === 'platform' &&
      scrollAge >= SCROLL_FOLLOW_DELAY_SEC &&
      scrollAge <= 8.0 &&
      !this._isPetInViewport(16, 56);
    // 持续滚动中：scrollAge 被滚动事件不断刷新，停滚随行路径永远不触发，
    // 只能等看门狗——长页连续滚动时宠物被留在屏外数秒。离屏满 1.5s 且
    // 仍在滚动即提前回归（含越屏探索停留：用户已滚走，探索让位于跟随）。
    const scrollingNow = scrollAge <= 0.6;

    if (!this._isPetInViewport(16, 56) && this.walker.mode !== 'drag') {
      if (this._offscreenSince === null) this._offscreenSince = this._elapsed;
      const offscreenElapsed = this._elapsed - this._offscreenSince;
      const inActiveExcursionStay = this._excursionActive && this.state === 'platform_stay' && offscreenElapsed < OFFSCREEN_WATCHDOG_SEC;
      const scrollDrivenReturn =
        scrollingNow &&
        this.state !== 'visiting_jump' &&
        offscreenElapsed >= OFFSCREEN_SCROLL_RETURN_SEC;
      // 离屏硬期限（护栏 census）：软回归被 canReturnNow/_returningToViewport
      // 挡住的成员里，paused（快滚 startle 可被连续滚动反复刷新）、
      // leaving_plat（step_to_edge/walkOffEdge 以 ~62px/s 横穿宽平台可达
      // 十余秒，且位置在动、transit 无进展看门狗不触发——2026-12-12 soak
      // 深色页 depth-50 离屏 13s 即此）、visiting_jump 的 approach 横穿、
      // 已发起回归的 approach 横穿，时长都无上界。离屏满看门狗时限即
      // 强制回归，绕过上述软护栏；仅豁免用户正持有/交互（drag 已在外层
      // 排除、表单聚焦、模态让位）与睡眠（going_to_sleep/sleeping 本身
      // 有界，醒后软回归接管）。已在 jump/air 中回归的不重复触发（有界
      // ~1.1s）；approach 横穿超过 1.5s 仍离屏则放弃跳台、直接落回地面，
      // 避免反复重发起 approach 原地打转。
      const hardReturnExempt =
        this._isFormActive() ||
        this.state === 'yielding_form' ||
        this.state === 'yielding_modal' ||
        this.state === 'going_to_sleep' ||
        this.state === 'sleeping';
      const returnInFlight =
        this._returningToViewport &&
        (typeof this.walker.isInFlightTransit === 'function'
          ? this.walker.isInFlightTransit()
          : (this.walker.mode === 'jump' || this.walker.mode === 'air' || this.walker.mode === 'climb' || this.walker.walkingOffEdge));
      const returnApproachStale =
        this._returningToViewport &&
        !returnInFlight &&
        this._returnStartedAt !== null &&
        this._elapsed - this._returnStartedAt >= 1.5;
      if (
        offscreenElapsed >= OFFSCREEN_WATCHDOG_SEC &&
        !hardReturnExempt &&
        !returnInFlight &&
        (!this._returningToViewport || returnApproachStale)
      ) {
        this._beginReturnToViewport(returnApproachStale);
        return;
      }
      if (
        canReturnNow &&
        !this._returningToViewport &&
        (
          scrollDrivenReturn ||
          (
            !inActiveExcursionStay &&
            this.state !== 'leaving_plat' &&
            (
              (this.state !== 'visiting_jump' && scrolledOutToFollow) ||
              offscreenElapsed >= OFFSCREEN_WATCHDOG_SEC
            )
          )
        )
      ) {
        this._beginReturnToViewport();
        return;
      }
    } else if (scrolledOutToFollow && canReturnNow && !this._returningToViewport && !this.walker.isBusy()) {
      this._beginReturnToViewport();
      return;
    } else {
      this._offscreenSince = null;
      if (this.state !== 'visiting_jump' && this.state !== 'leaving_plat') {
        this._returningToViewport = false;
      }
    }

    // 0. transit 无进展看门狗：visiting_*/leaving_plat 依赖 walker 推进，
    // 目标不可达/布局变化等任何原因使位置长时间不动时，放弃在途移动回到
    // 可决策状态，保证这些状态必终止（曾因贴边平台墙面超出地面可达界，
    // approach_ground 原地卡死 visiting_climb 整轮 soak）。
    // 豁免：拖拽（用户持有）、表单聚焦（避让优先）、显式无限攀爬暂停
    // （pauseClimb(0)，dir=0 且无 holdTimer——调用方有意停住）。
    if (this.state === 'visiting_jump' || this.state === 'visiting_climb' || this.state === 'leaving_plat') {
      const explicitClimbHold = typeof this.walker.isManualClimbHold === 'function' && this.walker.isManualClimbHold();
      if (this.walker.mode === 'drag' || explicitClimbHold || this._isFormActive()) {
        this._transitStillSince = null;
      } else if (
        this._transitLastX === null ||
        Math.abs(this.walker.feetX - this._transitLastX) >= 2 ||
        Math.abs(this.walker.feetY - this._transitLastY) >= 2
      ) {
        this._transitLastX = this.walker.feetX;
        this._transitLastY = this.walker.feetY;
        this._transitStillSince = this._elapsed;
      } else if (this._elapsed - this._transitStillSince >= TRANSIT_STILL_WATCHDOG_SEC) {
        this._transitStillSince = null;
        this._transitLastX = null;
        this._transitLastY = null;
        this._climbPausedOnce = false;
        this._excursionActive = false;
        const mode = this.walker.abortTransit();
        if (mode === 'platform') {
          this._enterPlatformStay();
        } else if (mode === 'ground') {
          this._enterGroundIdle(randRange(2.2, 3.8));
        } else {
          // 空中落回地面，借 leaving_plat 的着陆衔接进 ground_idle
          this._setState('leaving_plat', coreT('brain.backToGround'), 0);
        }
        return;
      }
    } else {
      this._transitStillSince = null;
      this._transitLastX = null;
      this._transitLastY = null;
    }

    // 1. 若用户拖拽、跳跃、攀爬或空中下落中，行为大脑保持让位；若正在表单/隐私区聚焦中且已着地，不被落地缓冲延迟避让
    const isTransitBusy = typeof this.walker.isTransitBusy === 'function'
      ? this.walker.isTransitBusy()
      : (this.walker.mode === 'drag' || this.walker.mode === 'air' || this.walker.mode === 'jump' || this.walker.mode === 'climb');
    if (isTransitBusy || (this.walker.isBusy() && !this._isFormActive())) {
      if ((this.state === 'visiting_jump' || this.state === 'visiting_climb') && this.walker.mode === 'platform') {
        this._enterPlatformStay();
      } else if (
        this.state === 'visiting_climb' &&
        this.walker.mode === 'climb' &&
        !this._climbPausedOnce &&
        typeof this.walker.tryMidClimbPause === 'function' &&
        this.walker.tryMidClimbPause(0.62, 0.25, 0.85)
      ) {
        this._climbPausedOnce = true;
      }
      return;
    }

    // 2. 醒来后的开心过渡缓冲
    if (this._happyWakeTimer > 0) {
      this._happyWakeTimer -= dt;
      if (this._happyWakeTimer <= 0) {
        this.pet.setExpression('neutral');
      }
    }

    // 3. 若处于暂停 / 手动命令冷却期内，等待恢复
    if (this.state === 'paused') {
      if (this._elapsed >= this._cooldownUntil) {
        if (!this.autonomy) {
          this._setState('ground_idle', coreT('brain.standBy'), 0);
        } else if (this.walker.mode === 'platform') {
          this._enterPlatformStay();
        } else {
          this._enterGroundIdle(randRange(2.4, 4.0));
        }
      }
      return;
    }

    // 4. 用户正在表单内输入 -> 持续保持可见安全避让与隐私捂眼（硬性纪律：不随 autonomy 关闭）
    if (this._isFormActive()) {
      this._queuedManualCast = null;
      if (this.state !== 'yielding_form') {
        this._onFormFocused();
      } else {
        this._stepYieldingForm();
      }
      return;
    } else if (this.state === 'yielding_form') {
      this._recoverFromFormYield();
      return;
    }

    if (this._queuedManualCast) {
      const q = this._queuedManualCast;
      this._queuedManualCast = null;
      this.castSkill(q.id, q.target, q.opts);
      return;
    }

    // 若站长显式关闭自主行为，仅保留上述表单避让与拖拽让位
    if (!this.autonomy) return;

    // 技能自主调度（低频；活跃/首施延迟/每小时上限在 _maybeAutonomousCast 内）
    this._maybeAutonomousCast();
    if (this._casting) return;

    // 5. 若刚完成平台跳跃或攀爬到达，衔接进 platform_stay
    if (this.state === 'visiting_jump' || this.state === 'visiting_climb') {
      this._climbPausedOnce = false;
      if (this.walker.mode === 'platform') {
        this._enterPlatformStay();
      } else {
        this._excursionActive = false;
        this._enterGroundIdle(randRange(2.2, 3.8));
      }
      return;
    }

    // 6. 正在走下边缘结束并着陆地面/下层台
    if (this.state === 'leaving_plat') {
      this._excursionActive = false;
      if (this.walker.mode === 'platform') {
        this._enterPlatformStay();
      } else if (sleepProfile.canSleep && this._energy <= sleepProfile.sleepThreshold && this._isPetInViewport()) {
        this._beginGoingToSleep(sleepProfile);
      } else {
        this._enterGroundIdle(randRange(2.2, 3.8));
      }
      return;
    }

    // 7. 睡眠前奏（回地面 -> 找安心位置 -> 哈欠伸懒腰 -> 三段式入睡）
    if (this.state === 'going_to_sleep') {
      this._stepGoingToSleep(dt, sleepProfile);
      return;
    }

    // 8. 深度睡眠循环与定时苏醒
    if (this.state === 'sleeping') {
      this._stepSleeping(dt, sleepProfile);
      return;
    }

    // 9. 检查是否按当前昼夜作息进入休息
    if (sleepProfile.canSleep && this._energy <= sleepProfile.sleepThreshold && !this._excursionActive && this._isPetInViewport()) {
      if (!sleepProfile.ambientNapOnly || Math.random() < 0.08) {
        this._beginGoingToSleep(sleepProfile);
        return;
      }
    }

    // 10. 平台上停留序列
    if (this.state === 'platform_stay') {
      if (this.walker.mode !== 'platform') {
        this._excursionActive = false;
        this._enterGroundIdle(randRange(2.2, 3.6));
        return;
      }
      this._stepPlatformStay(dt);
      return;
    }

    // 11. 地面行走中
    if (this.state === 'ground_walk') {
      this._stateTimer -= dt;
      if (!(typeof this.walker.hasWalkTarget === 'function' && this.walker.hasWalkTarget()) || this._stateTimer <= 0) {
        this.walker.cancelWalk();
        this.pet.setSpeed(0).setPose('stand');
        this._chooseNextGroundAction();
      }
      return;
    }

    // 12. 地面待机结束 -> 自主决策下一段生活节拍
    this._stateTimer -= dt;
    if (this._stateTimer <= 0) {
      this._chooseNextGroundAction();
    }
  }

  _canPounceSafely(facing) {
    const m = this.walker.getMetrics();
    const formBox = this._getFocusedFormBox();
    const fwdX = this.walker.feetX + facing * 64;
    if (fwdX < m.minGroundX + 12 || fwdX > m.maxGroundX - 12) return false;
    if (this.perception.isPointBlocked(fwdX, m.groundY - 24, 18, 16)) return false;
    if (formBox && this._isXInsideBox(fwdX, formBox)) return false;
    return true;
  }

  _pickGroundActionPose() {
    const m = this.walker.getMetrics();
    const formBox = this._getFocusedFormBox();
    const sleepProfile = this._getSleepProfile();

    // 先考虑当前面向能否安全扑击
    let pounceFacing = this.walker.facing || 1;
    if (!this._canPounceSafely(pounceFacing)) {
      pounceFacing = -pounceFacing;
    }
    const pounceSafe =
      !formBox &&
      this._energy >= 0.45 &&
      !sleepProfile.isNight &&
      this._canPounceSafely(pounceFacing);

    const candidates = ['stand', 'look_around', 'sit', 'groom', 'eat', 'bounce', 'yawn_stretch', 'wave', 'read'];
    if (pounceSafe) candidates.push('pounce');

    const recent = this._recentActions;
    const recentLen = recent.length;
    const weighted = [];

    for (const pose of candidates) {
      if (pose === this._lastGroundPose) continue;
      let w = 1.0;

      const idx = recent.lastIndexOf(pose);
      if (idx !== -1) {
        const dist = recentLen - 1 - idx;
        if (dist === 0) w *= 0.08;
        else if (dist <= 2) w *= 0.28;
        else w *= 0.55;
      }

      const count = this._actionCounts.get(pose) || 0;
      if (count === 0) w *= 2.4;
      else w /= 1 + count * 0.35;

      // 上下文自然串联倾向
      if (this._justWoke && pose === 'yawn_stretch') w *= 5.0;
      if (this._lastActionKey === 'eat' && pose === 'groom') w *= 4.6;
      if (pose === 'yawn_stretch' && (sleepProfile.isNight || this._energy < 0.48)) w *= 2.4;
      if ((pose === 'bounce' || pose === 'pounce') && this._energy > 0.65 && !sleepProfile.isNight) w *= 1.45;
      if (pose === 'stand') w *= 0.45;

      weighted.push({ item: { pose, pounceFacing }, weight: w });
    }

    const picked = pickWeighted(weighted) || { pose: 'look_around', pounceFacing: 1 };
    this._justWoke = false;
    return picked;
  }

  _enterGroundIdle(duration = 3.2) {
    const { pose, pounceFacing } = this._pickGroundActionPose();
    this._lastGroundPose = pose;
    this._recordAction(pose);

    if (pose === 'pounce') {
      this.walker.facing = pounceFacing;
      this.pet.setFacing(pounceFacing);
    }

    const actualDur =
      pose === 'yawn_stretch'
        ? 2.15
        : pose === 'pounce'
          ? 2.65
          : pose === 'bounce'
            ? randRange(2.6, 3.4)
            : pose === 'groom' || pose === 'eat'
              ? randRange(3.2, 4.4)
              : pose === 'read'
                ? randRange(3.4, 4.8)
                : pose === 'wave'
                  ? 2.4
                  : clamp(duration, 2.2, 4.6);

    const exprMap = {
      wave: 'happy',
      yawn_stretch: 'sleepy',
      sit: 'content',
      groom: 'content',
      eat: 'happy',
      bounce: 'happy',
      pounce: 'happy',
      read: 'thinking',
      look_around: 'neutral',
      stand: 'neutral',
    };
    const expr = exprMap[pose] || 'neutral';
    this.pet.setSpeed(0).setPose(pose).setExpression(expr);
    this._setState('ground_idle', coreT(IDLE_DETAIL_KEYS[pose] || 'brain.idleRest'), actualDur);
  }

  _beginVisitPlatform(plat, vr, preferClimb = null) {
    if (!plat || !vr) return false;
    if (hasBodyEffect(plat.el)) return false; // 本体效果在播的平台不作跳跃/攀爬目标
    const m = this.walker.getMetrics();
    const isOffscreen = vr.top < 72 || vr.top > m.vh - 42;
    const rise = m.groundY - vr.top;
    const climbOk = !isOffscreen && this.walker.canClimbToPlatform(plat);
    const pLabel = this.perception.getKindLabel ? this.perception.getKindLabel(plat.kind) : plat.kindLabel;

    const useClimb = !this.platformOnly && (preferClimb !== null ? preferClimb && climbOk : climbOk && (rise > 90 || Math.random() < 0.38));
    if (useClimb) {
      this._climbPausedOnce = false;
      if (this.walker.climbToPlatform(plat, { allowScroll: false })) {
        this._lastVisitAt = this._elapsed;
        this._recordAction('climb_platform');
        this._setState('visiting_climb', coreT('brain.climbPlat', { label: pLabel }), 0);
        return true;
      }
    }

    if (this.walker.goToPlatform(plat, { allowScroll: false, allowOffscreen: isOffscreen })) {
      this._lastVisitAt = this._elapsed;
      if (isOffscreen) {
        this._excursionActive = true;
        this._lastExcursionAt = this._elapsed;
      }
      this._recordAction('jump_platform');
      this._setState('visiting_jump', coreT(isOffscreen ? 'brain.explorePlat' : 'brain.hopPlat', { label: pLabel }), 0);
      return true;
    }
    return false;
  }

  _chooseNextGroundAction() {
    if (this.platformOnly && this.walker.mode === 'platform') {
      this._enterPlatformStay();
      return;
    }
    const sleepProfile = this._getSleepProfile();
    if (sleepProfile.canSleep && this._energy <= sleepProfile.sleepThreshold && !this._excursionActive && this._isPetInViewport()) {
      if (!sleepProfile.ambientNapOnly || Math.random() < 0.08) {
        this._beginGoingToSleep(sleepProfile);
        return;
      }
    }

    // 若有外部可选决策插件提供合理意图，优先走纪律审查执行
    if (this.decisionProvider) {
      try {
        const intent = this.decisionProvider(this.getDecisionContext());
        if (this.applyDecisionIntent(intent)) return;
      } catch (_) {}
    }

    const visitCool = this._platformVisitCounts.size < 3 ? 4.0 : 5.5;
    const canVisit = this._elapsed - this._lastVisitAt >= visitCool;
    const pickedVisit = canVisit ? this._pickVisitablePlatform() : null;

    // 地面日常与平台遍历均衡衔接：连续地面节拍 >=2 后优先上台沿，避免长期滞留地面
    const visitChance = this._consecutiveGroundBeats >= 2 ? 0.9 : 0.72;
    if (pickedVisit && Math.random() < visitChance) {
      if (this._beginVisitPlatform(pickedVisit.plat, pickedVisit.rect)) {
        this._consecutiveGroundBeats = 0;
        return;
      }
    }

    // 与“地面散步”和“地面多动作停留”交替进行，防止连续原地发呆或只反复走步
    const walkRecentCount = this._recentActions.slice(-2).filter((a) => a === 'walk').length;
    if (this.state !== 'ground_walk' && walkRecentCount === 0 && Math.random() < 0.72) {
      const targetX = this._pickSafeGroundX(20, 120);
      const spd = Math.round(randRange(32, 48));
      if (this.walker.walkToGroundX(targetX, spd)) {
        this._consecutiveGroundBeats += 1;
        this._recordAction('walk');
        this.pet.setExpression('neutral');
        this._setState('ground_walk', coreT('brain.patrolGround'), randRange(2.8, 4.8));
        return;
      }
    }

    this._consecutiveGroundBeats += 1;
    this._enterGroundIdle(randRange(2.0, 3.2));
  }

  _pickPlatformStayPose(plat) {
    if (this._routineQueue.length) {
      const queued = this._routineQueue.shift();
      const supported = Array.isArray(this.walker?.petPack?.supportedPoses) ? this.walker.petPack.supportedPoses : null;
      if (!supported || supported.includes(queued)) return queued;
    }
    const recent = this._recentActions;
    const recentLen = recent.length;
    const defaultPool = this.platformOnly
      ? ['sit', 'look', 'yawn', 'puff', 'stretch', 'scratch']
      : ['sit', 'groom', 'peek', 'look_around', 'read', 'wave', 'bounce'];
    const supported = Array.isArray(this.walker?.petPack?.supportedPoses) ? this.walker.petPack.supportedPoses : null;
    const filtered = supported ? defaultPool.filter((p) => supported.includes(p)) : defaultPool;
    const candidates = filtered.length ? filtered : defaultPool;
    const weighted = [];

    for (const pose of candidates) {
      let w = 1.0;
      const idx = recent.lastIndexOf(pose);
      if (idx !== -1) {
        const dist = recentLen - 1 - idx;
        if (dist === 0) w *= 0.1;
        else if (dist <= 2) w *= 0.35;
      }
      if ((this._actionCounts.get(pose) || 0) === 0) w *= 2.2;

      if ((plat.kind === 'code' || plat.kind === 'quote' || plat.kind === 'heading' || plat.kind === 'card') && (pose === 'read' || pose === 'look')) {
        w *= 2.4 * (0.6 + this.personality.studious);
      }
      if (this._lastActionKey === 'eat' && (pose === 'groom' || pose === 'scratch')) w *= 3.0;
      if ((pose === 'look' || pose === 'look_around' || pose === 'peek') && this.drives.curiosity > 0.6) w *= 1.65;
      if ((pose === 'sit' || pose === 'yawn') && this.drives.energy < 0.45) w *= 2.1;
      if ((pose === 'bounce' || pose === 'puff') && this.drives.mood > 0.72) w *= 1.45;
      if (pose === 'bounce' && this._energy < 0.45) w *= 0.25;
      if (pose === 'peek' && plat.width < 110) w *= 0.45;
      weighted.push({ item: pose, weight: w });
    }
    const chosen = pickWeighted(weighted) || candidates[0] || 'look_around';
    if (chosen === 'stretch' && candidates.includes('look')) {
      this._routineQueue.push('look');
      if (this.platformOnly && this.drives.curiosity > 0.65 && this.skillsEnabled) {
        this._routineQueue.push('skill:camo');
      }
    }
    return chosen;
  }

  _enterPlatformStay() {
    this._returningToViewport = false;
    this._consecutiveGroundBeats = 0;
    const plat = this.walker.anchorPlatform;
    if (!plat) {
      this._excursionActive = false;
      this._enterGroundIdle(2.8);
      return;
    }

    const m = this.walker.getMetrics();
    const vr = this.perception.getViewportRect(plat, true);
    const isOffscreen = !vr || vr.top < 56 || vr.top > m.vh - 42;
    if (isOffscreen) {
      this._excursionActive = true;
    }
    this._recordPlatformVisit(plat);

    // 若当前位于视口外（如首屏下方），仅作短暂 2.6~3.6s 好奇张望/阅读后立刻主动返回视口
    const stayTotal = isOffscreen ? randRange(2.6, 3.6) : randRange(4.8, 7.6);
    this._platformPhase = 'pose';
    this._platformSubTimer = isOffscreen ? stayTotal + 1 : Math.min(stayTotal * 0.52, randRange(3.2, 4.8));

    const pose = isOffscreen
      ? pickRandom(['peek', 'read', 'look_around'])
      : this._pickPlatformStayPose(plat);
    this._recordAction(pose);

    const exprMap = {
      read: 'thinking',
      sit: 'content',
      groom: 'content',
      peek: 'thinking',
      look_around: 'neutral',
      look: 'thinking',
      yawn: 'sleepy',
      puff: 'display',
      stretch: 'content',
      scratch: 'neutral',
      wave: 'happy',
      bounce: 'happy',
    };

    if (pose === 'peek' && vr) {
      const mid = plat.standMinOffset + (plat.standMaxOffset - plat.standMinOffset) * 0.5;
      const edgeFacing = this.walker.platformOffsetX >= mid ? 1 : -1;
      this.walker.facing = edgeFacing;
      this.pet.setFacing(edgeFacing);
    }

    this.pet.setSpeed(0).setPose(pose).setExpression(exprMap[pose] || 'neutral');
    const pLabel = this.perception.getKindLabel ? this.perception.getKindLabel(plat.kind) : plat.kindLabel;
    const act = coreT(PLATFORM_ACT_KEYS[pose] || 'brain.actDefault');
    this._setState('platform_stay', coreT('brain.stayFormat', { label: pLabel, act }), stayTotal);
  }

  _stepPlatformStay(dt) {
    this._stateTimer -= dt;
    this._platformSubTimer -= dt;

    if (this._stateTimer <= 0) {
      const plat = this.walker.anchorPlatform;
      const rect = plat ? this.perception.getViewportRect(plat, true) : null;
      const m = this.walker.getMetrics();
      const wasOffscreen = this._excursionActive || !rect || rect.top < 72 || rect.top > m.vh - 42;

      if (wasOffscreen) {
        this._beginReturnToViewport();
        return;
      }

      if (this.decisionProvider) {
        try {
          const intent = this.decisionProvider(this.getDecisionContext());
          if (intent && (intent.type === 'jump_platform' || intent.type === 'leave_platform') && this.applyDecisionIntent(intent)) {
            return;
          }
        } catch (_) {}
      }

      if (this.platformOnly) {
        const nextChoice = this._pickVisitablePlatform();
        if (nextChoice && nextChoice.plat.id !== plat?.id && this._beginVisitPlatform(nextChoice.plat, nextChoice.rect, false)) {
          return;
        }
        this._enterPlatformStay();
        return;
      }

      const rise = rect ? m.groundY - rect.top : 0;
      const safeClimbSide = plat && rect ? this._pickSafeClimbDownSide(plat, rect) : null;
      const safeEdge = plat && rect ? this._pickSafeEdgeDir(plat, rect) : null;

      if (safeClimbSide && (rise > 90 || Math.random() < 0.45)) {
        if (this.walker.climbDownFromPlatform(safeClimbSide)) {
          this._setState('leaving_plat', coreT('brain.climbDown'), 0);
          return;
        }
      }

      // 优先检查走下/爬下会否被正下方已经常去过的枢纽台面（如 Hero 大图）接住
      const directHopBias = (!safeEdge || safeEdge.catchOverused) ? 0.68 : 0.34;

      if (Math.random() < directHopBias) {
        const nextChoice = this._pickVisitablePlatform();
        if (nextChoice && nextChoice.plat.id !== plat?.id && this._beginVisitPlatform(nextChoice.plat, nextChoice.rect, false)) {
          return;
        }
      }

      if (safeEdge && !safeEdge.catchOverused && Math.random() < 0.68) {
        this.walker.walkOffEdge(safeEdge.dir);
        this._setState('leaving_plat', coreT('brain.stepOffLedge'), 0);
      } else {
        this.walker.returnToGround(false);
        this._setState('leaving_plat', coreT('brain.dropGround'), 0);
      }
      return;
    }

    if (this._platformSubTimer <= 0 && !(typeof this.walker.hasWalkTarget === 'function' && this.walker.hasWalkTarget())) {
      if (this.decisionProvider) {
        try {
          const intent = this.decisionProvider(this.getDecisionContext());
          if (intent && (intent.type === 'walk_platform' || intent.type === 'idle_action') && this.applyDecisionIntent(intent)) {
            return;
          }
        } catch (_) {}
      }
      const plat = this.walker.anchorPlatform;
      const span = plat ? plat.standMaxOffset - plat.standMinOffset : 0;
      if (this._platformPhase === 'pose' && span > 46) {
        this._platformPhase = 'stroll';
        this._platformSubTimer = randRange(2.0, 3.4);
        const dest = Math.random() < 0.45
          ? (this.walker.platformOffsetX < plat.standMinOffset + span * 0.5 ? plat.standMaxOffset - 4 : plat.standMinOffset + 4)
          : randRange(plat.standMinOffset + 6, plat.standMaxOffset - 6);
        this.walker.walkOnPlatformTo(dest, 28);
        this.pet.setExpression('neutral');
      } else {
        this._platformPhase = 'pose';
        this._platformSubTimer = Math.max(2.2, this._stateTimer);
        if (this._routineQueue[0] === 'skill:camo') {
          this._routineQueue.shift();
          if (plat && this.skillsEnabled && this.castSkill('camo', plat, { source: 'autonomous' })) {
            return;
          }
        }
        const nextPose = plat ? this._pickPlatformStayPose(plat) : pickRandom(['sit', 'groom', 'peek', 'look_around']);
        this._recordAction(nextPose);
        const exprMap = { sit: 'happy', groom: 'content', peek: 'thinking', look_around: 'neutral', read: 'thinking', wave: 'happy', bounce: 'happy' };
        this.pet.setSpeed(0).setPose(nextPose).setExpression(exprMap[nextPose] || 'neutral');
      }
    }
  }

  _beginGoingToSleep(sleepProfile = this._getSleepProfile()) {
    if (!this.platformOnly && this.walker.mode === 'platform') {
      this.walker.returnToGround();
    }
    this._isAmbientDayNap = !sleepProfile.isNight;
    this._sleepSubPhase = 'approach';
    this._setState('going_to_sleep', coreT(sleepProfile.isNight ? 'brain.sleepApproachNight' : 'brain.sleepApproachNap'), this.platformOnly ? 0.6 : 7.5);
  }

  _stepGoingToSleep(dt, sleepProfile) {
    if (!this.platformOnly && this.walker.mode !== 'ground') return;
    if (this.platformOnly && this.walker.isBusy()) return;

    if (this._sleepSubPhase === 'approach') {
      this._stateTimer -= dt;
      if (this.platformOnly || !(typeof this.walker.hasWalkTarget === 'function' && this.walker.hasWalkTarget()) || this._stateTimer <= 0) {
        this.walker.cancelWalk();
        if (!this.platformOnly) {
          const restX = this._pickSafeGroundX(48, 30);
          if (this._stateTimer > 1.5 && Math.abs(restX - this.walker.feetX) > 28) {
            this.walker.walkToGroundX(restX, 34);
            return;
          }
        }
        this._sleepSubPhase = 'yawn';
        this._stateTimer = 2.02;
        this._recordAction('yawn_stretch');
        this.pet.setSpeed(0).setPose('yawn_stretch').setExpression('sleepy');
        return;
      }
    }

    if (this._sleepSubPhase === 'yawn') {
      this._stateTimer -= dt;
      if (this._stateTimer <= 0) {
        this._sleepSubPhase = 'sleeping';
        this._sleepElapsed = 0;
        this._sleepDuration = randRange(sleepProfile.sleepDurMin, sleepProfile.sleepDurMax);
        if (!sleepProfile.isNight) {
          this._lastDaytimeNapAt = this._elapsed;
        }
        this._recordAction('sleep');
        this.pet.setSpeed(0).setExpression('sleepy').sleep();
        this._setState('sleeping', coreT(sleepProfile.isNight ? 'brain.sleepNight' : 'brain.sleepNap'), this._sleepDuration);
      }
    }
  }

  _stepSleeping(dt, sleepProfile) {
    if (this._sleepSubPhase === 'waking') {
      this._stateTimer -= dt;
      if (this._stateTimer <= 0) {
        this._sleepSubPhase = 'approach';
        this._isAmbientDayNap = false;
        this._justWoke = true;
        this._happyWakeTimer = 2.0;
        this.pet.setExpression('happy');
        this._enterGroundIdle(2.2);
      }
      return;
    }

    // 若调试/跨时间点切回白天且原本不是长睡模式或能量已充沛，自然醒来
    if (!sleepProfile.isNight && !this._isAmbientDayNap && this._sleepElapsed >= 3.0) {
      this._sleepSubPhase = 'waking';
      this._stateTimer = 1.2;
      this.pet.wake();
      return;
    }

    this._sleepElapsed += dt;
    if (this._sleepElapsed >= this._sleepDuration || (this._sleepElapsed >= (sleepProfile.isNight ? 20 : 8) && this._energy >= 0.94)) {
      this._sleepSubPhase = 'waking';
      this._stateTimer = 1.2;
      this.pet.wake();
    }
  }

  /* ==================== 技能系统 ==================== */

  _skillPool() {
    const pack = this.walker.petPack || {};
    const declared = Array.isArray(pack.skills) ? pack.skills : [];
    const valid = declared.filter((sk) => sk && typeof sk.id === 'string'
      && (PAGE_INTERACTIONS.includes(sk.interaction)
        || SKILL_ELEMENTS.includes(sk.element)
        || (this.skillPerformer && typeof sk.verb === 'string')));
    return valid.length ? valid : GENERIC_SKILLS;
  }

  getSkills() {
    return this._skillPool().map((sk) => ({
      ...sk,
      cooldownReady: this._elapsed >= (this._skillCooldownUntil.get(sk.id) || 0),
    }));
  }

  _skillText(skill, field) {
    const bag = skill[field] || {};
    const zh = pawgeI18n.getLocale && pawgeI18n.getLocale().startsWith('zh');
    return (zh ? bag['zh-CN'] || bag.en : bag.en || bag['zh-CN']) || skill.id;
  }

  _skillTargetOk(platOrEl) {
    if (!platOrEl) return null;
    const plat = platOrEl.nodeType === 1 ? this.perception.getPlatformByEl(platOrEl) : platOrEl;
    const el = platOrEl.nodeType === 1 ? platOrEl : platOrEl.el;
    if (!el || !el.isConnected) return null;
    if (el.matches('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [data-pawge-zone]')) return null;
    if (el.closest('[data-pawge-zone], [data-pawge-ignore], [aria-hidden="true"]')) return null;
    if (el.querySelector && el.querySelector('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [data-pawge-zone]')) return null;
    if (this.perception.classifyElement && this.perception.classifyElement(el).sensitive) return null;
    const ae = document.activeElement;
    if (ae && ae !== document.body && (ae === el || el.contains(ae))) return null;
    try { if (el.matches(':hover') || el.matches(':active')) return null; } catch (_) {}
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 820;
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    if (rect.width < 24 || rect.height < 12) return null;
    if (cx < 4 || cx > vw - 4 || cy < 4 || cy > vh - 4) return null;
    const guess = (plat && plat.materialGuess)
      || inferMaterial(el, { kind: plat ? plat.kind : undefined, bias: (this.walker.petPack || {}).materialBias });
    return { plat: plat || null, el, rect, guess };
  }

  _skillCandidates() {
    const out = [];
    const seen = new Set();
    for (const plat of this.perception.platforms) {
      const cand = this._skillTargetOk(plat);
      if (cand) { out.push(cand); seen.add(cand.el); }
    }
    // 页面互动落在内容上：平台之外的标题/段落/列表/文章块也是候选
    // （划重点要一行字、摘字要一个标题），同样过禁区/交互/视口检查。
    try {
      const blocks = document.querySelectorAll(
        'h1, h2, h3, h4, p, li, blockquote, figcaption, article, section');
      const extras = [];
      for (const el of blocks) {
        if (extras.length >= 160) break;
        if (seen.has(el)) continue;
        if (el.closest('header, footer, nav, form, a, button, [data-pawge-zone], [data-pawge-ignore]')) continue;
        const text = (el.innerText || '').trim();
        if (text.length < 4) continue;
        const cand = this._skillTargetOk(el);
        if (cand) extras.push(cand);
      }
      extras.sort((a, b) => {
        const score = (c) => (/^H[1-6]$/.test(c.el.tagName) ? 3 : 0)
          + Math.min(c.rect.width, 640) / 320 + Math.min(c.rect.height, 240) / 240;
        return score(b) - score(a);
      });
      out.push(...extras.slice(0, 24));
    } catch (_) { /* 无 DOM 环境时只用平台候选 */ }
    return out;
  }

  _scoreSkillTarget(skill, cand) {
    // 页面互动先看内容是否成立（摘字要有字、折角要有够大的卡片），
    // 材质亲和只作次级偏好——技能的后果落在内容上，不是元素命中。
    const suitability = pageSkillSuitability(skillInteraction(skill), cand.el);
    if (suitability <= 0) return 0;
    let score = 0.3 + suitability + skillAffinity(skill.element, cand.guess) * 0.35;
    const pref = skill.targetPreference || {};
    if (Array.isArray(pref.materials) && pref.materials.includes(cand.guess.material)) score += 0.85;
    if (Array.isArray(pref.platformKinds) && cand.plat && pref.platformKinds.includes(cand.plat.kind)) score += 0.5;
    const platId = cand.plat ? cand.plat.id : null;
    const recentIdx = platId ? this._recentCastPlatformIds.lastIndexOf(platId) : -1;
    if (recentIdx !== -1) {
      const dist = this._recentCastPlatformIds.length - 1 - recentIdx;
      score *= dist === 0 ? 0.3 : dist === 1 ? 0.55 : 0.8;
    }
    if (cand.plat && this.walker.anchorPlatform && cand.plat.id === this.walker.anchorPlatform.id) score *= 0.55;
    // 后果要落在宠物“手边”才读作它做的事：距离惩罚要够强，
    // 否则技能总落在页面另一头，与宠物脱节（li 的核心批评）。
    const dx = cand.rect.left + cand.rect.width / 2 - this.walker.feetX;
    const dy = cand.rect.top + cand.rect.height / 2 - this.walker.feetY;
    // 纵向距离更“远”：宠物在地面时，头顶 500px 的标题后果再好看也与它脱节；
    // 同层/近层内容优先，宁可对脚边的段落做事。
    const dist = Math.hypot(dx, dy * 1.35);
    score *= 1 / (1 + Math.pow(dist / 400, 1.9));
    return Math.max(0, score);
  }

  _pickSkillAndTarget(skillId, candidates, ignoreCooldown = false) {
    const pool = this._skillPool().filter((sk) => ignoreCooldown || this._elapsed >= (this._skillCooldownUntil.get(sk.id) || 0));
    const skills = skillId ? pool.filter((sk) => sk.id === skillId) : pool;
    if (!skills.length || !candidates.length) return null;
    const entries = [];
    for (const skill of skills) {
      let best = 0;
      for (const cand of candidates) best = Math.max(best, this._scoreSkillTarget(skill, cand));
      if (best > 0) entries.push({ item: skill, weight: Math.max(0.05, (skill.weight || 1)) * best });
    }
    if (!entries.length) return null;
    const skill = skillId ? skills[0] : pickWeighted(entries);
    const targetEntries = candidates
      .map((cand) => ({ item: cand, weight: Math.pow(this._scoreSkillTarget(skill, cand), 2) }))
      .filter((e) => e.weight > 0);
    if (!targetEntries.length) return null;
    const target = pickWeighted(targetEntries);
    return target ? { skill, target } : null;
  }

  _canCastNow(isManual = false) {
    if (!this.skillsEnabled) return false;
    if (this._isFormActive()) return false;
    if (this.perception.modalState && this.perception.modalState.active) return false;
    if (this.walker.mode === 'drag') return false;
    if (isManual) return true;
    if (this._casting) return false;
    if (this.walker.mode !== 'ground' && this.walker.mode !== 'platform') return false;
    if (typeof this.walker.hasPendingTransit === 'function' && this.walker.hasPendingTransit()) return false;
    if (['sleeping', 'going_to_sleep', 'yielding_form', 'yielding_modal', 'visiting_jump', 'visiting_climb', 'leaving_plat'].includes(this.state)) {
      return false;
    }
    if (!this._isPetInViewport(48, 20)) return false;
    return true;
  }

  _bodyExemptEls() {
    if (typeof this.walker.getActivePlatformRefs === 'function') {
      return this.walker.getActivePlatformRefs();
    }
    return this.walker.anchorPlatform ? [this.walker.anchorPlatform] : [];
  }

  _showShoutBubble(skill) {
    if (!this.speechEnabled || this._reducedMotion || !this.bubble) return;
    const name = this._skillText(skill, 'name');
    const line = this._skillText(skill, 'line');
    const text = line && line !== name ? `${name} · ${line}` : name;
    const slot = this.walker.slotEl;
    if (slot) {
      this.bubble.show(text, slot, 1750);
      return;
    }
    const vp = typeof this.walker.getViewportFeet === 'function'
      ? this.walker.getViewportFeet()
      : { x: this.walker.feetX, y: this.walker.feetY };
    this.bubble.show(line || name, { x: vp.x, y: vp.y - 112 }, 1750);
  }

  _hideShoutBubble() {
    if (this.bubble) this.bubble.hide();
  }

  /**
   * 施放技能。id 省略时情境选技能；target 可为平台对象或 DOM 元素，省略时情境选目标。
   * 返回是否成功起手（目标内容不成立时中止，不进冷却、不触发 onSkill）。
   */
  castSkill(id = null, target = null, opts = {}) {
    const isManual = !opts?.source || opts.source === 'manual';
    if (!this._canCastNow(isManual)) return false;
    if (isManual) {
      this._queuedManualCast = null;
      if (this._casting) this._cancelCast();
      if (this.state === 'sleeping' || this.state === 'going_to_sleep') {
        if (typeof this.pet.wake === 'function') this.pet.wake();
      }
      if (this.walker.mode === 'air' || this.walker.mode === 'jump' || this.walker.mode === 'climb') {
        this._queuedManualCast = { id, target, opts };
        if (typeof this.walker.abortTransit === 'function') this.walker.abortTransit();
        return true;
      }
      if ((typeof this.walker.hasPendingTransit === 'function' && this.walker.hasPendingTransit())
        || ['visiting_jump', 'visiting_climb', 'leaving_plat'].includes(this.state)) {
        if (typeof this.walker.abortTransit === 'function') this.walker.abortTransit();
      }
    }
    let skill = null;
    let cand = null;
    if (this.skillPerformer) {
      const pool = this._skillPool().filter((sk) => isManual || this._elapsed >= (this._skillCooldownUntil.get(sk.id) || 0));
      skill = id
        ? (pool.find((sk) => sk.id === id || sk.verb === id) || null)
        : (pool.length ? pickRandom(pool) : null);
      if (!skill) return false;
      const plat = this.walker.anchorPlatform?._raw || this.walker.anchorPlatform || this.perception.platforms[0] || null;
      const targetEl = target?.nodeType === 1 ? target : (target?.el || plat?.el || document.body);
      const rect = targetEl ? targetEl.getBoundingClientRect() : { left: 0, top: 0, width: 100, height: 40 };
      const guess = (plat && plat.materialGuess) || inferMaterial(targetEl, { kind: plat?.kind });
      cand = { plat, el: targetEl, rect, guess };
    } else if (target) {
      cand = this._skillTargetOk(target);
      if (!cand) return false;
      const pool = this._skillPool().filter((sk) => isManual || this._elapsed >= (this._skillCooldownUntil.get(sk.id) || 0));
      if (id) {
        skill = pool.find((sk) => sk.id === id) || null;
        if (!skill) return false;
        if (pageSkillSuitability(skillInteraction(skill), cand.el) <= 0) return false;
      } else {
        const entries = pool
          .map((sk) => ({
            item: sk,
            weight: Math.max(0.05, sk.weight || 1) * this._scoreSkillTarget(sk, cand),
          }))
          .filter((e) => e.weight > 0);
        if (!entries.length) return false;
        skill = pickWeighted(entries);
        if (!skill) return false;
      }
    } else {
      const picked = this._pickSkillAndTarget(id, this._skillCandidates(), isManual);
      if (!picked) return false;
      skill = picked.skill;
      cand = picked.target;
    }

    const cast = {
      skill, cand, source: opts.source || 'manual',
      timers: [], handles: [], settled: false, cancelled: false, transit: null,
    };
    this._casting = cast;
    if (this.onCastChange) {
      try { this.onCastChange(this.skillPerformer ? (skill.verb || skill.id) : skill.id); } catch (_) {}
    }
    this.walker.cancelWalk();
    if (typeof this.walker.cancelTravel === 'function') this.walker.cancelTravel();

    if (this.skillPerformer) {
      this._setState('casting', coreT('brain.casting', { name: this._skillText(skill, 'name') }), 0);
      const started = this.skillPerformer.cast(skill, cand, {
        fxMode: this.skillEffects,
        reduced: this._reducedMotion,
        speech: this.speechEnabled,
        line: this._skillText(skill, 'line') || this._skillText(skill, 'name'),
        getLocale: () => (pawgeI18n.getLocale ? pawgeI18n.getLocale() : 'zh-CN'),
        onSettle: () => {
          if (this._casting === cast && !cast.settled) {
            this._settleCast(cast, 0);
          }
        },
        onComplete: () => {
          if (this._casting === cast) {
            if (!cast.settled) this._settleCast(cast, 0);
            this._finishCast(cast);
          }
        },
      });
      if (!started) {
        this._casting = null;
        if (this.onCastChange) { try { this.onCastChange(null); } catch (_) {} }
        if (this.autonomy && this.walker.mode === 'platform') this._enterPlatformStay();
        return false;
      }
      return true;
    }
    if (typeof this.walker.cancelTravel === 'function') this.walker.cancelTravel();
    const rect = cand.el.getBoundingClientRect();
    const facing = rect.left + rect.width / 2 >= this.walker.feetX ? 1 : -1;
    this.walker.facing = facing;
    this.pet.setFacing(facing);
    this.pet.setLook(facing * 80, clamp((rect.top - this.walker.feetY) / 4, -42, 42));
    this._setState('casting', coreT('brain.casting', { name: this._skillText(skill, 'name') }), 0);

    // 移动纪律：目标不在手边就先老老实实走/爬过去再施放，不隔空施法、
    // 不画牵引线。reduced-motion / skillEffects off 不旅行，原地温和处理。
    // 用边缘距离而不是中心距离：宽卡片中心远，但宠物站在它边上就是手边，
    // 不该为了“接近中心”再绕行几秒。后果锚点也随宠物侧取。
    const edgeDx = Math.max(rect.left - this.walker.feetX, 0, this.walker.feetX - rect.right);
    const edgeDy = Math.max(rect.top - this.walker.feetY, 0, this.walker.feetY - rect.bottom);
    const dist = Math.hypot(edgeDx, edgeDy);
    const onTarget = this.walker.mode === 'platform'
      && this.walker.anchorPlatform?.el === cand.el;
    if (!this._reducedMotion && this.skillEffects !== 'off' && !onTarget && dist > 285) {
      cast.transit = { startedAt: this._elapsed, leg: 'approach' };
      this.pet.setSpeed(0).setExpression('thinking').setPose('stand');
      return true;
    }
    this._beginCastRelease(cast);
    return true;
  }

  /** 接近阶段：下降→地面行走→（目标高且可爬时）爬上目标台，到达后释放 */
  _stepCastTransit(cast) {
    const { cand } = cast;
    const el = cand.el;
    const abort = () => {
      cast.transit = null;
      cast.settled = true;
      this.walker.cancelWalk(true);
      if (typeof this.walker.cancelTravel === 'function') this.walker.cancelTravel();
      this._finishCast(cast, true);
    };
    if (!el.isConnected || this._elapsed - cast.transit.startedAt > 18) { abort(); return; }
    try { if (el.matches(':hover') || el.matches(':active')) { abort(); return; } } catch (_) {}
    const w = this.walker;
    // 在途移动（爬/跳/走下边缘/落地缓冲/地面行走）未完，先等
    if (w.mode === 'air' || w.mode === 'jump' || w.mode === 'climb'
      || w._approach || w.walkingOffEdge || w.isLanding()) return;
    const rect = el.getBoundingClientRect();
    const m = w.getMetrics();
    if (w.mode === 'platform') {
      if (w.anchorPlatform?.el === el
        || (cast.transit.perchEl && w.anchorPlatform?.el === cast.transit.perchEl)) {
        cast.transit = null; this._beginCastRelease(cast); return;
      }
      const edgeDx = Math.max(rect.left - w.feetX, 0, w.feetX - rect.right);
      const edgeDy = Math.max(rect.top - w.feetY, 0, w.feetY - rect.bottom);
      if (Math.hypot(edgeDx, edgeDy) <= 285) { cast.transit = null; this._beginCastRelease(cast); return; }
      cast.transit.leg = 'descend';
      w.returnToGround();
      return;
    }
    if (w.mode !== 'ground') return;
    if (w._walkTarget) return; // 正在走过去
    // 目标在手够不着的高处：爬上目标台再施放（站在内容边上做事），
    // 而不是站在地面隔空把后果扔上去。头顶空间不足（标题贴视口顶）时
    // 退而爬上目标下方最近的台子，在近处施放。
    const plat = cand.plat || (this.perception.getPlatformByEl
      ? this.perception.getPlatformByEl(el) : null);
    if (rect.bottom < m.groundY - 150) {
      if (plat && rect.top > 88
        && this.perception.isClimbablePlatform(plat) && w.canClimbToPlatform(plat)) {
        cast.transit.leg = 'climb';
        if (w.climbToPlatform(plat, { allowScroll: false })) return;
      }
      if (!cast.transit.perchTried) {
        cast.transit.perchTried = true;
        let perch = null;
        for (const p of this.perception.platforms || []) {
          if (!p.el || p.el === el || el.contains(p.el) || p.el.contains(el)) continue;
          const pr = p.el.getBoundingClientRect();
          if (pr.top < rect.bottom + 36 || pr.top > rect.bottom + 200 || pr.top > m.groundY - 140 || pr.top < 88) continue;
          const overlap = Math.min(pr.right, rect.right) - Math.max(pr.left, rect.left);
          if (overlap < 90) continue;
          if (!this.perception.isClimbablePlatform(p) || !w.canClimbToPlatform(p)) continue;
          if (!perch || pr.top < perch.top) perch = { plat: p, top: pr.top };
        }
        if (perch) {
          cast.transit.perchEl = perch.plat.el;
          cast.transit.leg = 'climb-perch';
          if (w.climbToPlatform(perch.plat, { allowScroll: false })) return;
          cast.transit.perchEl = null;
        }
      }
    }
    const cx = rect.left + rect.width / 2;
    const side = w.feetX < cx ? -1 : 1;
    // 站到目标侧边（不是宽卡片正下方）：后果锚点随宠物侧取，距离最短
    const desiredX = clamp(cx + side * (rect.width / 2 + 56),
      m.minGroundX, m.maxGroundX);
    if (Math.abs(desiredX - w.feetX) > 52) {
      cast.transit.leg = 'walk';
      const facing = desiredX >= w.feetX ? 1 : -1;
      w.facing = facing;
      this.pet.setFacing(facing);
      // 赶去做事的步速：小跑接近（仍是老老实实走过去），不拖沓
      if (w.walkToGroundX(desiredX, 138)) return;
      // 行走被拒（落地缓冲等）：下一拍重试，超时兜底在上方
      return;
    }
    cast.transit = null;
    this._beginCastRelease(cast);
  }

  /** 到达手边后的释放：蓄力姿态 + 喊名气泡 + 风up 后落地互动 */
  _beginCastRelease(cast) {
    const { skill, cand } = cast;
    this.walker.cancelWalk();
    const rect = cand.el.getBoundingClientRect();
    const facing = rect.left + rect.width / 2 >= this.walker.feetX ? 1 : -1;
    this.walker.facing = facing;
    this.pet.setFacing(facing);
    this.pet.setLook(facing * 80, clamp((rect.top - this.walker.feetY) / 4, -42, 42));
    const pack = this.walker.petPack || {};
    const supported = Array.isArray(pack.supportedPoses) ? pack.supportedPoses : null;
    const pose = skill.pose || 'cast';
    // 从蓄力段进入（cast_enter → cast 保持 → cast_exit），且保持时长覆盖
    // 互动主体：摘字/放大镜播 3 秒多，宠物不能 1 秒就站回去发呆。
    const enterPose = pose === 'cast' ? 'cast_enter' : pose;
    const usePose = (!supported || supported.includes(enterPose)) && this.pet.poseRegistry && this.pet.poseRegistry.has(enterPose)
      ? enterPose : 'stand';
    this.pet.setSpeed(0).setExpression('thinking');
    if (typeof this.pet.setCastPose === 'function') {
      const holdMs = skillTiming(skill).castMs + 500;
      this.pet.setCastPose(this._reducedMotion ? null
        : { ...(skill.castPose || { variant: 'sweep', amplitude: 0.8, wind: 0.8 }), holdMs });
    }
    if (!this._reducedMotion) this.pet.setPose(usePose);
    else this.pet.setPose('stand');
    this._showShoutBubble(skill);
    const windupMs = this._reducedMotion ? 140 : 430;
    cast.timers.push(setTimeout(() => this._releaseCast(cast), windupMs));
  }

  _releaseCast(cast) {
    if (this._casting !== cast || cast.settled) return;
    const { skill, cand } = cast;
    if (this.skillEffects === 'off') {
      // 只喊名：不对页面做任何事，仍进冷却并回调
      this._settleCast(cast, 0);
      cast.timers.push(setTimeout(() => this._finishCast(cast), 620));
      return;
    }
    // 页面互动：后果直接落在内容上（划线/折角/盖章/摘字/放大/系书签），
    // 从宠物手边出发、停留数秒再恢复；几何不成立则无冷却中止。
    const handle = playPageSkill(cand.el, skill, {
      skillEffects: this._reducedMotion ? 'visual' : this.skillEffects,
      reducedMotion: this._reducedMotion,
      fromPt: { x: this.walker.feetX + this.walker.facing * 26, y: this.walker.feetY - 64 },
      facing: this.walker.facing,
      locale: pawgeI18n.getLocale ? pawgeI18n.getLocale() : 'en',
      bodyExempt: this._bodyExemptEls(),
    });
    if (!handle) {
      cast.settled = true;
      this._finishCast(cast, true);
      return;
    }
    cast.handles.push(handle);
    this._activeFxHandles.add(handle);
    setTimeout(() => this._activeFxHandles.delete(handle), handle.durationMs + 600);
    this._settleCast(cast, 0);
    this.pet.setExpression('happy');
    // 施法姿态保持到互动主体完成；标记类后果可在此之后继续停留再恢复
    cast.timers.push(setTimeout(() => this._finishCast(cast), handle.castMs));
  }

  _settleCast(cast, chained) {
    const { skill, cand } = cast;
    cast.settled = true;
    this._skillCooldownUntil.set(skill.id, this._elapsed + (skill.cooldownMs || 45000) / 1000);
    this._lastCastAt = this._elapsed;
    if (cand.plat) {
      this._recentCastPlatformIds.push(cand.plat.id);
      while (this._recentCastPlatformIds.length > 5) this._recentCastPlatformIds.shift();
    }
    if (cast.source === 'autonomous' || cast.source === 'intent') {
      this._skillCastTimes.push(this._elapsed);
    }
    this._recordAction(`skill:${skill.id}`);
    if (this.onSkill) {
      try {
        this.onSkill({
          skillId: skill.id,
          element: skill.element,
          interaction: skillInteraction(skill),
          targetMaterial: cand.guess.material,
          confidence: cand.guess.confidence,
          chained,
        });
      } catch (_) {}
    }
  }

  _finishCast(cast, aborted = false) {
    if (this._casting !== cast) return;
    this._casting = null;
    if (this.onCastChange) {
      try { this.onCastChange(null); } catch (_) {}
    }
    for (const t of cast.timers) clearTimeout(t);
    if (typeof this.pet.setCastPose === 'function') this.pet.setCastPose(null);
    if (aborted) this._hideShoutBubble();
    this.pet.setExpression('neutral');
    if (this.walker.mode === 'climb' || this.walker.mode === 'air'
      || this.walker.mode === 'jump' || this.walker.walkingOffEdge) {
      // 接近途中中止：诚实下降/落地后由 leaving_plat 衔接
      this.walker.returnToGround();
      this._setState('leaving_plat', coreT('brain.backToGround'), 0);
    } else if (!this.autonomy) {
      this.pet.setSpeed(0).setPose('stand');
      this._setState('ground_idle', coreT('brain.standBy'), 0);
    } else if (this.walker.mode === 'platform') {
      // 先经 cast_exit 收势回 stand，再由 platform_stay 节拍接管选动作
      this.pet.setSpeed(0).setPose('stand');
      this._platformPhase = 'pose';
      this._platformSubTimer = 3.2;
      this._setState('platform_stay', coreT('brain.actDefault'), 5.2);
    } else {
      this.pet.setSpeed(0).setPose('stand');
      this._setState('ground_idle', coreT('brain.idleRest'), randRange(2.4, 3.6));
    }
  }

  _cancelCast() {
    const cast = this._casting;
    if (!cast) return;
    this._casting = null;
    cast.cancelled = true;
    if (this.onCastChange) {
      try { this.onCastChange(null); } catch (_) {}
    }
    if (this.skillPerformer) {
      this.skillPerformer.cancel();
    }
    if (cast.transit) {
      cast.transit = null;
      this.walker.cancelWalk(true);
      if (typeof this.walker.cancelTravel === 'function') this.walker.cancelTravel();
      this.walker.returnToGround();
    }
    for (const t of cast.timers) clearTimeout(t);
    for (const h of cast.handles) h.cancel();
    if (typeof this.pet.setCastPose === 'function') this.pet.setCastPose(null);
    this._hideShoutBubble();
  }

  _maybeAutonomousCast() {
    if (!this.skillsEnabled || this._reducedMotion || this._casting) return;
    if (this._elapsed < this._nextSkillAt) return;
    if (this.state !== 'ground_idle' && this.state !== 'platform_stay') return;
    if (typeof document !== 'undefined' && document.hidden) return;
    if (this._userIdleTime >= 180) return; // 活跃定义：最近 3 分钟有输入
    const cap = SKILL_HOURLY_CAP[this.skillFrequency];
    this._skillCastTimes = this._skillCastTimes.filter((t) => this._elapsed - t < 3600);
    const interval = () => randRange(120, 300) / SKILL_FREQ_FACTOR[this.skillFrequency];
    if (this._skillCastTimes.length >= cap) {
      this._nextSkillAt = this._elapsed + 300;
      return;
    }
    if (this.castSkill(null, null, { source: 'autonomous' })) {
      this._nextSkillAt = this._elapsed + interval();
    } else {
      this._nextSkillAt = this._elapsed + 45;
    }
  }


  destroy() {
    ACTIVE_BRAINS.delete(this);
    this._flushMemory(true);
    this._queuedManualCast = null;
    this._cancelCast();
    clearTimeout(this._clickCastTimer);
    for (const h of this._activeFxHandles) h.cancel();
    this._activeFxHandles.clear();
    if (this._ownsBubble && this.bubble) { this.bubble.destroy(); this.bubble = null; }
    if (this._raf) cancelAnimationFrame(this._raf);
    for (const off of this._bound) off();
    this._bound = [];
  }
}

// ===== packages/core/src/overlay.js =====
/**
 * Pawge Perception Overlay — 轻量级「感知可视化」固定浮层
 * - 绿色实顶边 + 虚线框标出全部可站立平台（标签点击可直接触发宠物走跳上去）
 * - 珊瑚红虚线框标出密码、支付、验证码敏感禁区（完全 pointer-events: none，不遮挡表单输入）
 * - 滚动同步完全走 GPU transform: translate3d，零强制重排
 */

const STYLE_ID = 'pawge-perception-overlay-styles';
let _activeOverlays = 0;

function ensureStyles() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
.pawge-perception-overlay {
  position: fixed;
  inset: 0;
  z-index: 15;
  pointer-events: none;
  overflow: hidden;
  display: none;
}
.pawge-perception-overlay.is-visible {
  display: block;
}
.pawge-vis-platform,
.pawge-vis-zone {
  position: fixed;
  top: 0;
  left: 0;
  box-sizing: border-box;
  will-change: transform;
}
.pawge-vis-platform {
  border: 1.5px dashed rgba(64, 196, 146, 0.78);
  border-top: 3px solid #3EC896;
  background: rgba(62, 200, 150, 0.06);
  border-radius: 6px;
  pointer-events: auto;
  cursor: pointer;
  transition: background-color 0.14s ease, border-color 0.14s ease;
}
.pawge-vis-platform:hover {
  background: rgba(62, 200, 150, 0.14);
  border-color: #5FE2B3;
}
.pawge-vis-platform.is-active {
  border-color: #F4C768;
  border-top-color: #F4C768;
  background: rgba(244, 199, 104, 0.1);
}
.pawge-vis-tag {
  position: absolute;
  top: -19px;
  left: -1px;
  padding: 1px 6px;
  border-radius: 5px 5px 5px 0;
  font-family: ui-monospace, Consolas, monospace;
  font-size: 10.5px;
  font-weight: 700;
  line-height: 1.45;
  white-space: nowrap;
  background: #132A22;
  color: #7CE8BE;
  border: 1px solid rgba(62, 200, 150, 0.5);
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.22);
  pointer-events: none;
}
.pawge-vis-platform.is-active .pawge-vis-tag {
  background: #332710;
  color: #F9D98A;
  border-color: #F4C768;
}
.pawge-vis-zone {
  border: 2px dashed rgba(226, 75, 56, 0.9);
  background: repeating-linear-gradient(
    -45deg,
    rgba(226, 75, 56, 0.09),
    rgba(226, 75, 56, 0.09) 6px,
    rgba(226, 75, 56, 0.03) 6px,
    rgba(226, 75, 56, 0.03) 12px
  );
  border-radius: 10px;
  pointer-events: none;
}
.pawge-vis-zone-tag {
  position: absolute;
  top: -18px;
  right: 0;
  padding: 1px 6px;
  border-radius: 5px 5px 0 5px;
  font-family: ui-monospace, Consolas, monospace;
  font-size: 10.5px;
  font-weight: 700;
  line-height: 1.45;
  white-space: nowrap;
  background: #381512;
  color: #FFB4A9;
  border: 1px solid rgba(226, 75, 56, 0.65);
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.22);
  pointer-events: none;
}
`;
  document.head.appendChild(style);
}

class PerceptionOverlay {
  constructor({ perception, hostEl = document.body, onPlatformClick = null }) {
    this.perception = perception;
    this.hostEl = hostEl;
    this.onPlatformClick = onPlatformClick;

    this.visible = false;
    this.activePlatformId = null;
    this._platformItems = [];
    this._zoneItems = [];
    this._syncRaf = 0;

    ensureStyles();
    _activeOverlays += 1;
    this.root = document.createElement('div');
    this.root.className = 'pawge-perception-overlay';
    this.root.setAttribute('data-pawge-ignore', 'true');
    this.root.setAttribute('aria-hidden', 'true');
    this.hostEl.appendChild(this.root);

    this._unsub = this.perception.onUpdate(() => {
      if (this.visible) {
        this.rebuild();
        this.syncTransforms();
      }
    });

    this._onScroll = () => {
      if (!this.visible) return;
      this.syncTransforms();
    };
    window.addEventListener('scroll', this._onScroll, { passive: true });
  }

  setVisible(flag) {
    const next = Boolean(flag);
    if (this.visible === next) return this.visible;
    this.visible = next;
    this.root.classList.toggle('is-visible', next);
    if (next) {
      this.perception.scan();
      this.rebuild();
      this.syncTransforms();
    }
    return this.visible;
  }

  toggle() {
    return this.setVisible(!this.visible);
  }

  setActivePlatformId(id) {
    if (this.activePlatformId === id) return;
    this.activePlatformId = id;
    for (const item of this._platformItems) {
      item.node.classList.toggle('is-active', item.data.id === id);
    }
  }

  rebuild() {
    this.root.innerHTML = '';
    this._platformItems = [];
    this._zoneItems = [];

    for (const plat of this.perception.platforms) {
      const platLabel = this.perception.getKindLabel ? this.perception.getKindLabel(plat.kind) : plat.kindLabel;
      const box = document.createElement('div');
      box.className = 'pawge-vis-platform' + (plat.id === this.activePlatformId ? ' is-active' : '');
      box.style.width = `${Math.round(plat.width)}px`;
      box.style.height = `${Math.round(plat.height)}px`;
      box.title = pawgeI18n.t('core', 'overlay.platformTitle', { label: platLabel });
      box.dataset.platformId = plat.id;
      box.dataset.platformKind = plat.kind;

      const tag = document.createElement('span');
      tag.className = 'pawge-vis-tag';
      tag.textContent = `${platLabel} · ${Math.round(plat.width)}px`;
      box.appendChild(tag);

      box.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (typeof this.onPlatformClick === 'function') {
          this.onPlatformClick(plat);
        }
      });

      this.root.appendChild(box);
      this._platformItems.push({ data: plat, node: box });
    }

    for (const z of this.perception.restrictedZones) {
      const zLabel = this.perception.getZoneLabel ? this.perception.getZoneLabel(z.kind) : z.label;
      const box = document.createElement('div');
      box.className = 'pawge-vis-zone';
      box.style.width = `${Math.round(z.width)}px`;
      box.style.height = `${Math.round(z.height)}px`;
      box.dataset.zoneId = z.id;
      box.dataset.zoneKind = z.kind;

      const tag = document.createElement('span');
      tag.className = 'pawge-vis-zone-tag';
      tag.textContent = zLabel;
      box.appendChild(tag);

      this.root.appendChild(box);
      this._zoneItems.push({ data: z, node: box });
    }
  }

  syncTransforms() {
    if (!this.visible) return;
    const sx = window.scrollX || 0;
    const sy = window.scrollY || 0;

    for (const item of this._platformItems) {
      const x = item.data.docLeft - sx;
      const y = item.data.docTop - sy;
      item.node.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
    }
    for (const item of this._zoneItems) {
      const x = item.data.docLeft - sx;
      const y = item.data.docTop - sy;
      item.node.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
    }
  }

  destroy() {
    if (this._destroyed) return;
    this._destroyed = true;
    if (this._syncRaf) cancelAnimationFrame(this._syncRaf);
    if (this._unsub) this._unsub();
    if (this._onScroll) window.removeEventListener('scroll', this._onScroll);
    this.root.remove();
    _activeOverlays = Math.max(0, _activeOverlays - 1);
    if (_activeOverlays === 0) {
      const style = document.getElementById(STYLE_ID);
      if (style) style.remove();
    }
  }
}

// ===== packages/core/src/index.js =====
/**
 * Pawge Core 入口模块（页面感知 + 平台物理行走 + 统一自主行为大脑 + 可视化与气泡）
 */













const WORLD_STRATEGIES = Object.freeze({
  'page-world': Object.freeze({ strategy: 'page-world', renderer: 'svg' }),
  'pixel-native': Object.freeze({ strategy: 'pixel-native', renderer: 'pixel' }),
});

function resolveWorldStrategy(petPack, options = {}) {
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
function createPageWorld({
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
function createPixelWorld({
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

function createWorld(options = {}) {
  const { rendererMode, behaviorStrategy } = resolveWorldStrategy(options.petPack, options);
  const nextOpts = { ...options, behaviorStrategy };
  if (rendererMode === 'pixel') {
    return createPixelWorld(nextOpts);
  }
  const factory = WORLD_FACTORIES[behaviorStrategy] || createPageWorld;
  return factory(nextOpts);
}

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
// ===== packages/cdn/src/index.js =====
/**
 * Pawge 对外底座入口（@pawge/cdn）
 * - 统一导出 window.Pawge.mount(options) 与声明式 <script data-pawge-pet="..."> 自动挂载
 * - 依赖注入驱动 @pawge/puppet 与 @pawge/core，零外链依赖
 * - 纪律项（敏感禁区避让、表单打字让位、拖拽让位）永久生效，不暴露关闭开关
 */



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
function mount(options = {}) {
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

  const activate = (pack) => {
    if (isDestroyed) return handle;
    const hostEl = customContainer || document.body || document.documentElement;
    const { rendererMode, behaviorStrategy } = resolveWorldStrategy(pack, options);
    if (rendererMode === 'svg') {
      ensureCdnStyles();
      stageNodes = createStageNodes(hostEl, size);
    } else {
      stageNodes = null;
    }
    currentPet = createPetPuppet(stageNodes ? stageNodes.actorEl : null, pack, {
      reducedMotion: options.reducedMotion,
    });
    currentWorld = createWorld({
      behaviorStrategy,
      slotEl: stageNodes ? stageNodes.slotEl : null,
      pet: currentPet,
      petPack: pack,
      root: document.body || hostEl,
      overlayHost: document.body || hostEl,
      autonomous: autonomy,
      spawn,
      spawnSelector: options.spawnSelector,
      platformSelector: options.platformSelector,
      onStateChange,
      skills,
      speech,
      skillFrequency,
      skillEffects,
      onSkill,
      onCastChange: options.onCastChange,
      decisionProvider: options.decisionProvider,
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

function getInstances() {
  return activeHandles.slice();
}

function destroyAll() {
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

    return {
      mount,
      getInstances,
      destroyAll,
      createPetPuppet,
      createPageWorld,
      createPixelWorld,
      createWorld,
      resolveWorldStrategy,
      WORLD_STRATEGIES,
      PetPuppetEngine,
      SvgPuppetRenderer,
      PixelPuppetRenderer,
      PixelPuppetActor,
      createPixelPet,
      SpringValue,
      PhysicsChain,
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
    };
  })();

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = Pawge;
  } else {
    global.Pawge = Pawge;
  }
})(typeof window !== 'undefined' ? window : globalThis);
