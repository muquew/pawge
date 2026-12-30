import type { PawgeOptions, PawgeRuntimeModules, PetModule, StageChromeProvider } from '@pawge/contracts';
import { createStage } from '@pawge/stage';
import { createFakeRuntime, describeRuntimeModulesConformance, NOOP_CHROME } from '@pawge/testkit';
import { API_VERSION } from '@pawge/vocab';
import { afterEach, describe, expect, it } from 'vitest';
import { composeChrome, createDefaultModules, createPawge, createPawgeWith, DEFAULTS, resolveOptions, type HostEnv } from '../src/index.js';

const ENV: HostEnv = { language: 'zh-CN', hostname: 'blog.example.test', frame: 'top' };

/** 真实舞台 + 其余替身：验证单舞台与冲突语义 */
function realStageModules(): PawgeRuntimeModules {
  const rt = createFakeRuntime();
  return { ...rt.modules, createStage: (opts) => createStage(opts) };
}

function hosts(): number {
  return document.querySelectorAll('pawge-stage-host').length;
}

afterEach(() => {
  for (const h of document.querySelectorAll('pawge-stage-host')) h.remove();
});

describe('PawgeOptions 解析（蓝图 7.4）', () => {
  it('缺省值', () => {
    const c = resolveOptions({}, ENV);
    expect(c).toMatchObject({
      pets: [],
      maxPets: DEFAULTS.maxPets,
      appPages: 'normal',
      locale: 'zh-CN',
      scale: 1,
      zIndex: 2147483000,
      shadowMode: 'closed',
      styleNonce: null,
      domEffects: 'full',
      presenceMode: 'roaming',
      skillFrequency: 'normal',
      hotkeys: null,
      muted: true,
      storage: 'auto',
      storageNamespace: null,
      privacy: { pausePerception: false, disabledDomains: [] },
      hostname: 'blog.example.test',
      frame: 'top',
      allowIframe: false,
      debug: false,
    });
  });

  it('非法值回到默认值，范围值被钳制；pet 与 pets 合并', () => {
    const pet = (): never => {
      throw new Error('not called');
    };
    const c = resolveOptions(
      {
        pet,
        pets: [pet],
        maxPets: 0,
        scale: 9,
        domEffects: 'loud' as unknown as PawgeOptions['domEffects'],
        hotkeys: { toggleVisible: 'Alt+P' },
        locale: '',
        storageNamespace: '',
      },
      { ...ENV, language: null },
    );
    expect(c.pets).toHaveLength(2);
    expect(c.maxPets).toBe(1);
    expect(c.scale).toBe(2);
    expect(c.domEffects).toBe('full');
    expect(c.hotkeys).toEqual({ toggleVisible: 'Alt+P', openMenu: null });
    expect(c.locale).toBe('en');
    expect(c.storageNamespace).toBeNull();
  });

  it('chrome：部分覆盖沿用默认浮层的其余方法；false 为静默浮层', () => {
    const calls: string[] = [];
    const base: StageChromeProvider = { ...NOOP_CHROME, mount: () => calls.push('base.mount'), hideBubble: () => calls.push('base.hide') };
    const c = composeChrome({ hideBubble: () => calls.push('own.hide') }, () => base);
    c.mount(document.createElement('div'));
    c.hideBubble('s');
    expect(calls).toEqual(['base.mount', 'own.hide']);
    let created = 0;
    composeChrome({ ...NOOP_CHROME }, () => (created++, base));
    expect(created).toBe(0);
    expect(() => composeChrome(false).openContextMenu(0, 0, [], 'light')).not.toThrow();
  });

  it('chrome：菜单开没开着，问画菜单的那一方', () => {
    const base: StageChromeProvider = { ...NOOP_CHROME, menuOpen: () => true };
    expect(composeChrome({}, () => base).menuOpen?.()).toBe(true);
    expect(composeChrome({ hideBubble: () => undefined }, () => base).menuOpen?.()).toBe(true);
    // 菜单由站长自己画：默认浮层的说法不算
    expect('menuOpen' in composeChrome({ openContextMenu: () => undefined }, () => base)).toBe(false);
    expect(composeChrome({ openContextMenu: () => undefined, menuOpen: () => false }, () => base).menuOpen?.()).toBe(false);
  });
});

