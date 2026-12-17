import type { CharacterSpec, PetMeta } from '@pawge/contracts';
import { ACTION_POSES, API_VERSION, CONTACT_MARKERS, CORE_EXPRESSIONS, CORE_POSES } from '@pawge/vocab';
import { LOCALES } from './locales.js';

/** 角色规格：先用灰盒的中值，定下角色后逐项改 */
export const __PET_CONST___CHARACTER: CharacterSpec = {
  id: '__PET_ID__',
  heightPx: 72,
  footAnchor: 'bottomCenter',
  palette: { base: '#9aa3ad', accent: '#f2b84b', outline: '#5b6470', shade: '#7b848e' },
  poses: [...CORE_POSES, ...ACTION_POSES],
  expressions: CORE_EXPRESSIONS,
  markers: CONTACT_MARKERS,
  fallback: {},
  variants: [{ id: 'gray', nameKey: 'variant.gray', renderMode: 'canvas2d' }],
  defaultVariant: 'gray',
};

/** 性格五维（0–1）：决定大脑偏爱做什么 */
export const __PET_CONST___PERSONALITY: Readonly<Record<'curious' | 'playful' | 'studious' | 'social' | 'shy', number>> = {
  curious: 0.5,
  playful: 0.5,
  studious: 0.5,
  social: 0.5,
  shy: 0.5,
};

export const __PET_CONST___META: PetMeta = {
  id: '__PET_ID__',
  version: '0.1.0',
  apiVersion: API_VERSION,
  schemaVersion: 1,
  renderMode: 'canvas2d',
  defaultLocale: 'en',
  locales: LOCALES,
};
