/** 五维性格（蓝图 8.4 第 1 条），每维 ∈ [0.1, 1.0] */
export interface Personality {
  readonly curious: number;
  readonly playful: number;
  readonly studious: number;
  readonly social: number;
  readonly shy: number;
}

export const NEUTRAL_PERSONALITY: Personality = { curious: 0.5, playful: 0.5, studious: 0.5, social: 0.5, shy: 0.5 };

export function normalizePersonality(p: Partial<Personality> | undefined): Personality {
  const c = (v: number | undefined): number => Math.min(1, Math.max(0.1, v ?? 0.5));
  return { curious: c(p?.curious), playful: c(p?.playful), studious: c(p?.studious), social: c(p?.social), shy: c(p?.shy) };
}
