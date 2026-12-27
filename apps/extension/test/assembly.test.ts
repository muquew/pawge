import { createStage, HANDSHAKE_EVENT as STAGE_HANDSHAKE, STAGE_ORIGIN_ATTR as STAGE_ATTR } from '@pawge/stage';
import { writeSessionRelay } from '@pawge/storage';
import { describeRuntimeModulesConformance, NOOP_CHROME, NOOP_HOOKS } from '@pawge/testkit';
import { STAGE_HOST_TAG as VOCAB_TAG } from '@pawge/vocab';
import { afterEach, describe, expect, it } from 'vitest';
import { askExistingStage, hasExistingStage, HANDSHAKE_EVENT, metaOff, STAGE_HOST_TAG, STAGE_ORIGIN_ATTR } from '../src/content/page.js';
import { createExtensionModules } from '../src/runtime/modules.js';
import { fakeStorageArea } from './fakes.js';

const link = { request: () => undefined };

describeRuntimeModulesConformance('扩展组装根', {
  create: () => createExtensionModules({ storageArea: fakeStorageArea(), link, primary: () => true, enterBundle: null }),
  requiresDom: true,
});

afterEach(() => {
  document.querySelectorAll(VOCAB_TAG).forEach((el) => {
    el.remove();
  });
  document.head.querySelectorAll('meta').forEach((el) => {
    el.remove();
  });
});

const stageOpts = { zIndex: 1, shadowMode: 'open', styleNonce: null, chrome: NOOP_CHROME, hooks: NOOP_HOOKS, hotkeys: null } as const;

describe('扩展组装根（蓝图 6.1、6.2、7.6）', () => {
  it('引导脚本的握手常量与舞台包、词表一致', () => {
    expect(HANDSHAKE_EVENT).toBe(STAGE_HANDSHAKE);
    expect(STAGE_HOST_TAG).toBe(VOCAB_TAG);
    expect(STAGE_ORIGIN_ATTR).toBe(STAGE_ATTR);
  });

  it('存储后端为扩展存储；漫游后端由后台调度且只有主权页写宠物状态', async () => {
    const area = fakeStorageArea();
    const m = createExtensionModules({ storageArea: area, link, primary: () => false, enterBundle: null });
    const backend = m.createStorageBackend('auto', null);
    expect(backend.kind).toBe('extension');
    const presence = m.createPresence('roaming');
    expect(presence?.isPrimaryActive).toBe(false);
    expect(m.createPresence('independent')).toBeNull();
    const store = m.createStorage(backend).scoped('bookmark', 1, null);
    m.createPresence('roaming');
    await store.writeState({ energy: 1 });
    expect([...area.data.keys()].filter((k) => k.includes(':state'))).toEqual([]);
    m.presence()?.grant(null);
    await store.writeState({ energy: 2 });
    expect(await store.readState()).toEqual({ energy: 2 });
  });

  it('随主权到达的交接包经 sessionRelay.take 交出一次', () => {
    const bundle = { emittedAt: 1, slots: [{ petId: 'bookmark', enterEdge: 'left' as const, yRatio: 0.5, vxSign: 1 as const }] };
    const m = createExtensionModules({ storageArea: fakeStorageArea(), link, primary: () => true, enterBundle: bundle });
    expect(m.sessionRelay?.take()?.slots[0]?.petId).toBe('bookmark');
    expect(m.sessionRelay?.take()).toBeNull();
  });

  it('离开网页时留的小条：之后记忆又写过的，只接着用位置，不把旧的亲密度带回来', () => {
    const drives = { energy: 70, mood: 60, affinity: 87, curiosity: 40 };
    const bundle = { emittedAt: 0, slots: [{ petId: 'bookmark', enterEdge: 'left' as const, yRatio: 0.5, vxSign: 1 as const, liveDrives: drives }] };
    const back = (savedAt: number): unknown => {
      writeSessionRelay(bundle);
      const m = createExtensionModules({ storageArea: fakeStorageArea(), link, primary: () => true, enterBundle: null, savedAt: new Map([['bookmark', savedAt]]) });
      return m.sessionRelay?.take()?.slots[0];
    };
    expect(back(Date.now() - 5000)).toMatchObject({ yRatio: 0.5, liveDrives: drives });
    expect(back(Date.now() + 5)).toMatchObject({ yRatio: 0.5, liveDrives: undefined });
  });

  it('舞台以扩展身份挂载：引导脚本不把它当站长舞台；站长舞台挂载时请它让位', () => {
    const m = createExtensionModules({ storageArea: fakeStorageArea(), link, primary: () => true, enterBundle: null });
    const ext = m.createStage(stageOpts);
    expect(document.querySelector(VOCAB_TAG)?.getAttribute(STAGE_ATTR)).toBe('extension');
    expect(hasExistingStage(document)).toBe(false);
    const off = (e: Event): void => {
      if ((e as CustomEvent<string>).detail.includes('evict')) m.stage()?.dispose();
    };
    document.addEventListener(HANDSHAKE_EVENT, off);
    const site = createStage(stageOpts, { window });
    document.removeEventListener(HANDSHAKE_EVENT, off);
    expect(hasExistingStage(document)).toBe(true);
    ext.dispose();
    site.dispose();
  });

  it('握手：站长舞台答复版本与能力（1.0 不接收访客宠物）；meta off 识别', async () => {
    const site = createStage(stageOpts, { window });
    expect(await askExistingStage(document, 200)).toEqual({ apiVersion: 1, guestPets: false });
    site.dispose();
    expect(await askExistingStage(document, 30)).toBeNull();
    expect(metaOff(document)).toBe(false);
    const meta = document.createElement('meta');
    meta.name = 'pawge';
    meta.content = ' OFF ';
    document.head.append(meta);
    expect(metaOff(document)).toBe(true);
  });
});
