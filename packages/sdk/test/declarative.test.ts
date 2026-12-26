import type { PawgeInstance, PawgeOptions } from '@pawge/contracts';
import type { PawgeRuntimeModules } from '@pawge/contracts';
import { createStage } from '@pawge/stage';
import { createFakeRuntime } from '@pawge/testkit';
import { afterEach, describe, expect, it } from 'vitest';
import { definePawgeCompanion, type PawgeCompanionElement } from '../src/element.js';
import { acquirePawge, createPawgeWith, currentPawge, parsePetNames, readDeclarativeConfig, type HostEnv, type PawgeFactory } from '../src/index.js';
import { OFFICIAL_PET_NAMES } from '../src/cards.js';
import { declarativeOptions, isOfficialPetName, OFFICIAL_PETS, officialPets, withPetNames } from '../src/pets.js';
import { applyLiveOptions, liveOptionsKey } from '../src/shared.js';
import { pawge as pawgeAction } from '../src/svelte.js';

const ENV: HostEnv = { language: 'zh-CN', hostname: 'blog.example.test', frame: 'top' };

function realStageModules(): PawgeRuntimeModules {
  const rt = createFakeRuntime();
  return { ...rt.modules, createStage: (opts) => createStage(opts) };
}

const factory: PawgeFactory = (options) => createPawgeWith(realStageModules(), options, ENV);
const hosts = (): number => document.querySelectorAll('pawge-stage-host').length;
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

afterEach(async () => {
  for (let i = 0; i < 5 && currentPawge(); i++) await currentPawge()?.settled();
  for (const h of document.querySelectorAll('pawge-stage-host')) h.remove();
});

describe('声明式属性（蓝图 7.5）', () => {
  it('宠物名：逗号或空白分隔、去重、保序、小写', () => {
    expect(parsePetNames(' Bookmark, chameleon  bookmark ,')).toEqual(['bookmark', 'chameleon']);
    expect(parsePetNames(null)).toEqual([]);
  });

  it('属性映射到 PawgeOptions；布尔、数字、热键按约定解析，非法数字忽略', () => {
    const attrs: Record<string, string> = { pets: 'bookmark', locale: 'zh', scale: '1.5', 'max-pets': 'x', muted: 'false', debug: '', 'dom-effects': 'overlay-only', 'skill-frequency': 'calm', presence: 'independent', 'app-pages': 'edge', storage: 'memory', 'storage-namespace': 'blog', hotkeys: 'Alt+P,' };
    const { petNames, options } = readDeclarativeConfig((n) => attrs[n] ?? null);
    expect(petNames).toEqual(['bookmark']);
    expect(options).toEqual({ locale: 'zh', scale: 1.5, muted: false, debug: true, domEffects: 'overlay-only', skillFrequency: 'calm', presenceMode: 'independent', appPages: 'edge', storage: 'memory', storageNamespace: 'blog', hotkeys: { toggleVisible: 'Alt+P', openMenu: undefined } });
    expect(readDeclarativeConfig((n) => (n === 'hotkeys' ? ',' : null)).options).toEqual({ hotkeys: false });
  });

  it('官方宠物：认识的名字变成加载器，不认识的原样报告；代码给出的 pets 优先', () => {
    expect(Object.keys(OFFICIAL_PETS)).toEqual(OFFICIAL_PET_NAMES);
    const r = officialPets(['chameleon', 'dragon']);
    expect(r.pets).toEqual([OFFICIAL_PETS['chameleon']]);
    expect(r.unknown).toEqual(['dragon']);
    const mine = async (): Promise<never> => Promise.reject(new Error('unused'));
    expect(withPetNames({ pets: [mine] }, 'bookmark').pets).toEqual([mine]);
    expect(withPetNames(undefined, ['Bookmark']).pets).toEqual([OFFICIAL_PETS['bookmark']]);
    const d = declarativeOptions((n) => (n === 'pets' ? 'bookmark,nope' : null));
    expect(d.unknownPets).toEqual(['nope']);
    expect(d.options.pets).toEqual([OFFICIAL_PETS['bookmark']]);
  });
});

