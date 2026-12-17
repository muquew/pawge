/**
 * 站点上的宠物：全站每一页都是 Pawge 的真实宿主（蓝图 9.5）。
 * 访客在首页控制栏里的选择（宠物、美术方案、效果深度、静音）存在本机 localStorage，换页后沿用；
 * 同源多个标签页之间由 Web Locks 漫游，宠物同一时刻只在一个标签页。
 */
import type { DomEffectsPolicy } from '@pawge/contracts';
import { createPawge, type PawgeSdkInstance } from '@pawge/sdk';
import { OFFICIAL_PETS } from '@pawge/sdk/pets';

export const SITE_PET_NAMES = ['bookmark', 'chameleon'] as const;
export type SitePetName = (typeof SITE_PET_NAMES)[number];

export interface SitePrefs {
  readonly pets: ReadonlyArray<SitePetName>;
  readonly variants: Readonly<Partial<Record<SitePetName, string>>>;
  readonly domEffects: DomEffectsPolicy;
  readonly muted: boolean;
}

const PREFS_KEY = 'pawge-site:prefs';
const POLICIES: ReadonlyArray<DomEffectsPolicy> = ['full', 'composite-only', 'overlay-only', 'off'];

function isPetName(v: unknown): v is SitePetName {
  return typeof v === 'string' && (SITE_PET_NAMES as readonly string[]).includes(v);
}

export function readPrefs(pagePets: ReadonlyArray<SitePetName>): SitePrefs {
  const fallback: SitePrefs = { pets: pagePets, variants: {}, domEffects: 'full', muted: true };
  let raw: unknown;
  try {
    raw = JSON.parse(localStorage.getItem(PREFS_KEY) ?? 'null');
  } catch {
    return fallback;
  }
  if (typeof raw !== 'object' || raw === null) return fallback;
  const r = raw as Record<string, unknown>;
  const pets = Array.isArray(r['pets']) ? [...new Set((r['pets'] as unknown[]).filter(isPetName))] : null;
  const variants: Partial<Record<SitePetName, string>> = {};
  if (typeof r['variants'] === 'object' && r['variants'] !== null) {
    for (const [k, v] of Object.entries(r['variants'])) if (isPetName(k) && typeof v === 'string' && /^[a-z0-9-]{1,32}$/.test(v)) variants[k] = v;
  }
  return {
    pets: pets && pets.length > 0 ? pets : pagePets,
    variants,
    domEffects: POLICIES.includes(r['domEffects'] as DomEffectsPolicy) ? (r['domEffects'] as DomEffectsPolicy) : 'full',
    muted: typeof r['muted'] === 'boolean' ? r['muted'] : true,
  };
}

export function writePrefs(prefs: SitePrefs): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // 存储被禁用：本次会话照常生效
  }
}

let instance: PawgeSdkInstance | null = null;
let ready: Promise<PawgeSdkInstance> | null = null;

/** 页面上的宠物实例（尚未开始时返回 null） */
export function sitePawge(): Promise<PawgeSdkInstance> | null {
  return ready;
}

/**
 * 等宠物就位：页面脚本与布局脚本的执行先后不作保证，尚未开始时等 `pawge-site:start`。
 * 本页不放宠物时永不兑现。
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

/** 按当前偏好把每只宠物切到选定的美术方案 */
export async function applyVariants(inst: PawgeSdkInstance, prefs: SitePrefs): Promise<void> {
  for (const slot of inst.getStatus().slots) {
    const want = prefs.variants[slot.petId as SitePetName];
    if (want && want !== slot.variant && slot.variants.includes(want)) await inst.setVariant(slot.slotId, want).catch(() => undefined);
  }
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
      void applyVariants(inst, prefs).then(() => {
        resolve(inst);
      });
    });
  });
  void inst.mount();
  document.dispatchEvent(new CustomEvent('pawge-site:start'));
}

/** 测试与调试：当前实例（不经 window 暴露） */
export function currentSitePawge(): PawgeSdkInstance | null {
  return instance;
}