describe('挂载幂等与多实例（蓝图 7.5、7.6）', () => {
  it('React StrictMode 式“挂载 → 卸载 → 再挂载”只有一个舞台', async () => {
    const pawge = createPawgeWith(realStageModules(), { shadowMode: 'open' }, ENV);
    const mount = pawge.mount();
    const unmount = pawge.unmount();
    await Promise.all([mount, unmount]);
    expect(hosts()).toBe(0);
    await pawge.mount();
    await pawge.mount();
    expect(hosts()).toBe(1);
    await pawge.unmount();
    expect(hosts()).toBe(0);
  });

  it('引用计数：多个框架组件共用一个实例，最后一个离开才卸载', async () => {
    const pawge = createPawgeWith(realStageModules(), {}, ENV);
    const releaseA = pawge.retain();
    const releaseB = pawge.retain();
    await pawge.settled();
    expect(hosts()).toBe(1);
    releaseA();
    releaseA();
    await pawge.settled();
    expect(pawge.refCount).toBe(1);
    expect(hosts()).toBe(1);
    releaseB();
    await pawge.settled();
    expect(hosts()).toBe(0);
    // StrictMode 的立刻释放再获取不会真正卸载
    const r1 = pawge.retain();
    r1();
    const r2 = pawge.retain();
    await pawge.settled();
    expect(hosts()).toBe(1);
    r2();
    await pawge.settled();
  });

  it('同页加载两份 SDK：后挂载者发可恢复的 ERR_STAGE_CONFLICT，页面上只有一个舞台', async () => {
    const first = createPawgeWith(realStageModules(), {}, ENV);
    const second = createPawgeWith(realStageModules(), {}, ENV);
    const errors: Array<[string, boolean]> = [];
    second.on('error', (e) => errors.push([e.code, e.recoverable]));
    await first.mount();
    await second.mount();
    expect(errors).toEqual([['ERR_STAGE_CONFLICT', true]]);
    expect(hosts()).toBe(1);
    expect(second.getStatus().mounted).toBe(false);
    await first.unmount();
    await second.mount();
    expect(hosts()).toBe(1);
    await second.unmount();
  });

  it('子框架中默认不挂载（ERR_IFRAME_SKIPPED）', async () => {
    const pawge = createPawgeWith(realStageModules(), {}, { ...ENV, frame: 'child' });
    const errors: string[] = [];
    pawge.on('error', (e) => errors.push(e.code));
    await pawge.mount();
    expect(errors).toEqual(['ERR_IFRAME_SKIPPED']);
    expect(hosts()).toBe(0);
  });

  it('privacy.disabledDomains 匹配当前主机时不挂载；运行中加入则卸载', async () => {
    const off = createPawgeWith(realStageModules(), { privacy: { disabledDomains: ['example.test'] } }, ENV);
    await off.mount();
    expect(hosts()).toBe(0);
    const on = createPawgeWith(realStageModules(), {}, ENV);
    await on.mount();
    expect(hosts()).toBe(1);
    on.updatePrivacy({ disabledDomains: ['blog.example.test'] });
    await on.settled();
    await new Promise((r) => setTimeout(r, 0));
    expect(hosts()).toBe(0);
  });
});

/** 最小宠物：只为验证正式底座能完整走完挂载、步进与卸载 */
function tinyPet(id: string): PetModule & { updates: number } {
  return {
    updates: 0,
    meta: { id, version: '1.0.0', apiVersion: API_VERSION, schemaVersion: 1, renderMode: 'canvas2d', defaultLocale: 'en', locales: { en: { 'pet.name': 'Tiny' } } },
    mount() {
      return undefined;
    },
    update(_dt, world) {
      this.updates++;
      world.emitState({ action: 'idle', expression: 'neutral', stance: 'grounded', x: 200, y: 300, safetyAck: world.safety.mode });
    },
    onInteraction() {
      return undefined;
    },
    hitTest() {
      return false;
    },
    getPaintBounds() {
      return { x: 180, y: 260, width: 40, height: 40 };
    },
    unmount() {
      return undefined;
    },
  };
}

describeRuntimeModulesConformance('官方默认底座（createDefaultModules）', { create: () => createDefaultModules(), requiresDom: true });

describe('createPawge：官方五域（实施计划 P3.8）', () => {
  it('挂载真实舞台、感知、沙箱、存储（IndexedDB）、漫游（Web Locks）与音频；单页即主权页，宠物正常步进；卸载零残留', async () => {
    const pet = tinyPet('tiny');
    const pawge = createPawge({ pet, shadowMode: 'open', storageNamespace: `sdk${String(Date.now())}` }, ENV);
    const errors: string[] = [];
    pawge.on('error', (e) => errors.push(e.code));
    await pawge.mount();
    expect(hosts()).toBe(1);
    const t0 = performance.now();
    while (!pawge.getStatus().presencePrimary && performance.now() - t0 < 2000) await new Promise((r) => setTimeout(r, 10));
    expect(pawge.getStatus().presencePrimary).toBe(true);
    const u0 = pet.updates;
    await new Promise((r) => setTimeout(r, 200));
    expect(pet.updates).toBeGreaterThan(u0);
    expect(pawge.getStatus().slots.map((s) => s.petId)).toEqual(['tiny']);
    await pawge.unmount();
    expect(hosts()).toBe(0);
    expect(errors).toEqual([]);
  });

  it('independent 模式不创建漫游后端；memory 存储不报回退', async () => {
    const pawge = createPawge({ pet: tinyPet('solo'), presenceMode: 'independent', storage: 'memory' }, ENV);
    const errors: string[] = [];
    pawge.on('error', (e) => errors.push(e.code));
    await pawge.mount();
    expect(pawge.getStatus().presencePrimary).toBe(true);
    await pawge.unmount();
    expect(errors).toEqual([]);
  });
});
