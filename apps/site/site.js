/**
 * Pawge showcase controller — unified World overlay, synchronized pet deck & wheel,
 * camouflage color perches, privacy feedback, and framework snippets.
 */
(function () {
  'use strict';

  const i18n = window.PAWGE_I18N;
  const t = (key, params) => (i18n ? i18n.t(key, params) : key);
  const lang = () => (i18n && i18n.getLang ? i18n.getLang() : 'zh-CN');
  document.documentElement.classList.remove('i18n-cloak');

  const PETS = [
    { id: 'bookmark', packUrl: '../../dist/packs/bookmark.petpack.json' },
    { id: 'chameleon', packUrl: '../../dist/packs/chameleon.petpack.json' },
  ];
  const packs = {};
  let selectedPet = PETS[0].id;
  let activeCat = 'skills';
  let wheelOpen = false;
  const castByPet = { bookmark: null, chameleon: null };

  /* ================= install snippets ================= */
  function snippetFor(stack, pet) {
    const imp = `import ${pet} from '@pawge/pawge/pets/${pet}';`;
    const S = {
      script: `<script src="https://unpkg.com/@pawge/pawge/dist/pawge.min.js" data-pawge-pet="${pet}" defer></script>`,
      npm: `npm install @pawge/pawge\n\nimport { mount } from '@pawge/pawge';\n${imp}\n\nmount({ pet: ${pet}, autonomy: true, spawn: 'bottom-right' });`,
      react: `npm install @pawge/pawge @pawge/react\n\nimport { PawgePet } from '@pawge/react';\n${imp}\n\nexport function App() {\n  return <PawgePet pet={${pet}} autonomy spawn="bottom-right" />;\n}`,
      vue: `npm install @pawge/pawge @pawge/vue\n\n<script setup>\nimport { PawgePet } from '@pawge/vue';\n${imp}\n</script>\n\n<template>\n  <PawgePet :pet="${pet}" spawn="bottom-right" />\n</template>`,
      svelte: `npm install @pawge/pawge @pawge/svelte\n\n<script>\n  import { PawgePet } from '@pawge/svelte';\n  ${imp}\n</script>\n\n<PawgePet pet={${pet}} spawn="bottom-right" />`,
      angular: `npm install @pawge/pawge @pawge/angular\n\nimport { PawgePetComponent } from '@pawge/angular';\n${imp}\n\n@Component({\n  standalone: true,\n  imports: [PawgePetComponent],\n  template: '<pawge-pet [pet]="pet" spawn="bottom-right" />',\n})\nexport class App { pet = ${pet}; }`,
      wordpress: `# WordPress (packages/adapters/wordpress/dist/pawge.zip)\n1. Build: npm run build\n2. Upload pawge.zip -> Plugins -> Activate\n3. Configure in Settings -> Pawge`,
    };
    return S[stack] || '';
  }

  const STACKS = ['script', 'npm', 'react', 'vue', 'svelte', 'angular', 'wordpress'];
  let currentStack = STACKS[0];
  const codeTabs = document.getElementById('codeTabs');
  const adaptersCode = document.getElementById('adaptersCode');
  const worldCodePet = document.getElementById('worldCodePet');
  function renderStack() {
    if (codeTabs) {
      codeTabs.textContent = '';
      for (const stack of STACKS) {
        const tab = document.createElement('button');
        tab.type = 'button';
        tab.className = 'code-tab' + (stack === currentStack ? ' active' : '');
        tab.setAttribute('role', 'tab');
        tab.setAttribute('aria-selected', String(stack === currentStack));
        tab.textContent = t(`adapters.tab${stack === 'wordpress' ? 'WordPress' : stack[0].toUpperCase() + stack.slice(1)}`);
        tab.addEventListener('click', () => { currentStack = stack; renderStack(); });
        codeTabs.appendChild(tab);
      }
    }
    if (adaptersCode) adaptersCode.textContent = snippetFor(currentStack, selectedPet);
    if (worldCodePet) worldCodePet.textContent = selectedPet;
  }
  renderStack();

  const copyBtn = document.getElementById('copyAdapterBtn');
  if (copyBtn) {
    let resetTimer = null;
    copyBtn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(snippetFor(currentStack, selectedPet));
        copyBtn.textContent = t('copy.done');
      } catch (_) {
        copyBtn.textContent = t('copy.fallback');
      }
      clearTimeout(resetTimer);
      resetTimer = setTimeout(() => { copyBtn.textContent = t('copy.btn'); }, 1800);
    });
  }

  /* ================= privacy focus & sample form feedback ================= */
  const demoForm = document.getElementById('demoSensitiveForm');
  const privacyStatus = document.getElementById('privacyStatus');
  const formStatus = document.getElementById('formStatus');
  let privacyStateKey = 'safety.statusIdle';
  let privacyBadgeState = 'idle';
  let formStatusKey = '';
  function updatePrivacyStatus(el) {
    if (!privacyStatus) return;
    if (!el || !demoForm || !demoForm.contains(el)) {
      privacyStateKey = 'safety.statusIdle';
      privacyBadgeState = 'idle';
    } else if (el.type === 'password' || el.closest('[data-pawge-zone]')) {
      privacyStateKey = 'safety.statusProtected';
      privacyBadgeState = 'protected';
    } else {
      privacyStateKey = 'safety.statusNormal';
      privacyBadgeState = 'normal';
    }
    privacyStatus.dataset.state = privacyBadgeState;
    privacyStatus.textContent = t(privacyStateKey);
  }
  if (demoForm) {
    demoForm.addEventListener('focusin', (e) => updatePrivacyStatus(e.target));
    demoForm.addEventListener('focusout', () => setTimeout(() => updatePrivacyStatus(document.activeElement), 0));
    demoForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const val = (document.getElementById('captchaInput')?.value || '').trim().toUpperCase();
      formStatusKey = val === 'P4W6' ? 'safety.statusOk' : 'safety.statusBadCaptcha';
      if (formStatus) formStatus.textContent = t(formStatusKey);
    });
    demoForm.addEventListener('reset', () => {
      formStatusKey = 'safety.statusCleared';
      if (formStatus) formStatus.textContent = t(formStatusKey);
      updatePrivacyStatus(null);
    });
  }

  /* ================= theme ================= */
  const themeBtn = document.getElementById('themeToggle');
  function applyTheme(dark) {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    if (themeBtn) themeBtn.setAttribute('aria-pressed', String(dark));
  }
  const savedTheme = localStorage.getItem('pawge_theme');
  applyTheme(savedTheme ? savedTheme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches);
  if (themeBtn) {
    themeBtn.addEventListener('click', () => {
      const dark = document.documentElement.dataset.theme !== 'dark';
      localStorage.setItem('pawge_theme', dark ? 'dark' : 'light');
      applyTheme(dark);
    });
  }

  if (!window.Pawge || typeof window.Pawge.mount !== 'function') {
    const statsEl = document.getElementById('perceptionStats');
    if (statsEl) statsEl.textContent = t('bar.loadErr');
    return;
  }

  /* ================= mount both pets on unified World ================= */
  const statsEl = document.getElementById('perceptionStats');
  const xrayBtn = document.getElementById('xrayBtn');
  const skillStage = document.getElementById('skillStage');
  let latestSnap = { mode: 'ground', platformKind: null };
  let overlayOpen = false;
  let loadFailed = false;

  function describeState(snap) {
    const kind = t(`kind.${snap.platformKind || 'platform'}`);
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
    if (loadFailed) { if (statsEl) statsEl.textContent = t('bar.loadErr'); return; }
    if (!world) return;
    if (statsEl) {
      statsEl.textContent = t('bar.statsTpl', {
        p: world.perception.platforms.length,
        z: world.perception.restrictedZones.length,
        state: describeState(latestSnap),
      });
    }
    if (xrayBtn) xrayBtn.setAttribute('aria-pressed', String(overlayOpen));
  }

  function syncOverlayVisibility() {
    for (const { id } of PETS) {
      const w = handles[id] && handles[id].world;
      if (w && w.overlay) w.overlay.setVisible(overlayOpen && id === selectedPet);
    }
    if (xrayBtn) xrayBtn.setAttribute('aria-pressed', String(overlayOpen));
  }

  const camoColorChip = document.getElementById('camoColorChip');
  const camoResetBtn = document.getElementById('camoResetBtn');
  let lastChipBg = '';
  function syncCamoChip() {
    if (!camoColorChip || !handles.chameleon || !handles.chameleon.pet) return;
    const st = handles.chameleon.pet.getState();
    if (st && Array.isArray(st.color) && st.color.length >= 3) {
      const next = `rgb(${st.color[0]}, ${st.color[1]}, ${st.color[2]})`;
      if (next !== lastChipBg) {
        lastChipBg = next;
        camoColorChip.style.background = next;
      }
    }
  }
  if (camoResetBtn) {
    camoResetBtn.addEventListener('click', () => {
      if (handles.chameleon && handles.chameleon.pet && typeof handles.chameleon.pet.resetColor === 'function') {
        handles.chameleon.pet.resetColor();
        syncCamoChip();
      }
    });
  }

  const handles = {};
  handles.bookmark = window.Pawge.mount({
    pet: PETS[0].packUrl,
    autonomy: true,
    spawn: () => ({
      platformSelector: '#skillStage',
      align: 0.72,
      facing: -1,
      minHeadroom: 64,
      fallback: 'bottom-center',
    }),
    onStateChange(snap) {
      latestSnap = snap;
      if (handles.bookmark.world) refreshBar(handles.bookmark.world);
    },
    onCastChange(id) {
      castByPet.bookmark = id || null;
      syncCastingHighlight();
    },
  });

  handles.chameleon = window.Pawge.mount({
    pet: PETS[1].packUrl,
    autonomy: true,
    spawnSelector: '.swatch--sage',
    platformSelector: '.stage-card, .camo-card, .swatch, .code-perch, .pillar-card, .hero-copy h1, .code-card, button, figure',
    onCastChange(verb) {
      castByPet.chameleon = verb || null;
      syncCastingHighlight();
      syncCamoChip();
    },
    onSkill() {
      syncCamoChip();
    },
  });

  handles.bookmark.ready.then(() => {
    const world = handles.bookmark.world;
    if (!world || handles.bookmark.destroyed) return;
    world.perception.onUpdate(() => refreshBar(world));
    refreshBar(world);
    window.__PAWGE_SITE_WORLD__ = world;
    window.__PAWGE_SITE_HANDLE__ = handles.bookmark;
  }).catch((err) => {
    console.error('[Pawge site mount error]', err);
    loadFailed = true;
    refreshBar(null);
  });

  handles.chameleon.ready.then(() => {
    window.__PAWGE_CHAMELEON_HANDLE__ = handles.chameleon;
    syncOverlayVisibility();
    syncCamoChip();
  }).catch((err) => console.error('[Pawge chameleon mount error]', err));

  if (xrayBtn) {
    xrayBtn.addEventListener('click', () => {
      overlayOpen = !overlayOpen;
      syncOverlayVisibility();
      refreshBar(handles.bookmark.world);
    });
  }

  /* ================= camouflage color perches ================= */
  document.querySelectorAll('[data-swatch]').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectPet('chameleon', false);
      if (handles.chameleon.world) handles.chameleon.world.goToElement(btn);
    });
  });

  /* ================= summon + day/night (via unified World API) ================= */
  function summonSelected() {
    if (skillStage) skillStage.scrollIntoView({ behavior: 'smooth', block: 'center' });
    const h = handles[selectedPet];
    if (!h || !h.world) return;
    if (selectedPet === 'chameleon') {
      const target = document.querySelector('.swatch--coral') || skillStage;
      h.world.goToElement(target);
    } else {
      const plats = h.world.perception.platforms;
      const plat = plats.find((q) => q.el === skillStage)
        || plats.find((q) => skillStage && q.el && skillStage.contains(q.el));
      if (plat) h.world.goToElement(plat);
    }
  }
  const summonBtn = document.getElementById('summonBtn');
  if (summonBtn) summonBtn.addEventListener('click', () => { setPetStatus(''); summonSelected(); });

  const dayNightBtn = document.getElementById('dayNightBtn');
  let night = false;
  function renderDayNight() {
    if (!dayNightBtn) return;
    dayNightBtn.setAttribute('aria-pressed', String(night));
    dayNightBtn.textContent = t(night ? 'pets.day' : 'pets.night');
  }
  if (dayNightBtn) {
    dayNightBtn.addEventListener('click', () => {
      night = !night;
      renderDayNight();
      for (const { id } of PETS) {
        const h = handles[id];
        if (h && h.world) h.world.setDayNight(night ? 'night' : 'day');
      }
    });
  }
  renderDayNight();

  /* ================= shared dock & floating wheel UI ================= */
  const wheel = document.getElementById('petWheel');
  const petStatus = document.getElementById('petStatus');
  const dockItems = document.getElementById('dockItems');
  const dockDesc = document.getElementById('dockDesc');

  function setPetStatus(key) {
    if (petStatus) petStatus.textContent = key ? t(key) : '';
  }

  const ENGINE_POSES = new Set([
    'stand', 'walk', 'climb', 'jump', 'fall', 'land', 'drag', 'cast',
    'peek', 'startle', 'climb_edge', 'climb_hold', 'climb_crest', 'sleep_enter', 'sleep_wake',
  ]);
  function packActions(pack) {
    return (pack.supportedPoses || []).filter((pose) =>
      !ENGINE_POSES.has(pose) && !/_(enter|exit)$/.test(pose) && !pose.startsWith('cast_'));
  }

  function isElInView(el) {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    return r.bottom > 40 && r.top < innerHeight - 40;
  }

  function castSelectedSkill(id) {
    let ok = false;
    if (selectedPet === 'bookmark') {
      ok = (isElInView(skillStage) && handles.bookmark.castSkill(id, skillStage))
        || handles.bookmark.castSkill(id, null);
      if (!ok && skillStage) {
        skillStage.scrollIntoView({ behavior: 'auto', block: 'center' });
        ok = handles.bookmark.castSkill(id, skillStage);
      }
    } else {
      ok = handles.chameleon.castSkill(id);
    }
    setPetStatus(ok ? '' : 'pets.castRetry');
  }

  function runSelectedAction(name) {
    if (selectedPet === 'bookmark') {
      const pet = handles.bookmark.pet;
      if (!pet) return;
      if (name === 'sleep') pet.sleep();
      else pet.setPose(name);
    } else {
      const pet = handles.chameleon.pet;
      if (!pet) return;
      if (name === 'sit') pet.enterSit(6000);
      else if (name === 'sleep') pet.enterSleep('nap', 20000);
      else pet.startAct(name);
    }
  }

  function runSelectedExpression(name) {
    if (selectedPet === 'bookmark') {
      if (handles.bookmark.pet) handles.bookmark.pet.setExpression(name);
    } else if (handles.chameleon.pet) {
      handles.chameleon.pet.setMood(name === 'neutral' ? 'normal' : name, name === 'neutral' ? 0 : 2800);
    }
  }

  const labelOf = (key, fallback) => {
    const v = t(key);
    return v === key ? fallback : v;
  };

  function currentItems() {
    const pack = packs[selectedPet];
    if (!pack) return [];
    if (activeCat === 'skills') {
      return (pack.skills || []).map((s) => ({
        id: s.verb || s.id,
        label: (s.name && (s.name[lang()] || s.name.en)) || s.id,
        run: castSelectedSkill,
      }));
    }
    if (activeCat === 'actions') {
      return packActions(pack).map((pose) => ({
        id: pose, label: labelOf(`pets.act.${pose}`, pose), run: runSelectedAction,
      }));
    }
    return (pack.expressions || []).map((e) => {
      const name = typeof e === 'string' ? e : e.name;
      return { id: name, label: labelOf(`pets.expr.${name}`, name), run: runSelectedExpression };
    });
  }

  function syncCastingHighlight() {
    const activeCast = castByPet[selectedPet] || null;
    document.querySelectorAll('#dockItems .dock-btn, #wheelItems .pets-btn').forEach((b) => {
      b.classList.toggle('casting', Boolean(activeCast) && b.dataset.skill === activeCast);
    });
  }

  function populateItems(host, btnClass) {
    if (!host) return;
    host.textContent = '';
    for (const item of currentItems()) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = btnClass;
      btn.dataset.skill = item.id;
      btn.textContent = item.label;
      btn.addEventListener('click', () => item.run(item.id));
      host.appendChild(btn);
    }
  }

  function renderControls() {
    document.querySelectorAll('[data-select-pet]').forEach((btn) => {
      const active = btn.dataset.selectPet === selectedPet;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    if (dockDesc) dockDesc.textContent = t(`pets.${selectedPet}.desc`);
    document.querySelectorAll('[data-dock-cat]').forEach((btn) => {
      const active = btn.dataset.dockCat === activeCat;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    populateItems(dockItems, 'dock-btn');

    if (wheel) {
      const nameEl = document.getElementById('wheelName');
      const descEl = document.getElementById('wheelDesc');
      if (nameEl) nameEl.textContent = t(`pets.${selectedPet}.name`);
      if (descEl) descEl.textContent = t(`pets.${selectedPet}.desc`);
      wheel.querySelectorAll('[data-wheel-cat]').forEach((btn) => {
        const active = btn.dataset.wheelCat === activeCat;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-selected', String(active));
      });
      populateItems(document.getElementById('wheelItems'), 'pets-btn');
    }
    syncCastingHighlight();
  }

  document.querySelectorAll('[data-select-pet]').forEach((btn) => {
    btn.addEventListener('click', () => selectPet(btn.dataset.selectPet, false));
  });
  document.querySelectorAll('[data-dock-cat], [data-wheel-cat]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeCat = btn.dataset.dockCat || btn.dataset.wheelCat;
      setPetStatus('');
      renderControls();
    });
  });

  for (const { id, packUrl } of PETS) {
    fetch(packUrl).then((r) => r.json()).then((pack) => {
      packs[id] = pack;
      renderControls();
    }).catch((err) => console.error('[Pawge pack load]', id, err));
  }
  renderControls();

  /* ================= click pet -> select & open wheel ================= */
  function petBox(id) {
    if (id === 'chameleon') {
      const pet = handles.chameleon.pet && handles.chameleon.pet.pet;
      if (!pet) return null;
      return { left: pet.x - scrollX - 88, right: pet.x - scrollX + 88, top: pet.y - scrollY - 112, bottom: pet.y - scrollY + 6 };
    }
    const slot = handles.bookmark.slotEl;
    if (!slot) return null;
    const r = slot.getBoundingClientRect();
    return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
  }
  function closeWheel() {
    wheelOpen = false;
    if (wheel) wheel.hidden = true;
  }
  function openWheel() {
    wheelOpen = true;
    renderControls();
    if (wheel) wheel.hidden = false;
  }
  function selectPet(id, open) {
    if (!PETS.some((p) => p.id === id)) return;
    const changed = id !== selectedPet;
    selectedPet = id;
    setPetStatus('');
    renderStack();
    if (overlayOpen) syncOverlayVisibility();
    if (changed && id === 'bookmark' && handles.bookmark.pet) {
      handles.bookmark.pet.setExpression('happy');
    }
    window.__PAWGE_SELECTED_PET__ = id;
    if (open) openWheel(); else renderControls();
  }
  window.__PAWGE_SELECTED_PET__ = selectedPet;
  window.__PAWGE_WHEEL_OPEN__ = () => wheelOpen;

  let downAt = null;
  document.addEventListener('pointerdown', (e) => {
    if (wheel && !wheel.hidden && wheel.contains(e.target)) return;
    if (e.target && e.target.closest && e.target.closest('#petDock, .camo-swatches')) return;
    let best = null, bestDist = Infinity;
    for (const { id } of PETS) {
      const box = petBox(id);
      if (!box) continue;
      if (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom) continue;
      const dist = Math.hypot(e.clientX - (box.left + box.right) / 2, e.clientY - (box.top + box.bottom) / 2);
      if (dist < bestDist) { bestDist = dist; best = id; }
    }
    if (best) {
      downAt = { x: e.clientX, y: e.clientY };
      selectPet(best, true);
    } else {
      downAt = null;
      closeWheel();
    }
  }, { passive: true });
  document.addEventListener('pointermove', (e) => {
    if (downAt && Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 10) {
      downAt = null;
      closeWheel();
    }
  }, { passive: true });
  document.addEventListener('pointerup', () => { downAt = null; }, { passive: true });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeWheel(); });

  (function followWheel() {
    requestAnimationFrame(followWheel);
    if (handles.chameleon && handles.chameleon.pet) syncCamoChip();
    if (!wheel || !wheelOpen) return;
    const box = petBox(selectedPet);
    if (!box) { closeWheel(); return; }
    const cx = (box.left + box.right) / 2;
    if (box.bottom < 0 || box.top > innerHeight || cx < -80 || cx > innerWidth + 80) {
      closeWheel();
      return;
    }
    const w = wheel.offsetWidth;
    const h = wheel.offsetHeight;
    const left = Math.max(12, Math.min(innerWidth - w - 12, cx - w / 2));
    let top = box.bottom + 14;
    if (top + h > innerHeight - 12) top = box.top - h - 14;
    top = Math.max(76, Math.min(innerHeight - h - 12, top));
    wheel.style.left = `${left}px`;
    wheel.style.top = `${top}px`;
  })();

  if (i18n) {
    i18n.onChange(() => {
      renderControls();
      renderStack();
      renderDayNight();
      if (privacyStatus) privacyStatus.textContent = t(privacyStateKey);
      if (formStatus) formStatus.textContent = formStatusKey ? t(formStatusKey) : '';
      for (const { id } of PETS) {
        const w = handles[id] && handles[id].world;
        if (w && w.overlay && w.overlay.visible) {
          w.overlay.rebuild();
          w.overlay.syncTransforms();
        }
      }
      if (handles.bookmark.slotEl) handles.bookmark.slotEl.title = t('slot.title');
      refreshBar(handles.bookmark.world);
    });
  }
})();
