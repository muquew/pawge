/*!
 * Pawge App i18n Runtime + "site" Slice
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
pawgeI18n.register("site", {"zh-CN":{"site.meta.title":"Pawge — 页面即栖息地","site.meta.desc":"离线网页宠物：感知真实页面元素，在上面行走、攀爬、生活，懂隐私、不打扰。","nav.homeAria":"Pawge 首页","nav.pets":"宠物","nav.world":"世界","nav.install":"安装","nav.manners":"礼仪","lang.switchAria":"切换语言","theme.toggleAria":"切换深浅色","hero.title":"页面不是背景，\n是它的栖息地。","hero.sub":"Pawge 把一只小生物放进你的网页，它感知真实元素，在上面行走、攀爬、生活。","hero.hint":"点任意一只宠物选中它 · 可以拎起来搬家","pets.eyebrow":"SHOWCASE","pets.bookmark.name":"书签纸灵","pets.bookmark.desc":"纸书签精灵，技能是对页面内容做小而可逆的事。","pets.chameleon.name":"像素变色龙","pets.chameleon.desc":"全代码绘制，站在什么元素上，皮肤就变成什么颜色。","pets.skills":"技能","pets.actions":"动作","pets.expressions":"表情","pets.summon":"叫它到舞台来","pets.day":"白天","pets.night":"夜晚","pets.stageBody":"这张卡片是普通元素，技能就落在这上面。","pets.castRetry":"它在这里施展不开，先叫它到舞台再试。","pets.selected":"已选中","world.eyebrow":"PERCEPTION WORLD","world.title":"它眼中的页面","world.sub":"下面每个元素都是真的，宠物都会站上去、爬过去。","bar.scanning":"感知页面中…","bar.statsTpl":"{p} 台沿 · {z} 禁区 · {state}","bar.visShow":"看它眼中的页面","bar.visHide":"收起透视","bar.loadErr":"请先在根目录运行 npm run build","slot.title":"点我互动，或拎起放到页面元素上","state.platformStanding":"停在「{kind}」","state.climbCrest":"翻上「{kind}」","state.climbPause":"挂在边缘","state.climbDown":"爬下「{kind}」","state.climbUp":"爬上「{kind}」","state.jump":"跃向台沿","state.air":"下落中","state.drag":"被拎起","state.ground":"地面踱步","kind.heading":"标题","kind.quote":"引文","kind.image":"图片","kind.button":"按钮","kind.code":"代码块","kind.card":"卡片","kind.nav":"导航","kind.table":"表格","kind.list":"列表","kind.platform":"台沿","world.story.h3":"标题是枝条","world.story.h4":"小标题也是","world.story.p":"正文、链接和列表都在它的活动范围里。","world.story.link":"这是一个链接","world.story.li1":"列表项可以站","world.story.li2":"一行一个台沿","world.story.li3":"爬起来很顺手","world.fig.alt":"像素风景：太阳、山和草地","world.fig.cap":"图片也是地面","world.grad":"渐变表面","world.code":"// 代码块的顶边是台沿","world.quote":"“引文的边缘，适合坐着发呆。”","world.table.cap":"宠物数据，实时读自宠物包","world.table.pet":"宠物","world.table.renderer":"渲染器","world.table.skills":"技能","world.table.exprs":"表情","world.table.poses":"动作","world.btns.label":"按钮组","world.btn.a":"喂食","world.btn.b":"逗它","world.btn.c":"拍照","world.btn.count":"点了 {n} 次","world.tab.a":"感知","world.tab.b":"变色","world.tab.c":"技能","world.tab.aBody":"它读的是真实 DOM 几何，不是预设坐标。","world.tab.bBody":"变色龙采样脚下元素的颜色，渐变、图片、边框都算。","world.tab.cBody":"技能落在内容上，效果可逆，不改你的页面。","world.card1.title":"卡片是平台","world.card1.body":"卡片顶边是最常见的落脚点。","world.card2.title":"不打扰","world.card2.body":"你操作时它让开，弹窗时它退到背景。","install.eyebrow":"INSTALL","install.title":"一行接入","install.sub":"脚本标签或 npm，选你顺手的；代码里的宠物跟着当前选中走。","adapters.tabScript":"Script","adapters.tabNpm":"npm","adapters.tabReact":"React","adapters.tabVue":"Vue","adapters.tabSvelte":"Svelte","adapters.tabAngular":"Angular","adapters.tabWordPress":"WordPress","copy.btn":"复制","copy.done":"已复制 ✓","copy.fallback":"Ctrl+C","manners.eyebrow":"MANNERS","manners.title":"懂礼仪","manners.sub":"密码、支付、验证码前，它转身捂眼。","manners.li1":"完全离线，不联网、不追踪。","manners.li2":"尊重减少动态效果的系统设置。","manners.li3":"普通输入时让开并移开视线。","safety.labelSite":"普通输入","safety.placeholderSite":"任意内容","safety.labelPassword":"密码输入","safety.legendPay":"卡号样本","safety.labelCard":"卡号","safety.labelExpiry":"有效期","safety.labelCvc":"CVC","safety.labelCaptcha":"验证码 (P4W6)","safety.captchaAlt":"离线验证码 P4W6","safety.btnSubmit":"校验","safety.btnReset":"清空","safety.statusBadCaptcha":"样本验证码为 P4W6","safety.statusOk":"校验通过","safety.statusCleared":"已清空","footer.tagline":"Apache-2.0 · 离线网页宠物","footer.github":"GitHub","footer.docs":"文档","footer.license":"许可证","pets.act.sit":"坐下","pets.act.sleep":"睡觉","pets.act.read":"读书","pets.act.yawn_stretch":"打哈欠伸懒腰","pets.act.look_around":"四处看","pets.act.wave":"招手","pets.act.groom":"理毛","pets.act.eat":"吃东西","pets.act.bounce":"蹦跳","pets.act.pounce":"扑跳","pets.act.cover_eyes":"捂眼","pets.act.look":"张望","pets.act.yawn":"打哈欠","pets.act.puff":"喉扇展示","pets.act.stretch":"伸懒腰","pets.act.scratch":"挠头","pets.expr.neutral":"平静","pets.expr.happy":"开心","pets.expr.sad":"难过","pets.expr.angry":"生气","pets.expr.surprised":"惊讶","pets.expr.sleepy":"困倦","pets.expr.shy":"害羞","pets.expr.dizzy":"晕乎","pets.expr.smug":"得意","pets.expr.thinking":"思考","pets.expr.content":"满足","pets.expr.focused":"专注","pets.expr.display":"展示"},"en":{"site.meta.title":"Pawge — The page is the habitat","site.meta.desc":"Offline web pets that perceive real page elements and walk, climb, and live on them — private and unobtrusive.","nav.homeAria":"Pawge home","nav.pets":"Pets","nav.world":"World","nav.install":"Install","nav.manners":"Manners","lang.switchAria":"Switch language","theme.toggleAria":"Toggle dark mode","hero.title":"The page isn't a backdrop.\nIt's a habitat.","hero.sub":"Pawge puts a small creature in your webpage; it perceives real elements and walks, climbs, and lives on them.","hero.hint":"Click either pet to select it · drag to move it","pets.eyebrow":"SHOWCASE","pets.bookmark.name":"Bookmark Sprite","pets.bookmark.desc":"A paper bookmark sprite whose skills do small, reversible things to page content.","pets.chameleon.name":"Pixel Chameleon","pets.chameleon.desc":"Drawn entirely in code; its skin takes the color of whatever it stands on.","pets.skills":"Skills","pets.actions":"Actions","pets.expressions":"Expressions","pets.summon":"Call it to the stage","pets.day":"Day","pets.night":"Night","pets.stageBody":"This card is an ordinary element; skills land on it.","pets.castRetry":"It can't cast from here — call it to the stage first.","pets.selected":"Selected","world.eyebrow":"PERCEPTION WORLD","world.title":"The page, as it sees it","world.sub":"Every element below is real, and the pets will stand and climb on them.","bar.scanning":"Scanning…","bar.statsTpl":"{p} ledges · {z} zones · {state}","bar.visShow":"See its world","bar.visHide":"Hide overlay","bar.loadErr":"Run npm run build in repo root first.","slot.title":"Click to interact, or drag onto page elements","state.platformStanding":"standing on {kind}","state.climbCrest":"climbing onto {kind}","state.climbPause":"hanging on the edge","state.climbDown":"climbing down {kind}","state.climbUp":"climbing up {kind}","state.jump":"leaping to a ledge","state.air":"falling","state.drag":"being held","state.ground":"strolling the ground","kind.heading":"Heading","kind.quote":"Quote","kind.image":"Image","kind.button":"Button","kind.code":"Code","kind.card":"Card","kind.nav":"Nav","kind.table":"Table","kind.list":"List","kind.platform":"Ledge","world.story.h3":"Headings are branches","world.story.h4":"Small ones too","world.story.p":"Text, links, and lists are all in its territory.","world.story.link":"This is a link","world.story.li1":"List items hold weight","world.story.li2":"One ledge per line","world.story.li3":"Easy to climb","world.fig.alt":"Pixel landscape: sun, mountains, grass","world.fig.cap":"Images are ground too","world.grad":"Gradient surface","world.code":"// the top edge of a code block is a ledge","world.quote":"“The edge of a quote is a good place to sit and stare.”","world.table.cap":"Pet data, read live from the pet packs","world.table.pet":"Pet","world.table.renderer":"Renderer","world.table.skills":"Skills","world.table.exprs":"Expressions","world.table.poses":"Poses","world.btns.label":"Button group","world.btn.a":"Feed","world.btn.b":"Tease","world.btn.c":"Photo","world.btn.count":"{n} clicks","world.tab.a":"Perception","world.tab.b":"Camouflage","world.tab.c":"Skills","world.tab.aBody":"It reads real DOM geometry, not preset coordinates.","world.tab.bBody":"The chameleon samples the color under its feet — gradients, images, borders included.","world.tab.cBody":"Skills land on content, stay reversible, and never rewrite your page.","world.card1.title":"Cards are platforms","world.card1.body":"A card's top edge is the most common foothold.","world.card2.title":"Unobtrusive","world.card2.body":"It steps aside while you work and retreats under modals.","install.eyebrow":"INSTALL","install.title":"One line in","install.sub":"Script tag or npm, whichever fits; the pet in the code follows your current selection.","adapters.tabScript":"Script","adapters.tabNpm":"npm","adapters.tabReact":"React","adapters.tabVue":"Vue","adapters.tabSvelte":"Svelte","adapters.tabAngular":"Angular","adapters.tabWordPress":"WordPress","copy.btn":"Copy","copy.done":"Copied ✓","copy.fallback":"Ctrl+C","manners.eyebrow":"MANNERS","manners.title":"Good manners","manners.sub":"At passwords, payment, and CAPTCHAs, it turns away and covers its eyes.","manners.li1":"Fully offline: no network, no tracking.","manners.li2":"Respects the reduced-motion system setting.","manners.li3":"At ordinary inputs it steps aside and looks away.","safety.labelSite":"Ordinary input","safety.placeholderSite":"Anything","safety.labelPassword":"Password","safety.legendPay":"Card sample","safety.labelCard":"Card number","safety.labelExpiry":"Expiry","safety.labelCvc":"CVC","safety.labelCaptcha":"CAPTCHA (P4W6)","safety.captchaAlt":"Offline CAPTCHA P4W6","safety.btnSubmit":"Check","safety.btnReset":"Clear","safety.statusBadCaptcha":"The sample CAPTCHA is P4W6","safety.statusOk":"Checks out","safety.statusCleared":"Cleared","footer.tagline":"Apache-2.0 · Offline web pet","footer.github":"GitHub","footer.docs":"Docs","footer.license":"License","pets.act.sit":"Sit","pets.act.sleep":"Sleep","pets.act.read":"Read","pets.act.yawn_stretch":"Yawn & stretch","pets.act.look_around":"Look around","pets.act.wave":"Wave","pets.act.groom":"Groom","pets.act.eat":"Eat","pets.act.bounce":"Bounce","pets.act.pounce":"Pounce","pets.act.cover_eyes":"Cover eyes","pets.act.look":"Look","pets.act.yawn":"Yawn","pets.act.puff":"Throat display","pets.act.stretch":"Stretch","pets.act.scratch":"Scratch","pets.expr.neutral":"Calm","pets.expr.happy":"Happy","pets.expr.sad":"Sad","pets.expr.angry":"Angry","pets.expr.surprised":"Surprised","pets.expr.sleepy":"Sleepy","pets.expr.shy":"Shy","pets.expr.dizzy":"Dizzy","pets.expr.smug":"Smug","pets.expr.thinking":"Thinking","pets.expr.content":"Content","pets.expr.focused":"Focused","pets.expr.display":"Display"}});
    return pawgeI18n;
  })();
  const pawgeI18nApp = pawgeI18n.bindApp("site");

  global.PAWGE_I18N = pawgeI18nApp;
})(typeof window !== 'undefined' ? window : globalThis);
