import type { PawgeDiagnostics } from '@pawge/contracts';
import type { JSX } from 'react';
import { useEffect, useState } from 'react';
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

function useDiagnostics(runtime: StudioRuntime): { diag: PawgeDiagnostics; slots: ReturnType<StudioRuntime['pawge']['getStatus']>['slots'] } {
  const read = (): { diag: PawgeDiagnostics; slots: ReturnType<StudioRuntime['pawge']['getStatus']>['slots'] } => ({ diag: runtime.pawge.getDiagnostics(), slots: runtime.pawge.getStatus().slots });
  const [state, setState] = useState(read);
  useEffect(() => {
    const id = window.setInterval(() => setState(read()), 500);
    return () => window.clearInterval(id);
  }, []);
  return state;
}

/** 工作台控制面板（蓝图 9.2）：宠物编排、调试开关、诊断与混沌注入 */
export function ControlPanel({ runtime, flags, onFlags }: { readonly runtime: StudioRuntime; readonly flags: DebugFlags; readonly onFlags: (f: DebugFlags) => void }): JSX.Element {
  const { diag, slots } = useDiagnostics(runtime);
  const [open, setOpen] = useState(true);
  const toggle = (key: keyof DebugFlags): void => onFlags({ ...flags, [key]: !flags[key] });
  return (
    <aside className="studio-panel" data-pawge-ignore="" data-studio-volatile="" aria-label="Studio 控制面板">
      <header>
        <strong>Pawge Studio</strong>
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open}>
          {open ? '收起' : '展开'}
        </button>
      </header>
      {open && (
        <div className="studio-panel-body">
          <section>
            <h3>宠物</h3>
            <div className="row">
              {USER_PET_AVAILABLE && (
                <button type="button" id="studio-add-user" onClick={() => void runtime.addDummy('user')}>
                  加一只你的宠物
                </button>
              )}
              <button type="button" id="studio-add" onClick={() => void runtime.addDummy()}>
                加一只灰盒
              </button>
              <button type="button" id="studio-add-bookmark" onClick={() => void runtime.addDummy('bookmark')}>
                加一只书签精灵
              </button>
              <button type="button" id="studio-add-chameleon" onClick={() => void runtime.addDummy('chameleon')}>
                加一只像素变色龙
              </button>
              <button type="button" id="studio-remove" onClick={() => void runtime.removeLast()}>
                移除最后一只
              </button>
            </div>
            <ul className="slots">
              {slots.map((s) => (
                <li key={s.slotId}>
                  {s.slotId} · {s.petId} · {s.healthy ? s.action : '已熔断'}
                </li>
              ))}
            </ul>
          </section>
          <section>
            <h3>调试叠加</h3>
            {(['platforms', 'materials', 'avoidZones', 'surfaces', 'rerender'] as const).map((k) => (
              <label key={k}>
                <input type="checkbox" checked={flags[k]} onChange={() => toggle(k)} /> {LABELS[k]}
              </label>
            ))}
            {flags.surfaces && (
              <div className="row">
                {(['layerFxUnder', 'layerBody', 'layerFxOver'] as const).map((k) => (
                  <label key={k}>
                    <input type="checkbox" checked={flags[k]} onChange={() => toggle(k)} /> {LABELS[k]}
                  </label>
                ))}
              </div>
            )}
          </section>
          <SimBench runtime={runtime} />
          <SkillInspector runtime={runtime} />
          <section>
            <h3>熔断</h3>
            <button type="button" id="studio-fault" onClick={() => runtime.injectFaults(3)}>
              给第一只注入 3 次帧异常
            </button>
          </section>
          <section>
            <h3>诊断</h3>
            <dl className="diag">
              <dt>帧率档</dt>
              <dd>{diag.fpsTier}</dd>
              <dt>实测帧率</dt>
              <dd>{diag.measuredFps.toFixed(1)}</dd>
              <dt>扫描 P50 / P95</dt>
              <dd>
                {diag.perceptionScanMsP50.toFixed(2)} / {diag.perceptionScanMsP95.toFixed(2)} ms
              </dd>
              <dt>平台数</dt>
              <dd>{diag.platformCount}</dd>
              <dt>活跃租约</dt>
              <dd>{diag.activeDomLeases}</dd>
            </dl>
            <ol className="events">
              {diag.recentEvents.slice(-6).map((e, i) => (
                <li key={`${String(e.ts)}-${String(i)}`} data-level={e.level}>
                  {e.code}
                </li>
              ))}
            </ol>
          </section>
        </div>
      )}
    </aside>
  );
}

const LABELS: Readonly<Record<keyof DebugFlags, string>> = {
  platforms: '平台与可站立段',
  avoidZones: '回避区',
  surfaces: '分层画布包围盒',
  layerBody: 'body',
  layerFxUnder: 'fxUnder',
  layerFxOver: 'fxOver',
  materials: '材质、可用动词与 DOM 能力',
  rerender: 'React 高频重渲染区运行',
};
