import type { PawgeDiagnostics } from '@pawge/contracts';
import { OFFICIAL_PET_CARDS, OFFICIAL_PET_NAMES } from '@pawge/sdk/cards';
import type { JSX } from 'react';
import { useEffect, useLayoutEffect, useState } from 'react';
import logoUrl from './assets/pawge-logo.svg';
import { actionName, petName } from './labels.js';
import { Section, Toggle } from './panel-ui.js';
import type { StudioRuntime } from './runtime.js';
import { SimBench } from './SimBench.js';
import { SkillInspector } from './SkillInspector.js';
import { USER_PET_AVAILABLE } from './studio-pet.js';

export interface DebugFlags {
  readonly platforms: boolean;
  readonly avoidZones: boolean;
  readonly surfaces: boolean;
  /** 分层画布分步检视：三层各自开关（蓝图 9.2 第 2 条） */
  readonly layerBody: boolean;
  readonly layerFxUnder: boolean;
  readonly layerFxOver: boolean;
  readonly materials: boolean;
  readonly rerender: boolean;
}

type Slots = ReturnType<StudioRuntime['pawge']['getStatus']>['slots'];

function useDiagnostics(runtime: StudioRuntime): { diag: PawgeDiagnostics; slots: Slots } {
  const read = (): { diag: PawgeDiagnostics; slots: Slots } => ({ diag: runtime.pawge.getDiagnostics(), slots: runtime.pawge.getStatus().slots });
  const [state, setState] = useState(read);
  useEffect(() => {
    const id = window.setInterval(() => setState(read()), 500);
    return () => window.clearInterval(id);
  }, []);
  return state;
}

const PLUS = (
  <svg viewBox="0 0 14 14" aria-hidden="true">
    <path d="M7 2v10M2 7h10" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
  </svg>
);

/** 工作台控制面板（蓝图 9.2）：宠物编排、技能检视、调试叠加、模拟、折腾测试与运行状况 */
export function ControlPanel({ runtime, flags, onFlags }: { readonly runtime: StudioRuntime; readonly flags: DebugFlags; readonly onFlags: (f: DebugFlags) => void }): JSX.Element {
  const { diag, slots } = useDiagnostics(runtime);
  // 手机上面板会盖住大半个试验场：默认收成一条标题栏，要用时再展开
  const [open, setOpen] = useState(() => !window.matchMedia('(max-width: 640px)').matches);
  const set = (key: keyof DebugFlags, v: boolean): void => onFlags({ ...flags, [key]: v });
  // 面板开合写在 body 上，试验场据此让出右栏（不用 body:has(...)：WebKit 里它会让面板每次刷新都重算整页样式）
  useLayoutEffect(() => {
    document.body.dataset['studioPanel'] = open ? 'open' : 'closed';
    return () => {
      delete document.body.dataset['studioPanel'];
    };
  }, [open]);
  return (
    <aside className="studio-panel pw-ui" data-pawge-ignore="" data-studio-volatile="" aria-label="Studio 控制面板" data-open={open}>
      <header className="sp-head">
        <img src={logoUrl} alt="" width={24} height={24} />
        <strong>
          Pawge <span>Studio</span>
        </strong>
        <button type="button" className="icon" onClick={() => setOpen(!open)} aria-expanded={open} aria-label={open ? '收起面板' : '展开面板'}>
          <svg viewBox="0 0 14 14" aria-hidden="true">
            <path d={open ? 'M3 9l4-4 4 4' : 'M3 5l4 4 4-4'} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      </header>
      {open && (
        <div className="studio-panel-body">
          <Section title="宠物" aside={<span className="sp-count">{slots.length} 只</span>}>
            {USER_PET_AVAILABLE && (
              <button type="button" className="primary sp-add-user" id="studio-add-user" onClick={() => void runtime.addDummy('user')}>
                {PLUS}放一只你的宠物
              </button>
            )}
            <div className="sp-add">
              {OFFICIAL_PET_NAMES.map((name) => (
                <button key={name} type="button" id={`studio-add-${name}`} onClick={() => void runtime.addDummy(name)}>
                  {PLUS}{OFFICIAL_PET_CARDS[name].name.zh}
                </button>
              ))}
            </div>
            {slots.length > 0 ? (
              <ul className="sp-slots">
                {slots.map((s) => (
                  <li key={s.slotId} data-healthy={s.healthy}>
                    <i aria-hidden="true" />
                    <span className="sp-slot-name">{petName(s.petId, runtime.pets.get(s.slotId))}</span>
                    <span className="sp-slot-state">{s.healthy ? actionName(s.action) : '已停用'}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="sp-empty">页面上还没有宠物。</p>
            )}
            <div className="sp-quiet-row">
              <button type="button" className="secondary" id="studio-add" onClick={() => void runtime.addDummy()} title="引擎自带的练习宠物，只有一个方块身体">
                {PLUS}方块宠物
              </button>
              {slots.length > 0 && (
                <button type="button" className="secondary" id="studio-remove" onClick={() => void runtime.removeLast()}>
                  送最后一只回家
                </button>
              )}
            </div>
          </Section>
          <SkillInspector runtime={runtime} />
          <Section title="它眼里的页面" defaultOpen={false}>
            <div className="sp-toggles">
              {(['platforms', 'materials', 'avoidZones', 'surfaces', 'rerender'] as const).map((k) => (
                <Toggle key={k} checked={flags[k]} onChange={(v) => set(k, v)}>
                  {LABELS[k]}
                </Toggle>
              ))}
              {flags.surfaces && (
                <div className="sp-sub">
                  {(['layerFxUnder', 'layerBody', 'layerFxOver'] as const).map((k) => (
                    <Toggle key={k} checked={flags[k]} onChange={(v) => set(k, v)}>
                      {LABELS[k]}
                    </Toggle>
                  ))}
                </div>
              )}
            </div>
          </Section>
          <SimBench runtime={runtime} />
          <Section title="运行状况" defaultOpen={false}>
            <dl className="sp-stats">
              <div>
                <dt>帧率</dt>
                <dd>
                  {diag.measuredFps.toFixed(0)}
                  <small>{TIER[diag.fpsTier]}</small>
                </dd>
              </div>
              <div>
                <dt>扫描 P50 / P95</dt>
                <dd>
                  {diag.perceptionScanMsP50.toFixed(1)}
                  <small>/ {diag.perceptionScanMsP95.toFixed(1)} ms</small>
                </dd>
              </div>
              <div>
                <dt>平台</dt>
                <dd>{diag.platformCount}</dd>
              </div>
              <div>
                <dt>未收回的效果</dt>
                <dd>{diag.activeDomLeases}</dd>
              </div>
            </dl>
            {diag.recentEvents.length > 0 && (
              <ol className="sp-events">
                {diag.recentEvents.slice(-5).map((e, i) => (
                  <li key={`${String(e.ts)}-${String(i)}`} data-level={e.level} title={e.detail}>
                    {e.code}
                  </li>
                ))}
              </ol>
            )}
          </Section>
        </div>
      )}
    </aside>
  );
}

const TIER: Readonly<Record<PawgeDiagnostics['fpsTier'], string>> = { active: '活跃档', idle: '空闲档', sleep: '睡眠档', hidden: '已暂停' };

const LABELS: Readonly<Record<keyof DebugFlags, string>> = {
  platforms: '平台与可站立段',
  avoidZones: '回避区',
  surfaces: '画布分层',
  layerBody: '身体',
  layerFxUnder: '下层特效',
  layerFxOver: '上层特效',
  materials: '材质与可用动作',
  rerender: 'React 高频重渲染',
};
