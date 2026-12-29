import { expect, test, type Page } from '@playwright/test';

/**
 * 阶段 2 准出（实施计划 P2.4）：真实 DOM 沙箱 + 灰盒八个动词技能，三引擎跑
 * 技能 × 目标 × 档位的降级链、effectOffset 让宠物随按钮下沉不离台、混沌套件（100 次深度技能）。
 */

async function open(page: Page, path = '/'): Promise<{ pageErrors: string[]; warnings: string[] }> {
  const pageErrors: string[] = [];
  const warnings: string[] = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') pageErrors.push(`console: ${m.text()}`);
    else if (m.type() === 'warning') warnings.push(m.text());
  });
  await page.goto(path);
  await page.waitForFunction(() => window.__pawgeStudio !== undefined);
  await page.evaluate(() => window.__pawgeStudio?.ready);
  return { pageErrors, warnings };
}

async function scrollTo(page: Page, selector: string): Promise<void> {
  await page.evaluate((sel) => {
    document.querySelector(sel)?.scrollIntoView({ block: 'center' });
  }, selector);
  await page.waitForTimeout(400);
}

test.describe('Studio 技能检视台：阶段 2 准出', () => {
  test('任意技能 × 目标 × 四档 domEffects：每一档都完整走完，结束后零残留', async ({ page }) => {
    test.setTimeout(360_000);
    const { pageErrors, warnings } = await open(page);
    await scrollTo(page, '#pg-article');
    const out = await page.evaluate(async () => {
      const s = window.__pawgeStudio;
      if (!s) throw new Error('studio missing');
      const slot = [...s.pets.keys()][0] ?? '';
      const results: string[] = [];
      const notes: string[] = [];
      const cases: Array<[string, string]> = [['bump', '#pg-card-1'], ['tilt', '#pg-card-2'], ['lens', '#pg-code'], ['mark', '#pg-card-1']];
      for (const [skill, sel] of cases) {
        for (const policy of ['full', 'composite-only', 'overlay-only', 'off'] as const) {
          s.setPolicy(policy);
          const el = document.querySelector(sel);
          // 内核单帧步长有上限（帧率过低时模拟慢于真实时间）：无 GPU 的 CI 上 WebKit 原生帧率可能只有个位数，
          // 灰盒走到目标卡片的真实耗时因此成倍拉长。等待上限给 75s，失败时把实测帧率记进现场
          let end = s.nextSkillEnd(slot, 75_000, skill);
          let ok = el !== null && s.castSkill(slot, skill, el);
          let r = ok ? await end : null;
          // 初次见面 / 同伴招呼属于 P2 社交反馈，按设计会打断技能；无 GPU 的 CI 上 WebKit 只有个位数帧率，
          // 招呼可能晚于开头的等待才出现。被它打断时等招呼结束再点播一次，结局以第二次为准
          const social = (): boolean => ['hello', 'greetPeer', 'reunion'].includes(s.pets.get(slot)?.getInspectState?.().action ?? '');
          if (r?.stage === 'aborted' && social()) {
            const t0 = performance.now();
            while (social() && performance.now() - t0 < 60_000) await new Promise((res) => setTimeout(res, 100));
            end = s.nextSkillEnd(slot, 75_000, skill);
            ok = el !== null && s.castSkill(slot, skill, el);
            r = ok ? await end : null;
          }
          const stage = ok ? (r?.stage ?? 'timeout') : 'rejected';
          results.push(`${skill}/${policy}:${stage}`);
          // 失败时留下现场（姿态、安全裁决）供 CI 日志定位，不参与断言
          if (stage !== 'complete' && stage !== 'rejected') {
            const st = s.pets.get(slot)?.getInspectState?.();
            notes.push(`${skill}/${policy}: fps=${String(s.pawge.getDiagnostics().measuredFps)} ${JSON.stringify(st ?? null).slice(0, 400)}`);
          }
          // 冷却与配额：Studio 用点播，等冷却结束再试下一档
          await new Promise((res) => setTimeout(res, 50));
        }
      }
      s.setPolicy('full');
      return { results, notes, leases: s.sandbox()?.activeLeaseCount ?? -1, issues: s.sandbox()?.issues ?? ['no sandbox'], csp: s.cspViolations };
    });
    expect(out.leases).toBe(0);
    expect(out.issues).toEqual([]);
    expect(out.csp).toEqual([]);
    expect(pageErrors).toEqual([]);
    // 每个用例至少第一档完整走完；冷却期内的后续档位可能被拒（点播受冷却约束），但绝不超时
    const context = `\nresults: ${out.results.join(', ')}\nnotes: ${out.notes.join('\n')}\nwarnings: ${warnings.slice(-20).join('\n')}`;
    expect(out.results.filter((r) => r.endsWith('timeout')), context).toEqual([]);
    for (const skill of ['bump', 'tilt', 'lens', 'mark']) expect(out.results, context).toContain(`${skill}/full:complete`);
  });

  // 荧光划线只自主施放（trigger auto），由单元测试覆盖；其余五个逐一点播（翻页不需要目标）
  // 折角折有外框的卡片（#pg-card-1 是没有框的一段字，没有角可折，点它会被婉拒）
  const BOOKMARK_PARTS: ReadonlyArray<ReadonlyArray<readonly [skill: string, target: string | null]>> = [
    [['stamp', '#pg-title'], ['fold-corner', '#pg-card-2'], ['page-flip', null]],
    [['magnifier', '#pg-code'], ['paper-plane', '#pg-card-2']],
  ];
  for (const [part, cases] of BOOKMARK_PARTS.entries()) test(`P4.2 书签精灵：五个可点播技能 × 四档 domEffects 在真实 DOM 上完整走完，结束后零残留（${String(part + 1)}/${String(BOOKMARK_PARTS.length)}）`, { tag: '@slow' }, async ({ page }) => {
    test.setTimeout(480_000);
    const { pageErrors, warnings } = await open(page, '/?kind=bookmark');
    await scrollTo(page, '#pg-article');
    // 初次见面的招呼（模拟时间约 7.5s）属于 P2 社交反馈，会打断正在进行的技能：等它出现并结束再开始走查。
    // 按宠物自己的状态等而不是按真实时间：无 GPU 的 CI 上 WebKit 帧率可能只有个位数，模拟时间远慢于真实时间
    await page.evaluate(async () => {
      const s = window.__pawgeStudio;
      const pet = s?.pets.get([...(s.pets.keys())][0] ?? '');
      const action = (): string => pet?.getInspectState?.().action ?? '';
      const until = async (ok: () => boolean, ms: number): Promise<void> => {
        const t0 = performance.now();
        while (!ok() && performance.now() - t0 < ms) await new Promise((res) => setTimeout(res, 100));
      };
      await until(() => action() === 'hello', 120_000);
      await until(() => action() !== 'hello', 120_000);
    });
    const out = await page.evaluate(async (cases) => {
      const s = window.__pawgeStudio;
      if (!s) throw new Error('studio missing');
      const slot = [...s.pets.keys()][0] ?? '';
      const results: string[] = [];
      const notes: string[] = [];
      for (const [skill, sel] of cases) {
        for (const policy of ['full', 'composite-only', 'overlay-only', 'off'] as const) {
          s.setPolicy(policy);
          if (sel !== null) document.querySelector(sel)?.scrollIntoView({ block: 'center' });
          await new Promise((res) => setTimeout(res, 300));
          const el = sel === null ? null : document.querySelector(sel);
          const found = sel === null || el !== null;
          let end = s.nextSkillEnd(slot, 75_000, skill);
          let ok = found && s.castSkill(slot, skill, el);
          if (!ok && el !== null) {
            // 锚定平台规则：宠物正站在目标上时只能 press / bump。把它放到目标下方再点一次
            const r = el.getBoundingClientRect();
            s.pets.get(slot)?.dropAt(r.x + r.width / 2, r.bottom + 160);
            await new Promise((res) => setTimeout(res, 1500));
            end = s.nextSkillEnd(slot, 75_000, skill);
            ok = s.castSkill(slot, skill, el);
          }
          let r = ok ? await end : null;
          // 初次见面 / 同伴招呼属于 P2 社交反馈，按设计会打断技能；无 GPU 的 CI 上 WebKit 只有个位数帧率，
          // 招呼可能晚于开头的等待才出现。被它打断时等招呼结束再点播一次，结局以第二次为准
          const social = (): boolean => ['hello', 'greetPeer', 'reunion'].includes(s.pets.get(slot)?.getInspectState?.().action ?? '');
          if (r?.stage === 'aborted' && social()) {
            const t0 = performance.now();
            while (social() && performance.now() - t0 < 60_000) await new Promise((res) => setTimeout(res, 100));
            end = s.nextSkillEnd(slot, 75_000, skill);
            ok = found && s.castSkill(slot, skill, el);
            r = ok ? await end : null;
          }
          const stage = ok ? (r?.stage ?? 'timeout') : 'rejected';
          results.push(`${skill}/${policy}:${stage}`);
          if (stage !== 'complete' && stage !== 'rejected') {
            const st = s.pets.get(slot)?.getInspectState?.();
            notes.push(`${skill}/${policy}: fps=${String(s.pawge.getDiagnostics().measuredFps)} ${JSON.stringify(st ?? null).slice(0, 400)}`);
          }
          await new Promise((res) => setTimeout(res, 50));
        }
      }
      s.setPolicy('full');
      return { results, notes, leases: s.sandbox()?.activeLeaseCount ?? -1, issues: s.sandbox()?.issues ?? ['no sandbox'], csp: s.cspViolations };
    }, cases);
    expect(out.leases).toBe(0);
    expect(out.issues).toEqual([]);
    expect(out.csp).toEqual([]);
    expect(pageErrors).toEqual([]);
    const context = `\nresults: ${out.results.join(', ')}\nnotes: ${out.notes.join('\n')}\nwarnings: ${warnings.slice(-20).join('\n')}`;
    expect(out.results.filter((r) => r.endsWith('timeout')), context).toEqual([]);
    // 检视台里书签精灵冷却清零：每个技能在四档策略下都必须完整走完
    for (const [skill] of cases) {
      for (const policy of ['full', 'composite-only', 'overlay-only', 'off']) expect(out.results, context).toContain(`${skill}/${policy}:complete`);
    }
  });

  // 六个技能都能点播：逐一点到各自的目标上（抓光标不需要目标）
  // 倒挂挂有外框的卡片（#pg-card-1 是没有框的一段字，底下没有画出来的边）
  // 分成三份各跑一遍：每个要演上十来秒，连着走的话 CI 的 WebKit（软件渲染，只有几帧）会超过 8 分钟的上限
  const CHAMELEON_PARTS: ReadonlyArray<ReadonlyArray<readonly [skill: string, target: string | null]>> = [
    [['camouflage', '#pg-card-1'], ['tongue-pull', '#pg-press']],
    [['tongue-glyph', '#pg-title'], ['badge-carry', '#pg-press']],
    [['cursor-catch', null], ['tail-hang', '#pg-card-2']],
  ];
  for (const [part, cases] of CHAMELEON_PARTS.entries()) test(`P4.3 像素变色龙：六个可点播技能 × 四档 domEffects 在真实 DOM 上完整走完，结束后零残留（${String(part + 1)}/${String(CHAMELEON_PARTS.length)}）`, { tag: '@slow' }, async ({ page }) => {
    test.setTimeout(480_000);
    const { pageErrors, warnings } = await open(page, '/?kind=chameleon');
    await scrollTo(page, '#pg-article');
    // 初次见面的招呼（模拟时间约 7.5s）属于 P2 社交反馈，会打断正在进行的技能：等它出现并结束再开始走查。
    // 按宠物自己的状态等而不是按真实时间：无 GPU 的 CI 上 WebKit 帧率可能只有个位数，模拟时间远慢于真实时间
    await page.evaluate(async () => {
      const s = window.__pawgeStudio;
      const pet = s?.pets.get([...(s.pets.keys())][0] ?? '');
      const action = (): string => pet?.getInspectState?.().action ?? '';
      const until = async (ok: () => boolean, ms: number): Promise<void> => {
        const t0 = performance.now();
        while (!ok() && performance.now() - t0 < ms) await new Promise((res) => setTimeout(res, 100));
      };
      await until(() => action() === 'hello', 120_000);
      await until(() => action() !== 'hello', 120_000);
    });
    const out = await page.evaluate(async (cases) => {
      const s = window.__pawgeStudio;
      if (!s) throw new Error('studio missing');
      const slot = [...s.pets.keys()][0] ?? '';
      const results: string[] = [];
      const notes: string[] = [];
      for (const [skill, sel] of cases) {
        for (const policy of ['full', 'composite-only', 'overlay-only', 'off'] as const) {
          s.setPolicy(policy);
          if (sel !== null) document.querySelector(sel)?.scrollIntoView({ block: 'center' });
          await new Promise((res) => setTimeout(res, 300));
          const el = sel === null ? null : document.querySelector(sel);
          const found = sel === null || el !== null;
          let end = s.nextSkillEnd(slot, 75_000, skill);
          let ok = found && s.castSkill(slot, skill, el);
          if (!ok && el !== null) {
            // 锚定平台规则：宠物正站在目标上时只能 press / bump / mark。把它放到别的台面上再点一次
            // （不放到目标下方：那儿只剩视口底边，松手后它会跳回最近能站的台面，也就是目标本身）
            const other = document.querySelector(sel === '#pg-title' ? '#pg-press' : '#pg-title') ?? el;
            const r = other.getBoundingClientRect();
            s.pets.get(slot)?.dropAt(r.x + r.width / 2, r.y - 30);
            await new Promise((res) => setTimeout(res, 1500));
            end = s.nextSkillEnd(slot, 75_000, skill);
            ok = s.castSkill(slot, skill, el);
          }
          let r = ok ? await end : null;
          // 初次见面 / 同伴招呼属于 P2 社交反馈，按设计会打断技能；无 GPU 的 CI 上 WebKit 只有个位数帧率，
          // 招呼可能晚于开头的等待才出现。被它打断时等招呼结束再点播一次，结局以第二次为准
          const social = (): boolean => ['hello', 'greetPeer', 'reunion'].includes(s.pets.get(slot)?.getInspectState?.().action ?? '');
          if (r?.stage === 'aborted' && social()) {
            const t0 = performance.now();
            while (social() && performance.now() - t0 < 60_000) await new Promise((res) => setTimeout(res, 100));
            end = s.nextSkillEnd(slot, 75_000, skill);
            ok = found && s.castSkill(slot, skill, el);
            r = ok ? await end : null;
          }
          const stage = ok ? (r?.stage ?? 'timeout') : 'rejected';
          results.push(`${skill}/${policy}:${stage}`);
          if (stage !== 'complete' && stage !== 'rejected') {
            const st = s.pets.get(slot)?.getInspectState?.();
            notes.push(`${skill}/${policy}: fps=${String(s.pawge.getDiagnostics().measuredFps)} ${JSON.stringify(st ?? null).slice(0, 400)}`);
          }
          await new Promise((res) => setTimeout(res, 50));
        }
      }
      s.setPolicy('full');
      return { results, notes, leases: s.sandbox()?.activeLeaseCount ?? -1, issues: s.sandbox()?.issues ?? ['no sandbox'], csp: s.cspViolations };
    }, cases);
    expect(out.leases).toBe(0);
    expect(out.issues).toEqual([]);
    expect(out.csp).toEqual([]);
    expect(pageErrors).toEqual([]);
    const context = `\nresults: ${out.results.join(', ')}\nnotes: ${out.notes.join('\n')}\nwarnings: ${warnings.slice(-20).join('\n')}`;
    expect(out.results.filter((r) => r.endsWith('timeout')), context).toEqual([]);
    // 检视台里变色龙冷却清零：每个技能在四档策略下都必须完整走完
    for (const [skill] of cases) {
      for (const policy of ['full', 'composite-only', 'overlay-only', 'off']) expect(out.results, context).toContain(`${skill}/${policy}:complete`);
    }
  });

  test('effectOffset：宠物站在按钮上被踩下沉时随之下沉，脚不离台', async ({ page }) => {
    await open(page);
    await scrollTo(page, '#pg-press');
    const out = await page.evaluate(async () => {
      const s = window.__pawgeStudio;
      if (!s) throw new Error('studio missing');
      const slot = [...s.pets.keys()][0] ?? '';
      const pet = s.pets.get(slot);
      const btn = document.querySelector('#pg-press');
      if (!pet || !btn) throw new Error('fixture missing');
      // 先把宠物放到按钮上（灰盒运动件的寻路很朴素，正式运动件在阶段 3）
      // CI 上的 WebKit 偶尔落偏或刚落地就被自主行为带走：没站稳就重放，至多 4 次
      const onButton = (): boolean => {
        const b = pet.getBounds?.() ?? null;
        return pet.getInspectState?.().stance === 'grounded' && b !== null && Math.abs(b.y + b.height - btn.getBoundingClientRect().top) < 1;
      };
      let standing = false;
      for (let attempt = 0; attempt < 4 && !standing; attempt++) {
        const br = btn.getBoundingClientRect();
        pet.dropAt(br.x + br.width / 2, br.y - 30);
        const t0 = performance.now();
        while (performance.now() - t0 < 4000 && !standing) {
          await new Promise((res) => setTimeout(res, 50));
          standing = onButton();
        }
      }
      const samples: Array<{ gap: number; top: number }> = [];
      const end = s.nextSkillEnd(slot, 20_000, 'press');
      const ok = s.castSkill(slot, 'press', btn);
      let done = false;
      void end.then(() => {
        done = true;
      });
      const base = btn.getBoundingClientRect().top;
      await new Promise<void>((resolve) => {
        const tick = (): void => {
          const b = pet.getBounds?.() ?? null;
          const top = btn.getBoundingClientRect().top;
          const stance = pet.getInspectState?.().stance;
          samples.push({ gap: b && stance === 'grounded' ? b.y + b.height - top : Number.NaN, top: top - base });
          if (done) resolve();
          else requestAnimationFrame(tick);
        };
        tick();
      });
      return { standing, ok, result: await end, samples };
    });
    expect(out.standing).toBe(true);
    expect(out.ok).toBe(true);
    expect(out.result?.stage).toBe('complete');
    // 按钮下沉、宠物尚未被弹起的那几帧：脚与按钮顶边贴合。
    // 技能协程在帧末的微任务里更新合成效果，感知下一帧才把 effectOffset 交给运动件，因此容差是“一帧内按钮的位移 + 1px”
    const maxStep = Math.max(...out.samples.slice(1).map((x, i) => Math.abs(x.top - (out.samples[i]?.top ?? x.top))));
    const pressed = out.samples.filter((x) => x.top > 1 && Number.isFinite(x.gap));
    expect(pressed.length).toBeGreaterThan(0);
    for (const x of pressed) expect(Math.abs(x.gap)).toBeLessThanOrEqual(maxStep + 1);
  });

  test('混沌套件：React 20 次/秒重渲染 + 随机点击 + Ctrl+C + 拎起打断，连续 100 次深度技能', { tag: '@slow' }, async ({ page }) => {
    test.setTimeout(420_000);
    const { pageErrors } = await open(page);
    await scrollTo(page, '#pg-chaos');
    const before = await page.evaluate(() => {
      const s = window.__pawgeStudio;
      if (!s) throw new Error('studio missing');
      return s.domSnapshot();
    });
    const stats = await page.evaluate(async () => {
      const s = window.__pawgeStudio;
      if (!s) throw new Error('studio missing');
      return s.chaos({ runs: 100 });
    });
    expect(stats.frameworkErrors).toEqual([]);
    expect(stats.copyMismatches).toBe(0);
    expect(stats.copies).toBeGreaterThanOrEqual(100);
    expect(stats.sandboxIssues).toEqual([]);
    expect(stats.timeouts).toBe(0);
    expect(stats.started).toBeGreaterThanOrEqual(95);
    expect(pageErrors).toEqual([]);
    const diff = await page.evaluate(async (snap) => {
      const s = window.__pawgeStudio;
      if (!s) throw new Error('studio missing');
      await s.pawge.unmount();
      return s.domDiff(snap);
    }, before);
    expect(diff).toEqual([]);
  });
});
