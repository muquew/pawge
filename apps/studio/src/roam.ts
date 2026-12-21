/**
 * 跨标签页漫游演示页（蓝图 6.2、实施计划 P3.8）：用正式 createPawge（官方五域）挂一只换上 kit-motion 与 kit-brain 的 dummy-box。
 * 端到端用例同时打开两个本页，验证离场、入场、非主权停放与同标签页整页跳转接力。
 */
import type { PawgeEventMap, PetModule } from '@pawge/contracts';
import { createLifeMind } from '@pawge/kit-brain';
import { createMotionLocomotion } from '@pawge/kit-motion';
import { createModularPet } from '@pawge/kit-skills';
import { DUMMY_CHARACTER, DUMMY_CONFIG, DUMMY_PERSONALITY } from '@pawge/pet-dummy-box';
import { createPawge, type PawgeSdkInstance } from '@pawge/sdk';
import { faultable, type FaultablePet } from './runtime.js';
import './roam.css';

declare global {
  interface Window {
    /** 端到端用例入口（只在 Studio 中存在） */
    __pawgeRoam?: {
      readonly pawge: PawgeSdkInstance;
      /** 本页的宠物：用例用 dropAt 把它放到想要的位置（拎起再松手） */
      readonly pet: FaultablePet;
      readonly presence: Array<PawgeEventMap['presence']>;
      readonly ready: Promise<void>;
    };
  }
}

function roamingPet(): PetModule {
  return createModularPet({
    ...DUMMY_CONFIG,
    createLocomotion: () => createMotionLocomotion({ heightPx: DUMMY_CHARACTER.heightPx }),
    createMind: () => createLifeMind({ personality: DUMMY_PERSONALITY, schedule: 'balanced', heightPx: DUMMY_CHARACTER.heightPx }),
  });
}

function start(): void {
  const params = new URLSearchParams(location.search);
  const pet = faultable(roamingPet());
  const pawge = createPawge({
    pet,
    shadowMode: 'open',
    muted: true,
    storageNamespace: params.get('ns') ?? 'studio-roam',
    hotkeys: { openMenu: 'Alt+Shift+M' },
  });
  const presence: Array<PawgeEventMap['presence']> = [];
  const out = document.getElementById('roam-state');
  const show = (primary: boolean): void => {
    if (out) out.textContent = primary ? '宠物在这里' : '宠物在别的标签页';
  };
  pawge.on('presence', (e) => {
    presence.push(e);
    show(e.primary);
  });
  const ready = pawge.mount().then(() => {
    show(pawge.getStatus().presencePrimary);
  });
  window.__pawgeRoam = { pawge, pet, presence, ready };
}

start();
