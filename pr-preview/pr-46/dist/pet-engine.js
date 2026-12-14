/*!
 * Pet Puppet Runtime Engine (Generic, Zero Dependencies)
 * Load any *.petpack.json via PetPuppet.createPetPuppet(el, petPack)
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
pawgeI18n.register("puppet", {"zh-CN":{"pose.stand":"站/走/跑","pose.sit":"坐下","pose.sleep_enter":"躺下","pose.sleep":"睡觉","pose.sleep_wake":"醒来","pose.drag":"被拎起","pose.climb":"贴边爬","pose.jump":"跳","pose.fall":"掉落","pose.land":"落地","pose.toss":"被抛飞","pose.peek":"扒边探头","pose.read":"专注阅读","pose.yawn_stretch":"打哈欠伸懒腰","pose.look_around":"四处看","pose.flutter":"微风飘舞","pose.happy_hop":"开心蹦","pose.startle":"受惊","pose.wave":"挥手打招呼","pose.groom_enter":"准备梳理","pose.groom":"梳理","pose.groom_exit":"收起梳理","pose.eat_enter":"准备吃喝","pose.eat":"吃喝","pose.eat_exit":"吃完擦嘴","pose.bounce_enter":"弹跳蓄力","pose.bounce":"韵律弹跳","pose.bounce_exit":"弹跳收势","pose.pounce_enter":"前扑蓄力","pose.pounce":"前扑","pose.pounce_exit":"前扑落地","pose.climb_edge":"侧身攀爬","pose.climb_hold":"攀爬停顿","pose.climb_crest":"翻身上台","pose.cover_eyes":"隐私捂眼","pose.cast_enter":"施法蓄力","pose.cast":"施法","pose.cast_exit":"施法收势","log.loadPet":"载入宠物包: {name}","log.setPose":"切换姿态 → {name} ({label})","log.facingRight":"朝右 (1)","log.facingLeft":"朝左 (-1)","log.triggerLand":"落地冲击力度 {impact}","log.setExpression":"切换表情 → {name}{suffix}","log.eyesSuppressedSuffix":" (触发眼睛抑制)","log.blinkSkipped":"当前处于睡眠/闭眼抑制态，忽略眨眼","log.triggerBlink":"眨眼 ({ms}ms)","log.doubleBlinkSkipped":"当前处于抑制态，忽略双眨","log.triggerDoubleBlink":"双眨序列启动","log.interact":"叠加互动反馈 ({ms}ms)","log.timeScale":"播放速度 {scale}×","log.paused":"已暂停","log.resumed":"继续播放","log.autoTransition":"动作衔接 → {next}","err.invalidPetPackArg":"[PetPuppet] createPetPuppet(container, petPack) 需要传入标准宠物包对象 (.petpack.json)"},"en":{"pose.stand":"Stand / Walk","pose.sit":"Sit","pose.sleep_enter":"Lie down","pose.sleep":"Sleep","pose.sleep_wake":"Wake up","pose.drag":"Held / Drag","pose.climb":"Climb","pose.jump":"Jump","pose.fall":"Fall","pose.land":"Land","pose.toss":"Fling","pose.peek":"Edge Peek","pose.read":"Read","pose.yawn_stretch":"Yawn & Stretch","pose.look_around":"Look Around","pose.flutter":"Flutter","pose.happy_hop":"Happy Hop","pose.startle":"Startle","pose.wave":"Wave","pose.groom_enter":"Groom Enter","pose.groom":"Groom","pose.groom_exit":"Groom Exit","pose.eat_enter":"Snack Enter","pose.eat":"Snack","pose.eat_exit":"Snack Exit","pose.bounce_enter":"Bounce Enter","pose.bounce":"Bounce","pose.bounce_exit":"Bounce Exit","pose.pounce_enter":"Pounce Enter","pose.pounce":"Pounce","pose.pounce_exit":"Pounce Exit","pose.climb_edge":"Side Climb","pose.climb_hold":"Climb Pause","pose.climb_crest":"Crest Ledge","pose.cover_eyes":"Cover Eyes","pose.cast_enter":"Cast Wind-Up","pose.cast":"Cast","pose.cast_exit":"Cast Recover","log.loadPet":"Loaded pet pack: {name}","log.setPose":"Pose -> {name} ({label})","log.facingRight":"Right (1)","log.facingLeft":"Left (-1)","log.triggerLand":"Land impact {impact}","log.setExpression":"Expression -> {name}{suffix}","log.eyesSuppressedSuffix":" (eyes suppressed)","log.blinkSkipped":"Eyes suppressed; blink skipped","log.triggerBlink":"Blink ({ms}ms)","log.doubleBlinkSkipped":"Eyes suppressed; double blink skipped","log.triggerDoubleBlink":"Double blink","log.interact":"Interact overlay ({ms}ms)","log.timeScale":"Speed {scale}x","log.paused":"Paused","log.resumed":"Resumed","log.autoTransition":"Auto transition -> {next}","err.invalidPetPackArg":"[PetPuppet] createPetPuppet(container, petPack) requires a valid pet pack object (.petpack.json)"}});
    return pawgeI18n;
  })();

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

// ===== packages/puppet/src/index.js =====
/**
 * 通用木偶运行时引擎入口（纯引擎，不绑定任何具体宠物数据）
 * 外部程序用法：PetPuppet.createPetPuppet(container, petPackJson)
 */



/**
 * 加载任意标准宠物包 JSON 并在容器中启动宠物
 * @param {HTMLElement} container
 * @param {object} petPack 标准宠物包对象 (.petpack.json)
 */
function createPetPuppet(container, petPack) {
  if (!petPack || typeof petPack !== 'object') {
    throw new Error(pawgeI18n.t('puppet', 'err.invalidPetPackArg'));
  }
  const renderer = new SvgPuppetRenderer();
  const engine = new PetPuppetEngine(container, renderer, petPack);
  engine.start();
  return engine;
}


  const api = {
    createPetPuppet,
    PetPuppetEngine,
    SvgPuppetRenderer,
    SpringValue,
    PhysicsChain,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    global.PetPuppet = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
