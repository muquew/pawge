/**
 * The site's pets: every page is a real Pawge host (blueprint 9.5).
 * The visitor's settings from the home page (which pets, how much they may touch the page, mute) are kept in
 * localStorage and carried across pages; tabs of the same origin share the pets through Web Locks roaming.
 */
import type { DomEffectsPolicy } from '@pawge/contracts';
import { createPawge, type PawgeSdkInstance } from '@pawge/sdk';
import { OFFICIAL_PETS } from '@pawge/sdk/pets';

export const SITE_PET_NAMES = ['bookmark', 'chameleon'] as const;
export type SitePetName = (typeof SITE_PET_NAMES)[number];

export interface SitePrefs {
  readonly pets: ReadonlyArray<SitePetName>;
  readonly domEffects: DomEffectsPolicy;
  readonly muted: boolean;
}

const PREFS_KEY = 'pawge-site:prefs';
const POLICIES: ReadonlyArray<DomEffectsPolicy> = ['full', 'composite-only', 'overlay-only', 'off'];

function isPetName(v: unknown): v is SitePetName {
  return typeof v === 'string' && (SITE_PET_NAMES as readonly string[]).includes(v);
}

export function readPrefs(pagePets: ReadonlyArray<SitePetName>): SitePrefs {
  const fallback: SitePrefs = { pets: pagePets, domEffects: 'full', muted: true };
  let raw: unknown;
  try {
    raw = JSON.parse(localStorage.getItem(PREFS_KEY) ?? 'null');
  } catch {
    return fallback;
  }
  if (typeof raw !== 'object' || raw === null) return fallback;
  const r = raw as Record<string, unknown>;
  const pets = Array.isArray(r['pets']) ? [...new Set((r['pets'] as unknown[]).filter(isPetName))] : null;
  return {
    pets: pets && pets.length > 0 ? pets : pagePets,
    domEffects: POLICIES.includes(r['domEffects'] as DomEffectsPolicy) ? (r['domEffects'] as DomEffectsPolicy) : 'full',
    muted: typeof r['muted'] === 'boolean' ? r['muted'] : true,
  };
}

export function writePrefs(prefs: SitePrefs): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Storage is disabled: the settings still apply for this visit
  }
}

let instance: PawgeSdkInstance | null = null;
let ready: Promise<PawgeSdkInstance> | null = null;

/** The page's Pawge instance, once started (null before that) */
export function sitePawge(): Promise<PawgeSdkInstance> | null {
  return ready;
}

/**
 * Resolves once the pets are ready. Page and layout scripts run in no guaranteed order, so this waits for
 * `pawge-site:start` if needed. Never resolves on a page without pets.
 */
export function whenSitePawge(): Promise<PawgeSdkInstance> {
  if (ready) return ready;
  return new Promise((resolve) => {
    document.addEventListener(
      'pawge-site:start',
      () => {
        if (ready) void ready.then(resolve);
      },
      { once: true },
    );
  });
}

export function startSitePets(): void {
  const body = document.body;
  const listed = (body.dataset['pets'] ?? '').split(',').map((s) => s.trim()).filter(isPetName);
  if (listed.length === 0) return;
  const stored = readPrefs(listed);
  const prefs: SitePrefs = body.hasAttribute('data-pets-locked') ? { ...stored, pets: listed } : stored;
  const inst = createPawge({
    pets: prefs.pets.map((n) => OFFICIAL_PETS[n]).filter((p) => p !== undefined),
    locale: body.dataset['lang'] ?? 'en',
    domEffects: prefs.domEffects,
    muted: prefs.muted,
  });
  instance = inst;
  ready = new Promise((resolve) => {
    const off = inst.on('ready', () => {
      off();
      resolve(inst);
    });
  });
  void inst.mount();
  document.dispatchEvent(new CustomEvent('pawge-site:start'));
}

/** For tests and debugging: the current instance (never exposed on window) */
export function currentSitePawge(): PawgeSdkInstance | null {
  return instance;
}
