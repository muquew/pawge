import type { DomEffectsPolicy, EffectTier, EntityId } from '@pawge/contracts';
import type { JSX } from 'react';
import { useEffect, useState } from 'react';
import { runChaos, type ChaosStats } from './chaos.js';
import { lastSkillLine, petName, reasonText, skillName, STAGE_ZH } from './labels.js';
import { Section } from './panel-ui.js';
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
  const [picked, setSkillId] = useState('');
  const skillId = skills.some((s) => s.id === picked) ? picked : (skills[0]?.id ?? '');
  const [target, setTarget] = useState<EntityId | ''>('');
  const [policy, setPolicy] = useState<DomEffectsPolicy>('full');
  const [chain, setChain] = useState<string[]>([]);
  const [chaos, setChaos] = useState<ChaosStats | null>(null);
  const [, refresh] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => refresh((n) => n + 1), 500);
    return () => window.clearInterval(id);
  }, []);
  if (slotId === null || !pet) {
    return (
      <Section title="技能">
        <p className="sp-empty">先请一只宠物上台。</p>
      </Section>
    );
  }
  if (skills.length === 0) {
    return (
      <Section title="技能" aside={<span className="sp-count">{petName(pet.meta.id, pet)}</span>}>
        <p className="sp-empty">{petName(pet.meta.id, pet)}没有技能，只是安静陪着你。</p>
      </Section>
    );
  }
  const cands = skillId === '' ? [] : (pet.getTargetCandidates?.(skillId) ?? []);
  const states = pet.getSkillStates?.() ?? [];
  // 只播报正在检视的这只宠物（标题旁写着它的名字），另一只宠物自己放的技能不混进来
  const last = runtime.skillLog.findLast((e) => e.slotId === slotId);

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
      const end = runtime.nextSkillEnd(slotId, 25_000, skillId);
      const ok = runtime.castSkill(slotId, skillId, target === '' ? null : target);
      const r = ok ? await end : null;
      out.push(`${POLICY_ZH[p]}：${ok ? (r ? STAGE_ZH[r.stage] : '超时') : '被拒'}`);
      setChain([...out]);
    }
    runtime.setPolicy(policy);
  };

  return (
    <>
      <Section title="技能" aside={<span className="sp-count">{petName(pet.meta.id, pet)}</span>}>
        <div className="sp-field">
          <select id="studio-skill" aria-label="技能" value={skillId} onChange={(e) => setSkillId(e.target.value)}>
            {skills.map((s) => {
              const st = states.find((x) => x.id === s.id);
              return (
                <option key={s.id} value={s.id}>
                  {skillName(pet, s.id, s.nameKey)} · {TIER_ZH[s.maxTier]}
                  {st && !st.ready ? `（${st.cooldownRemainingSec > 0 ? `冷却 ${st.cooldownRemainingSec.toFixed(0)} 秒` : '暂不可用'}）` : ''}
                  {st?.degradedTo ? ` → ${TIER_ZH[st.degradedTo]}` : ''}
                </option>
              );
            })}
          </select>
        </div>
        <div className="sp-pair">
          <div className="sp-field">
            <label htmlFor="studio-target">目标</label>
            <select id="studio-target" value={target} onChange={(e) => setTarget(e.target.value as EntityId | '')}>
              <option value="">让宠物自己挑</option>
              {cands.map((c, i) => (
                <option key={c.id} value={c.id} disabled={c.ok !== true}>
                  目标 {i + 1}
                  {c.ok === true ? '' : `（${reasonText(pet, c.ok.reasonKey)}）`}
                </option>
              ))}
            </select>
          </div>
          <div className="sp-field">
            <label htmlFor="studio-policy">效果深度</label>
            <select id="studio-policy" value={policy} onChange={(e) => applyPolicy(e.target.value as DomEffectsPolicy)}>
              {POLICIES.map((p) => (
                <option key={p} value={p}>
                  {POLICY_ZH[p]}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="sp-actions">
          <button type="button" className="primary" id="studio-cast" onClick={cast}>
            施放
          </button>
          <button type="button" id="studio-chain" onClick={() => void demoChain()} title="同一个技能在四档效果深度下各放一次">
            逐档演示
          </button>
          <button type="button" id="studio-walk" onClick={() => void runtime.walkTarget(slotId, skillId)} title="进入选目标模式，用键盘逐个走一遍候选目标">
            键盘选目标
          </button>
        </div>
        {chain.length > 0 && (
          <ol className="sp-chain">
            {chain.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ol>
        )}
        <p className="sp-note">
          {last ? lastSkillLine(skillName(pet, last.skillId, skills.find((k) => k.id === last.skillId)?.nameKey), last.stage) : '选一个技能，点“施放”。'}
          {(runtime.sandbox()?.activeLeaseCount ?? 0) > 0 && <span className="sp-note-more">页面上还有 {String(runtime.sandbox()?.activeLeaseCount ?? 0)} 处效果没收回</span>}
        </p>
      </Section>
      <Section title="折腾一下" defaultOpen={false}>
        <div className="sp-actions">
          <button
            type="button"
            id="studio-chaos"
            onClick={() => {
              void runChaos(runtime, { runs: 20, slotId, faultEvery: 7, onProgress: setChaos }).then(setChaos);
            }}
            title="连续演 20 次最深一档的技能，期间随机滚动、缩放、打断，看页面是否每次都原样还回来"
          >
            连演 20 次，中途捣乱
          </button>
          <button type="button" id="studio-fault" onClick={() => runtime.injectFaults(3)} title="让第一只宠物连着出 3 次错，看它会不会被安全请下台、别的宠物照常">
            让它出 3 次错
          </button>
        </div>
        {chaos && (
          <p id="studio-chaos-stats" className="sp-note">
            演了 {chaos.runs} 次：演完 {chaos.completed} · 被打断 {chaos.aborted} · 复制文字 {chaos.copies} 次（走样 {chaos.copyMismatches}）· 出错 {chaos.frameworkErrors.length} · 页面没还原 {chaos.sandboxIssues.length}
          </p>
        )}
      </Section>
    </>
  );
}

const POLICY_ZH: Readonly<Record<DomEffectsPolicy, string>> = { full: '完整', 'composite-only': '只做合成', 'overlay-only': '只画叠加', off: '关闭页面效果' };
const TIER_ZH: Readonly<Record<EffectTier | 'pose', string>> = { proxy: '代理', composite: '合成', overlay: '叠加', pose: '只做姿态' };
