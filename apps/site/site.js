/**
 * Pawge 官网交互脚本
 * - 处理技术栈代码切换、剪切板复制、本地隐私样本校验与实时感知宠物联动
 */
(function () {
  'use strict';

  const i18n = window.PAWGE_I18N;
  const t = (key, params) => (i18n ? i18n.t(key, params) : key);
  document.documentElement.classList.remove('i18n-cloak');

  const STACK_SNIPPETS = {
    script: {
      raw: '<script src="/pawge.min.js" data-pawge-pet="bookmark" defer></script>',
      html: `<span class="tok-tag">&lt;script</span> <span class="tok-attr">src</span>=<span class="tok-str">"/pawge.min.js"</span> <span class="tok-attr">data-pawge-pet</span>=<span class="tok-str">"bookmark"</span> <span class="tok-attr">defer</span><span class="tok-tag">&gt;&lt;/script&gt;</span>`,
    },
    npm: {
      raw: `npm install @pawge/pawge\n\nimport { mount } from '@pawge/pawge';\nimport bookmark from '@pawge/pawge/pets/bookmark';\n\nmount({ pet: bookmark, autonomy: true, spawn: 'bottom-right' });`,
      html:
        `npm install @pawge/pawge\n\n` +
        `<span class="tok-kw">import</span> { mount } <span class="tok-kw">from</span> <span class="tok-str">'@pawge/pawge'</span>;\n` +
        `<span class="tok-kw">import</span> bookmark <span class="tok-kw">from</span> <span class="tok-str">'@pawge/pawge/pets/bookmark'</span>;\n\n` +
        `<span class="tok-fn">mount</span>({ pet: bookmark, autonomy: <span class="tok-kw">true</span>, spawn: <span class="tok-str">'bottom-right'</span> });`,
    },
    react: {
      raw: `npm install @pawge/pawge @pawge/react\n\nimport { PawgePet } from '@pawge/react';\nimport bookmark from '@pawge/pawge/pets/bookmark';\n\nexport function App() {\n  return <PawgePet pet={bookmark} autonomy spawn="bottom-right" />;\n}`,
      html:
        `npm install @pawge/pawge @pawge/react\n\n` +
        `<span class="tok-kw">import</span> { PawgePet } <span class="tok-kw">from</span> <span class="tok-str">'@pawge/react'</span>;\n` +
        `<span class="tok-kw">import</span> bookmark <span class="tok-kw">from</span> <span class="tok-str">'@pawge/pawge/pets/bookmark'</span>;\n\n` +
        `<span class="tok-kw">export function</span> <span class="tok-fn">App</span>() {\n` +
        `  <span class="tok-kw">return</span> &lt;<span class="tok-tag">PawgePet</span> <span class="tok-attr">pet</span>={bookmark} <span class="tok-attr">autonomy</span> <span class="tok-attr">spawn</span>=<span class="tok-str">"bottom-right"</span> /&gt;;\n}`,
    },
    vue: {
      raw: `npm install @pawge/pawge @pawge/vue\n\n<script setup>\nimport { PawgePet } from '@pawge/vue';\nimport bookmark from '@pawge/pawge/pets/bookmark';\n</script>\n\n<template>\n  <PawgePet :pet="bookmark" spawn="bottom-right" />\n</template>`,
      html:
        `npm install @pawge/pawge @pawge/vue\n\n` +
        `<span class="tok-tag">&lt;script setup&gt;</span>\n` +
        `<span class="tok-kw">import</span> { PawgePet } <span class="tok-kw">from</span> <span class="tok-str">'@pawge/vue'</span>;\n` +
        `<span class="tok-kw">import</span> bookmark <span class="tok-kw">from</span> <span class="tok-str">'@pawge/pawge/pets/bookmark'</span>;\n` +
        `<span class="tok-tag">&lt;/script&gt;</span>\n\n` +
        `<span class="tok-tag">&lt;template&gt;</span>\n` +
        `  &lt;<span class="tok-tag">PawgePet</span> <span class="tok-attr">:pet</span>=<span class="tok-str">"bookmark"</span> <span class="tok-attr">spawn</span>=<span class="tok-str">"bottom-right"</span> /&gt;\n` +
        `<span class="tok-tag">&lt;/template&gt;</span>`,
    },
    svelte: {
      raw: `npm install @pawge/pawge @pawge/svelte\n\n<script>\n  import { PawgePet } from '@pawge/svelte';\n  import bookmark from '@pawge/pawge/pets/bookmark';\n</script>\n\n<PawgePet pet={bookmark} spawn="bottom-right" />`,
      html:
        `npm install @pawge/pawge @pawge/svelte\n\n` +
        `<span class="tok-tag">&lt;script&gt;</span>\n` +
        `  <span class="tok-kw">import</span> { PawgePet } <span class="tok-kw">from</span> <span class="tok-str">'@pawge/svelte'</span>;\n` +
        `  <span class="tok-kw">import</span> bookmark <span class="tok-kw">from</span> <span class="tok-str">'@pawge/pawge/pets/bookmark'</span>;\n` +
        `<span class="tok-tag">&lt;/script&gt;</span>\n\n` +
        `&lt;<span class="tok-tag">PawgePet</span> <span class="tok-attr">pet</span>={bookmark} <span class="tok-attr">spawn</span>=<span class="tok-str">"bottom-right"</span> /&gt;`,
    },
    angular: {
      raw: `npm install @pawge/pawge @pawge/angular\n\nimport { PawgePetComponent } from '@pawge/angular';\n\n@Component({\n  standalone: true,\n  imports: [PawgePetComponent],\n  template: '<pawge-pet [pet]="pet" spawn="bottom-right" />',\n})`,
      html:
        `npm install @pawge/pawge @pawge/angular\n\n` +
        `<span class="tok-kw">import</span> { PawgePetComponent } <span class="tok-kw">from</span> <span class="tok-str">'@pawge/angular'</span>;\n\n` +
        `@<span class="tok-fn">Component</span>({\n` +
        `  standalone: <span class="tok-kw">true</span>,\n` +
        `  imports: [PawgePetComponent],\n` +
        `  template: <span class="tok-str">'&lt;pawge-pet [pet]="pet" spawn="bottom-right" /&gt;'</span>,\n})`,
    },
    wordpress: {
      raw: `1. npm run build\n2. Upload packages/adapters/wordpress/dist/pawge.zip\n3. Settings -> Pawge`,
      html:
        `<span class="tok-comment"># WordPress (packages/adapters/wordpress/dist/pawge.zip)</span>\n` +
        `1. Build: <span class="tok-str">npm run build</span>\n` +
        `2. Upload <span class="tok-str">pawge.zip</span> -> Plugins -> Activate\n` +
        `3. Configure in <span class="tok-str">Settings -> Pawge</span>`,
    },
  };

  function bindCopyButton(btn, getText) {
    if (!btn) return;
    let resetTimer = null;
    btn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(getText());
        btn.textContent = t('copy.done');
      } catch (_) {
        btn.textContent = t('copy.fallback');
      }
      clearTimeout(resetTimer);
      resetTimer = setTimeout(() => {
        btn.textContent = t('copy.btn');
      }, 1800);
    });
  }

  let currentStack = 'script';
  const adaptersCode = document.getElementById('adaptersCode');
  const copyAdapterBtn = document.getElementById('copyAdapterBtn');

  function renderStackSnippet(key) {
    if (!STACK_SNIPPETS[key]) return;
    currentStack = key;
    document.querySelectorAll('[data-stack]').forEach((tab) => {
      const active = tab.dataset.stack === key;
      tab.classList.toggle('active', active);
      tab.setAttribute('aria-selected', String(active));
    });
    if (adaptersCode) {
      adaptersCode.innerHTML = STACK_SNIPPETS[key].html;
    }
  }

  document.querySelectorAll('[data-stack]').forEach((tab) => {
    tab.addEventListener('click', () => renderStackSnippet(tab.dataset.stack));
  });
  renderStackSnippet('script');
  bindCopyButton(copyAdapterBtn, () => STACK_SNIPPETS[currentStack]?.raw || '');

  /* ==================== 本地敏感样本表单校验 ==================== */
  const demoForm = document.getElementById('demoSensitiveForm');
  const formStatus = document.getElementById('formStatus');
  let lastStatusKey = '';
  if (demoForm && formStatus) {
    demoForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const val = String(demoForm.elements.captcha?.value || '').trim().toUpperCase();
      lastStatusKey = val && val !== 'P4W6' ? 'safety.statusBadCaptcha' : 'safety.statusOk';
      formStatus.textContent = t(lastStatusKey);
    });
    demoForm.addEventListener('reset', () => {
      lastStatusKey = 'safety.statusCleared';
      formStatus.textContent = t(lastStatusKey);
    });
  }


  /* ==================== 深浅色 ==================== */
  const themeBtn = document.getElementById('themeToggle');
  function applyTheme(dark) {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    if (themeBtn) themeBtn.setAttribute('aria-pressed', String(dark));
  }
  const savedTheme = localStorage.getItem('pawge_theme');
  applyTheme(savedTheme ? savedTheme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches);
  if (themeBtn) themeBtn.addEventListener('click', () => {
    const dark = document.documentElement.dataset.theme !== 'dark';
    localStorage.setItem('pawge_theme', dark ? 'dark' : 'light');
    applyTheme(dark);
  });

  /* ==================== 公开入口 Pawge.mount Live 绑定 ==================== */
  const statsEl = document.getElementById('perceptionStats');
  const toggleBtn = document.getElementById('togglePerceptionBtn');

  if (!window.Pawge || typeof window.Pawge.mount !== 'function') {
    if (statsEl) statsEl.textContent = t('bar.loadErr');
    return;
  }

  let latestSnap = { mode: 'ground', platformKind: null };
  let overlayOpen = false;
  let loadFailed = false;

  function translateKind(kind) {
    return t(`kind.${kind || 'platform'}`);
  }

  function describeState(snap) {
    const kind = translateKind(snap.platformKind);
    if (snap.mode === 'platform') return t('state.platformStanding', { kind });
    if (snap.mode === 'climb') {
      if (snap.climbPhase === 'crest') return t('state.climbCrest', { kind });
      if (snap.climbDir === 0 && snap.climbPhase === 'climb') return t('state.climbPause');
      return snap.climbDir > 0 ? t('state.climbDown', { kind }) : t('state.climbUp', { kind });
    }
    if (snap.mode === 'jump') return t('state.jump', { kind });
    if (snap.mode === 'air') return t('state.air');
    if (snap.mode === 'drag') return t('state.drag');
    return t('state.ground');
  }

  function refreshBar(world) {
    if (loadFailed) {
      if (statsEl) statsEl.textContent = t('bar.loadErr');
      return;
    }
    if (!world) return;
    if (statsEl) {
      statsEl.textContent = t('bar.statsTpl', {
        p: world.perception.platforms.length,
        z: world.perception.restrictedZones.length,
        state: describeState(latestSnap),
      });
    }
    if (toggleBtn) {
      toggleBtn.setAttribute('aria-pressed', String(overlayOpen));
      toggleBtn.textContent = t(overlayOpen ? 'bar.visHide' : 'bar.visShow');
    }
  }

  const handle = window.Pawge.mount({
    pet: '../../dist/packs/bookmark.petpack.json',
    autonomy: true,
    spawn: (metrics) => (
      metrics.vw <= 960
        ? {
            platformSelector: '.stage-card',
            align: 0.78,
            facing: -1,
            minHeadroom: 64,
            fallback: 'bottom-center',
          }
        : {
            platformSelector: '.stage-card',
            align: 0.76,
            facing: -1,
            fallback: 'bottom-center',
          }
    ),
    onStateChange(snap) {
      latestSnap = snap;
      if (handle.world) refreshBar(handle.world);
    },
  });

  handle.ready.then(() => {
    const world = handle.world;
    if (!world || handle.destroyed) return;

    world.perception.onUpdate(() => refreshBar(world));
    refreshBar(world);

    if (toggleBtn) {
      toggleBtn.addEventListener('click', () => {
        overlayOpen = Boolean(world.overlay.toggle());
        refreshBar(world);
      });
    }



    window.__PAWGE_SITE_WORLD__ = world;
    window.__PAWGE_SITE_HANDLE__ = handle;
  }).catch((err) => {
    console.error('[Pawge site mount error]', err);
    loadFailed = true;
    refreshBar(null);
  });

  /* ==================== 双宠展示区 ====================
   * 书签与变色龙同时活在页面上；展示区只是选宠 + 触发技能/动作/表情的
   * 控制台，舞台卡片与栖木是普通页面元素，两只宠物都认。 */
  const chamHandle = window.Pawge.mount({
    pet: '../../dist/packs/chameleon.petpack.json',
    autonomy: true,
    spawnSelector: '#stageCard',
    onCastChange(verb) {
      document.querySelectorAll('#petSkillBtns .pets-btn').forEach((b) => {
        b.classList.toggle('casting', Boolean(verb) && b.dataset.skill === verb);
      });
    },
  });
  chamHandle.ready.then(() => { window.__PAWGE_CHAMELEON_HANDLE__ = chamHandle; })
    .catch((err) => console.error('[Pawge chameleon mount error]', err));

  const SHOWCASE = {
    bookmark: {
      skills: ['highlight-mark', 'dog-ear', 'read-stamp', 'pluck-glyph', 'clip-magnifier', 'bookmark-tie'],
      actions: ['wave', 'read', 'look_around', 'yawn_stretch', 'happy_hop', 'sit', 'sleep', 'wake'],
      expressions: ['neutral', 'happy', 'sad', 'angry', 'surprised', 'sleepy', 'shy', 'dizzy', 'smug', 'thinking', 'content'],
    },
    chameleon: {
      skills: ['grab', 'camo', 'tailwrap', 'search', 'shade', 'shed'],
      actions: ['look', 'yawn', 'puff', 'stretch', 'scratch', 'sit', 'sleep', 'wake'],
      expressions: ['normal', 'happy', 'surprised', 'sleepy', 'focused', 'display'],
    },
  };
  let selectedPet = 'bookmark';
  const stageEl = document.getElementById('petsStage');
  const stageCard = document.getElementById('stageCard');
  const petStatus = document.getElementById('petStatus');

  function setPetStatus(key) {
    if (petStatus) petStatus.textContent = key ? t(key) : '';
  }
  function summonSelected() {
    if (selectedPet === 'chameleon') {
      if (chamHandle.pet) chamHandle.pet.goToElement(stageCard);
    } else if (handle.world) {
      const plats = handle.world.perception.platforms;
      const plat = plats.find((q) => q.el === stageCard)
        || plats.find((q) => stageCard && q.el && stageCard.contains(q.el));
      if (plat) handle.world.walker.goToPlatform(plat);
    }
  }
  function castSelectedSkill(id) {
    const ok = selectedPet === 'bookmark'
      ? handle.castSkill(id, stageCard)
      : chamHandle.castSkill(id);
    if (!ok) summonSelected(); // travelling/cooldown: bring it to the stage for the next click
    setPetStatus(ok ? '' : 'pets.castRetry');
  }
  function runSelectedAction(name) {
    if (selectedPet === 'bookmark') {
      const pet = handle.pet;
      if (!pet) return;
      if (name === 'sleep') pet.sleep();
      else if (name === 'wake') pet.wake();
      else pet.setPose(name);
    } else {
      const pet = chamHandle.pet;
      if (!pet) return;
      if (name === 'sit') pet.enterSit(6000);
      else if (name === 'sleep') pet.enterSleep('nap', 20000);
      else if (name === 'wake') pet.wake();
      else pet.startAct(name);
    }
  }
  function runSelectedExpression(name) {
    if (selectedPet === 'bookmark') {
      if (handle.pet) handle.pet.setExpression(name);
    } else if (chamHandle.pet) {
      chamHandle.pet.setMood(name, name === 'normal' ? 0 : 2800);
    }
  }
  function renderShowcaseButtons() {
    const def = SHOWCASE[selectedPet];
    const fill = (elId, items, keyPrefix, onPick, dataAttr) => {
      const host = document.getElementById(elId);
      if (!host) return;
      host.textContent = '';
      items.forEach((item) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'pets-btn';
        if (dataAttr) btn.dataset[dataAttr] = item;
        btn.textContent = t(`${keyPrefix}.${item}`);
        btn.addEventListener('click', () => onPick(item));
        host.appendChild(btn);
      });
    };
    fill('petSkillBtns', def.skills, 'pets.skill', castSelectedSkill, 'skill');
    fill('petActionBtns', def.actions, 'pets.act', runSelectedAction);
    fill('petExprBtns', def.expressions, 'pets.expr', runSelectedExpression);
  }
  document.querySelectorAll('[data-pet-pick]').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectedPet = btn.dataset.petPick;
      document.querySelectorAll('[data-pet-pick]').forEach((b) => {
        const active = b === btn;
        b.classList.toggle('active', active);
        b.setAttribute('aria-selected', String(active));
      });
      setPetStatus('');
      renderShowcaseButtons();
    });
  });
  renderShowcaseButtons();

  const summonBtn = document.getElementById('petSummonBtn');
  if (summonBtn) summonBtn.addEventListener('click', () => {
    setPetStatus('');
    summonSelected();
  });

  const dayBtn = document.getElementById('petDayBtn');
  const nightBtn = document.getElementById('petNightBtn');
  function setStageDayNight(night) {
    if (stageEl) stageEl.classList.toggle('night', night);
    if (dayBtn) { dayBtn.classList.toggle('active', !night); dayBtn.setAttribute('aria-pressed', String(!night)); }
    if (nightBtn) { nightBtn.classList.toggle('active', night); nightBtn.setAttribute('aria-pressed', String(night)); }
    if (chamHandle.pet) chamHandle.pet.setDayNight(night ? 'night' : 'day');
    if (handle.pet) { if (night) handle.pet.sleep(); else handle.pet.wake(); }
  }
  if (dayBtn) dayBtn.addEventListener('click', () => setStageDayNight(false));
  if (nightBtn) nightBtn.addEventListener('click', () => setStageDayNight(true));

  if (i18n) {
    i18n.onChange(() => {
      renderShowcaseButtons();
      if (lastStatusKey && formStatus) formStatus.textContent = t(lastStatusKey);
      if (handle.world) {
        if (handle.slotEl) {
          handle.slotEl.title = t('slot.title');
        }
        if (handle.world.overlay && handle.world.overlay.visible) {
          handle.world.overlay.rebuild();
          handle.world.overlay.syncTransforms();
        }
      }
      refreshBar(handle.world);
    });
  }
})();
