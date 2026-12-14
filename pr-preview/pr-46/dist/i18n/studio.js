/*!
 * Pawge App i18n Runtime + "studio" Slice
 */
(function (global) {
  'use strict';

  const pawgeI18n = (function () {
// ===== packages/i18n/src/index.js =====
/**
 * Pawge 统一国际化运行时内核（全仓库单一实现，供 puppet / core / cdn / site / studio 共用）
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
pawgeI18n.register("studio", {"zh-CN":{"studio.meta.title":"Pawge Studio — 通用宠物木偶调试台","studio.brandSub":"通用宠物木偶调试台","studio.siteLink":"官网主页 ↗","studio.langAria":"切换界面语言","studio.bg.label":"底色","studio.bg.light":"浅色","studio.bg.dark":"深色","studio.bg.color":"彩色","studio.size.label":"尺寸","studio.speed.label":"倍速","studio.pause":"暂停","studio.resume":"继续","studio.pauseTitle":"快捷键 Space","studio.step":"单步","studio.stepTitle":"单步前进 1 帧 (快捷键 .)","studio.reset":"重置","studio.resetTitle":"快捷键 R","studio.propWallBadge":"测试墙台","studio.propWallTitle":"调试攀爬/探头/跳跃用的测试台面","studio.slotTitle":"点头摸头 · 点身戳一下 · 拖拽拎起松手自由落体","studio.tele.pose":"姿态","studio.tele.speed":"速度","studio.tele.facing":"朝向","studio.tele.expr":"表情","studio.tele.fps":"FPS","studio.facing.left":"左","studio.facing.right":"右","studio.gaze.suppressed":"眼睛层已抑制","studio.gaze.forward":"走路目视前方","studio.gaze.pose":"动作主导视线","studio.gaze.manual":"手动视线调试","studio.gaze.mouse":"空闲跟随鼠标","studio.gaze.active":"眼睛活跃","studio.packSelectTitle":"切换已打包宠物","studio.packImport":"导入包","studio.packExport":"导出包","studio.packExportTitle":"将当前调优后的参数导出为标准 .petpack.json","studio.tab.body":"动作","studio.tab.face":"表情与视线","studio.tab.physics":"物理与场景","studio.tab.inspect":"视觉对照","studio.tab.skills":"技能","studio.body.basic":"基础姿态","studio.body.faceLeft":"朝左 (-1)","studio.body.faceRight":"朝右 (1)","studio.body.lively":"互动与日常动作","studio.body.params":"动作参数调节","studio.body.speed":"移动速度","studio.body.turnAuto":"turn 跟随动作自动计算","studio.body.landImpact":"落地冲击","studio.body.triggerLand":"按当前冲击值测试落地","studio.autoVal":"自动","studio.face.title":"表情","studio.face.walkChaos":"行走乱序变脸","studio.face.walkChaosStop":"停止变脸","studio.face.blush":"腮红浓度","studio.face.blushAuto":"腮红跟随表情默认值","studio.face.eyesTitle":"眨眼与视线参数","studio.face.trackMouse":"空闲时跟随鼠标","studio.face.autoBlink":"随机自动眨眼","studio.face.blinkOnce":"单眨","studio.face.blinkTitle":"快捷键 B","studio.face.blinkDouble":"双眨","studio.face.blinkDur":"眨眼时长","studio.face.gazeX":"视线 X","studio.face.gazeY":"视线 Y","studio.face.resetGaze":"视线回正并恢复自动","studio.phys.title":"物理挂件参数（实时生效，可导出保存）","studio.phys.reset":"恢复默认","studio.phys.wind":"环境风力","studio.phys.gravity":"重力","studio.phys.stiff":"形态刚度","studio.phys.damp":"运动阻尼","studio.phys.wave":"微风摆幅","studio.scene.title":"互动与连招测试","studio.scene.propWall":"测试墙台","studio.scene.companion":"自主陪伴","studio.scene.petHead":"摸头（点头）","studio.scene.pokeBody":"戳一下（点身）","studio.scene.wakePoke":"睡着 → 被戳醒","studio.scene.walkStartle":"走路 → 突然受惊","studio.scene.dragDizzy":"拎起猛晃 → 自由落体晕眩","studio.scene.petShy":"摸头 → 害羞满足","studio.scene.edgePeek":"走到边缘 → 探头","studio.scene.climbProp":"爬上测试墙台 → 悬停 → 探头","studio.inspect.refTitle":"设计稿叠图对照","studio.inspect.refOverlay":"叠加设计参考图","studio.inspect.refPick":"选择参考图","studio.inspect.refSheet":"参考页","studio.inspect.sheet1":"01 · 转身四视图","studio.inspect.sheet2":"02 · 部件拆解","studio.inspect.sheet3":"03 · 表情矩阵","studio.inspect.sheet4":"04 · 姿态参考","studio.inspect.cropFront":"正面","studio.inspect.cropHalf":"半转","studio.inspect.cropSide":"侧面","studio.inspect.cropBack":"背面","studio.inspect.cropAll":"整张","studio.inspect.opacity":"叠加透明","studio.inspect.bonesTitle":"骨骼与物理节点检查","studio.inspect.boneChk":"显示骨骼枢轴、边界与物理链节点","studio.inspect.plumbChk":"显示中心铅垂线与脚底基准线","studio.inspect.legendBody":"身体 / 四肢骨骼","studio.inspect.legendFace":"脸部视差枢轴","studio.inspect.legendTop":"顶部挂件枢轴","studio.inspect.legendChain":"物理挂件节点链","studio.log.title":"事件日志","studio.log.clear":"清空","studio.alert.noPack":"未找到任何已打包宠物包，请先运行 node tools/pack/pack.mjs --all","studio.alert.invalidPackFields":"缺少标准宠物包必要字段 (id / rig / parts / expressions)","studio.alert.importFail":"宠物包格式校验失败：{msg}","studio.alert.noRefImg":"当前宠物包未附带参考图，请先点击右侧「选择参考图」。","studio.packName.bookmark":"书签精灵","studio.packName.template_pet":"新宠物模板","studio.pose.stand":"站/走/跑","studio.pose.sit":"坐下","studio.pose.sleep":"睡觉","studio.pose.wake":"醒来","studio.pose.drag":"被拎起","studio.pose.jump":"跳一下","studio.pose.peek":"扒边探头","studio.pose.read":"专注阅读","studio.pose.yawn_stretch":"打哈欠伸懒腰","studio.pose.look_around":"四处看","studio.pose.wave":"挥手打招呼","studio.pose.startle":"受惊","studio.pose.groom":"梳理","studio.pose.eat":"吃喝","studio.pose.bounce":"韵律弹跳","studio.pose.pounce":"前扑","studio.pose.climb_edge":"侧身攀爬","studio.pose.climb_hold":"攀爬停顿","studio.pose.climb_crest":"翻身上台","studio.pose.cover_eyes":"隐私捂眼","studio.pose.cast":"施法","studio.expr.neutral":"平静","studio.expr.happy":"开心","studio.expr.sad":"难过","studio.expr.angry":"生气","studio.expr.surprised":"惊讶","studio.expr.sleepy":"困","studio.expr.shy":"害羞","studio.expr.dizzy":"晕眩","studio.expr.smug":"得意","studio.expr.thinking":"思考","studio.expr.content":"满足","studio.log.switchPack":"切换宠物包 → {name} ({id})","studio.log.importPack":"导入宠物包: {file}","studio.log.exportPack":"已导出标准包 {id}.petpack.json","studio.log.resize":"舞台尺寸 {sz}×{sz}px","studio.log.stepFrame":"+1 帧 (16.7ms)","studio.log.refOverlayOn":"开启设计稿叠图","studio.log.refOverlayOff":"关闭设计稿叠图","studio.log.refSheet":"切换参考页 → {name}","studio.log.refImage":"已载入参考图: {file}","studio.log.boneOn":"开启骨骼节点调试","studio.log.boneOff":"关闭骨骼节点调试","studio.log.alivePreview":"活气三段预览","studio.log.walkChaosStart":"开始行走中每秒随机变脸验证","studio.log.resetGaze":"视线回正并恢复自动","studio.log.resetPhys":"物理参数已恢复宠物包默认","studio.log.propWallOn":"显示舞台测试墙台","studio.log.propWallOff":"隐藏舞台测试墙台","studio.log.companionOn":"开启自主陪伴","studio.log.companionOff":"关闭自主陪伴","studio.log.combo":"连招","studio.log.resetAll":"全部参数已重置","studio.skills.title":"宠物包技能","studio.skills.fallbackNote":"此宠物包未声明技能，页面运行时将使用引擎通用技能池。","studio.skills.cast":"施放","studio.skills.hit":"命中","studio.skills.aborted":"施法中止","studio.skills.samplesTitle":"材质样本","studio.skills.samplesNote":"先选一个样本目标，再对它施放技能。标签为推断材质与置信度。","studio.skills.sampleHeading":"安静的标题","studio.skills.sampleButton":"开始阅读","studio.skills.sampleCard":"一张带柔和投影的纸卡片。","studio.skills.sampleDark":"夜色里的深色面板。","studio.skills.sampleQuote":"“把页面当作宠物的世界。”"},"en":{"studio.meta.title":"Pawge Studio — Puppet Console","studio.brandSub":"Puppet Console","studio.siteLink":"Homepage ↗","studio.langAria":"Switch language","studio.bg.label":"Canvas","studio.bg.light":"Light","studio.bg.dark":"Dark","studio.bg.color":"Vivid","studio.size.label":"Size","studio.speed.label":"Speed","studio.pause":"Pause","studio.resume":"Resume","studio.pauseTitle":"Shortcut: Space","studio.step":"Step","studio.stepTitle":"Advance 1 frame (Shortcut: .)","studio.reset":"Reset","studio.resetTitle":"Shortcut: R","studio.propWallBadge":"Wall Ledge","studio.propWallTitle":"Prop wall for testing climb, peek & jump","studio.slotTitle":"Click head to pet · Click body to poke · Drag to toss","studio.tele.pose":"Pose","studio.tele.speed":"Speed","studio.tele.facing":"Facing","studio.tele.expr":"Expr","studio.tele.fps":"FPS","studio.facing.left":"Left","studio.facing.right":"Right","studio.gaze.suppressed":"Eyes Suppressed","studio.gaze.forward":"Look Forward","studio.gaze.pose":"Pose Driven","studio.gaze.manual":"Manual Gaze","studio.gaze.mouse":"Follow Cursor","studio.gaze.active":"Eyes Active","studio.packSelectTitle":"Switch built pet pack","studio.packImport":"Import","studio.packExport":"Export","studio.packExportTitle":"Export tuned parameters as .petpack.json","studio.tab.body":"Actions","studio.tab.face":"Face & Eyes","studio.tab.physics":"Physics & Scenes","studio.tab.inspect":"Inspect","studio.tab.skills":"Skills","studio.body.basic":"Core Poses","studio.body.faceLeft":"Left (-1)","studio.body.faceRight":"Right (1)","studio.body.lively":"Lively & Interactive","studio.body.params":"Motion Tuning","studio.body.speed":"Walk Speed","studio.body.turnAuto":"Auto 2.5D turn from motion","studio.body.landImpact":"Land Impact","studio.body.triggerLand":"Test Land With Impact","studio.autoVal":"Auto","studio.face.title":"Expressions","studio.face.walkChaos":"Walk Mix Faces","studio.face.walkChaosStop":"Stop Mix","studio.face.blush":"Blush Level","studio.face.blushAuto":"Follow expression default","studio.face.eyesTitle":"Blink & Gaze","studio.face.trackMouse":"Follow cursor when idle","studio.face.autoBlink":"Auto random blink","studio.face.blinkOnce":"Blink","studio.face.blinkTitle":"Shortcut: B","studio.face.blinkDouble":"Double Blink","studio.face.blinkDur":"Blink Time","studio.face.gazeX":"Gaze X","studio.face.gazeY":"Gaze Y","studio.face.resetGaze":"Center & Resume Auto Gaze","studio.phys.title":"Chain Physics (live & exportable)","studio.phys.reset":"Defaults","studio.phys.wind":"Wind","studio.phys.gravity":"Gravity","studio.phys.stiff":"Stiffness","studio.phys.damp":"Damping","studio.phys.wave":"Wave Amp","studio.scene.title":"Interactions & Sequences","studio.scene.propWall":"Wall Ledge","studio.scene.companion":"Auto Idle","studio.scene.petHead":"Pet Head","studio.scene.pokeBody":"Poke Body","studio.scene.wakePoke":"Sleep → Poked Awake","studio.scene.walkStartle":"Walk → Startled","studio.scene.dragDizzy":"Shake → Drop Dizzy","studio.scene.petShy":"Pet Head → Shy","studio.scene.edgePeek":"Walk → Edge Peek","studio.scene.climbProp":"Climb Wall → Hold → Peek","studio.inspect.refTitle":"Design Sheet Overlay","studio.inspect.refOverlay":"Show reference overlay","studio.inspect.refPick":"Pick Image","studio.inspect.refSheet":"Sheet","studio.inspect.sheet1":"01 · Body Turn Views","studio.inspect.sheet2":"02 · Parts Sheet","studio.inspect.sheet3":"03 · Expressions","studio.inspect.sheet4":"04 · Poses Sheet","studio.inspect.cropFront":"Front","studio.inspect.cropHalf":"3/4","studio.inspect.cropSide":"Side","studio.inspect.cropBack":"Back","studio.inspect.cropAll":"Full","studio.inspect.opacity":"Opacity","studio.inspect.bonesTitle":"Skeleton & Chain Inspection","studio.inspect.boneChk":"Show bone pivots, bounds & chain nodes","studio.inspect.plumbChk":"Show center plumb line & baseline","studio.inspect.legendBody":"Body / limb bones","studio.inspect.legendFace":"Face parallax pivot","studio.inspect.legendTop":"Top clip pivot","studio.inspect.legendChain":"Physics chain nodes","studio.log.title":"Event Log","studio.log.clear":"Clear","studio.alert.noPack":"No built pet packs found. Run: node tools/pack/pack.mjs --all","studio.alert.invalidPackFields":"Missing required petpack fields (id / rig / parts / expressions)","studio.alert.importFail":"Invalid pet pack: {msg}","studio.alert.noRefImg":"No reference image attached to this pack. Pick an image on the right.","studio.packName.bookmark":"Bookmark Sprite","studio.packName.template_pet":"Pet Template","studio.pose.stand":"Stand / Walk","studio.pose.sit":"Sit","studio.pose.sleep":"Sleep","studio.pose.wake":"Wake Up","studio.pose.drag":"Held / Drag","studio.pose.jump":"Jump","studio.pose.peek":"Edge Peek","studio.pose.read":"Read","studio.pose.yawn_stretch":"Yawn & Stretch","studio.pose.look_around":"Look Around","studio.pose.wave":"Wave","studio.pose.startle":"Startle","studio.pose.groom":"Groom","studio.pose.eat":"Snack","studio.pose.bounce":"Bounce","studio.pose.pounce":"Pounce","studio.pose.climb_edge":"Side Climb","studio.pose.climb_hold":"Climb Pause","studio.pose.climb_crest":"Crest Ledge","studio.pose.cover_eyes":"Cover Eyes","studio.pose.cast":"Cast","studio.expr.neutral":"Neutral","studio.expr.happy":"Happy","studio.expr.sad":"Sad","studio.expr.angry":"Angry","studio.expr.surprised":"Surprised","studio.expr.sleepy":"Sleepy","studio.expr.shy":"Shy","studio.expr.dizzy":"Dizzy","studio.expr.smug":"Smug","studio.expr.thinking":"Thinking","studio.expr.content":"Content","studio.log.switchPack":"Switched pack -> {name} ({id})","studio.log.importPack":"Imported pack: {file}","studio.log.exportPack":"Exported {id}.petpack.json","studio.log.resize":"Stage size {sz}x{sz}px","studio.log.stepFrame":"+1 frame (16.7ms)","studio.log.refOverlayOn":"Reference overlay enabled","studio.log.refOverlayOff":"Reference overlay disabled","studio.log.refSheet":"Switched sheet -> {name}","studio.log.refImage":"Loaded reference: {file}","studio.log.boneOn":"Bone debug enabled","studio.log.boneOff":"Bone debug disabled","studio.log.alivePreview":"3-stage preview","studio.log.walkChaosStart":"Walking random face mix started","studio.log.resetGaze":"Gaze centered & auto resumed","studio.log.resetPhys":"Physics reset to pack defaults","studio.log.propWallOn":"Prop wall shown","studio.log.propWallOff":"Prop wall hidden","studio.log.companionOn":"Auto idle enabled","studio.log.companionOff":"Auto idle disabled","studio.log.combo":"Sequence","studio.log.resetAll":"All controls reset","studio.skills.title":"Pack Skills","studio.skills.fallbackNote":"This pack declares no skills, so the engine generic pool applies in the page runtime.","studio.skills.cast":"Cast","studio.skills.hit":"Hit","studio.skills.aborted":"Cast aborted","studio.skills.samplesTitle":"Material Samples","studio.skills.samplesNote":"Pick a sample target, then cast a skill at it. Labels show the inferred material and confidence.","studio.skills.sampleHeading":"A quiet heading","studio.skills.sampleButton":"Read now","studio.skills.sampleCard":"A paper card with a soft shadow.","studio.skills.sampleDark":"A dark panel at night.","studio.skills.sampleQuote":"“The page is the pet’s world.”"}});
    return pawgeI18n;
  })();
  const pawgeI18nApp = pawgeI18n.bindApp("studio");

  global.PAWGE_I18N = pawgeI18nApp;
})(typeof window !== 'undefined' ? window : globalThis);
