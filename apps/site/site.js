/**
 * Pawge 官网宣传页交互与宠物入住脚本
 * 仅使用通用木偶引擎公开 API (PetPuppet.createPetPuppet) 完成：
 * - 右下角出生
 * - 页面地面巡逻行走与自然待机/眨眼/视线跟随
 * - 鼠标拖拽悬吊与松手物理坠落回地
 * - 代码示例切换复制与敏感样本表单本地校验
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

  /* ==================== 2. 书签精灵入住（仅用引擎公开接口） ==================== */
  const slot = document.getElementById('pawgePetSlot');
  const actor = document.getElementById('pawgePetActor');
  if (!slot || !actor || !window.PetPuppet) return;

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
    mountResidentPet(pack);
  });

  function mountResidentPet(pack) {
    const pet = window.PetPuppet.createPetPuppet(actor, pack);
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const darkBands = Array.from(document.querySelectorAll('.gallery-band, .site-footer'));

    function getBounds() {
      const w = window.innerWidth;
      const petW = slot.clientWidth || 116;
      return {
        minX: 20,
        maxX: Math.max(24, w - petW - 24),
      };
    }

    const initBounds = getBounds();
    let posX = initBounds.maxX - Math.min(28, initBounds.maxX * 0.04);
    let posY = 0;
    let facing = -1;

    let isDragging = false;
    let isFalling = false;
    let fallVx = 0;
    let fallVy = 0;
    let movedDuringPointer = false;
    let pointerDownZone = 'body';
    let dragStartMouse = { x: 0, y: 0 };
    let dragStartPos = { x: 0, y: 0 };
    let lastDragMouse = { x: 0, y: 0, t: 0 };
    let smoothDragVx = 0;
    let smoothDragVy = 0;

    let lastBackdrop = 'light';
    function syncBackdropTone() {
      const slotRect = slot.getBoundingClientRect();
      const midY = slotRect.top + slotRect.height * 0.55;
      const onDark = darkBands.some((el) => {
        const r = el.getBoundingClientRect();
        return midY >= r.top && midY <= r.bottom;
      });
      const next = onDark ? 'dark' : 'light';
      if (next !== lastBackdrop) {
        lastBackdrop = next;
        pet.setBackdropMode(next);
      }
    }

    function renderSlotPos() {
      slot.style.transform = `translate(${posX.toFixed(1)}px, ${posY.toFixed(1)}px)`;
      syncBackdropTone();
    }

    window.addEventListener('scroll', syncBackdropTone, { passive: true });
    pet.setFacing(facing).setPose('stand', { immediate: true }).setSpeed(0).setExpression('neutral');
    renderSlotPos();

    function scheduleBlink() {
      setTimeout(() => {
        if (!isDragging && !isFalling) {
          if (Math.random() < 0.2) pet.triggerDoubleBlink();
          else pet.triggerBlink();
        }
        scheduleBlink();
      }, 2400 + Math.random() * 3400);
    }
    scheduleBlink();

    window.addEventListener('pointermove', (e) => {
      if (isDragging) {
        const now = performance.now();
        const dt = Math.max(0.008, (now - lastDragMouse.t) / 1000);
        const rawVx = (e.clientX - lastDragMouse.x) / dt;
        const rawVy = (e.clientY - lastDragMouse.y) / dt;
        smoothDragVx = smoothDragVx * 0.65 + rawVx * 0.35;
        smoothDragVy = smoothDragVy * 0.65 + rawVy * 0.35;
        lastDragMouse = { x: e.clientX, y: e.clientY, t: now };
        pet.setVelocity(smoothDragVx, smoothDragVy);

        const dx = e.clientX - dragStartMouse.x;
        const dy = e.clientY - dragStartMouse.y;
        if (Math.hypot(dx, dy) > 5) movedDuringPointer = true;

        const { minX, maxX } = getBounds();
        posX = Math.max(minX, Math.min(maxX, dragStartPos.x + dx));
        posY = Math.max(-(window.innerHeight - 110), Math.min(0, dragStartPos.y + dy));
        renderSlotPos();
        return;
      }

      const rect = slot.getBoundingClientRect();
      const cx = rect.left + rect.width * 0.5;
      const cy = rect.top + rect.height * 0.48;
      const lx = Math.max(-100, Math.min(100, ((e.clientX - cx) / 260) * 100));
      const ly = Math.max(-100, Math.min(100, ((e.clientY - cy) / 200) * 100));
      pet.setLook(lx, ly);
    });

    slot.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      isDragging = true;
      isFalling = false;
      movedDuringPointer = false;
      smoothDragVx = 0;
      smoothDragVy = 0;

      const rect = slot.getBoundingClientRect();
      pointerDownZone = (e.clientY - rect.top) < rect.height * 0.42 ? 'head' : 'body';

      slot.classList.add('dragging');
      slot.setPointerCapture(e.pointerId);
      dragStartMouse = { x: e.clientX, y: e.clientY };
      dragStartPos = { x: posX, y: posY };
      lastDragMouse = { x: e.clientX, y: e.clientY, t: performance.now() };

      pet.setSpeed(0).setPose('drag');
    });

    function finishDrag() {
      if (!isDragging) return;
      isDragging = false;
      slot.classList.remove('dragging');
      pet.setVelocity(0, 0);

      if (!movedDuringPointer) {
        posY = 0;
        renderSlotPos();
        pet.setPose('stand').setSpeed(0).setExpression('happy');
        pet.triggerInteract(pointerDownZone === 'head' ? 'pet' : 'poke');
        idleMode = 'stand';
        modeTimer = 2.6;
        return;
      }

      if (posY < -10) {
        isFalling = true;
        fallVx = smoothDragVx * 0.22;
        fallVy = Math.max(0, smoothDragVy * 0.2);
        pet.setPose('fall');
      } else {
        posY = 0;
        renderSlotPos();
        pet.setPose('stand').setSpeed(0);
      }
    }

    slot.addEventListener('pointerup', finishDrag);
    slot.addEventListener('pointercancel', finishDrag);

    window.addEventListener('resize', () => {
      const { minX, maxX } = getBounds();
      posX = Math.max(minX, Math.min(maxX, posX));
      renderSlotPos();
    });

    let idleMode = 'stand';
    let modeTimer = 2.2;
    let lastTs = performance.now();

    function stepWorld(now) {
      const dt = Math.min((now - lastTs) / 1000, 0.05);
      lastTs = now;
      const { minX, maxX } = getBounds();

      if (isFalling) {
        fallVy += 1550 * dt;
        posY += fallVy * dt;
        posX = Math.max(minX, Math.min(maxX, posX + fallVx * dt));
        fallVx *= Math.pow(0.25, dt);

        if (posY >= 0) {
          posY = 0;
          isFalling = false;
          const impact = Math.min(100, Math.max(26, Math.round(fallVy / 9.5)));
          pet.triggerLand(impact).setExpression('neutral');
          idleMode = 'stand';
          modeTimer = 2.4;
        }
        renderSlotPos();
      } else if (!isDragging && !reducedMotion) {
        modeTimer -= dt;
        if (modeTimer <= 0) {
          if (idleMode === 'walk') {
            idleMode = 'stand';
            modeTimer = 3.2 + Math.random() * 2.8;
            pet.setPose('stand').setSpeed(0).setExpression('neutral');
          } else {
            idleMode = 'walk';
            modeTimer = 2.2 + Math.random() * 2.0;
            const rightZoneMin = Math.max(minX, maxX - Math.min(340, maxX * 0.45));
            facing = posX <= rightZoneMin + 24 ? 1 : (posX >= maxX - 18 ? -1 : (Math.random() < 0.5 ? -1 : 1));
            const speed = 34 + Math.round(Math.random() * 14);
            pet.setFacing(facing).setPose('stand').setSpeed(speed).setExpression('neutral');
          }
        }

        if (idleMode === 'walk') {
          const rightZoneMin = Math.max(minX, maxX - Math.min(340, maxX * 0.45));
          const speed = pet.getState().speed;
          posX += facing * speed * 1.65 * dt;
          if (posX >= maxX) {
            posX = maxX;
            facing = -1;
            pet.setFacing(facing);
          } else if (posX <= rightZoneMin) {
            posX = rightZoneMin;
            facing = 1;
            pet.setFacing(facing);
          }
          renderSlotPos();
        }
      }

      requestAnimationFrame(stepWorld);
    }

    requestAnimationFrame(stepWorld);
  }
})();
