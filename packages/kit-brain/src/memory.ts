import type { PlatformSemantic } from '@pawge/contracts';
import { INITIAL_DRIVES, type AffinityLedger, type Drives } from './drives.js';

/**
 * 大脑记忆（落盘到宠物作用域，蓝图 6.1）：只有脱敏数值与宠物种类 id，
 * 不含任何页面文字、URL、元素 id（EntityId 不跨页，不落盘），满足 11.3 隐私承诺。
 */
export interface MindMemoryV1 {
  readonly v: 1;
  readonly drives: Readonly<Drives>;
  readonly affinityPeak: number;
  readonly lastInteractionMs: number;
  readonly decayedDays: number;
  readonly lastSeenMs: number;
  /** 长期到访过的语义计数，用来学出“最喜欢的语义”（×1.25） */
  readonly semanticCounts: Readonly<Partial<Record<PlatformSemantic, number>>>;
  /** 见过的同伴宠物种类 → 上次相遇时刻，最多 16 条 */
  readonly peers: Readonly<Record<string, number>>;
  /** 久别重逢的次数 */
  readonly reunions: number;
}

const SEMANTICS: ReadonlyArray<PlatformSemantic> = ['text', 'heading', 'code', 'media', 'control', 'edge'];
export const MAX_REMEMBERED_PEERS = 16;

function num(v: unknown, lo: number, hi: number): number | null {
  return typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? v : null;
}

/** 校验并规范化一份记忆；任何字段不合法都视为整份无效（返回 null），由调用方按初次见面处理 */
export function parseMemory(raw: unknown): MindMemoryV1 | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const o = raw as Record<string, unknown>;
  if (o['v'] !== 1) return null;
  const d = o['drives'];
  if (typeof d !== 'object' || d === null) return null;
  const dr = d as Record<string, unknown>;
  const energy = num(dr['energy'], 0, 100);
  const mood = num(dr['mood'], 0, 100);
  const affinity = num(dr['affinity'], 0, 100);
  const curiosity = num(dr['curiosity'], 0, 100);
  const affinityPeak = num(o['affinityPeak'], 0, 100);
  const lastInteractionMs = num(o['lastInteractionMs'], 0, Number.MAX_SAFE_INTEGER);
  const decayedDays = num(o['decayedDays'], 0, 1e6);
  const lastSeenMs = num(o['lastSeenMs'], 0, Number.MAX_SAFE_INTEGER);
  const reunions = num(o['reunions'], 0, 1e9);
  if (energy === null || mood === null || affinity === null || curiosity === null || affinityPeak === null || lastInteractionMs === null || decayedDays === null || lastSeenMs === null || reunions === null) return null;
  const sc: Partial<Record<PlatformSemantic, number>> = {};
  const rawSc = o['semanticCounts'];
  if (typeof rawSc === 'object' && rawSc !== null) {
    for (const k of SEMANTICS) {
      const n = num((rawSc as Record<string, unknown>)[k], 0, 1e9);
      if (n !== null) sc[k] = n;
    }
  }
  const peers: Record<string, number> = {};
  const rawPeers = o['peers'];
  if (typeof rawPeers === 'object' && rawPeers !== null) {
    for (const [k, v] of Object.entries(rawPeers as Record<string, unknown>).slice(0, MAX_REMEMBERED_PEERS)) {
      const n = num(v, 0, Number.MAX_SAFE_INTEGER);
      if (n !== null && /^[a-z][a-z0-9-]{0,63}$/.test(k)) peers[k] = n;
    }
  }
  return { v: 1, drives: { energy, mood, affinity, curiosity }, affinityPeak: Math.max(affinityPeak, affinity), lastInteractionMs, decayedDays, lastSeenMs, semanticCounts: sc, peers, reunions };
}

export function freshLedger(nowMs: number): AffinityLedger {
  return { peak: INITIAL_DRIVES.affinity, lastInteractionMs: nowMs, decayedDays: 0 };
}

export function favoriteOf(counts: Readonly<Partial<Record<PlatformSemantic, number>>>): PlatformSemantic | null {
  let best: PlatformSemantic | null = null;
  let bestN = 4; // 至少到访 5 次才算“喜欢”
  for (const k of SEMANTICS) {
    if (k === 'edge') continue;
    const n = counts[k] ?? 0;
    if (n > bestN) {
      bestN = n;
      best = k;
    }
  }
  return best;
}
