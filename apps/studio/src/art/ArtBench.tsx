import type { JSX } from 'react';
import { useEffect, useRef, useState } from 'react';
import { ArtTools } from './ArtTools.js';
import { BACKEND_LABELS, type ArtSubject, type BackendId } from './backends.js';
import type { CellSpec, PreviewEngine } from './preview.js';

const SIZES = [80, 120, 240] as const;
type Mode = 'compare' | 'poses' | 'expressions';

/** 美术对比台（蓝图 9.2 第 3 条）：四种 2D 后端并排；或单一后端的全部姿态 / 全部表情矩阵 */
export function ArtBench({ engine, subjects, initial }: { readonly engine: PreviewEngine; readonly subjects: ReadonlyArray<ArtSubject>; readonly initial: string }): JSX.Element {
  const [subjectId, setSubjectId] = useState(initial);
  const subject = subjects.find((x) => x.id === subjectId) ?? subjects[0];
  if (!subject) throw new Error('no art subjects');
  const character = subject.character;
  const BACKENDS = subject.backends.map((id) => ({ id, label: BACKEND_LABELS[id] }));
  const [mode, setMode] = useState<Mode>('compare');
  const [pose, setPose] = useState('idle');
  const [expression, setExpression] = useState('neutral');
  const [sizes, setSizes] = useState<ReadonlyArray<number>>([80, 120]);
  const [themes, setThemes] = useState<ReadonlyArray<'light' | 'dark'>>(['light', 'dark']);
  const [silhouette, setSilhouette] = useState(false);
  const [backend, setBackend] = useState<BackendId>(subject.backends[0] ?? 'rig');
  const [playing, setPlaying] = useState(true);

  const toggle = <T,>(list: ReadonlyArray<T>, v: T): ReadonlyArray<T> => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  return (
    <section className="art-bench" aria-label="后端对比台">
      <div className="art-controls">
        <label>
          角色{' '}
          <select
            id="art-subject"
            value={subject.id}
            onChange={(e) => {
              const next = subjects.find((x) => x.id === e.target.value);
              if (!next) return;
              engine.setSubject(next.character, next.assets);
              setSubjectId(next.id);
              setPose('idle');
              setExpression('neutral');
              if (!next.backends.includes(backend)) setBackend(next.backends[0] ?? 'rig');
            }}
          >
            {subjects.map((x) => (
              <option key={x.id} value={x.id}>
                {x.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          视图{' '}
          <select id="art-mode" value={mode} onChange={(e) => setMode(e.target.value as Mode)}>
            <option value="compare">四种后端并排</option>
            <option value="poses">单一后端 · 全部姿态</option>
            <option value="expressions">单一后端 · 全部表情</option>
          </select>
        </label>
        {mode === 'compare' ? (
          <>
            <label>
              姿态{' '}
              <select id="art-pose" value={pose} onChange={(e) => setPose(e.target.value)}>
                {character.poses.map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </select>
            </label>
            <label>
              表情{' '}
              <select id="art-expression" value={expression} onChange={(e) => setExpression(e.target.value)}>
                {character.expressions.map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </label>
          </>
        ) : (
          <label>
            后端{' '}
            <select id="art-backend" value={backend} onChange={(e) => setBackend(e.target.value as BackendId)}>
              {BACKENDS.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.label}
                </option>
              ))}
            </select>
          </label>
        )}
        <span className="art-group">
          {SIZES.map((s) => (
            <label key={s}>
              <input type="checkbox" checked={sizes.includes(s)} onChange={() => setSizes(toggle(sizes, s))} /> {s}px
            </label>
          ))}
        </span>
        <span className="art-group">
          {(['light', 'dark'] as const).map((t) => (
            <label key={t}>
              <input type="checkbox" checked={themes.includes(t)} onChange={() => setThemes(toggle(themes, t))} /> {t === 'light' ? '亮背景' : '暗背景'}
            </label>
          ))}
          <label>
            <input id="art-silhouette" type="checkbox" checked={silhouette} onChange={() => setSilhouette(!silhouette)} /> 剪影
          </label>
        </span>
        <button
          type="button"
          onClick={() => {
            engine.playing = !playing;
            setPlaying(!playing);
          }}
        >
          {playing ? '暂停' : '播放'}
        </button>
      </div>
      <ArtTools key={subject.id} engine={engine} character={character} pose={pose} onPose={setPose} />
      {mode === 'compare' ? (
        <table className="art-grid" id="art-compare">
          <thead>
            <tr>
              <th />
              {BACKENDS.map((b) => (
                <th key={b.id} scope="col">
                  {b.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {[...sizes].sort((a, b) => a - b).flatMap((size) =>
              themes.map((theme) => (
                <tr key={`${String(size)}-${theme}`}>
                  <th scope="row">
                    {size}px · {theme === 'light' ? '亮' : '暗'}
                  </th>
                  {BACKENDS.map((b) => (
                    <td key={b.id}>
                      <Cell engine={engine} spec={{ key: `cmp:${subject.id}:${b.id}:${String(size)}:${theme}`, backend: b.id, pose, expression, size, theme, silhouette }} />
                    </td>
                  ))}
                </tr>
              )),
            )}
          </tbody>
        </table>
      ) : (
        <div className="art-matrix" id="art-matrix">
          {(mode === 'poses' ? character.poses : character.expressions).map((item) => {
            const size = sizes[0] ?? 80;
            const theme = themes[0] ?? 'light';
            return (
              <figure key={item}>
                <Cell
                  engine={engine}
                  spec={{ key: `mx:${subject.id}:${mode}:${item}`, backend, pose: mode === 'poses' ? item : 'idle', expression: mode === 'expressions' ? item : 'neutral', size, theme, silhouette }}
                />
                <figcaption>{item}</figcaption>
              </figure>
            );
          })}
        </div>
      )}
    </section>
  );
}

function Cell({ engine, spec }: { readonly engine: PreviewEngine; readonly spec: CellSpec }): JSX.Element {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (canvas) engine.attach(canvas, spec);
  }, [engine, spec.key, spec.backend, spec.pose, spec.expression, spec.size, spec.theme, spec.silhouette]);
  useEffect(() => () => engine.detach(spec.key), [engine, spec.key]);
  return (
    <div className="art-cell" data-theme={spec.theme} data-backend={spec.backend}>
      <canvas ref={ref} />
    </div>
  );
}
