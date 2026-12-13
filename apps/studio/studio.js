/**
 * 通用宠物木偶调试台（零硬编码、参数完整可调、支持一键导出调优后的 .petpack.json）
 */
(function () {
  const i18n = window.PAWGE_I18N;
  const t = (key, params) => (i18n ? i18n.t(key, params) : key);
  document.documentElement.classList.remove('i18n-cloak');

  const arena = document.getElementById('arena');
  const floorLine = document.getElementById('floorLine');
  const stagePropWall = document.getElementById('stagePropWall');
  const petSlot = document.getElementById('petSlot');
  const petActor = document.getElementById('petActor');
  const centerPlumb = document.getElementById('centerPlumb');
  const refOverlay = document.getElementById('refOverlay');
  const refFlipWrap = document.getElementById('refFlipWrap');
  const refOverlayImg = document.getElementById('refOverlayImg');
  const dragVelBadge = document.getElementById('dragVelBadge');
  const logList = document.getElementById('logList');
  const packSelect = document.getElementById('packSelect');
  let stageSizePx = 240;
  let refBaseDir = '';
  let refCropMode = '1';
  let customRefUrl = null;

  const manifest = window.__PET_PACK_MANIFEST__ || [];
  const packsMap = window.__PET_PACKS__ || {};
  const firstPackId = manifest[0]?.id || Object.keys(packsMap)[0];
  const initialPack = packsMap[firstPackId];

  if (!initialPack) {
    alert(t('studio.alert.noPack'));
    return;
  }

  let currentPack = initialPack;
  let defaultChainCfg = null;
  const pet = window.PetPuppet.createPetPuppet(petActor, initialPack);
  pet.setFacing(-1);
  pet.facingSpring.snap(-1);

  /* ==================== 事件日志 ==================== */
  function fmtTime(d) {
    const pad = (n, l = 2) => String(n).padStart(l, '0');
    return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`;
  }

  function appendLog(layer, action, detail) {
    const row = document.createElement('div');
    row.className = 'log-row';
    row.innerHTML = `<span class="log-time">${fmtTime(new Date())}</span><span class="log-tag ${layer}">${layer}</span><span class="log-msg">${action}${detail ? ' · ' + detail : ''}</span>`;
    logList.appendChild(row);
    while (logList.children.length > 80) logList.removeChild(logList.firstChild);
    logList.scrollTop = logList.scrollHeight;
  }

  pet.onEvent((evt) => appendLog(evt.layer, evt.action, evt.detail));
  document.getElementById('clearLogBtn').onclick = () => { logList.innerHTML = ''; };

  /* ==================== 宠物包切换 / 导入 / 导出 ==================== */
  function getPackDisplayName(id, fallbackName) {
    const k = `studio.packName.${id}`;
    const localized = i18n ? i18n.t(k) : k;
    return localized !== k ? localized : (fallbackName || id);
  }

  function populatePackSelect() {
    packSelect.innerHTML = '';
    const entries = manifest.length ? manifest : Object.values(packsMap).map((p) => ({ id: p.id, name: p.name }));
    entries.forEach(({ id, name }) => {
      const opt = document.createElement('option');
      opt.value = id;
      opt.textContent = `${getPackDisplayName(id, name)} (${id})`;
      packSelect.appendChild(opt);
    });
    packSelect.value = currentPack.id;
  }

  function syncPhysicsSlidersFromPack(pack) {
    const chainIds = pet.getChainIds();
    const box = document.getElementById('physicsGroupBox');
    if (chainIds.length === 0) {
      box.style.display = 'none';
      defaultChainCfg = null;
      return;
    }
    box.style.display = '';
    const cfg = pack.chains[chainIds[0]];
    defaultChainCfg = {
      gravity: cfg.gravity ?? 260,
      restStiffness: cfg.restStiffness ?? 26,
      damping: cfg.damping ?? 0.89,
      waveAmp: cfg.waveAmp ?? 34,
    };
    gravitySlider.value = String(defaultChainCfg.gravity);
    stiffSlider.value = String(defaultChainCfg.restStiffness);
    dampSlider.value = String(Math.round(defaultChainCfg.damping * 100));
    waveAmpSlider.value = String(defaultChainCfg.waveAmp);
    document.getElementById('gravityVal').textContent = String(defaultChainCfg.gravity);
    document.getElementById('stiffVal').textContent = String(defaultChainCfg.restStiffness);
    document.getElementById('dampVal').textContent = defaultChainCfg.damping.toFixed(2);
    document.getElementById('waveAmpVal').textContent = String(defaultChainCfg.waveAmp);
  }

  function syncFloorLine(sz = stageSizePx) {
    stageSizePx = sz;
    const vb = currentPack?.viewBox || { height: 260, originY: 224 };
    const originY = vb.originY ?? vb.height * 0.86;
    const bottomPx = 50 + sz * ((vb.height - originY) / vb.height);
    floorLine.style.bottom = `${bottomPx.toFixed(1)}px`;
    stagePropWall.style.bottom = `${bottomPx.toFixed(1)}px`;
  }

  function applyRefImageSrc(src, sheetName = '') {
    const isTurnStrip = sheetName === '01-body-turn.webp' && !customRefUrl;
    document.getElementById('refCropPills').style.display = isTurnStrip ? '' : 'none';
    if (!src) {
      refOverlayImg.removeAttribute('src');
      refOverlay.classList.remove('show');
      refOverlayChk.checked = false;
      return;
    }
    refOverlayImg.onerror = () => {
      refOverlayImg.removeAttribute('src');
      refOverlay.classList.remove('show');
      refOverlayChk.checked = false;
    };
    refOverlayImg.src = src;
    applyRefCrop(isTurnStrip ? refCropMode : 'all');
  }

  function applyRefCrop(mode) {
    if (mode !== 'all' && !customRefUrl && document.getElementById('refSheetSelect').value === '01-body-turn.webp') {
      const idx = Number(mode);
      const specs = [
        { cx: 15.52, cy: 50.22, clip: 'inset(0 75% 0 0)', mirrorWhenLeft: false },
        { cx: 36.66, cy: 50.22, clip: 'inset(0 50% 0 25%)', mirrorWhenLeft: false },
        { cx: 63.74, cy: 50.82, clip: 'inset(0 26% 0 50%)', mirrorWhenLeft: true },
        { cx: 82.58, cy: 50.55, clip: 'inset(0 0 0 75%)', mirrorWhenLeft: false },
      ];
      const spec = specs[idx] || specs[1];
      const isFacingLeft = (pet?.inputs?.facing ?? -1) < 0;
      const flip = spec.mirrorWhenLeft ? isFacingLeft : !isFacingLeft;
      refFlipWrap.style.transform = flip ? 'scaleX(-1)' : '';
      refOverlayImg.classList.add('crop-frame');
      refOverlayImg.style.top = '49.23%';
      refOverlayImg.style.transform = `translate(-${spec.cx}%, -${spec.cy}%)`;
      refOverlayImg.style.clipPath = spec.clip;
    } else {
      refFlipWrap.style.transform = '';
      refOverlayImg.classList.remove('crop-frame');
      refOverlayImg.style.top = '';
      refOverlayImg.style.transform = '';
      refOverlayImg.style.clipPath = '';
    }
  }

  function applyPack(pack) {
    currentPack = JSON.parse(JSON.stringify(pack));
    pet.loadPet(currentPack);
    syncFloorLine(stageSizePx);

    customRefUrl = null;
    if (currentPack.referenceImage) {
      const parts = currentPack.referenceImage.split('/');
      const fileName = parts[parts.length - 1] || '01-body-turn.webp';
      refBaseDir = currentPack.referenceImage.slice(0, currentPack.referenceImage.length - fileName.length);
      document.getElementById('refSheetRow').style.display = '';
      document.getElementById('refSheetSelect').value = fileName;
      applyRefImageSrc(currentPack.referenceImage, fileName);
    } else {
      refBaseDir = '';
      document.getElementById('refSheetRow').style.display = 'none';
      applyRefImageSrc('');
    }

    syncPhysicsSlidersFromPack(currentPack);
    renderPoseControls();
    renderExprControls();
    renderSceneButtons();
    if (typeof renderSkillStudio === 'function') renderSkillStudio();
    resetAll();
  }

  packSelect.onchange = () => {
    const next = packsMap[packSelect.value];
    if (next) {
      applyPack(next);
      appendLog('System', 'switchPack', t('studio.log.switchPack', { name: getPackDisplayName(next.id, next.name), id: next.id }));
    }
  };

  document.getElementById('packFileInput').onchange = (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const pack = JSON.parse(String(reader.result));
        if (!pack.id || !pack.rig || !pack.parts || !Array.isArray(pack.expressions)) {
          throw new Error(t('studio.alert.invalidPackFields'));
        }
        packsMap[pack.id] = pack;
        if (!Array.from(packSelect.options).some((o) => o.value === pack.id)) {
          const opt = document.createElement('option');
          opt.value = pack.id;
          opt.textContent = `${getPackDisplayName(pack.id, pack.name)} (${pack.id})`;
          packSelect.appendChild(opt);
        }
        packSelect.value = pack.id;
        applyPack(pack);
        appendLog('System', 'importPack', t('studio.log.importPack', { file: file.name }));
      } catch (err) {
        alert(t('studio.alert.importFail', { msg: err.message }));
        appendLog('System', 'importError', err.message);
      }
    };
    reader.readAsText(file, 'utf-8');
    e.target.value = '';
  };

  // 一键导出当前调优后的标准 .petpack.json（剥离本地参考图路径，保持生产纯净）
  document.getElementById('exportPackBtn').onclick = () => {
    const exported = JSON.parse(JSON.stringify(currentPack));
    delete exported.referenceImage;
    const chainIds = pet.getChainIds();
    if (chainIds.length && exported.chains) {
      for (const cid of chainIds) {
        if (!exported.chains[cid]) continue;
        exported.chains[cid].gravity = Number(gravitySlider.value);
        exported.chains[cid].restStiffness = Number(stiffSlider.value);
        exported.chains[cid].damping = Number(dampSlider.value) / 100;
        exported.chains[cid].waveAmp = Number(waveAmpSlider.value);
      }
    }
    const blob = new Blob([JSON.stringify(exported, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${exported.id}.petpack.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    appendLog('System', 'exportPack', t('studio.log.exportPack', { id: exported.id }));
  };

  // 支持直接把任意 .petpack.json 拖入窗口完成热加载
  window.addEventListener('dragover', (e) => { e.preventDefault(); });
  window.addEventListener('drop', (e) => {
    e.preventDefault();
    const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (!file || !file.name.endsWith('.json')) return;
    const dt = new DataTransfer();
    dt.items.add(file);
    const input = document.getElementById('packFileInput');
    input.files = dt.files;
    input.dispatchEvent(new Event('change'));
  });

  /* ==================== Tab 切换 ==================== */
  const skillTargetCard = document.getElementById('skillTargetCard');
  document.querySelectorAll('#tabNav .tab-btn').forEach((btn) => {
    btn.onclick = () => {
      const target = btn.dataset.tab;
      document.querySelectorAll('#tabNav .tab-btn').forEach((b) => b.classList.toggle('active', b === btn));
      document.querySelectorAll('.tab-pane').forEach((p) => p.classList.toggle('active', p.dataset.pane === target));
      if (skillTargetCard) skillTargetCard.hidden = target !== 'skills';
    };
  });

  /* ==================== 舞台区工具栏 ==================== */
  document.querySelectorAll('#bgPills .pill-btn').forEach((btn) => {
    btn.onclick = () => {
      document.querySelectorAll('#bgPills .pill-btn').forEach((b) => b.classList.toggle('active', b === btn));
      arena.classList.remove('bg-light', 'bg-dark', 'bg-color');
      arena.classList.add(`bg-${btn.dataset.bg}`);
      pet.setBackdropMode(btn.dataset.bg === 'dark' ? 'dark' : 'light');
    };
  });

  document.querySelectorAll('#sizePills .pill-btn').forEach((btn) => {
    btn.onclick = () => {
      document.querySelectorAll('#sizePills .pill-btn').forEach((b) => b.classList.toggle('active', b === btn));
      const sz = Number(btn.dataset.size);
      petSlot.style.width = `${sz}px`;
      petSlot.style.height = `${sz}px`;
      syncFloorLine(sz);
      appendLog('System', 'resize', t('studio.log.resize', { sz }));
    };
  });

  document.querySelectorAll('#speedPills .pill-btn').forEach((btn) => {
    btn.onclick = () => {
      document.querySelectorAll('#speedPills .pill-btn').forEach((b) => b.classList.toggle('active', b === btn));
      pet.setTimeScale(Number(btn.dataset.scale));
    };
  });

  const pauseBtn = document.getElementById('pauseBtn');
  pauseBtn.onclick = () => {
    const next = !pet.paused;
    pet.setPaused(next);
    pauseBtn.textContent = t(next ? 'studio.resume' : 'studio.pause');
    pauseBtn.classList.toggle('accent-active', next);
  };

  document.getElementById('stepFrameBtn').onclick = () => {
    if (!pet.paused) {
      pet.setPaused(true);
      pauseBtn.textContent = t('studio.resume');
      pauseBtn.classList.add('accent-active');
    }
    pet.step(1 / 60);
    appendLog('Playback', 'stepFrame', t('studio.log.stepFrame'));
  };

  /* ==================== 视觉对照区 ==================== */
  const refOverlayChk = document.getElementById('refOverlayChk');
  const refSheetSelect = document.getElementById('refSheetSelect');
  const boneDebugChk = document.getElementById('boneDebugChk');
  const centerPlumbChk = document.getElementById('centerPlumbChk');

  refOverlayChk.onchange = () => {
    if (refOverlayChk.checked && !refOverlayImg.getAttribute('src')) {
      refOverlayChk.checked = false;
      alert(t('studio.alert.noRefImg'));
      return;
    }
    refOverlay.classList.toggle('show', refOverlayChk.checked);
    appendLog('System', 'refOverlay', t(refOverlayChk.checked ? 'studio.log.refOverlayOn' : 'studio.log.refOverlayOff'));
  };
  refSheetSelect.onchange = () => {
    if (!refBaseDir) return;
    customRefUrl = null;
    const sheetName = refSheetSelect.value;
    applyRefImageSrc(`${refBaseDir}${sheetName}`, sheetName);
    refOverlayChk.checked = true;
    refOverlay.classList.add('show');
    appendLog('System', 'refSheet', t('studio.log.refSheet', { name: sheetName }));
  };
  document.querySelectorAll('#refCropPills .pill-btn').forEach((btn) => {
    btn.onclick = () => {
      document.querySelectorAll('#refCropPills .pill-btn').forEach((b) => b.classList.toggle('active', b === btn));
      refCropMode = btn.dataset.crop;
      applyRefCrop(refCropMode);
      if (!refOverlayChk.checked && refOverlayImg.getAttribute('src')) {
        refOverlayChk.checked = true;
        refOverlay.classList.add('show');
      }
    };
  });
  document.getElementById('refFileInput').onchange = (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    customRefUrl = URL.createObjectURL(file);
    applyRefImageSrc(customRefUrl, file.name);
    refOverlayChk.checked = true;
    refOverlay.classList.add('show');
    appendLog('System', 'refImage', t('studio.log.refImage', { file: file.name }));
  };
  boneDebugChk.onchange = () => {
    pet.setDebugOverlay(boneDebugChk.checked);
    appendLog('System', 'boneDebug', t(boneDebugChk.checked ? 'studio.log.boneOn' : 'studio.log.boneOff'));
  };
  centerPlumbChk.onchange = () => {
    centerPlumb.classList.toggle('show', centerPlumbChk.checked);
  };
  document.getElementById('refOpacitySlider').oninput = (e) => {
    const v = Number(e.target.value);
    refOverlay.style.opacity = (v / 100).toFixed(2);
    document.getElementById('refOpacityVal').textContent = `${v}%`;
  };

  /* ==================== 1. 动作层 ==================== */
  const BASIC_POSE_KEYS = new Set(['stand', 'sit', 'sleep', 'drag']);
  const INTERNAL_TRANSITION_KEYS = new Set([
    'sleep_enter', 'sleep_wake',
    'groom_enter', 'groom_exit',
    'eat_enter', 'eat_exit',
    'bounce_enter', 'bounce_exit',
    'pounce_enter', 'pounce_exit',
    'cast_enter', 'cast_exit',
    'fall', 'land',
  ]);

  let posX = 0;
  let posY = 0;
  let isDragging = false;
  let isFalling = false;
  let fallVx = 0;
  let fallVy = 0;
  let fallAfterCb = null;
  let dragStartMouse = { x: 0, y: 0 };
  let dragStartPos = { x: 0, y: 0 };
  let lastDragMouse = { x: 0, y: 0, t: 0 };
  let smoothDragVx = 0;
  let smoothDragVy = 0;
  let movedDuringPointer = false;

  function updateSlotPos() {
    petSlot.style.transform = `translate(calc(-50% + ${posX.toFixed(1)}px), ${posY.toFixed(1)}px)`;
  }

  function startAirFall(vx = 0, vy = 0, onLanded = null) {
    isFalling = true;
    fallVx = vx;
    fallVy = Math.max(0, vy);
    fallAfterCb = onLanded;
    pet.setVelocity(0, 0).setPose('fall');
    syncAllButtons();
  }

  const ALIVE_PREVIEW_POSES = new Set(['groom', 'eat', 'bounce', 'pounce', 'cast']);
  let activePreviewTask = null;
  let pounceTransfer = null;

  function clearAlivePreview() {
    activePreviewTask = null;
    pounceTransfer = null;
  }

  function startAlivePreview(poseKey) {
    const exprSet = new Set(pet.getRegisteredExpressions().map((e) => e.name));
    const pickExpr = (...candidates) => candidates.find((c) => exprSet.has(c)) || 'neutral';
    let startExpr = 'neutral';
    let exitAfter = null;
    let exitExpr = null;

    if (poseKey === 'groom') {
      startExpr = pickExpr('shy');
      exitAfter = 2.8;
    } else if (poseKey === 'eat') {
      startExpr = pickExpr('content', 'happy');
      exitAfter = 2.6;
    } else if (poseKey === 'bounce') {
      startExpr = pickExpr('happy');
      exitAfter = 2.3;
    } else if (poseKey === 'pounce') {
      startExpr = pickExpr('surprised');
      exitExpr = pickExpr('happy');
    } else if (poseKey === 'cast') {
      startExpr = pickExpr('happy', 'smug');
      exitAfter = 0.65;
      exitExpr = pickExpr('content', 'happy');
    }

    posY = 0;
    updateSlotPos();
    walkSpeedSlider.value = '0';
    document.getElementById('walkSpeedVal').textContent = '0';
    pet.setSpeed(0).setExpression(startExpr).setPose(poseKey);
    activePreviewTask = {
      poseKey,
      elapsed: 0,
      hasEnteredTarget: false,
      exitAfter,
      exitRequested: false,
      exitExpr,
      exitExprApplied: false,
    };
    pounceTransfer = poseKey === 'pounce'
      ? { facing: pet.inputs.facing < 0 ? -1 : 1, exitElapsed: 0, appliedShift: 0, totalShift: 34 }
      : null;
    appendLog('Scene', t('studio.log.alivePreview'), poseKey);
    syncAllButtons();
  }

  function syncWalkSpeedUI(v) {
    walkSpeedSlider.value = String(v);
    document.getElementById('walkSpeedVal').textContent = String(v);
  }

  function triggerPoseAction(key) {
    clearSceneTimers();
    clearAlivePreview();
    stopWalkChaos(false);
    isFalling = false;
    syncWalkSpeedUI(0);
    pet.setSpeed(0);
    if (key === 'wake') {
      if (pet.inputs.pose === 'sleep' || pet.inputs.pose === 'sleep_enter') pet.setPose('stand');
      else pet.setPose('sleep_wake');
      posY = 0;
      updateSlotPos();
    } else if (key === 'drag') {
      posY = -46;
      updateSlotPos();
      pet.setPose('drag');
    } else if (ALIVE_PREVIEW_POSES.has(key)) {
      if (posY < -12) {
        startAirFall(0, 0, () => startAlivePreview(key));
        return;
      }
      startAlivePreview(key);
      return;
    } else {
      if (posY < -12) {
        startAirFall(0, 0, () => pet.setPose(key));
        return;
      }
      posY = 0;
      updateSlotPos();
      pet.setPose(key);
    }
    syncAllButtons();
  }

  function getPoseLabel(name, fallbackLabel) {
    const key = `studio.pose.${name}`;
    const v = i18n ? i18n.t(key) : key;
    return v !== key ? v : fallbackLabel;
  }

  function getExprLabel(name, fallbackLabel) {
    const key = `studio.expr.${name}`;
    const v = i18n ? i18n.t(key) : key;
    return v !== key ? v : fallbackLabel;
  }

  function renderPoseControls() {
    const supported = pet.getRegisteredPoses();
    const bg = document.getElementById('basicPoseGrid');
    const lg = document.getElementById('livelyPoseGrid');
    bg.innerHTML = '';
    lg.innerHTML = '';

    const hasSleep = supported.some((p) => p.name === 'sleep');
    supported.forEach(({ name, label }) => {
      if (INTERNAL_TRANSITION_KEYS.has(name)) return;
      const btn = document.createElement('button');
      btn.className = 'ctrl-btn';
      btn.dataset.poseBtn = name;
      btn.textContent = getPoseLabel(name, label);
      btn.onclick = () => triggerPoseAction(name);
      if (BASIC_POSE_KEYS.has(name)) {
        bg.appendChild(btn);
        if (name === 'sleep' && hasSleep) {
          const wakeBtn = document.createElement('button');
          wakeBtn.className = 'ctrl-btn';
          wakeBtn.dataset.poseBtn = 'wake';
          wakeBtn.textContent = getPoseLabel('wake', label);
          wakeBtn.onclick = () => triggerPoseAction('wake');
          bg.appendChild(wakeBtn);
        }
      } else {
        lg.appendChild(btn);
      }
    });
    document.getElementById('livelyPoseBox').style.display = lg.children.length ? '' : 'none';
  }

  const walkSpeedSlider = document.getElementById('walkSpeedSlider');
  walkSpeedSlider.oninput = (e) => {
    const v = Number(e.target.value);
    if (v > 0) clearAlivePreview();
    pet.setSpeed(v);
    if (v > 0 && pet.inputs.pose !== 'stand') pet.setPose('stand');
    document.getElementById('walkSpeedVal').textContent = String(v);
    syncAllButtons();
  };

  const turnSlider = document.getElementById('turnSlider');
  const turnAutoChk = document.getElementById('turnAutoChk');
  turnSlider.oninput = (e) => {
    const v = Number(e.target.value) / 100;
    turnAutoChk.checked = false;
    pet.setManualTurn(v);
    document.getElementById('turnVal').textContent = v.toFixed(2);
  };
  turnAutoChk.onchange = () => {
    if (turnAutoChk.checked) {
      pet.setManualTurn(null);
      document.getElementById('turnVal').textContent = t('studio.autoVal');
    } else {
      const v = Number(turnSlider.value) / 100;
      pet.setManualTurn(v);
      document.getElementById('turnVal').textContent = v.toFixed(2);
    }
  };

  const landImpactSlider = document.getElementById('landImpactSlider');
  landImpactSlider.oninput = (e) => {
    const v = Number(e.target.value);
    pet.setLandingImpact(v);
    document.getElementById('landImpactVal').textContent = String(v);
  };
  document.getElementById('triggerLandBtn').onclick = () => {
    pet.triggerLand(Number(landImpactSlider.value));
    syncAllButtons();
  };

  const faceLeftBtn = document.getElementById('faceLeftBtn');
  const faceRightBtn = document.getElementById('faceRightBtn');
  function setFacingUI(dir) {
    pet.setFacing(dir);
    faceLeftBtn.classList.toggle('active', dir < 0);
    faceRightBtn.classList.toggle('active', dir > 0);
    applyRefCrop(refCropMode);
  }
  faceLeftBtn.onclick = () => setFacingUI(-1);
  faceRightBtn.onclick = () => setFacingUI(1);

  /* ==================== 2. 表情与视线 ==================== */
  function renderExprControls() {
    const grid = document.getElementById('exprGrid');
    grid.innerHTML = '';
    pet.getRegisteredExpressions().forEach(({ name, label }) => {
      const btn = document.createElement('button');
      btn.className = 'ctrl-btn';
      btn.dataset.expr = name;
      btn.textContent = getExprLabel(name, label);
      btn.onclick = () => {
        clearAlivePreview();
        pet.setExpression(name);
        syncAllButtons();
      };
      grid.appendChild(btn);
    });
  }

  const blushSlider = document.getElementById('blushSlider');
  const blushAutoChk = document.getElementById('blushAutoChk');
  blushSlider.oninput = (e) => {
    const v = Number(e.target.value);
    blushAutoChk.checked = false;
    pet.setBlushOverride(v / 100);
    document.getElementById('blushVal').textContent = `${v}%`;
  };
  blushAutoChk.onchange = () => {
    if (blushAutoChk.checked) {
      pet.setBlushOverride(null);
      document.getElementById('blushVal').textContent = t('studio.autoVal');
    } else {
      pet.setBlushOverride(Number(blushSlider.value) / 100);
      document.getElementById('blushVal').textContent = `${blushSlider.value}%`;
    }
  };

  let walkChaosTimer = null;
  const walkChaosBtn = document.getElementById('walkChaosBtn');
  function stopWalkChaos(resetSpeed = true) {
    if (!walkChaosTimer) return;
    clearInterval(walkChaosTimer);
    walkChaosTimer = null;
    walkChaosBtn.classList.remove('active');
    walkChaosBtn.textContent = t('studio.face.walkChaos');
    if (resetSpeed) {
      pet.setSpeed(0);
      syncWalkSpeedUI(0);
    }
  }
  walkChaosBtn.onclick = () => {
    if (walkChaosTimer) {
      stopWalkChaos(true);
      return;
    }
    walkChaosBtn.classList.add('active');
    walkChaosBtn.textContent = t('studio.face.walkChaosStop');
    pet.setPose('stand').setSpeed(52);
    syncWalkSpeedUI(52);
    appendLog('Scene', 'walkChaos', t('studio.log.walkChaosStart'));
    walkChaosTimer = setInterval(() => {
      const all = pet.getRegisteredExpressions();
      const pick = all[Math.floor(Math.random() * all.length)];
      pet.setExpression(pick.name);
      syncAllButtons();
    }, 1000);
  };

  document.getElementById('blinkOnceBtn').onclick = () => pet.triggerBlink();
  document.getElementById('blinkDoubleBtn').onclick = () => pet.triggerDoubleBlink();
  const blinkDurSlider = document.getElementById('blinkDurSlider');
  blinkDurSlider.oninput = (e) => {
    const ms = Number(e.target.value);
    pet.setBlinkSpeed(ms / 1000);
    document.getElementById('blinkDurVal').textContent = `${ms}ms`;
  };

  const gazeXSlider = document.getElementById('gazeXSlider');
  const gazeYSlider = document.getElementById('gazeYSlider');
  const trackMouseChk = document.getElementById('trackMouseChk');
  function applyManualGaze() {
    trackMouseChk.checked = false;
    pet.setGazeMode('manual');
    const gx = Number(gazeXSlider.value);
    const gy = Number(gazeYSlider.value);
    document.getElementById('gazeXVal').textContent = String(gx);
    document.getElementById('gazeYVal').textContent = String(gy);
    pet.setLook(gx, gy);
  }
  gazeXSlider.oninput = applyManualGaze;
  gazeYSlider.oninput = applyManualGaze;
  trackMouseChk.onchange = () => {
    if (trackMouseChk.checked) pet.setGazeMode('auto');
  };
  document.getElementById('resetGazeBtn').onclick = () => {
    gazeXSlider.value = '0';
    gazeYSlider.value = '0';
    document.getElementById('gazeXVal').textContent = '0';
    document.getElementById('gazeYVal').textContent = '0';
    trackMouseChk.checked = true;
    pet.setGazeMode('auto').setLook(0, 0);
    appendLog('Eyes', 'resetGaze', t('studio.log.resetGaze'));
  };

  /* ==================== 3. 物理参数与场景 ==================== */
  const windSlider = document.getElementById('windSlider');
  const gravitySlider = document.getElementById('gravitySlider');
  const stiffSlider = document.getElementById('stiffSlider');
  const dampSlider = document.getElementById('dampSlider');
  const waveAmpSlider = document.getElementById('waveAmpSlider');

  function applyChainPatch(patch) {
    pet.getChainIds().forEach((cid) => pet.setPhysicsConfig(cid, patch));
  }

  windSlider.oninput = (e) => {
    const v = Number(e.target.value);
    pet.setAmbientWind(v * 8.5);
    document.getElementById('windVal').textContent = String(v);
  };
  gravitySlider.oninput = (e) => {
    const v = Number(e.target.value);
    applyChainPatch({ gravity: v });
    document.getElementById('gravityVal').textContent = String(v);
  };
  stiffSlider.oninput = (e) => {
    const v = Number(e.target.value);
    applyChainPatch({ restStiffness: v });
    document.getElementById('stiffVal').textContent = String(v);
  };
  dampSlider.oninput = (e) => {
    const v = Number(e.target.value) / 100;
    applyChainPatch({ damping: v });
    document.getElementById('dampVal').textContent = v.toFixed(2);
  };
  waveAmpSlider.oninput = (e) => {
    const v = Number(e.target.value);
    applyChainPatch({ waveAmp: v });
    document.getElementById('waveAmpVal').textContent = String(v);
  };
  document.getElementById('resetPhysBtn').onclick = () => {
    windSlider.value = '0';
    document.getElementById('windVal').textContent = '0';
    pet.setAmbientWind(0);
    if (defaultChainCfg) {
      applyChainPatch(defaultChainCfg);
      syncPhysicsSlidersFromPack(currentPack);
    }
    appendLog('System', 'resetPhysics', t('studio.log.resetPhys'));
  };

  document.getElementById('headPetBtn').onclick = () => pet.triggerInteract('pet');
  document.getElementById('bodyPokeBtn').onclick = () => pet.triggerInteract('poke');

  const propWallChk = document.getElementById('propWallChk');
  propWallChk.onchange = () => {
    stagePropWall.classList.toggle('show', propWallChk.checked);
    appendLog('Scene', propWallChk.checked ? 'propWallOn' : 'propWallOff', t(propWallChk.checked ? 'studio.log.propWallOn' : 'studio.log.propWallOff'));
  };

  const companionChk = document.getElementById('companionChk');
  let companionTimer = 0;
  companionChk.onchange = () => {
    clearSceneTimers();
    clearAlivePreview();
    stopWalkChaos(false);
    companionTimer = 0.2;
    appendLog('Scene', companionChk.checked ? 'companionOn' : 'companionOff', t(companionChk.checked ? 'studio.log.companionOn' : 'studio.log.companionOff'));
  };

  let activeSceneTimers = [];
  function clearSceneTimers() {
    activeSceneTimers.forEach((id) => clearTimeout(id));
    activeSceneTimers = [];
  }
  function after(ms, fn) {
    activeSceneTimers.push(setTimeout(() => { fn(); syncAllButtons(); }, ms));
  }

  const SCENE_DEFS = [
    {
      id: 'wake_poke',
      titleKey: 'studio.scene.wakePoke',
      tag: 'sleep → poke → wake',
      requires: ['sleep'],
      run() {
        pet.setSpeed(0).setPose('sleep', { immediate: true }).setExpression('sleepy');
        after(1200, () => pet.triggerInteract('poke').setExpression('surprised'));
        after(1550, () => pet.setPose('stand'));
        after(2600, () => pet.setExpression('neutral').triggerDoubleBlink());
      },
    },
    {
      id: 'walk_startle',
      titleKey: 'studio.scene.walkStartle',
      tag: 'walk → startle',
      requires: ['stand', 'startle'],
      run() {
        setFacingUI(1);
        pet.setPose('stand').setSpeed(55).setExpression('neutral');
        after(1400, () => pet.setSpeed(0).setPose('startle').setExpression('surprised'));
        after(2400, () => pet.setExpression('sad'));
        after(3400, () => pet.setExpression('neutral'));
      },
    },
    {
      id: 'drag_dizzy',
      titleKey: 'studio.scene.dragDizzy',
      tag: 'drag → fall → dizzy',
      requires: ['drag'],
      run() {
        pet.setSpeed(0).setPose('drag').setExpression('surprised');
        let step = 0;
        const shakeIv = setInterval(() => {
          step += 1;
          const vx = Math.sin(step * 1.4) * 520;
          posX = Math.sin(step * 1.4) * 48;
          posY = -110;
          updateSlotPos();
          pet.setVelocity(vx, 0);
          if (step >= 16) {
            clearInterval(shakeIv);
            startAirFall(0, 80, () => pet.setExpression('dizzy'));
          }
        }, 60);
        activeSceneTimers.push(shakeIv);
        after(3200, () => {
          posX = 0;
          updateSlotPos();
          pet.setExpression('neutral').triggerBlink();
        });
      },
    },
    {
      id: 'pet_shy',
      titleKey: 'studio.scene.petShy',
      tag: 'pet → shy',
      requires: ['stand'],
      run() {
        pet.setSpeed(0).setPose('stand').setExpression('neutral');
        after(200, () => pet.triggerInteract('pet').setExpression('shy'));
        after(1100, () => pet.triggerInteract('pet'));
        after(2600, () => pet.setExpression('happy'));
      },
    },
    {
      id: 'edge_peek',
      titleKey: 'studio.scene.edgePeek',
      tag: 'walk → peek',
      requires: ['stand', 'peek'],
      run() {
        setFacingUI(1);
        pet.setPose('stand').setSpeed(62).setExpression('neutral');
        after(1400, () => {
          posX = Math.max(80, arena.clientWidth / 2 - 120);
          updateSlotPos();
          pet.setSpeed(0).setPose('peek').setExpression('thinking');
        });
        after(3400, () => {
          posX = 0;
          updateSlotPos();
          pet.setPose('stand').setExpression('neutral');
        });
      },
    },
    {
      id: 'climb_prop',
      titleKey: 'studio.scene.climbProp',
      tag: 'climb → hold → crest → peek',
      requires: ['climb_edge', 'climb_hold', 'climb_crest', 'peek'],
      run() {
        propWallChk.checked = true;
        stagePropWall.classList.add('show');
        setFacingUI(1);
        syncWalkSpeedUI(0);
        posX = 8;
        posY = 0;
        updateSlotPos();
        pet.setSpeed(62).setPose('climb_edge').setExpression('neutral');
        after(320, () => { posY = -48; updateSlotPos(); });
        after(680, () => { posY = -92; updateSlotPos(); pet.setSpeed(0).setPose('climb_hold').setExpression('thinking'); });
        after(1450, () => { posY = -126; updateSlotPos(); pet.setSpeed(56).setPose('climb_edge').setExpression('neutral'); });
        after(1950, () => { posX = 48; posY = -148; updateSlotPos(); pet.setSpeed(0).setPose('climb_crest').setExpression('happy'); });
        after(2550, () => { posX = 128; posY = -148; updateSlotPos(); pet.setPose('peek').setExpression('thinking'); });
        after(4200, () => { startAirFall(48, 0, () => pet.setPose('stand').setExpression('neutral')); });
      },
    },
  ];

  function renderSceneButtons() {
    const wrap = document.getElementById('sceneList');
    wrap.innerHTML = '';
    const supportedSet = new Set(pet.getRegisteredPoses().map((p) => p.name));
    SCENE_DEFS.filter((s) => s.requires.every((req) => supportedSet.has(req))).forEach((s) => {
      const btn = document.createElement('button');
      btn.className = 'ctrl-btn scene-btn';
      const title = t(s.titleKey);
      btn.innerHTML = `${title} <span>${s.tag}</span>`;
      btn.onclick = () => {
        clearSceneTimers();
        clearAlivePreview();
        stopWalkChaos(false);
        appendLog('Scene', t('studio.log.combo'), title);
        s.run();
        syncAllButtons();
      };
      wrap.appendChild(btn);
    });
  }

  /* ==================== 舞台鼠标互动 ==================== */
  window.addEventListener('pointermove', (e) => {
    if (isDragging) {
      const now = performance.now();
      const dt = Math.max((now - lastDragMouse.t) / 1000, 0.008);
      const vx = (e.clientX - lastDragMouse.x) / dt;
      const vy = (e.clientY - lastDragMouse.y) / dt;
      lastDragMouse = { x: e.clientX, y: e.clientY, t: now };
      smoothDragVx = smoothDragVx * 0.55 + vx * 0.45;
      smoothDragVy = smoothDragVy * 0.55 + vy * 0.45;

      const dx = e.clientX - dragStartMouse.x;
      const dy = e.clientY - dragStartMouse.y;
      if (Math.hypot(dx, dy) > 6) movedDuringPointer = true;

      posX = dragStartPos.x + dx;
      posY = Math.min(8, dragStartPos.y + dy);
      updateSlotPos();
      pet.setVelocity(smoothDragVx * 0.5, smoothDragVy * 0.5);
      dragVelBadge.textContent = `vx: ${Math.round(smoothDragVx)} · vy: ${Math.round(smoothDragVy)}`;
      dragVelBadge.classList.add('show');
      return;
    }

    if (!trackMouseChk.checked) return;
    const rect = petSlot.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height * 0.45;
    const nx = Math.max(-100, Math.min(100, ((e.clientX - cx) / 220) * 100));
    const ny = Math.max(-100, Math.min(100, ((e.clientY - cy) / 180) * 100));
    pet.setLook(nx, ny);
  });

  let pointerDownZone = 'body';
  let wasSleepingOnDown = false;
  petSlot.addEventListener('pointerdown', (e) => {
    clearSceneTimers();
    clearAlivePreview();
    wasSleepingOnDown = (pet.inputs.pose === 'sleep' || pet.inputs.pose === 'sleep_enter');
    const rect = petSlot.getBoundingClientRect();
    pointerDownZone = (e.clientY - rect.top) / rect.height < 0.54 ? 'head' : 'body';
    isDragging = true;
    isFalling = false;
    movedDuringPointer = false;
    smoothDragVx = 0;
    smoothDragVy = 0;
    petSlot.classList.add('dragging');
    petSlot.setPointerCapture(e.pointerId);
    dragStartMouse = { x: e.clientX, y: e.clientY };
    dragStartPos = { x: posX, y: posY };
    lastDragMouse = { x: e.clientX, y: e.clientY, t: performance.now() };
    pet.setPose('drag');
    syncWalkSpeedUI(0);
    syncAllButtons();
  });

  petSlot.addEventListener('pointerup', () => {
    if (!isDragging) return;
    isDragging = false;
    petSlot.classList.remove('dragging');
    dragVelBadge.classList.remove('show');
    pet.setVelocity(0, 0);

    if (!movedDuringPointer) {
      posY = 0;
      updateSlotPos();
      syncWalkSpeedUI(0);
      if (wasSleepingOnDown) {
        pet.setSpeed(0).setExpression('surprised');
        pet.wake();
        pet.triggerInteract('poke');
      } else {
        pet.setSpeed(0).setPose('stand');
        pet.triggerInteract(pointerDownZone === 'head' ? 'pet' : 'poke');
      }
    } else if (posY < -10) {
      startAirFall(smoothDragVx * 0.22, smoothDragVy * 0.2);
    } else {
      posY = 0;
      updateSlotPos();
      syncWalkSpeedUI(0);
      pet.setSpeed(0).setPose('stand');
    }
    wasSleepingOnDown = false;
    syncAllButtons();
  });

  /* ==================== 重置 & 快捷键 ==================== */
  function resetAll() {
    clearSceneTimers();
    clearAlivePreview();
    isFalling = false;
    fallVx = 0;
    fallVy = 0;
    stopWalkChaos(false);
    companionChk.checked = false;
    if (typeof activeSkillHandles !== 'undefined') {
      while (activeSkillHandles.length) {
        try { activeSkillHandles.pop().cancel(); } catch (_) {}
      }
    }
    const sb = document.getElementById('studioSpeechBubble');
    if (sb) sb.classList.remove('show');
    posX = 0;
    posY = 0;
    updateSlotPos();
    pet.setPaused(false).setTimeScale(1);
    pauseBtn.textContent = t('studio.pause');
    pauseBtn.classList.remove('accent-active');
    document.querySelectorAll('#speedPills .pill-btn').forEach((b) => b.classList.toggle('active', b.dataset.scale === '1'));

    pet.setPose('stand', { immediate: true }).setSpeed(0).setManualTurn(null).setExpression('neutral').setBlushOverride(null).setBlinkSpeed(0.15).setGazeMode('auto').setLook(0, 0).setAmbientWind(0).setVelocity(0, 0);
    setFacingUI(-1);

    walkSpeedSlider.value = '0';
    document.getElementById('walkSpeedVal').textContent = '0';
    turnSlider.value = '0';
    turnAutoChk.checked = true;
    document.getElementById('turnVal').textContent = t('studio.autoVal');
    blushAutoChk.checked = true;
    document.getElementById('blushVal').textContent = t('studio.autoVal');
    blinkDurSlider.value = '150';
    document.getElementById('blinkDurVal').textContent = '150ms';
    gazeXSlider.value = '0';
    gazeYSlider.value = '0';
    document.getElementById('gazeXVal').textContent = '0';
    document.getElementById('gazeYVal').textContent = '0';
    trackMouseChk.checked = true;
    windSlider.value = '0';
    document.getElementById('windVal').textContent = '0';
    if (defaultChainCfg) {
      applyChainPatch(defaultChainCfg);
      syncPhysicsSlidersFromPack(currentPack);
    }
    syncAllButtons();
    appendLog('System', 'resetAll', t('studio.log.resetAll'));
  }
  document.getElementById('resetAllBtn').onclick = resetAll;

  window.addEventListener('keydown', (e) => {
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT')) return;
    if (e.code === 'Space') { e.preventDefault(); pauseBtn.click(); }
    else if (e.key === '.') document.getElementById('stepFrameBtn').click();
    else if (e.key === 'b' || e.key === 'B') pet.triggerBlink();
    else if (e.key === 'r' || e.key === 'R') resetAll();
  });

  function scheduleAutoBlink() {
    setTimeout(() => {
      if (document.getElementById('autoBlinkChk').checked && !pet.paused) {
        if (Math.random() < 0.2) pet.triggerDoubleBlink();
        else pet.triggerBlink();
      }
      scheduleAutoBlink();
    }, 2200 + Math.random() * 3400);
  }
  scheduleAutoBlink();

  function syncAllButtons() {
    const curPose = pet.inputs.pose;
    const curExpr = pet.inputs.expression;
    document.querySelectorAll('[data-pose-btn]').forEach((el) => {
      const k = el.dataset.poseBtn;
      const isActive =
        (k === 'sleep' && (curPose === 'sleep' || curPose === 'sleep_enter')) ||
        (k === 'wake' && curPose === 'sleep_wake') ||
        (k === 'groom' && curPose.startsWith('groom')) ||
        (k === 'eat' && curPose.startsWith('eat')) ||
        (k === 'bounce' && curPose.startsWith('bounce')) ||
        (k === 'pounce' && curPose.startsWith('pounce')) ||
        (k === 'cast' && curPose.startsWith('cast')) ||
        k === curPose;
      el.classList.toggle('active', isActive);
    });
    document.querySelectorAll('[data-expr]').forEach((el) => el.classList.toggle('active', el.dataset.expr === curExpr));
  }

  const GAZE_KEY_MAP = {
    suppressed: 'studio.gaze.suppressed',
    forward: 'studio.gaze.forward',
    pose: 'studio.gaze.pose',
    manual: 'studio.gaze.manual',
    mouse: 'studio.gaze.mouse',
  };

  let lastUiPose = '';
  let lastUiExpr = '';
  let lastTs = performance.now();
  function uiLoop(now) {
    const realDt = Math.min((now - lastTs) / 1000, 0.05);
    lastTs = now;
    const simDt = pet.paused ? 0 : realDt * pet.timeScale;

    if (isFalling && simDt > 0) {
      const maxRange = Math.max(70, arena.clientWidth / 2 - petSlot.clientWidth / 2 - 20);
      fallVy += 1550 * simDt;
      posY += fallVy * simDt;
      posX = Math.max(-maxRange, Math.min(maxRange, posX + fallVx * simDt));
      fallVx *= Math.pow(0.25, simDt);

      if (posY >= 0) {
        posY = 0;
        isFalling = false;
        const impact = Math.min(100, Math.max(26, Math.round(fallVy / 9.5)));
        pet.triggerLand(impact);
        if (fallAfterCb) {
          const cb = fallAfterCb;
          fallAfterCb = null;
          cb();
        }
        syncAllButtons();
      }
      updateSlotPos();
    }

    if (companionChk.checked && !isDragging && !isFalling && !pet.paused && !activePreviewTask) {
      companionTimer -= realDt;
      if (companionTimer <= 0) {
        const supported = new Set(pet.getRegisteredPoses().map((p) => p.name));
        const pool = ['walk', 'sit', 'sleep'];
        ['read', 'wave', 'look_around', 'yawn_stretch', 'groom', 'eat', 'bounce', 'pounce', 'cast'].forEach((k) => {
          if (supported.has(k)) pool.push(k);
        });
        const pick = pool[Math.floor(Math.random() * pool.length)];

        if (pick === 'walk') {
          setFacingUI(Math.random() < 0.5 ? -1 : 1);
          const spd = 38 + Math.round(Math.random() * 28);
          pet.setPose('stand').setSpeed(spd).setExpression('neutral');
          syncWalkSpeedUI(spd);
          companionTimer = 2.4 + Math.random() * 2.0;
        } else if (ALIVE_PREVIEW_POSES.has(pick)) {
          startAlivePreview(pick);
          companionTimer = 4.2 + Math.random() * 1.4;
        } else {
          const exprMap = { sleep: 'sleepy', yawn_stretch: 'sleepy', read: 'thinking', sit: 'content', wave: 'happy', look_around: 'neutral' };
          pet.setSpeed(0).setPose(pick).setExpression(exprMap[pick] || 'happy');
          syncWalkSpeedUI(0);
          companionTimer = pick === 'sleep' ? 4.4 : pick === 'yawn_stretch' ? 2.2 : 2.6 + Math.random() * 1.8;
        }
        syncAllButtons();
      }
    }

    if (!isDragging && !isFalling && !pet.paused && pet.inputs.pose === 'stand' && pet.inputs.speed > 0) {
      const maxRange = Math.max(70, arena.clientWidth / 2 - petSlot.clientWidth / 2 - 20);
      posX += pet.inputs.facing * pet.inputs.speed * 1.85 * simDt;
      if (posX > maxRange) { posX = maxRange; setFacingUI(-1); }
      else if (posX < -maxRange) { posX = -maxRange; setFacingUI(1); }
      updateSlotPos();
    }

    if (activePreviewTask) {
      const curPose = pet.inputs.pose;
      const { poseKey } = activePreviewTask;
      if (curPose.startsWith(poseKey)) {
        if (!activePreviewTask.hasEnteredTarget) {
          activePreviewTask.hasEnteredTarget = true;
          activePreviewTask.elapsed = 0;
        }
        if (simDt > 0) {
          activePreviewTask.elapsed += simDt;
          if (
            activePreviewTask.exitAfter != null &&
            !activePreviewTask.exitRequested &&
            activePreviewTask.elapsed >= activePreviewTask.exitAfter
          ) {
            activePreviewTask.exitRequested = true;
            pet.setPose('stand');
          }
          if (
            activePreviewTask.exitExpr &&
            curPose === `${poseKey}_exit` &&
            !activePreviewTask.exitExprApplied
          ) {
            activePreviewTask.exitExprApplied = true;
            pet.setExpression(activePreviewTask.exitExpr);
          }
        }
      } else if (activePreviewTask.hasEnteredTarget) {
        if (curPose === 'stand') pet.setExpression('neutral');
        activePreviewTask = null;
      } else if (simDt > 0) {
        activePreviewTask.elapsed += simDt;
        if (activePreviewTask.elapsed > 1.5) activePreviewTask = null;
      }
    }

    // 前扑收尾起立时同步将局部向前位移交接给舞台 posX，让宠物真正在新落点起身
    if (pounceTransfer) {
      const curPose = pet.inputs.pose;
      if (curPose === 'pounce_exit') {
        pounceTransfer.facing = pet.inputs.facing < 0 ? -1 : 1;
        if (simDt > 0) pounceTransfer.exitElapsed += simDt;
      } else if (curPose === 'stand' && pounceTransfer.exitElapsed > 0) {
        pounceTransfer.exitElapsed = 1.38;
      } else if (!curPose.startsWith('pounce')) {
        pounceTransfer = null;
      }

      if (pounceTransfer && simDt > 0 && (curPose === 'pounce_exit' || curPose === 'stand')) {
        const pExit = Math.min(1, pounceTransfer.exitElapsed / 1.38);
        const returnPhase = Math.max(0, Math.min(1, (pExit - 0.72) / 0.28));
        const easeBack = 1 - Math.pow(1 - returnPhase, 2);
        const targetShift = pounceTransfer.totalShift * easeBack;
        const blend = 1 - Math.exp(-11 * simDt);
        const nextShift = pounceTransfer.appliedShift + (targetShift - pounceTransfer.appliedShift) * blend;
        const deltaSvg = nextShift - pounceTransfer.appliedShift;
        pounceTransfer.appliedShift = nextShift;

        if (Math.abs(deltaSvg) > 1e-4) {
          const vbW = currentPack?.viewBox?.width || 260;
          const scale = (petSlot.clientWidth || 240) / vbW;
          const maxRange = Math.max(70, arena.clientWidth / 2 - petSlot.clientWidth / 2 - 20);
          posX = Math.max(-maxRange, Math.min(maxRange, posX + pounceTransfer.facing * deltaSvg * scale));
          updateSlotPos();
        }
        if (returnPhase >= 1 && Math.abs(targetShift - nextShift) < 0.03) {
          pounceTransfer = null;
        }
      }
    }

    const t = pet.getTelemetry();
    if (t.pose !== lastUiPose || t.expression !== lastUiExpr) {
      lastUiPose = t.pose;
      lastUiExpr = t.expression;
      syncAllButtons();
    }
    document.getElementById('tPose').textContent = t.pose;
    document.getElementById('tSpeed').textContent = String(Math.round(t.speed));
    document.getElementById('tFacing').textContent = window.PAWGE_I18N.t(t.facing > 0 ? 'studio.facing.right' : 'studio.facing.left');
    document.getElementById('tExpr').textContent = t.expression;
    document.getElementById('tTurn').textContent = t.turn.toFixed(2);
    document.getElementById('tFps').textContent = String(t.fps);

    const lamp = document.getElementById('tEyeLamp');
    const lampText = document.getElementById('tEyeText');
    const gazeKey = GAZE_KEY_MAP[t.gazeSource] || 'studio.gaze.active';
    const label = window.PAWGE_I18N ? window.PAWGE_I18N.t(gazeKey) : gazeKey;
    lamp.className = t.eyesSuppressed ? 'eye-lamp suppressed' : 'eye-lamp active';
    lampText.textContent = label;

    requestAnimationFrame(uiLoop);
  }

  if (i18n) {
    i18n.onChange(() => {
      populatePackSelect();
      renderPoseControls();
      renderExprControls();
      renderSceneButtons();
      if (typeof renderSkillStudio === 'function') renderSkillStudio();
      pauseBtn.textContent = t(pet.paused ? 'studio.resume' : 'studio.pause');
      if (walkChaosBtn) walkChaosBtn.textContent = t(walkChaosTimer ? 'studio.face.walkChaosStop' : 'studio.face.walkChaos');
      if (turnAutoChk.checked) document.getElementById('turnVal').textContent = t('studio.autoVal');
      if (blushAutoChk.checked) document.getElementById('blushVal').textContent = t('studio.autoVal');
      syncAllButtons();
    });
  }

  /* ==================== 5. 技能调试与材质推断 ==================== */
  const STUDIO_FALLBACK_SKILLS = [
    { id: 'generic_tap', element: 'physical', power: 0.65, pose: 'wave', name: { en: 'Light Tap', 'zh-CN': '轻拍一下' }, line: { en: 'boop!', 'zh-CN': '啪嗒！' }, particle: { color: '#fcd34d' }, effects: [{ kind: 'shake', power: 0.65, durationMs: 420 }] },
    { id: 'generic_sparks', element: 'electric', power: 0.72, pose: 'cast', name: { en: 'Mini Sparks', 'zh-CN': '小火花' }, line: { en: 'zap!', 'zh-CN': '噼啪！' }, particle: { color: '#facc15' }, effects: [{ kind: 'spark', power: 0.72, durationMs: 520 }] },
    { id: 'generic_breeze', element: 'wind', power: 0.65, pose: 'cast', name: { en: 'Soft Breeze', 'zh-CN': '呼呼吹风' }, line: { en: 'whoosh~', 'zh-CN': '呼呼~' }, particle: { color: '#a7f3d0' }, effects: [{ kind: 'flutter', power: 0.65, durationMs: 560 }] },
  ];
  const STUDIO_MATERIALS = ['paper', 'wood', 'stone', 'metal', 'glass', 'water', 'ice', 'plant', 'cloth', 'plastic', 'rubber', 'data', 'light', 'shadow'];
  const MATERIAL_SWATCHES = {
    paper: 'linear-gradient(155deg,#fffef8 0%,#f5edd9 100%);color:#38322f;border-color:#d8cdb8',
    wood: 'linear-gradient(155deg,#c9945a 0%,#9e6a38 100%);color:#fff8ee;border-color:#7d4e24',
    stone: 'linear-gradient(155deg,#d6d3d1 0%,#a8a29e 100%);color:#1c1917;border-color:#78716c',
    metal: 'linear-gradient(155deg,#e2e8f0 0%,#94a3b8 100%);color:#0f172a;border-color:#64748b',
    glass: 'linear-gradient(155deg,rgba(224,242,254,.82),rgba(186,230,253,.55));color:#0c4a6e;border-color:#7dd3fc',
    water: 'linear-gradient(155deg,#e0f2fe 0%,#38bdf8 100%);color:#082f49;border-color:#0284c7',
    ice: 'linear-gradient(155deg,#ecfeff 0%,#a5f3fc 100%);color:#164e63;border-color:#22d3ee',
    plant: 'linear-gradient(155deg,#dcfce7 0%,#86efac 100%);color:#14532d;border-color:#22c55e',
    cloth: 'linear-gradient(155deg,#fce7f3 0%,#fbcfe8 100%);color:#831843;border-color:#f472b6',
    plastic: 'linear-gradient(155deg,#f8fafc 0%,#e2e8f0 100%);color:#1e293b;border-color:#cbd5e1',
    rubber: 'linear-gradient(155deg,#334155 0%,#1e293b 100%);color:#f8fafc;border-color:#475569',
    data: 'linear-gradient(155deg,#0f172a 0%,#1e1b4b 100%);color:#a5f3fc;border-color:#38bdf8',
    light: 'linear-gradient(155deg,#fef9c3 0%,#fde047 100%);color:#713f12;border-color:#eab308',
    shadow: 'linear-gradient(155deg,#27272a 0%,#09090b 100%);color:#e4e4e7;border-color:#52525b',
  };
  const SAMPLE_DOM_SPECS = [
    {
      id: 'paper',
      labelKey: 'studio.skills.samplePaper',
      make: () => {
        const d = document.createElement('div');
        d.className = 'sample-dom-card card';
        d.style.cssText = 'background:#fbf7ee;color:#3d352e;border:1px solid #dfd3bd;box-shadow:0 2px 6px rgba(0,0,0,.06)';
        d.textContent = 'Reading Note · Paper Card';
        return d;
      },
    },
    {
      id: 'code',
      labelKey: 'studio.skills.sampleCode',
      make: () => {
        const p = document.createElement('pre');
        p.className = 'sample-dom-card';
        p.style.cssText = 'margin:0;background:#0d1117;color:#c9d1d9;border:1px solid #30363d;font-family:monospace';
        p.innerHTML = '<code>const fx = castSkill("paper_whirl");</code>';
        return p;
      },
    },
    {
      id: 'glass',
      labelKey: 'studio.skills.sampleGlass',
      make: () => {
        const d = document.createElement('div');
        d.className = 'sample-dom-card';
        d.style.cssText = 'background:rgba(224,242,254,0.58);backdrop-filter:blur(10px);color:#0f172a;border:1px solid rgba(255,255,255,0.75)';
        d.textContent = 'Frosted Overlay · Glass';
        return d;
      },
    },
    {
      id: 'wood',
      labelKey: 'studio.skills.sampleWood',
      make: () => {
        const d = document.createElement('div');
        d.className = 'sample-dom-card';
        d.style.cssText = 'background:#b67e46;color:#fff7eb;border:2px solid #8a5625;border-radius:6px';
        d.textContent = 'Craft Desk · Warm Wood';
        return d;
      },
    },
    {
      id: 'button',
      labelKey: 'studio.skills.sampleButton',
      make: () => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'sample-dom-card btn';
        b.style.cssText = 'text-align:left;background:#3b82f6;color:#fff;border-radius:999px;border:1px solid #2563eb';
        b.textContent = 'Interactive CTA <button>';
        return b;
      },
    },
  ];

  let selectedSkillId = null;
  let selectedMaterial = 'paper';
  let selectedSampleId = 'paper';
  let studioSpeechTimer = null;
  const activeSkillHandles = [];

  function getLangTag() {
    return (i18n?.isZh?.() || String(document.documentElement.lang || '').startsWith('zh')) ? 'zh-CN' : 'en';
  }

  function getActiveSkillPool() {
    const hasPackSkills = Array.isArray(currentPack?.skills) && currentPack.skills.length > 0;
    return {
      isFallback: !hasPackSkills,
      pool: hasPackSkills ? currentPack.skills : STUDIO_FALLBACK_SKILLS,
    };
  }

  function getSelectedSkill() {
    const { pool } = getActiveSkillPool();
    return pool.find((s) => s.id === selectedSkillId) || pool[0];
  }

  function showStudioBubble(text) {
    const el = document.getElementById('studioSpeechBubble');
    if (!el || !text) return;
    if (studioSpeechTimer) clearTimeout(studioSpeechTimer);
    const slotRect = petSlot.getBoundingClientRect();
    const arenaRect = arena.getBoundingClientRect();
    el.style.left = `${Math.round(slotRect.left - arenaRect.left + slotRect.width * 0.5)}px`;
    el.style.top = `${Math.max(24, Math.round(slotRect.top - arenaRect.top + 8))}px`;
    el.textContent = text;
    el.classList.add('show');
    studioSpeechTimer = setTimeout(() => el.classList.remove('show'), 1500);
  }

  function syncTargetCardVisual(confidence = 0.85) {
    if (!skillTargetCard) return;
    const sw = MATERIAL_SWATCHES[selectedMaterial] || MATERIAL_SWATCHES.paper;
    skillTargetCard.setAttribute('style', `background:${sw}`);
    document.getElementById('skillTargetTitle').textContent = t(`studio.material.${selectedMaterial}`);
    document.getElementById('skillTargetMeta').textContent = `${t('studio.skills.confidence')}: ${Math.round(confidence * 100)}%`;
  }

  function updateReactionPreview() {
    const core = window.PawgeCore;
    const box = document.getElementById('skillReactionOut');
    const skill = getSelectedSkill();
    if (!core || !box || !skill) return;

    const lang = getLangTag();
    const skName = skill.name?.[lang] || skill.name?.en || skill.id;
    const line = skill.line?.[lang] || skill.line?.en || skName;
    document.getElementById('skillElemBadge').textContent = t(`studio.element.${skill.element}`);
    document.getElementById('skillLinePreview').textContent = `"${line}"`;
    document.getElementById('skillEffectsPreview').textContent = (skill.effects || []).map((e) => `${e.kind}(${Math.round((e.power ?? skill.power ?? 0.8) * 100)}%)`).join(', ') || '-';

    const res = core.resolveReaction(skill.element, { material: selectedMaterial, confidence: 0.9, props: {} }, { power: skill.power ?? 0.8, confidence: 0.9, depth: 0 });
    const effList = [...core.normalizeEffectList(skill.effects, skill.power ?? 0.8), ...res.effects];
    const effSummary = effList.map((e) => `${e.kind}[${core.getEffectLayer(e.kind)}]`).join(' · ');
    const chainLabel = res.chain ? `${t(`studio.element.${res.chain.element}`)} (<= 320px)` : t('studio.skills.noChain');
    box.innerHTML =
      `<div><strong>${t('studio.skills.reactionLayer')}:</strong> ${effSummary || '-'}</div>` +
      `<div><strong>${t('studio.skills.reactionChain')}:</strong> ${chainLabel}</div>`;
    syncTargetCardVisual(0.9);
  }

  function renderSampleInfer(syncMaterial = false) {
    const core = window.PawgeCore;
    const chips = document.getElementById('sampleElementChips');
    const stage = document.getElementById('sampleHostStage');
    const readout = document.getElementById('inferReadout');
    if (!core || !chips || !stage || !readout) return;

    chips.innerHTML = '';
    SAMPLE_DOM_SPECS.forEach((sp) => {
      const btn = document.createElement('button');
      btn.className = `chip${sp.id === selectedSampleId ? ' active' : ''}`;
      btn.textContent = t(sp.labelKey);
      btn.onclick = () => {
        selectedSampleId = sp.id;
        renderSampleInfer(true);
      };
      chips.appendChild(btn);
    });

    const spec = SAMPLE_DOM_SPECS.find((s) => s.id === selectedSampleId) || SAMPLE_DOM_SPECS[0];
    stage.innerHTML = '';
    const sampleEl = spec.make();
    stage.appendChild(sampleEl);
    const guess = core.inferMaterial(sampleEl, { bias: currentPack?.materialBias });
    if (syncMaterial) {
      selectedMaterial = guess.material;
      const sel = document.getElementById('skillMaterialSelect');
      if (sel) sel.value = selectedMaterial;
      updateReactionPreview();
    }
    const topProps = Object.entries(guess.props || {})
      .filter(([, v]) => v >= 0.45)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
      .map(([k, v]) => `${k}:${v.toFixed(2)}`)
      .join(' · ') || 'neutral';
    readout.innerHTML =
      `<div><strong>${t('studio.skills.inferred')}:</strong> ${t(`studio.material.${guess.material}`)} · <strong>${t('studio.skills.confidence')}:</strong> ${Math.round(guess.confidence * 100)}%</div>` +
      `<div><strong>${t('studio.skills.props')}:</strong> ${topProps}</div>`;
  }

  function renderSkillStudio() {
    const core = window.PawgeCore;
    const grid = document.getElementById('skillListGrid');
    const note = document.getElementById('skillFallbackNote');
    const matSel = document.getElementById('skillMaterialSelect');
    if (!core || !grid || !matSel) return;

    const { isFallback, pool } = getActiveSkillPool();
    if (note) note.hidden = !isFallback;
    if (!pool.some((s) => s.id === selectedSkillId)) selectedSkillId = pool[0]?.id || null;

    const lang = getLangTag();
    grid.innerHTML = '';
    pool.forEach((sk) => {
      const btn = document.createElement('button');
      btn.className = `ctrl-btn${sk.id === selectedSkillId ? ' active' : ''}`;
      btn.dataset.skillBtn = sk.id;
      btn.textContent = sk.name?.[lang] || sk.name?.en || sk.id;
      btn.onclick = () => {
        selectedSkillId = sk.id;
        grid.querySelectorAll('.ctrl-btn').forEach((b) => b.classList.toggle('active', b.dataset.skillBtn === sk.id));
        updateReactionPreview();
      };
      grid.appendChild(btn);
    });

    matSel.innerHTML = '';
    STUDIO_MATERIALS.forEach((m) => {
      const opt = document.createElement('option');
      opt.value = m;
      opt.textContent = t(`studio.material.${m}`);
      matSel.appendChild(opt);
    });
    matSel.value = selectedMaterial;
    matSel.onchange = () => {
      selectedMaterial = matSel.value;
      updateReactionPreview();
    };

    updateReactionPreview();
    renderSampleInfer(false);
  }

  function applyStudioHit(skill, fromPt = null) {
    const core = window.PawgeCore;
    if (!core || !skill || !skillTargetCard) return;
    skillTargetCard.hidden = false;
    const guess = { material: selectedMaterial, confidence: 0.9, props: {} };
    const authorEffs = core.normalizeEffectList(skill.effects, skill.power ?? 0.8);
    const res = core.resolveReaction(skill.element, guess, { power: skill.power ?? 0.8, confidence: 0.9, target: skillTargetCard, depth: 0 });
    while (activeSkillHandles.length > 4) {
      try { activeSkillHandles.shift().cancel(); } catch (_) {}
    }
    activeSkillHandles.push(core.applyEffects(skillTargetCard, [...authorEffs, ...res.effects], { skillEffects: 'real', petPt: fromPt }));
    return { effs: [...authorEffs, ...res.effects], res };
  }

  document.getElementById('castSkillBtn').onclick = () => {
    const core = window.PawgeCore;
    const skill = getSelectedSkill();
    if (!core || !skill || !skillTargetCard) return;
    skillTargetCard.hidden = false;
    const tr = skillTargetCard.getBoundingClientRect();
    const sr = petSlot.getBoundingClientRect();
    setFacingUI(tr.left + tr.width * 0.5 >= sr.left + sr.width * 0.5 ? 1 : -1);
    const lang = getLangTag();
    const skName = skill.name?.[lang] || skill.name?.en || skill.id;
    const line = skill.line?.[lang] || skill.line?.en || skName;
    showStudioBubble(line);
    const supportedSet = new Set(pet.getRegisteredPoses().map((p) => p.name));
    if (skill.pose === 'cast' && supportedSet.has('cast')) triggerPoseAction('cast');
    else if (supportedSet.has(skill.pose)) triggerPoseAction(skill.pose);

    const fromPt = { x: sr.left + sr.width * (pet.inputs.facing > 0 ? 0.65 : 0.35), y: sr.top + sr.height * 0.48 };
    const particle = skill.particle || core.ELEMENT_THEMES[skill.element] || { color: '#fde047' };
    setTimeout(() => {
      core.project(fromPt, skillTargetCard, particle, {
        onArrive: () => {
          applyStudioHit(skill, fromPt);
          appendLog('Scene', 'castSkill', t('studio.log.skillCast', { name: skName, mat: selectedMaterial, conf: 90 }));
        },
      });
    }, 260);
  };

  document.getElementById('previewReactBtn').onclick = () => {
    const skill = getSelectedSkill();
    const hit = applyStudioHit(skill, null);
    if (!hit) return;
    const kinds = hit.effs.map((e) => e.kind).join(', ');
    appendLog('Scene', 'reactionPreview', t('studio.log.skillPreview', { elem: skill.element, mat: selectedMaterial, kinds }));
  };

  populatePackSelect();
  applyPack(initialPack);
  requestAnimationFrame(uiLoop);
})();
