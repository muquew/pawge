/**
 * 同一标签页内整页跳转的接力记录（蓝图 6.2）：pagehide 时把位置比例、朝向、内驱与表情写进 sessionStorage，
 * 新页面挂载时读到 10s 内的有效记录就让宠物从同侧边缘续接，而不是重新出生。记录只含数值与短枚举，读后即删。
 */
import type { RoamingHandoffBundle, RoamingSlotHandoff } from '@pawge/contracts';
import { MAX_STRING } from '../sanitize.js';

export const SESSION_RELAY_KEY = 'pawge:v1:relay';
export const SESSION_RELAY_TTL_MS = 10_000;

function sessionStore(): Storage | null {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage;
  } catch {
    return null;
  }
}

const num = (v: unknown, lo: number, hi: number): number | null => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : null);
const short = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 && v.length <= MAX_STRING ? v : null);

/** 逐字段重建一份干净的交接记录；任何字段不合规就丢弃这一只 */
export function sanitizeSlot(raw: unknown): RoamingSlotHandoff | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const petId = short(r['petId']);
  const enterEdge = r['enterEdge'] === 'left' || r['enterEdge'] === 'right' ? r['enterEdge'] : null;
  const yRatio = num(r['yRatio'], 0.1, 0.95);
  const vxSign = r['vxSign'] === -1 || r['vxSign'] === 1 ? r['vxSign'] : null;
  if (petId === null || enterEdge === null || yRatio === null || vxSign === null) return null;
  let liveDrives: RoamingSlotHandoff['liveDrives'];
  const d = r['liveDrives'];
  if (typeof d === 'object' && d !== null) {
    const dd = d as Record<string, unknown>;
    const energy = num(dd['energy'], 0, 100);
    const mood = num(dd['mood'], 0, 100);
    const affinity = num(dd['affinity'], 0, 100);
    const curiosity = num(dd['curiosity'], 0, 100);
    if (energy !== null && mood !== null && affinity !== null && curiosity !== null) liveDrives = { energy, mood, affinity, curiosity };
  }
  const expression = short(r['expression']) ?? undefined;
  const annoyance = num(r['annoyance'], 0, 100);
  return { petId, enterEdge, yRatio, vxSign, liveDrives, expression, ...(annoyance !== null ? { annoyance } : {}) };
}

export function writeSessionRelay(bundle: RoamingHandoffBundle, store: Storage | null = sessionStore(), now: number = Date.now()): boolean {
  if (!store) return false;
  const slots = bundle.slots.map(sanitizeSlot).filter((s): s is RoamingSlotHandoff => s !== null);
  if (slots.length === 0) return false;
  try {
    store.setItem(SESSION_RELAY_KEY, JSON.stringify({ savedAt: now, slots }));
    return true;
  } catch {
    return false;
  }
}

/** 读取并删除接力记录；过期、畸形或不存在时返回 null */
export function takeSessionRelay(store: Storage | null = sessionStore(), now: number = Date.now()): RoamingHandoffBundle | null {
  if (!store) return null;
  let raw: string | null;
  try {
    raw = store.getItem(SESSION_RELAY_KEY);
    store.removeItem(SESSION_RELAY_KEY);
  } catch {
    return null;
  }
  if (raw === null || raw.length > 16_384) return null;
  try {
    const v = JSON.parse(raw) as { savedAt?: unknown; slots?: unknown };
    if (typeof v.savedAt !== 'number' || now - v.savedAt > SESSION_RELAY_TTL_MS || now < v.savedAt - 1000 || !Array.isArray(v.slots)) return null;
    const slots = v.slots.map(sanitizeSlot).filter((s): s is RoamingSlotHandoff => s !== null);
    return slots.length > 0 ? { emittedAt: v.savedAt, slots } : null;
  } catch {
    return null;
  }
}
