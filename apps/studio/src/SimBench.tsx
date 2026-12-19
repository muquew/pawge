import type { JSX } from 'react';
import { useEffect, useRef, useState } from 'react';
import { COMPARE_FPS, COMPARE_SCENARIOS, type CompareResult, type CompareScenario } from './fps-compare.js';
import { Section, Toggle } from './panel-ui.js';
import type { StudioRuntime } from './runtime.js';

const FPS_COLORS = { 15: '#c8361f', 30: '#e0a400', 60: '#2f7f3d', 144: '#16130f' } as const;

/** 刷新率、时刻与缩放模拟台（蓝图 9.2 第 2 条）：帧率上限、24 小时时间、visualViewport 缩放模拟与离线步长一致性对比 */
export function SimBench({ runtime }: { readonly runtime: StudioRuntime }): JSX.Element {
  const { sim } = runtime;
  const [cap, setCap] = useState<number | null>(sim.clock.capFps);
  const [followClock, setFollowClock] = useState(sim.hour.hour === null);
  const [hour, setHour] = useState(sim.hour.read());
  const [pinch, setPinch] = useState(sim.viewport.simulated ? sim.viewport.scale : 1);
  const [scenario, setScenario] = useState<CompareScenario['id']>('throw');
  const [result, setResult] = useState<CompareResult | null>(null);

  const applyHour = (follow: boolean, h: number): void => {
    setFollowClock(follow);
    setHour(h);
    sim.hour.hour = follow ? null : h;
  };

  return (
    <Section title="模拟" className="sim-bench" defaultOpen={false}>
      <div className="sp-field">
        <label htmlFor="studio-fps">帧率上限</label>
        <select
          id="studio-fps"
          value={cap === null ? 'native' : String(cap)}
          onChange={(e) => {
            const v = e.target.value === 'native' ? null : Number(e.target.value);
            sim.clock.capFps = v;
            setCap(v);
          }}
        >
          <option value="native">跟随显示器</option>
          <option value="60">60 fps</option>
          <option value="30">30 fps</option>
          <option value="15">15 fps</option>
        </select>
      </div>
      <Toggle checked={followClock} onChange={(v) => applyHour(v, hour)}>
        跟随真实时间
      </Toggle>
      <div className="sp-range">
        <label htmlFor="studio-hour">
          本地时刻 <output>{formatHour(followClock ? sim.hour.read() : hour)}</output>
        </label>
        <input id="studio-hour" type="range" min={0} max={23.75} step={0.25} value={hour} disabled={followClock} onChange={(e) => applyHour(false, Number(e.target.value))} />
      </div>
      <div className="sp-range">
        <label htmlFor="studio-pinch">
          双指缩放 <output>{pinch.toFixed(2)}×</output>
        </label>
        <input
          id="studio-pinch"
          type="range"
          min={1}
          max={3}
          step={0.25}
          value={pinch}
          onChange={(e) => {
            const v = Number(e.target.value);
            setPinch(v);
            sim.viewport.simulate(v);
          }}
        />
      </div>
      <div className="sp-field">
        <label htmlFor="studio-compare-scenario">帧率一致性</label>
        <div className="sp-inline">
          <select id="studio-compare-scenario" value={scenario} onChange={(e) => setScenario(e.target.value as CompareScenario['id'])}>
            {COMPARE_SCENARIOS.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
          <button type="button" id="studio-compare-run" onClick={() => setResult(runtime.fpsCompare(scenario))}>
            对比
          </button>
        </div>
      </div>
      {result && <ComparePlot result={result} />}
      <button type="button" className="quiet" id="studio-add-kit" onClick={() => void runtime.addDummy('kit')} title="占位方块换上正式运动件与生活节律，用来对照宠物包的手感">
        加一只带正式运动件的占位方块
      </button>
    </Section>
  );
}

function formatHour(h: number): string {
  const hh = Math.floor(h);
  const mm = Math.round((h - hh) * 60);
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

/** 四种帧率的轨迹叠画在同一张缩略图上（重合即一致），下方列出相对 144fps 的最大偏差 */
function ComparePlot({ result }: { readonly result: CompareResult }): JSX.Element {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    const k = Math.min(w / result.world.width, h / result.world.height);
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#f4f3f0';
    ctx.fillRect(0, 0, result.world.width * k, result.world.height * k);
    // 由粗到细：低帧率画粗线在下，144fps 细线在上，完全重合时只看得到最上面一条
    COMPARE_FPS.forEach((fps, i) => {
      const track = result.tracks[fps];
      ctx.strokeStyle = FPS_COLORS[fps];
      ctx.lineWidth = 7 - i * 2;
      ctx.beginPath();
      track.forEach((p, j) => {
        if (j === 0) ctx.moveTo(p.x * k, p.y * k);
        else ctx.lineTo(p.x * k, p.y * k);
      });
      ctx.stroke();
    });
  }, [result]);
  return (
    <div className="compare">
      <canvas ref={ref} width={256} height={160} aria-label="四种帧率的轨迹叠画" />
      <ul id="studio-compare-result">
        {COMPARE_FPS.map((fps) => (
          <li key={fps} data-fps={fps}>
            <i aria-hidden="true" />
            {fps} fps <span>最大偏差 {result.maxDeviationPx[fps].toFixed(3)} px</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
