import type { CharacterSpec } from '@pawge/contracts';
import { validateAtlasPack, validatePixelPack, validateRigPack, type RigPackV1 } from '@pawge/kit-render-2d';
import { inspectGlb } from '@pawge/kit-render-3d';
import type { JSX } from 'react';
import { useState } from 'react';
import type { BackendAssets, BackendId } from './backends.js';
import { importAseprite, importSvgParts } from './importers.js';
import type { PreviewEngine } from './preview.js';
import { boneDepth, download, packToJson, removeRotateKey, rotateKeys, setBone, upsertRotateKey, type BonePatch } from './rig-edit.js';

interface LogEntry {
  readonly id: number;
  readonly source: string;
  readonly ok: boolean;
  readonly lines: ReadonlyArray<string>;
}

const DEG = Math.PI / 180;
const round = (v: number, d = 2): number => Math.round(v * 10 ** d) / 10 ** d;

/**
 * 导入、骨骼编辑与导出（蓝图 9.2 第 3 条）。导入与编辑的结果都先过完整校验器，合格才替换预览里对应后端的资产；
 * 不合格时保留上一份合格资产并列出问题。
 */
export function ArtTools({
  engine,
  character,
  pose,
  onPose,
}: {
  readonly engine: PreviewEngine;
  readonly character: CharacterSpec;
  readonly pose: string;
  readonly onPose: (pose: string) => void;
}): JSX.Element {
  const [assets, setAssetsState] = useState<BackendAssets>(engine.assets);
  const [draft, setDraft] = useState<RigPackV1>(engine.assets.rig);
  const [problems, setProblems] = useState<ReadonlyArray<string>>([]);
  const [glb, setGlb] = useState<{ name: string; bytes: Uint8Array } | null>(null);
  const [log, setLog] = useState<ReadonlyArray<LogEntry>>([]);
  const [bone, setBoneId] = useState<string>(engine.assets.rig.bones[0]?.id ?? '');
  const [time, setTime] = useState(0);
  const [keyDeg, setKeyDeg] = useState(0);

  const clipName = draft.clips[pose] ? pose : (Object.keys(draft.clips)[0] ?? '');
  const clip = draft.clips[clipName];
  const selected = draft.bones.find((b) => b.id === bone);

  const addLog = (source: string, ok: boolean, lines: ReadonlyArray<string>): void => {
    setLog((prev) => [{ id: Date.now() + Math.random(), source, ok, lines }, ...prev].slice(0, 20));
  };

  const apply = (next: BackendAssets, backends: ReadonlyArray<BackendId>): void => {
    setAssetsState(next);
    engine.setAssets(next, backends);
  };

  /** 编辑后的草稿：合格就应用到预览；拖动时间轴时保持在同一时刻 */
  const edit = (next: RigPackV1): void => {
    setDraft(next);
    const found = validateRigPack(next);
    setProblems(found);
    if (found.length === 0) {
      apply({ ...assets, rig: next }, ['rig']);
      if (!engine.playing) engine.seek(time);
    }
  };

  const patchBone = (patch: BonePatch): void => {
    if (selected) edit(setBone(draft, selected.id, patch));
  };

  const onSvg = async (file: File): Promise<void> => {
    const { result, warnings } = importSvgParts(await file.text(), draft, character);
    const found = validateRigPack(result);
    const ok = found.length === 0;
    if (ok) {
      setDraft(result);
      setProblems([]);
      apply({ ...assets, rig: result }, ['rig']);
    }
    addLog(`SVG 部件 · ${file.name}`, ok, [...warnings, ...found]);
  };

  const onAseprite = async (files: ReadonlyArray<File>): Promise<void> => {
    const json = files.find((f) => f.name.toLowerCase().endsWith('.json'));
    const png = files.find((f) => f.name.toLowerCase().endsWith('.png'));
    if (!json || !png) {
      addLog('Aseprite', false, ['请同时选择导出的 .json 与 .png 两个文件']);
      return;
    }
    const { result, warnings } = importAseprite(await json.text(), new Uint8Array(await png.arrayBuffer()), character);
    const found = result ? validateAtlasPack(result) : [];
    const ok = result !== null && found.length === 0;
    if (ok) apply({ ...assets, atlas: result }, ['atlas']);
    addLog(`Aseprite · ${json.name}`, ok, [...warnings, ...found]);
  };

  const onGlb = async (file: File): Promise<void> => {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const found = inspectGlb(bytes);
    if (found.length === 0) {
      setGlb({ name: file.name, bytes });
      apply({ ...assets, glb: bytes }, ['toon3d']);
    }
    addLog(`glTF · ${file.name}`, found.length === 0, found.length === 0 ? ['结构检查通过：骨骼、片段、表情与色板令牌齐全'] : found);
  };

  const onPack = async (file: File): Promise<void> => {
    let raw: unknown;
    try {
      raw = JSON.parse(await file.text());
    } catch {
      addLog(`资产包 · ${file.name}`, false, ['JSON 解析失败']);
      return;
    }
    const format = (raw as { format?: unknown } | null)?.format;
    if (format === 'pawge-rig') {
      const found = validateRigPack(raw);
      if (found.length === 0) {
        const rig = raw as RigPackV1;
        setDraft(rig);
        setProblems([]);
        apply({ ...assets, rig }, ['rig']);
      }
      addLog(`RigPack · ${file.name}`, found.length === 0, found);
    } else if (format === 'pawge-pixel') {
      const found = validatePixelPack(raw);
      if (found.length === 0) apply({ ...assets, pixel: raw as BackendAssets['pixel'] }, ['pixel']);
      addLog(`PixelPack · ${file.name}`, found.length === 0, found);
    } else if (format === 'pawge-atlas') {
      const found = validateAtlasPack(raw);
      if (found.length === 0) apply({ ...assets, atlas: raw as BackendAssets['atlas'] }, ['atlas']);
      addLog(`AtlasPack · ${file.name}`, found.length === 0, found);
    } else {
      addLog(`资产包 · ${file.name}`, false, ['format 不是 pawge-rig / pawge-pixel / pawge-atlas']);
    }
  };

  const files = (handler: (list: ReadonlyArray<File>) => Promise<void>) => (e: { currentTarget: HTMLInputElement }) => {
    const input = e.currentTarget;
    const list = [...(input.files ?? [])];
    input.value = '';
    if (list.length > 0) void handler(list);
  };

  const seek = (t: number): void => {
    setTime(t);
    engine.seek(t);
  };

  const keys = rotateKeys(draft, clipName, bone);
  const slug = character.id;

  return (
    <section className="art-tools" aria-label="导入、编辑与导出">
      <fieldset>
        <legend>导入</legend>
        <label>
          SVG 部件（id 写成 附件名@骨骼）{' '}
          <input id="art-import-svg" type="file" accept=".svg,image/svg+xml" onChange={files(async ([f]) => f && onSvg(f))} />
        </label>
        <label>
          Aseprite（.json + .png）{' '}
          <input id="art-import-ase" type="file" multiple accept=".json,.png,application/json,image/png" onChange={files(onAseprite)} />
        </label>
        <label>
          glTF（.glb）{' '}
          <input id="art-import-glb" type="file" accept=".glb,model/gltf-binary" onChange={files(async ([f]) => f && onGlb(f))} />
        </label>
        <label>
          资产包 JSON{' '}
          <input id="art-import-pack" type="file" accept=".json,application/json" onChange={files(async ([f]) => f && onPack(f))} />
        </label>
        <ul id="art-import-log" className="art-log">
          {log.map((entry) => (
            <li key={entry.id} data-ok={entry.ok ? 'true' : 'false'}>
              <strong>
                {entry.ok ? '已应用' : '未应用'} · {entry.source}
              </strong>
              {entry.lines.length > 0 ? (
                <ul>
                  {entry.lines.map((line, i) => (
                    <li key={i}>{line}</li>
                  ))}
                </ul>
              ) : null}
            </li>
          ))}
        </ul>
      </fieldset>

      <fieldset>
        <legend>RigPack 骨骼与关键帧</legend>
        <div className="rig-editor">
          <ul className="rig-tree" id="rig-tree" aria-label="骨骼树">
            {draft.bones.map((b) => (
              <li key={b.id}>
                <button
                  type="button"
                  className="rig-bone"
                  data-depth={String(Math.min(6, boneDepth(draft, b.id)))}
                  aria-pressed={b.id === bone}
                  onClick={() => setBoneId(b.id)}
                >
                  {b.id}
                </button>
              </li>
            ))}
          </ul>
          <div className="rig-fields">
            {selected ? (
              <>
                <p>
                  骨骼 <code id="rig-bone-name">{selected.id}</code>（父：{selected.parent ?? '无'}）
                </p>
                <NumberField id="rig-bone-x" label="x" value={selected.x} onChange={(v) => patchBone({ x: v })} />
                <NumberField id="rig-bone-y" label="y" value={selected.y} onChange={(v) => patchBone({ y: v })} />
                <NumberField id="rig-bone-rotation" label="旋转（°）" value={round(selected.rotation / DEG, 1)} onChange={(v) => patchBone({ rotation: v * DEG })} />
                <NumberField id="rig-bone-length" label="长度" value={selected.length} onChange={(v) => patchBone({ length: v })} />
                <NumberField id="rig-bone-sx" label="缩放 x" value={selected.scaleX ?? 1} step={0.05} onChange={(v) => patchBone({ scaleX: v })} />
                <NumberField id="rig-bone-sy" label="缩放 y" value={selected.scaleY ?? 1} step={0.05} onChange={(v) => patchBone({ scaleY: v })} />
              </>
            ) : null}
          </div>
          <div className="rig-timeline">
            <label>
              片段{' '}
              <select id="rig-clip" value={clipName} onChange={(e) => onPose(e.target.value)}>
                {Object.keys(draft.clips).map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
            {clip ? (
              <>
                <label>
                  时间 <output id="rig-time-value">{time.toFixed(2)}s</output>{' '}
                  <input id="rig-time" type="range" min={0} max={clip.duration} step={0.01} value={Math.min(time, clip.duration)} onChange={(e) => seek(Number(e.target.value))} />
                </label>
                <button type="button" onClick={() => {
                  engine.playing = true;
                }}>
                  继续播放
                </button>
                <p>
                  {clipName} · 时长 {clip.duration}s · {clip.loop ? '循环' : '单次'} · {clip.drive === 'gait' ? '跟随步相' : '按时间'}
                </p>
                <div className="rig-keys">
                  <NumberField id="rig-key-value" label="旋转关键帧（°，叠加在静止旋转上）" value={keyDeg} onChange={setKeyDeg} />
                  <button type="button" id="rig-key-add" onClick={() => edit(upsertRotateKey(draft, clipName, bone, time, keyDeg * DEG))}>
                    在 {time.toFixed(2)}s 写关键帧
                  </button>
                  <ol id="rig-key-list">
                    {keys.map((k, i) => (
                      <li key={`${String(k[0])}-${String(i)}`}>
                        <button type="button" className="rig-key-seek" onClick={() => seek(k[0])}>
                          {k[0].toFixed(2)}s
                        </button>{' '}
                        {round(k[1] / DEG, 1)}°{k[2] ? ` · ${k[2]}` : ''}{' '}
                        <button type="button" aria-label={`删除 ${k[0].toFixed(2)}s 的关键帧`} onClick={() => edit(removeRotateKey(draft, clipName, bone, i))}>
                          删除
                        </button>
                      </li>
                    ))}
                  </ol>
                </div>
              </>
            ) : null}
          </div>
        </div>
        <div id="rig-problems" className="art-problems" data-count={String(problems.length)}>
          {problems.length === 0 ? (
            <span>校验通过，预览已更新</span>
          ) : (
            <>
              <strong>校验未通过，预览保留上一份合格资产：</strong>
              <ul>
                {problems.map((p, i) => (
                  <li key={i}>{p}</li>
                ))}
              </ul>
            </>
          )}
        </div>
      </fieldset>

      <fieldset>
        <legend>导出</legend>
        <button type="button" id="art-export-rig" onClick={() => download(`${slug}.rig.json`, packToJson(assets.rig), 'application/json')}>
          RigPack JSON
        </button>
        <button type="button" id="art-export-pixel" onClick={() => download(`${slug}.pixel.json`, packToJson(assets.pixel), 'application/json')}>
          PixelPack JSON
        </button>
        <button type="button" id="art-export-atlas" onClick={() => download(`${slug}.atlas.json`, packToJson(assets.atlas), 'application/json')}>
          AtlasPack JSON（图片内联 base64）
        </button>
        <button type="button" id="art-export-glb" disabled={glb === null} onClick={() => glb && download(glb.name, glb.bytes as BlobPart, 'model/gltf-binary')}>
          glTF（检查通过的原文件）
        </button>
      </fieldset>
    </section>
  );
}

function NumberField({
  id,
  label,
  value,
  step = 1,
  onChange,
}: {
  readonly id: string;
  readonly label: string;
  readonly value: number;
  readonly step?: number;
  readonly onChange: (v: number) => void;
}): JSX.Element {
  return (
    <label className="num-field">
      {label}{' '}
      <input
        id={id}
        type="number"
        step={step}
        value={value}
        onChange={(e) => {
          const v = Number(e.target.value);
          if (e.target.value !== '' && Number.isFinite(v)) onChange(v);
        }}
      />
    </label>
  );
}
