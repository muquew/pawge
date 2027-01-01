import type { CharacterSpec, PetMeta, PetVoice } from '@pawge/contracts';
import { ACTION_POSES, API_VERSION, CONTACT_MARKERS, CORE_EXPRESSIONS, CORE_POSES } from '@pawge/vocab';
import { SHEEPDOG_LOCALES } from './locales.js';

/** Its own poses: lying with its head up, waking with a long stretch, cuddling down under your hand */
export const SHEEPDOG_PRIVATE_POSES = ['x-rest', 'x-wake', 'x-snuggle'] as const;

/** How big it is drawn around its feet, in heightPx: longer than it is tall, and the fringe flies up when it is surprised */
export const SHEEPDOG_PAINT_BOX = { above: 1.05, halfWidth: 0.68 } as const;

/**
 * Sheepdog character spec: heightPx 60 (ground to the top of its head), about 80 px from nose to tail.
 * The body is a 3D model made from the dog in Blender Studio's game DOGWALK (CC BY 4.0, art/CREDITS.md).
 */
export const SHEEPDOG_CHARACTER: CharacterSpec = {
  id: 'sheepdog',
  heightPx: 60,
  footAnchor: 'bottomCenter',
  palette: { base: '#E7D6B8', accent: '#D0559B', outline: '#2B1E1B', shade: '#3A2A26' },
  poses: [...CORE_POSES, ...ACTION_POSES, ...SHEEPDOG_PRIVATE_POSES],
  expressions: [...CORE_EXPRESSIONS],
  markers: CONTACT_MARKERS,
  fallback: {
    'x-rest': 'lie',
    'x-wake': 'stretch',
    stretch: 'idle',
    look: 'idle',
    wave: 'idle',
    cheer: 'idle',
    'x-snuggle': 'idle',
    // it has no hands and doesn't climb: whatever it has no clip for, it does standing
    climb: 'jump',
    hang: 'dragged',
    read: 'sit',
    shrug: 'idle',
    windup: 'idle',
    stomp: 'idle',
    press: 'idle',
    push: 'idle',
    pull: 'idle',
    grab: 'idle',
    carry: 'walk',
    toss: 'idle',
    catch: 'idle',
    kick: 'idle',
    lick: 'idle',
  },
  variants: [{ id: 'shaggy', nameKey: 'variant.shaggy', renderMode: 'webgl2' }],
  defaultVariant: 'shaggy',
};

/** Easy-going: likes company, doesn't look for trouble */
export const SHEEPDOG_PERSONALITY: Readonly<Record<'curious' | 'playful' | 'studious' | 'social' | 'shy', number>> = { curious: 0.45, playful: 0.3, studious: 0.3, social: 0.6, shy: 0.2 };

/** Low and soft */
export const SHEEPDOG_VOICE: PetVoice = { pitch: 0.72, brightness: 0.4 };

/** Where it likes to lie down: by something to read or look at, not on buttons */
export const SHEEPDOG_INTERESTS = { text: 1.15, heading: 1.1, media: 1.2, control: 0.7, code: 0.9, edge: 1 } as const;

export const SHEEPDOG_META: PetMeta = {
  id: 'sheepdog',
  version: '1.0.0',
  apiVersion: API_VERSION,
  schemaVersion: 1,
  renderMode: 'webgl2',
  defaultLocale: 'zh',
  locales: SHEEPDOG_LOCALES,
};
