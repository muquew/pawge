/**
 * Pawge site script.
 * IA: stage hero -> selected-pet showcase -> perception world -> install
 * -> manners. There is no pet selector: clicking a roaming pet selects
 * it (poke/drag keep working), and the showcase, install snippets and
 * selected-name tag follow. Showcase buttons and the world table are
 * derived from the real pet packs at runtime — no duplicated lists.
 */
(function () {
  'use strict';

  const i18n = window.PAWGE_I18N;
  const t = (key, params) => (i18n ? i18n.t(key, params) : key);
  const lang = () => (i18n && i18n.getLang ? i18n.getLang() : 'zh-CN');
  document.documentElement.classList.remove('i18n-cloak');

  /* Pets on this page: id + pack URL. Everything else (skills, actions,
   * expressions, table numbers) is read from the packs themselves. */
  const PETS = [
    { id: 'bookmark', packUrl: '../../dist/packs/bookmark.petpack.json' },
    { id: 'chameleon', packUrl: '../../dist/packs/chameleon.petpack.json' },
  ];
  const packs = {};   // id -> petpack json (loaded below)
  let selectedPet = PETS[0].id;

  /* ================= install snippets (follow the selected pet) ================= */
  function snippetFor(stack, pet) {
    const imp = `import ${pet} from '@pawge/pawge/pets/${pet}';`;
    const S = {
      script: `<script src="/pawge.min.js" data-pawge-pet="${pet}" defer></script>`,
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
  function renderStack() {
    if (codeTabs) {
      codeTabs.textContent = '';
      for (const stack of STACKS) {
        const tab = document.createElement('button');
        tab.type = 'button';
        tab.className = 'code-tab' + (stack === currentStack ? ' active' : '');
        tab.setAttribute('role', 'tab');
        tab.setAttribute('aria-selected', String(stack === currentStack));
        tab.textContent = t(`adapters.tab${stack[0].toUpperCase()}${stack.slice(1)}`);
        tab.addEventListener('click', () => { currentStack = stack; renderStack(); });
        codeTabs.appendChild(tab);
      }
    }
    if (adaptersCode) adaptersCode.textContent = snippetFor(currentStack, selectedPet);
    const wcp = document.getElementById('worldCodePet');
    if (wcp) wcp.textContent = selectedPet;
  }
  renderStack();
  const copyBtn = document.getElementById('copyAdapterBtn');
  if (copyBtn) {
    let resetTimer = null;
    copyBtn.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(snippetFor(currentStack, selectedPet)); copyBtn.textContent = t('copy.done'); }
      catch (_) { copyBtn.textContent = t('copy.fallback'); }
      clearTimeout(resetTimer);
      resetTimer = setTimeout(() => { copyBtn.textContent = t('copy.btn'); }, 1800);
    });
  }

  /* ================= world widgets: real buttons, real tabs ================= */
  let worldClicks = 0;
  const worldBtnCount = document.getElementById('worldBtnCount');
  function renderWorldCount() {
    if (worldBtnCount) worldBtnCount.textContent = worldClicks ? t('world.btn.count', { n: worldClicks }) : '';
  }
  document.querySelectorAll('[data-world-btn]').forEach((btn) => {
    btn.addEventListener('click', () => { worldClicks++; renderWorldCount(); });
  });
  let currentTab = 'a';
  const tabPanel = document.getElementById('worldTabPanel');
  function renderTab() {
    document.querySelectorAll('[data-world-tab]').forEach((tab) => {
      const active = tab.dataset.worldTab === currentTab;
      tab.classList.toggle('active', active);
      tab.setAttribute('aria-selected', String(active));
    });
    if (tabPanel) tabPanel.textContent = t(`world.tab.${currentTab}Body`);
  }
  document.querySelectorAll('[data-world-tab]').forEach((tab) => {
    tab.addEventListener('click', () => { currentTab = tab.dataset.worldTab; renderTab(); });
  });
  renderTab();

  /* ================= privacy sample form ================= */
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

  /* ================= theme ================= */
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

  if (!window.Pawge || typeof window.Pawge.mount !== 'function') {
    const statsEl = document.getElementById('perceptionStats');
    if (statsEl) statsEl.textContent = t('bar.loadErr');
    return;
  }

  /* ================= mount both pets ================= */
  const statsEl = document.getElementById('perceptionStats');
  const toggleBtn = document.getElementById('togglePerceptionBtn');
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
    if (toggleBtn) {
      toggleBtn.setAttribute('aria-pressed', String(overlayOpen));
      toggleBtn.textContent = t(overlayOpen ? 'bar.visHide' : 'bar.visShow');
    }
  }

  const stageCard = document.getElementById('stageCard');
  const stageEl = document.getElementById('petsStage');
  const handles = {};
  handles.bookmark = window.Pawge.mount({
    pet: PETS[0].packUrl,
    autonomy: true,
    spawn: (metrics) => ({
      platformSelector: '.stage-card',
      align: metrics.vw <= 960 ? 0.78 : 0.76,
      facing: -1,
      ...(metrics.vw <= 960 ? { minHeadroom: 64 } : {}),
      fallback: 'bottom-center',
    }),
    onStateChange(snap) {
      latestSnap = snap;
      if (handles.bookmark.world) refreshBar(handles.bookmark.world);
    },
  });
  handles.chameleon = window.Pawge.mount({
    pet: PETS[1].packUrl,
    autonomy: true,
    spawnSelector: '#hero-title',
    onCastChange(verb) {
      document.querySelectorAll('#petSkillBtns .pets-btn').forEach((b) => {
        b.classList.toggle('casting', Boolean(verb) && b.dataset.skill === verb);
      });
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
  handles.chameleon.ready.then(() => { window.__PAWGE_CHAMELEON_HANDLE__ = handles.chameleon; })
    .catch((err) => console.error('[Pawge chameleon mount error]', err));

  /* ================= perception debug: both pets' platforms ================= */
  let chamDebugEl = null;
  function renderChamDebug() {
    if (chamDebugEl) { chamDebugEl.remove(); chamDebugEl = null; }
    if (!overlayOpen || !handles.chameleon.pet) return;
    chamDebugEl = document.createElement('div');
    chamDebugEl.className = 'cham-debug';
    chamDebugEl.setAttribute('data-pawge-ignore', 'true');
    for (const q of handles.chameleon.pet.platforms()) {
      const box = document.createElement('i');
      box.style.left = `${q.x}px`; box.style.top = `${q.y}px`;
      box.style.width = `${q.w}px`; box.style.height = `${q.h}px`;
      const tag = document.createElement('b');
      tag.textContent = q.el.tagName.toLowerCase();
      box.appendChild(tag);
      chamDebugEl.appendChild(box);
    }
    document.body.appendChild(chamDebugEl);
  }
  if (toggleBtn) {
    toggleBtn.addEventListener('click', () => {
      const world = handles.bookmark.world;
      overlayOpen = world ? Boolean(world.overlay.toggle()) : !overlayOpen;
      renderChamDebug();
      refreshBar(world);
    });
    addEventListener('resize', () => { if (overlayOpen) renderChamDebug(); });
  }

  /* ================= showcase derived from pet packs ================= */
  const petStatus = document.getElementById('petStatus');
  function setPetStatus(key) { if (petStatus) petStatus.textContent = key ? t(key) : ''; }
  // actions = authored poses minus engine locomotion/transition states
  const ENGINE_POSES = new Set(['stand', 'walk', 'climb', 'jump', 'fall', 'land', 'drag', 'cast',
    'peek', 'startle', 'climb_edge', 'climb_hold', 'climb_crest', 'sleep_enter', 'sleep_wake']);
  function packActions(pack) {
    return (pack.supportedPoses || []).filter((pose) =>
      !ENGINE_POSES.has(pose) && !/_(enter|exit)$/.test(pose) && !pose.startsWith('cast_'));
  }
  function summonSelected() {
    if (selectedPet === 'chameleon') {
      if (handles.chameleon.pet) handles.chameleon.pet.goToElement(stageCard);
    } else if (handles.bookmark.world) {
      const plats = handles.bookmark.world.perception.platforms;
      const plat = plats.find((q) => q.el === stageCard)
        || plats.find((q) => stageCard && q.el && stageCard.contains(q.el));
      if (plat) handles.bookmark.world.walker.goToPlatform(plat);
    }
  }
  function castSelectedSkill(id) {
    const ok = selectedPet === 'bookmark'
      ? handles.bookmark.castSkill(id, stageCard)
      : handles.chameleon.castSkill(id);
    if (!ok) summonSelected(); // travelling/cooldown: bring it to the stage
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
  function fillButtons(elId, items, onPick) {
    const host = document.getElementById(elId);
    if (!host) return;
    host.textContent = '';
    for (const item of items) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pets-btn';
      btn.dataset.skill = item.id;
      btn.textContent = item.label;
      btn.addEventListener('click', () => onPick(item.id));
      host.appendChild(btn);
    }
  }
  const labelOf = (key, fallback) => {
    const v = t(key);
    return v === key ? fallback : v;
  };
  function renderShowcase() {
    const nameEl = document.getElementById('petName');
    const descEl = document.getElementById('petDesc');
    const tagEl = document.getElementById('petPanelTag');
    if (nameEl) nameEl.textContent = t(`pets.${selectedPet}.name`);
    if (descEl) descEl.textContent = t(`pets.${selectedPet}.desc`);
    const pack = packs[selectedPet];
    if (tagEl) tagEl.textContent = pack ? `${t('pets.selected')} · ${pack.renderer || 'puppet'}` : t('pets.selected');
    if (!pack) return;
    fillButtons('petSkillBtns', (pack.skills || []).map((s) => ({
      id: s.verb || s.id,
      label: (s.name && (s.name[lang()] || s.name.en)) || s.id,
    })), castSelectedSkill);
    fillButtons('petActionBtns', packActions(pack).map((pose) => ({
      id: pose, label: labelOf(`pets.act.${pose}`, pose),
    })), runSelectedAction);
    fillButtons('petExprBtns', (pack.expressions || []).map((e) => {
      const name = typeof e === 'string' ? e : e.name;
      return { id: name, label: labelOf(`pets.expr.${name}`, name) };
    }), runSelectedExpression);
  }
  function renderPetTable() {
    const body = document.getElementById('petTableBody');
    if (!body) return;
    body.textContent = '';
    for (const { id } of PETS) {
      const pack = packs[id];
      if (!pack) continue;
      const tr = document.createElement('tr');
      const cells = [t(`pets.${id}.name`), pack.renderer || 'puppet',
        (pack.skills || []).length, (pack.expressions || []).length,
        (pack.supportedPoses || []).length];
      for (const cell of cells) {
        const td = document.createElement('td');
        td.textContent = String(cell);
        tr.appendChild(td);
      }
      body.appendChild(tr);
    }
  }
  for (const { id, packUrl } of PETS) {
    fetch(packUrl).then((r) => r.json()).then((pack) => {
      packs[id] = pack;
      renderShowcase();
      renderPetTable();
    }).catch((err) => console.error('[Pawge pack load]', id, err));
  }
  renderShowcase();

  const summonBtn = document.getElementById('petSummonBtn');
  if (summonBtn) summonBtn.addEventListener('click', () => { setPetStatus(''); summonSelected(); });
  const dayBtn = document.getElementById('petDayBtn');
  const nightBtn = document.getElementById('petNightBtn');
  function setStageDayNight(night) {
    if (stageEl) stageEl.classList.toggle('night', night);
    if (dayBtn) { dayBtn.classList.toggle('active', !night); dayBtn.setAttribute('aria-pressed', String(!night)); }
    if (nightBtn) { nightBtn.classList.toggle('active', night); nightBtn.setAttribute('aria-pressed', String(night)); }
    if (handles.chameleon.pet) handles.chameleon.pet.setDayNight(night ? 'night' : 'day');
    if (handles.bookmark.pet) { if (night) handles.bookmark.pet.sleep(); else handles.bookmark.pet.wake(); }
  }
  if (dayBtn) dayBtn.addEventListener('click', () => setStageDayNight(false));
  if (nightBtn) nightBtn.addEventListener('click', () => setStageDayNight(true));

  /* ================= click a pet = select it =================
   * Selection listens on pointerdown but never prevents default: the
   * pets' own poke (on click) and drag handling run exactly as before.
   * The selected pet wears a name tag; the panel follows. */
  const selectedTag = document.getElementById('selectedTag');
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
  function selectPet(id) {
    if (!PETS.some((p) => p.id === id)) return;
    const changed = id !== selectedPet;
    selectedPet = id;
    setPetStatus('');
    renderShowcase();
    renderStack();
    if (selectedTag) selectedTag.textContent = t(`pets.${id}.name`);
    if (changed && id === 'bookmark' && handles.bookmark.pet) {
      handles.bookmark.pet.setExpression('happy');
    }
    window.__PAWGE_SELECTED_PET__ = id;
  }
  window.__PAWGE_SELECTED_PET__ = selectedPet;
  if (selectedTag) selectedTag.textContent = t(`pets.${selectedPet}.name`);
  document.addEventListener('pointerdown', (e) => {
    let best = null, bestDist = Infinity;
    for (const { id } of PETS) {
      const box = petBox(id);
      if (!box) continue;
      if (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom) continue;
      const dist = Math.hypot(e.clientX - (box.left + box.right) / 2, e.clientY - (box.top + box.bottom) / 2);
      if (dist < bestDist) { bestDist = dist; best = id; }
    }
    if (best) selectPet(best);
  }, { passive: true });
  (function followTag() {
    requestAnimationFrame(followTag);
    if (!selectedTag) return;
    const box = petBox(selectedPet);
    if (!box) { selectedTag.classList.remove('on'); return; }
    const cx = (box.left + box.right) / 2;
    const onScreen = box.bottom > 0 && box.top < innerHeight && cx > -60 && cx < innerWidth + 60;
    selectedTag.classList.toggle('on', onScreen);
    if (onScreen) {
      selectedTag.style.left = `${Math.max(56, Math.min(innerWidth - 56, cx))}px`;
      selectedTag.style.top = `${Math.max(40, box.top - 10)}px`;
    }
  })();

  if (i18n) {
    i18n.onChange(() => {
      renderShowcase();
      renderPetTable();
      renderStack();
      renderTab();
      renderWorldCount();
      if (selectedTag) selectedTag.textContent = t(`pets.${selectedPet}.name`);
      if (lastStatusKey && formStatus) formStatus.textContent = t(lastStatusKey);
      const world = handles.bookmark.world;
      if (world) {
        if (handles.bookmark.slotEl) handles.bookmark.slotEl.title = t('slot.title');
        if (world.overlay && world.overlay.visible) {
          world.overlay.rebuild();
          world.overlay.syncTransforms();
        }
      }
      refreshBar(world);
    });
  }
})();
