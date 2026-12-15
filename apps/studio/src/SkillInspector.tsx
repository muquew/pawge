import type { DomEffectsPolicy, EntityId } from '@pawge/contracts';
import type { JSX } from 'react';
import { useEffect, useState } from 'react';
import { runChaos, type ChaosStats } from './chaos.js';
import type { StudioRuntime } from './runtime.js';

const POLICIES: ReadonlyArray<DomEffectsPolicy> = ['full', 'composite-only', 'overlay-only', 'off'];

/**
 * 技能与互动检视台（蓝图 9.2 第 4 条）：任意技能 × 任意目标 × 任意 domEffects 档位一键施放，
 * 降级链逐级演示（full → composite-only → overlay-only → off），选目标模式与键盘选目标走查；
 * 混沌注入器（第 5 条）一键并发打扰。
 */
export function SkillInspector({ runtime }: { readonly runtime: StudioRuntime }): JSX.Element {
  const slotId = [...runtime.pets.keys()][0] ?? null;
  const pet = slotId === null ? undefined : runtime.pets.get(slotId);
  const skills = pet?.getSkills?.() ?? [];
  const [skillId, setSkillId] = useState(skills[0]?.id ?? '');
  const [target, setTarget] = useState<EntityId | ''>('');
  const [policy, setPolicy] = useState<DomEffectsPolicy>('full');
  const [chain, setChain] = useState<string[]>([]);
  const [chaos, setChaos] = useState<ChaosStats | null>(null);
  const [, refresh] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => refresh((n) => n + 1), 500);
    return () => window.clearInterval(id);
  }, []);
  if (slotId === null || !pet) return <p>先加一只宠物。</p>;
  const cands = skillId === '' ? [] : (pet.getTargetCandidates?.(skillId) ?? []);
  const states = pet.getSkillStates?.() ?? [];
  const last = runtime.skillLog.at(-1);

  const applyPolicy = (p: DomEffectsPolicy): void => {
    setPolicy(p);
    runtime.setPolicy(p);
  };
  const cast = (): void => {
    runtime.castSkill(slotId, skillId, target === '' ? null : target);
  };
  const demoChain = async (): Promise<void> => {
    const out: string[] = [];
    for (const p of POLICIES) {
      runtime.setPolicy(p);
      const end = runtime.nextSkillEnd(slotId, 12_000, skillId);
      const ok = runtime.castSkill(slotId, skillId, target === '' ? null : target);
      const r = ok ? await end : null;
      out.push(`${p}: ${ok ? (r?.stage ?? '超时') : '被拒'}`);
      setChain([...out]);
    }
    runtime.setPolicy(policy);
  };

  return (
    <>
      <section>
        <h3>技能检视</h3>
        <div className="skill-row">
          <select id="studio-skill" value={skillId} onChange={(e) => setSkillId(e.target.value)} aria-label="技能">
            {skills.map((s) => {
              const st = states.find((x) => x.id === s.id);
              return (
                <option key={s.id} value={s.id}>
                  {s.id} · {s.maxTier}
                  {st && !st.ready ? `（${st.cooldownRemainingSec > 0 ? `冷却 ${st.cooldownRemainingSec.toFixed(0)}s` : '不可用'}）` : ''}
                  {st?.degradedTo ? ` → ${st.degradedTo}` : ''}
                </option>
              );
            })}
          </select>
        </div>
        <div className="skill-row">
          <select id="studio-target" value={target} onChange={(e) => setTarget(e.target.value as EntityId | '')} aria-label="目标">
            <option value="">宠物自选</option>
            {cands.map((c) => (
              <option key={c.id} value={c.id} disabled={c.ok !== true}>
                {c.id}
                {c.ok === true ? '' : `（${c.ok.reasonKey}）`}
              </option>
            ))}
          </select>
        </div>
        <div className="skill-row">
          <select id="studio-policy" value={policy} onChange={(e) => applyPolicy(e.target.value as DomEffectsPolicy)} aria-label="效果深度">
            {POLICIES.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
          <button type="button" id="studio-cast" onClick={cast}>
            施放
          </button>
          <button type="button" id="studio-chain" onClick={() => void demoChain()}>
            降级链
          </button>
          <button type="button" id="studio-walk" onClick={() => void runtime.walkTarget(slotId, skillId)}>
            选目标走查
          </button>
        </div>
        {chain.length > 0 && (
          <ol className="chain">
            {chain.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ol>
        )}
        <p>
          最近：{last ? `${last.skillId} ${last.stage}` : '—'} · 活跃租约 {runtime.sandbox()?.activeLeaseCount ?? 0}
        </p>
      </section>
      <section>
        <h3>混沌注入器</h3>
        <button
          type="button"
          id="studio-chaos"
          onClick={() => {
            void runChaos(runtime, { runs: 20, slotId, faultEvery: 7, onProgress: setChaos }).then(setChaos);
          }}
        >
          连续 20 次深度技能 + 打扰
        </button>
        {chaos && (
          <p id="studio-chaos-stats">
            {chaos.runs} 次 · 完成 {chaos.completed} · 中止 {chaos.aborted} · 复制 {chaos.copies}（不符 {chaos.copyMismatches}）· 报错 {chaos.frameworkErrors.length} · 自检 {chaos.sandboxIssues.length}
          </p>
        )}
      </section>
    </>
  );
}
