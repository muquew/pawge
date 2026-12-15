import type { CharacterSpec, PetMeta } from '@pawge/contracts';
import { ACTION_POSES, API_VERSION, CONTACT_MARKERS, CORE_EXPRESSIONS, CORE_POSES } from '@pawge/vocab';
import { LOCALES } from './locales.js';

/** 灰盒的角色规格（蓝图 2.5.1：无个性，所有参数取中值，heightPx 72） */
export const DUMMY_CHARACTER: CharacterSpec = {
  id: 'dummy-box',
  heightPx: 72,
  footAnchor: 'bottomCenter',
  palette: { base: '#9aa3ad', accent: '#f2b84b', outline: '#5b6470', shade: '#7b848e' },
  poses: [...CORE_POSES, ...ACTION_POSES],
  expressions: CORE_EXPRESSIONS,
  markers: CONTACT_MARKERS,
  fallback: {},
  variants: [{ id: 'box', nameKey: 'variant.box', renderMode: 'canvas2d' }],
  defaultVariant: 'box',
};

/** 灰盒性格五维（蓝图 2.5.1） */
export const DUMMY_PERSONALITY: Readonly<Record<'curious' | 'playful' | 'studious' | 'social' | 'shy', number>> = { curious: 0.5, playful: 0.5, studious: 0.5, social: 0.5, shy: 0.5 };

export const DUMMY_META: PetMeta = {
  id: 'dummy-box',
  version: '0.0.0',
  apiVersion: API_VERSION,
  schemaVersion: 1,
  renderMode: 'canvas2d',
  defaultLocale: 'en',
  locales: LOCALES,
};
