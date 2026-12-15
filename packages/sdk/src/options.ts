import type { PawgeOptions, PetInput } from '@pawge/contracts';
import type { KernelConfig } from '@pawge/core';
import { DEFAULT_STAGE_Z_INDEX, DOM_EFFECTS_POLICIES, SKILL_FREQUENCIES } from '@pawge/vocab';
import { composeChrome } from './chrome.js';
import type { HostEnv } from './env.js';

/** PawgeOptions 的默认值（蓝图 7.4） */
export interface OptionDefaults {
  readonly maxPets: number;
  readonly appPages: 'normal';
  readonly scale: number;
  readonly zIndex: number;
  readonly shadowMode: 'closed';
  readonly allowIframe: false;
  readonly domEffects: 'full';
  readonly presenceMode: 'roaming';
  readonly skillFrequency: 'normal';
  readonly muted: true;
  readonly storage: 'auto';
}

export const DEFAULTS: OptionDefaults = Object.freeze({
  maxPets: 4,
  appPages: 'normal',
  scale: 1,
  zIndex: DEFAULT_STAGE_Z_INDEX,
  shadowMode: 'closed',
  allowIframe: false,
  domEffects: 'full',
  presenceMode: 'roaming',
  skillFrequency: 'normal',
  muted: true,
  storage: 'auto',
} as const);

function oneOf<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** 把站长写的 PawgeOptions 解析为内核的确定配置；非法值一律回到默认值，不抛错 */
export function resolveOptions(options: PawgeOptions, env: HostEnv): KernelConfig {
  const pets: PetInput[] = [];
  if (options.pet !== undefined) pets.push(options.pet);
  if (options.pets) pets.push(...options.pets);
  const hk = options.hotkeys;
  const hotkeys = hk === false || hk === undefined ? null : { toggleVisible: hk.toggleVisible ?? null, openMenu: hk.openMenu ?? null };
  const ns = options.storageNamespace;
  return {
    pets,
    maxPets: Math.max(1, Math.floor(finite(options.maxPets, DEFAULTS.maxPets))),
    appPages: oneOf(options.appPages, ['normal', 'edge', 'hide'], DEFAULTS.appPages),
    locale: typeof options.locale === 'string' && options.locale !== '' ? options.locale : env.language ?? 'en',
    messages: options.messages ?? {},
    scale: Math.min(2, Math.max(0.5, finite(options.scale, DEFAULTS.scale))),
    zIndex: Math.round(finite(options.zIndex, DEFAULTS.zIndex)),
    shadowMode: oneOf(options.shadowMode, ['closed', 'open'], DEFAULTS.shadowMode),
    styleNonce: typeof options.styleNonce === 'string' && options.styleNonce !== '' ? options.styleNonce : null,
    domEffects: oneOf(options.domEffects, DOM_EFFECTS_POLICIES, DEFAULTS.domEffects),
    presenceMode: oneOf(options.presenceMode, ['roaming', 'independent'], DEFAULTS.presenceMode),
    skillFrequency: oneOf(options.skillFrequency, SKILL_FREQUENCIES, DEFAULTS.skillFrequency),
    hotkeys: hotkeys && (hotkeys.toggleVisible !== null || hotkeys.openMenu !== null) ? hotkeys : null,
    muted: typeof options.muted === 'boolean' ? options.muted : DEFAULTS.muted,
    storage: oneOf(options.storage, ['auto', 'indexeddb', 'localstorage', 'memory'], DEFAULTS.storage),
    storageNamespace: typeof ns === 'string' && ns !== '' ? ns : null,
    chrome: composeChrome(options.chrome),
    privacy: { pausePerception: options.privacy?.pausePerception === true, disabledDomains: options.privacy?.disabledDomains ?? [] },
    hostname: env.hostname,
    frame: env.frame,
    allowIframe: options.allowIframe === true,
    debug: options.debug === true,
  };
}