describe('页面级共享实例与引用计数（蓝图 7.5、7.6）', () => {
  it('多个取用者共用一个实例与一个舞台；最后一个归还才卸载，之后再取用按新选项重建', async () => {
    const a = acquirePawge({ scale: 1.2 }, factory);
    const b = acquirePawge({ scale: 0.5 }, factory);
    expect(b.instance).toBe(a.instance);
    await a.instance.settled();
    expect(hosts()).toBe(1);
    a.release();
    a.release();
    await a.instance.settled();
    expect(hosts()).toBe(1);
    b.release();
    await a.instance.settled();
    await tick();
    expect(hosts()).toBe(0);
    expect(currentPawge()).toBeNull();
    const c = acquirePawge({}, factory);
    expect(c.instance).not.toBe(a.instance);
    c.release();
    await c.instance.settled();
  });

  it('StrictMode 式“取用 → 归还 → 立即再取用”沿用同一实例，只有一个舞台', async () => {
    const first = acquirePawge({}, factory);
    first.release();
    const second = acquirePawge({}, factory);
    expect(second.instance).toBe(first.instance);
    await second.instance.settled();
    await tick();
    expect(hosts()).toBe(1);
    expect(currentPawge()).toBe(second.instance);
    second.release();
    await second.instance.settled();
  });
});

describe('<pawge-companion> 与 Svelte action', () => {
  it('元素连接即取用、断开即归还；两个元素共享一个舞台；重复注册无副作用', async () => {
    definePawgeCompanion('test-companion', factory);
    definePawgeCompanion('test-companion', factory);
    const one = document.createElement('test-companion') as PawgeCompanionElement;
    const two = document.createElement('test-companion') as PawgeCompanionElement;
    one.setAttribute('pets', 'dragon');
    const unknown: unknown[] = [];
    one.addEventListener('pawge-unknown-pets', (e) => unknown.push((e as CustomEvent).detail));
    expect(one.pawge).toBeNull();
    document.body.append(one, two);
    expect(one.hidden).toBe(true);
    expect(unknown).toEqual([['dragon']]);
    expect(one.pawge).not.toBeNull();
    expect(two.pawge).toBe(one.pawge);
    await one.pawge?.mount();
    expect(hosts()).toBe(1);
    one.remove();
    await tick();
    expect(hosts()).toBe(1);
    const inst = two.pawge;
    two.remove();
    expect(two.pawge).toBeNull();
    for (let i = 0; i < 3; i++) await tick();
    expect(hosts()).toBe(0);
    expect(inst).not.toBeNull();
  });

  it('Svelte action：挂上即取用，destroy 归还', async () => {
    const node = document.createElement('div');
    // 先用注入的工厂建好页面级实例，action 取用时沿用它（不会在 happy-dom 里创建真实底座）
    const holder = acquirePawge({}, factory);
    const ready: unknown[] = [];
    const action = pawgeAction(node, { pets: 'bookmark', onReady: (p) => ready.push(p) });
    expect(ready).toEqual([holder.instance]);
    expect(holder.instance.refCount).toBe(2);
    action.destroy();
    action.destroy();
    expect(holder.instance.refCount).toBe(1);
    holder.release();
    await holder.instance.settled();
  });
});

describe('Live options follow the framework props', () => {
  it('applyLiveOptions calls only the setters for options that are set; the key changes only with them', async () => {
    const calls: string[] = [];
    const fake = {
      setMuted: (v: boolean) => calls.push(`muted:${String(v)}`),
      setDomEffects: (v: string) => calls.push(`dom:${v}`),
      setScale: (v: number) => calls.push(`scale:${String(v)}`),
      setSkillFrequency: (v: string) => calls.push(`freq:${v}`),
      setLocale: (v: string) => {
        calls.push(`locale:${v}`);
        return Promise.resolve();
      },
    } as unknown as PawgeInstance;
    applyLiveOptions(fake, { muted: false, domEffects: 'overlay-only' });
    applyLiveOptions(fake, undefined);
    applyLiveOptions(fake, { locale: 'zh', scale: 1.5 });
    await Promise.resolve();
    expect(calls).toEqual(['muted:false', 'dom:overlay-only', 'scale:1.5', 'locale:zh']);
    expect(liveOptionsKey({ muted: true })).not.toBe(liveOptionsKey({ muted: false }));
    const withPets: PawgeOptions = { muted: true, pets: [] };
    expect(liveOptionsKey(withPets)).toBe(liveOptionsKey({ muted: true }));
  });

  it('isOfficialPetName narrows to the official names', () => {
    expect(['bookmark', 'chameleon', 'dragon', 'toString'].filter(isOfficialPetName)).toEqual(['bookmark', 'chameleon']);
  });
});
