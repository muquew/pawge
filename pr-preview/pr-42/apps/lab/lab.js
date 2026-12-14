/* Pawge Lab — exercises the generic rig kernel with any v2 pet pack. */
(function () {
  'use strict';
  const R = window.PawgeRig;
  const stage = document.getElementById('stage');
  const slot = document.getElementById('slot');
  const meta = document.getElementById('meta');
  const GROUND = 340;
  const SLOT_H = 260;
  const PACKS = [
    { id: 'bookmark', label: '书签纸灵', src: './fixtures/bookmark.petpack.json' },
    { id: 'test-blob', label: '测试团子', src: './fixtures/test-blob.petpack.json' },
  ];
  const pets = [];
  let main = null;
  let pack = null;

  const ACTION_LABELS = {
    stand: '站立/行走', sit: '坐', sleep: '睡', drag: '拎起', fall: '下落', jump: '跳', land: '落地', toss: '被抛',
    flutter: '飘', climb_edge: '扒边', climb_hold: '悬挂', climb_crest: '翻上', peek: '探头', read: '阅读',
    look_around: '张望', yawn_stretch: '伸懒腰', happy_hop: '开心跳', bounce: '蹦', startle: '受惊', wave: '挥手',
    cover_eyes: '捂眼', groom: '理毛', eat: '吃', pounce: '扑',
  };
  const EXPR_LABELS = {
    neutral: '平静', happy: '开心', sad: '难过', angry: '生气', surprised: '惊讶', sleepy: '困', shy: '害羞',
    dizzy: '晕', smug: '得意', thinking: '思考', content: '满足',
  };

  // world state of the main pet (feet position in stage px)
  const st = { x: 260, y: GROUND, vx: 0, vy: 0, mode: 'ground', dir: 0 };

  function scale() { return SLOT_H / pack.canvas.height; }

  function place() {
    const s = scale();
    slot.style.width = `${pack.canvas.width * s}px`;
    slot.style.height = `${SLOT_H}px`;
    slot.style.left = `${st.x - pack.canvas.originX * s}px`;
    slot.style.top = `${st.y - pack.canvas.originY * s}px`;
  }

  function load(p) {
    pack = p;
    for (const pet of pets) pet.destroy();
    pets.length = 0;
    slot.innerHTML = '';
    main = new R.RigPet(slot, pack);
    pets.push(main);
    buildControls();
    buildGallery();
    place();
  }

  function buildControls() {
    const box = document.getElementById('actions');
    box.innerHTML = '';
    for (const a of Object.keys(R.ACTION_FALLBACKS)) {
      const b = document.createElement('button');
      b.textContent = ACTION_LABELS[a] || a;
      b.title = main.can(a) ? a : `${a} → ${main.resolve(a)}`;
      b.dataset.action = a;
      if (!main.can(a)) b.classList.add('fb');
      b.onclick = () => { st.mode = 'ground'; st.y = GROUND; main.setAction(a); };
      box.appendChild(b);
    }
    const eb = document.getElementById('exprs');
    eb.innerHTML = '';
    for (const e of R.CONTRACT_EXPRESSIONS) {
      const b = document.createElement('button');
      b.textContent = EXPR_LABELS[e] || e;
      b.dataset.expr = e;
      if (!pack.expressions?.[e]) b.classList.add('fb');
      b.onclick = () => main.setExpression(e);
      eb.appendChild(b);
    }
  }

  function buildGallery() {
    const grid = document.getElementById('grid');
    grid.innerHTML = '';
    const list = Object.keys(R.ACTION_FALLBACKS).filter((a) => main.can(a));
    const items = [...list.map((a) => ({ a, label: ACTION_LABELS[a] || a })), { a: 'stand', speed: 50, label: '行走' }];
    for (const it of items) {
      const cell = document.createElement('div');
      cell.className = 'cell';
      cell.innerHTML = `<span>${it.label}</span><div class="pet"></div>`;
      grid.appendChild(cell);
      const pet = new R.RigPet(cell.querySelector('.pet'), pack);
      pet.setAction(it.a, { immediate: true });
      if (it.speed) pet.setSpeed(it.speed);
      pets.push(pet);
    }
  }

  // ---------------------------------------------------------------- input
  const keys = new Set();
  window.addEventListener('keydown', (e) => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { keys.add(e.key); e.preventDefault(); } });
  window.addEventListener('keyup', (e) => keys.delete(e.key));

  let drag = null;
  slot.addEventListener('pointerdown', (e) => {
    const r = stage.getBoundingClientRect();
    drag = { sx: e.clientX, sy: e.clientY, ox: st.x - (e.clientX - r.left), oy: st.y - (e.clientY - r.top), moved: false, lx: e.clientX, ly: e.clientY, lt: performance.now() };
    slot.setPointerCapture(e.pointerId);
  });
  slot.addEventListener('pointermove', (e) => {
    if (!drag) return;
    if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > 5) {
      drag.moved = true;
      st.mode = 'drag';
      main.setAction('drag');
      slot.classList.add('dragging');
    }
    if (!drag.moved) return;
    const r = stage.getBoundingClientRect();
    const now = performance.now();
    const dt = Math.max(0.008, (now - drag.lt) / 1000);
    st.vx = (e.clientX - drag.lx) / dt;
    st.vy = (e.clientY - drag.ly) / dt;
    drag.lx = e.clientX; drag.ly = e.clientY; drag.lt = now;
    st.x = e.clientX - r.left + drag.ox;
    st.y = Math.min(GROUND, e.clientY - r.top + drag.oy);
  });
  slot.addEventListener('pointerup', () => {
    if (!drag) return;
    if (!drag.moved) {
      main.react('poke');
      main.setExpression('happy');
      setTimeout(() => main.setExpression('neutral'), 900);
    } else {
      st.mode = 'air';
      main.setAction('fall');
      st.vx = Math.max(-900, Math.min(900, st.vx * 0.6));
      st.vy = Math.max(-900, Math.min(600, st.vy * 0.6));
    }
    slot.classList.remove('dragging');
    drag = null;
  });

  stage.addEventListener('pointermove', (e) => {
    if (!main) return;
    const r = stage.getBoundingClientRect();
    const dx = (e.clientX - r.left - st.x) / 160;
    const dy = (e.clientY - r.top - (st.y - 70)) / 160;
    main.setLook(dx * main.visual, dy);
  });

  const speedEl = document.getElementById('speed');
  speedEl.oninput = () => { document.getElementById('speedV').textContent = speedEl.value; main.setSpeed(+speedEl.value); };
  document.getElementById('faceL').onclick = () => main.setFacing(-1);
  document.getElementById('faceR').onclick = () => main.setFacing(1);
  document.getElementById('bg').onclick = (e) => {
    const on = stage.classList.toggle('dark');
    document.querySelectorAll('.cell').forEach((c) => c.classList.toggle('dark', on));
    e.target.classList.toggle('on', on);
  };

  // ----------------------------------------------------------------- loop
  let last = performance.now();
  let fpsAcc = 0;
  let fpsN = 0;
  let fps = 0;
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (main) tick(dt);
    for (const p of pets) p.step(dt);
    fpsAcc += dt; fpsN++;
    if (fpsAcc > 0.5) { fps = Math.round(fpsN / fpsAcc); fpsAcc = 0; fpsN = 0; }
    requestAnimationFrame(frame);
  }

  function tick(dt) {
    const s = scale();
    if (st.mode === 'ground') {
      const dir = (keys.has('ArrowRight') ? 1 : 0) - (keys.has('ArrowLeft') ? 1 : 0);
      if (dir) {
        if (main.action !== 'stand') main.setAction('stand');
        main.setFacing(dir);
        main.setSpeed(45);
        st.vx = dir * 70;
        st.x = Math.max(60, Math.min(stage.clientWidth - 60, st.x + st.vx * dt));
      } else if (st.dir) {
        main.setSpeed(+speedEl.value);
        st.vx = 0;
      }
      st.dir = dir;
      st.vy = 0;
    } else if (st.mode === 'air') {
      st.vy += 1500 * dt;
      st.x += st.vx * dt;
      st.y += st.vy * dt;
      st.vx *= Math.pow(0.6, dt);
      if (st.x < 60 || st.x > stage.clientWidth - 60) { st.vx = -st.vx * 0.5; st.x = Math.max(60, Math.min(stage.clientWidth - 60, st.x)); }
      if (st.y >= GROUND) {
        st.y = GROUND; st.vx = 0; st.vy = 0; st.mode = 'ground';
        main.setAction('land');
      }
    } else if (st.mode === 'drag') {
      st.vx *= Math.pow(0.02, dt);
      st.vy *= Math.pow(0.02, dt);
    }
    main.setVelocity(st.vx / s, st.vy / s);
    main.setGround((GROUND - st.y) / s);
    place();
    const ms = main.getState();
    document.querySelectorAll('#actions button').forEach((b) => b.classList.toggle('on', b.dataset.action === ms.action));
    document.querySelectorAll('#exprs button').forEach((b) => b.classList.toggle('on', b.dataset.expr === ms.expression));
    meta.textContent = `pack   ${pack.id}\nbones  ${main.sk.bones.length} · slots ${main.sk.slots.length} · clips ${main.anims.size}\naction ${ms.action} (${ms.phase}) · clip ${ms.clip}\nfps    ${fps}`;
  }

  // drop any v2 pack onto the page to try it
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', (e) => {
    e.preventDefault();
    const f = e.dataTransfer?.files?.[0];
    if (!f) return;
    f.text().then((t) => load(JSON.parse(t))).catch((err) => alert(err.message));
  });

  const packBox = document.getElementById('packs');
  function open(entry) {
    return fetch(entry.src)
      .then((r) => r.json())
      .then((p) => {
        load(p);
        packBox.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.pack === entry.id));
      })
      .catch(() => { meta.textContent = '无法加载宠物包：请通过 http 打开本页（例如 npx serve），或把 .petpack.json 拖进页面。'; });
  }
  for (const entry of PACKS) {
    const b = document.createElement('button');
    b.textContent = entry.label;
    b.dataset.pack = entry.id;
    b.onclick = () => open(entry);
    packBox.appendChild(b);
  }
  const want = new URLSearchParams(location.search).get('pack');
  open(PACKS.find((p) => p.id === want) || PACKS[0]).then(() => requestAnimationFrame(frame));
  window.__lab = { get main() { return main; }, pets, st };
})();
