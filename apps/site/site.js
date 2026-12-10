/**
 * Pawge 官网宣传页交互与页面感知宠物接入脚本
 * - 木偶引擎通过公开 API PetPuppet.createPetPuppet 驱动
 * - 页面感知、平台行走/跳跃/边缘掉落/滚动与缩放跟随通过 PawgeCore.createPageWorld 驱动
 */
(function () {
  'use strict';

  /* ==================== 1. 接入代码切换（含语法高亮） & 复制 & 样本表单 ==================== */
  const SNIPPETS = {
    script: {
      raw: `<!-- 一行脚本，书签精灵立刻住在页面右下角 -->\n<script src="/pawge.min.js" data-pet="bookmark" defer></script>`,
      html:
        `<span class="tok-comment">&lt;!-- 一行脚本，书签精灵立刻住在页面右下角 --&gt;</span>\n` +
        `<span class="tok-tag">&lt;script</span> <span class="tok-attr">src</span>=<span class="tok-str">"/pawge.min.js"</span> <span class="tok-attr">data-pet</span>=<span class="tok-str">"bookmark"</span> <span class="tok-attr">defer</span><span class="tok-tag">&gt;&lt;/script&gt;</span>`,
    },
    npm: {
      raw: `import { createPetPuppet } from 'pawge';\n\nconst pack = await fetch('/pets/bookmark.petpack.json').then((r) => r.json());\nconst pet = createPetPuppet(\n  document.getElementById('pet-host'),\n  pack\n);\n\npet.setPose('stand').setSpeed(44).setFacing(-1);\npet.setExpression('happy');`,
      html:
        `<span class="tok-kw">import</span> { createPetPuppet } <span class="tok-kw">from</span> <span class="tok-str">'pawge'</span>;\n\n` +
        `<span class="tok-kw">const</span> pack = <span class="tok-kw">await</span> <span class="tok-fn">fetch</span>(<span class="tok-str">'/pets/bookmark.petpack.json'</span>)\n` +
        `  .<span class="tok-fn">then</span>((r) =&gt; r.<span class="tok-fn">json</span>());\n` +
        `<span class="tok-kw">const</span> pet = <span class="tok-fn">createPetPuppet</span>(\n` +
        `  document.<span class="tok-fn">getElementById</span>(<span class="tok-str">'pet-host'</span>),\n` +
        `  pack\n` +
        `);\n\n` +
        `pet.<span class="tok-fn">setPose</span>(<span class="tok-str">'stand'</span>).<span class="tok-fn">setSpeed</span>(44).<span class="tok-fn">setFacing</span>(-1);\n` +
        `pet.<span class="tok-fn">setExpression</span>(<span class="tok-str">'happy'</span>);`,
    },
  };

  let currentSnippetKey = 'script';
  const installCode = document.getElementById('installCode');
  const copyBtn = document.getElementById('copySnippetBtn');

  document.querySelectorAll('[data-snippet]').forEach((tab) => {
    tab.addEventListener('click', () => {
      const key = tab.dataset.snippet;
      if (!SNIPPETS[key]) return;
      currentSnippetKey = key;
      document.querySelectorAll('[data-snippet]').forEach((t) => {
        const active = t === tab;
        t.classList.toggle('active', active);
        t.setAttribute('aria-selected', String(active));
      });
      if (installCode) {
        installCode.innerHTML = SNIPPETS[key].html;
      }
    });
  });

  if (copyBtn && installCode) {
    copyBtn.addEventListener('click', async () => {
      const text = SNIPPETS[currentSnippetKey]?.raw || installCode.textContent || '';
      try {
        await navigator.clipboard.writeText(text);
        copyBtn.textContent = '已复制 ✓';
      } catch (_) {
        copyBtn.textContent = '请手动 Ctrl+C';
      }
      setTimeout(() => {
        copyBtn.textContent = '复制代码';
      }, 1800);
    });
  }

  const demoForm = document.getElementById('demoSensitiveForm');
  const formStatus = document.getElementById('formStatus');
  if (demoForm && formStatus) {
    demoForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const captchaVal = String(demoForm.elements.captcha?.value || '').trim().toUpperCase();
      if (captchaVal && captchaVal !== 'P4W6') {
        formStatus.textContent = '演示提示：右侧本地示例验证码为 P4W6（未发起任何网络提交）。';
        return;
      }
      formStatus.textContent = '演示检查通过：全部字段保持本地离线状态，未发起网络请求。';
    });

    demoForm.addEventListener('reset', () => {
      formStatus.textContent = '已清空演示表单内容。';
    });
  }

  /* ==================== 2. 书签精灵入住 + 页面感知模块接入 ==================== */
  const slot = document.getElementById('pawgePetSlot');
  const actor = document.getElementById('pawgePetActor');
  if (!slot || !actor || !window.PetPuppet || !window.PawgeCore) return;

  async function resolveBookmarkPack() {
    if (window.location.protocol !== 'file:') {
      try {
        const res = await fetch('../../dist/packs/bookmark.petpack.json');
        if (res.ok) return await res.json();
      } catch (_) {}
    }
    return window.__PET_PACKS__ && window.__PET_PACKS__.bookmark;
  }

  resolveBookmarkPack().then((pack) => {
    if (!pack) return;
    mountSiteWorld(pack);
  });

  function mountSiteWorld(pack) {
    const pet = window.PetPuppet.createPetPuppet(actor, pack);
    const toggleBtn = document.getElementById('togglePerceptionBtn');
    const statsEl = document.getElementById('perceptionStats');
    const climbDownBtn = document.getElementById('climbDownBtn');
    const walkOffEdgeBtn = document.getElementById('walkOffEdgeBtn');
    const backGroundBtn = document.getElementById('backGroundBtn');

    let latestSnap = { mode: 'ground', platformLabel: null };

    const world = window.PawgeCore.createPageWorld({
      slotEl: slot,
      pet,
      petPack: pack,
      onStateChange(snap) {
        latestSnap = snap;
        refreshStatusText();
      },
    });

    function describeMode(snap) {
      if (snap.mode === 'platform') {
        const prefix = `站在「${snap.platformLabel || '平台'}」上`;
        return snap.brainState === 'platform_stay' && snap.brainDetail ? `${prefix} · ${snap.brainDetail}` : prefix;
      }
      if (snap.mode === 'climb') {
        if (snap.climbPhase === 'crest') return `翻上「${snap.platformLabel || '平台'}」`;
        if (snap.climbDir === 0 && snap.climbPhase === 'climb') return '攀爬停顿中';
        if (snap.climbDir > 0) return `沿「${snap.platformLabel || '平台'}」侧边向下攀爬`;
        return `沿「${snap.platformLabel || '平台'}」侧边向上攀爬`;
      }
      if (snap.mode === 'jump') return '跳跃腾空中';
      if (snap.mode === 'air') return '重力下落中';
      if (snap.mode === 'drag') return '被拎起';
      if (snap.brainDetail) return snap.brainDetail;
      return '地面巡逻';
    }

    function refreshStatusText() {
      const pCount = world.perception.platforms.length;
      const zCount = world.perception.restrictedZones.length;
      if (statsEl) {
        statsEl.textContent = `${pCount} 平台 · ${zCount} 禁区 · ${describeMode(latestSnap)}`;
      }
      const onPlatform = latestSnap.mode === 'platform';
      if (climbDownBtn) climbDownBtn.disabled = !onPlatform;
      if (walkOffEdgeBtn) walkOffEdgeBtn.disabled = !onPlatform;
      if (backGroundBtn) backGroundBtn.disabled = latestSnap.mode === 'ground';
    }

    world.perception.onUpdate(refreshStatusText);
    refreshStatusText();

    if (toggleBtn) {
      toggleBtn.addEventListener('click', () => {
        const active = world.overlay.toggle();
        toggleBtn.setAttribute('aria-pressed', String(active));
      });
    }

    document.querySelectorAll('[data-guide]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const action = btn.dataset.guide;
        if (world.brain) {
          world.brain.notifyManualCommand(btn.textContent.trim() || action, action === 'climb-image' || action === 'climb-down' ? 7.5 : 4.6);
        }
        if (action === 'low') {
          world.walker.hopNearestLowPlatform();
        } else if (action === 'climb-image') {
          const heroImg = document.querySelector('.hero-showcase img');
          world.walker.climbToPlatform(heroImg || 'image');
        } else if (action === 'climb-down') {
          world.walker.climbDownFromPlatform(null, { allowScroll: true });
        } else if (action === 'edge') {
          world.walker.walkOffEdge();
        } else if (action === 'ground') {
          world.walker.returnToGround();
        } else {
          world.walker.goToPlatform(action);
        }
      });
    });

    // 便于无头调试台或自动化验证直接检查页面感知世界状态（仅只读/控制转发）
    window.__PAWGE_SITE_WORLD__ = world;
  }
})();
