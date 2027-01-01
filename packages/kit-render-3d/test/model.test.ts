import type { ContactMarker } from '@pawge/contracts';
import { describe, expect, it } from 'vitest';
import { ClipClock, GlbError, GlbWriter, inspectGlb, loadToonModel, parseGlb, readAccessor, ToonModelError } from '../src/index.js';
import { buildToonFixture, NODE } from './fixtures/toon-fixture.js';

describe('.glb 容器解析', () => {
  it('读出 JSON 与 BIN 块，访问器按 componentType 展开', () => {
    const glb = parseGlb(buildToonFixture());
    expect(glb.json.asset.version).toBe('2.0');
    expect(glb.bin.byteLength).toBeGreaterThan(0);
    const pos = readAccessor(glb, 0);
    expect(pos.components).toBe(3);
    expect(pos.count).toBeGreaterThan(100);
  });

  it('拒绝非 .glb、外部缓冲区 URI、data: 图片与不支持的必需扩展', () => {
    expect(() => parseGlb(new TextEncoder().encode('{"asset":{"version":"2.0"}}   '))).toThrow(GlbError);
    const ext = (json: Record<string, unknown>): Uint8Array => new GlbWriter().build(json);
    const withUri = new GlbWriter();
    withUri.addBytes(new Uint8Array(8));
    const patched = withUri.build({ asset: { version: '2.0' } }, { buffers: [{ uri: 'x.bin', byteLength: 8 }] });
    expect(() => parseGlb(patched)).toThrow(/外部 URI/);
    expect(() => parseGlb(ext({ asset: { version: '2.0' }, images: [{ uri: 'data:image/png;base64,AAAA' }] }))).toThrow(/URI/);
    expect(() => parseGlb(ext({ asset: { version: '2.0' }, extensionsRequired: ['KHR_draco_mesh_compression'] }))).toThrow(/必需扩展/);
  });

  it('读取 normalized 与交错 byteStride 的访问器，并应用稀疏替换', () => {
    const w = new GlbWriter();
    // 交错：每个顶点 [u8, u8, pad, pad]，normalized
    const raw = Uint8Array.of(0, 255, 0, 0, 128, 64, 0, 0);
    const view = w.addBytes(raw);
    w.bufferViews[view] = { ...w.bufferViews[view], byteStride: 4 };
    w.accessors.push({ bufferView: view, componentType: 5121, normalized: true, count: 2, type: 'VEC2' });
    const sparseIdx = w.addBytes(new Uint8Array(Uint16Array.of(1).buffer));
    const sparseVal = w.addBytes(new Uint8Array(Float32Array.of(9, 8, 7).buffer));
    w.accessors.push({ componentType: 5126, count: 3, type: 'VEC3', sparse: { count: 1, indices: { bufferView: sparseIdx, componentType: 5123 }, values: { bufferView: sparseVal } } });
    const glb = parseGlb(w.build({ asset: { version: '2.0' } }));
    const a = readAccessor(glb, 0);
    expect(Array.from(a.data).map((v) => Math.round(v * 100) / 100)).toEqual([0, 1, 0.5, 0.25]);
    const s = readAccessor(glb, 1);
    expect(Array.from(s.data)).toEqual([0, 0, 0, 9, 8, 7, 0, 0, 0]);
  });
});

describe('ToonModel 构建与校验', () => {
  it('节点、蒙皮、动画、材质令牌与默认隐藏节点', () => {
    const m = loadToonModel(buildToonFixture());
    expect(m.nodeCount).toBe(10);
    expect(m.nodeByName.get('head')).toBe(NODE.head);
    expect(m.parent[NODE.head]).toBe(NODE.chest);
    expect(m.primitives.length).toBe(4);
    expect(m.skins[0]?.joints.length).toBe(6);
    expect(m.animations.get('wave')?.channels[0]?.interp).toBe('CUBICSPLINE');
    expect(m.animations.get('dizzy')?.channels[0]?.interp).toBe('STEP');
    expect(m.animations.get('idle')?.duration).toBe(2);
    expect(m.materials.find((x) => x.name === 'body')?.token).toBe('base');
    expect(m.materials.find((x) => x.name === 'eye')?.token).toBeNull();
    expect(m.defaultHidden.has(NODE.eyesHappy)).toBe(true);
    expect(m.materials.every((x) => !x.accessory)).toBe(true);
    expect(loadToonModel(buildToonFixture({ accessoryMaterials: ['eye'] })).materials.find((x) => x.name === 'eye')?.accessory).toBe(true);
    expect(m.chainNodes.has(NODE.tail0) && m.chainNodes.has(NODE.tail1)).toBe(true);
    // 尾巴顶点由物理链驱动，不计入碰撞盒
    const tail = m.primitives[1];
    expect(tail && Array.from(tail.chainVertex).every((v) => v === 1)).toBe(true);
    expect(m.primitives[0]?.chainVertex.some((v) => v === 1)).toBe(false);
    // 平滑法线单位长度
    const sn = m.primitives[0]?.smoothNormals ?? new Float32Array(0);
    expect(Math.hypot(sn[0] ?? 0, sn[1] ?? 0, sn[2] ?? 0)).toBeCloseTo(1, 4);
    expect(m.radius).toBeGreaterThanOrEqual(0.5);
  });

  it('extras.pawge 缺失或引用不存在的动画、节点、材质时一次性列出全部问题', () => {
    expect(inspectGlb(buildToonFixture({ extras: () => ({}) }))).toEqual(expect.arrayContaining([expect.stringMatching(/version/)]));
    const problems = inspectGlb(
      buildToonFixture({
        extras: (e) => ({
          ...e,
          clips: { ...(e['clips'] as object), idle: { animation: 'nope' } },
          expressions: { happy: { show: ['ghost'], materials: { eye: 'missing' } } },
          gaze: { node: 'nohead' },
          chains: [{ id: 'tail', bones: ['tail0', 'tail2'] }],
        }),
      }),
    );
    expect(problems.join('\n')).toMatch(/nope/);
    expect(problems.join('\n')).toMatch(/ghost/);
    expect(problems.join('\n')).toMatch(/missing/);
    expect(problems.join('\n')).toMatch(/nohead/);
    expect(problems.join('\n')).toMatch(/子节点/);
    expect(() => loadToonModel(new Uint8Array(4))).toThrow(ToonModelError);
  });

  it('turnYawScale 只接受 (0, 1]：扁平角色的侧转幅度', () => {
    expect(inspectGlb(buildToonFixture({ extras: (e) => ({ ...e, turnYawScale: 0.3 }) }))).toEqual([]);
    for (const bad of [0, -0.2, 1.5, 'x']) expect(inspectGlb(buildToonFixture({ extras: (e) => ({ ...e, turnYawScale: bad }) })).join('\n')).toMatch(/turnYawScale/);
  });

  it('过场、转耳朵、摇尾巴、镜头、描边这些可选项：写对了通过，写错了点名是哪一项', () => {
    const withExtras = (over: Record<string, unknown>, sit: Record<string, unknown> = {}): string =>
      inspectGlb(buildToonFixture({ extras: (e) => ({ ...e, clips: { ...(e['clips'] as object), sit: { animation: 'pose', ...sit } }, ...over }) })).join('\n');
    expect(
      withExtras(
        {
          expressions: { happy: { bones: { head: [0, 0, 12] }, sway: { hz: 2, bones: { tail0: [0, 30, 0] } }, animation: 'wave' } },
          gaze: { node: 'head', head: { node: 'chest', maxYawRad: 0.3, maxPitchRad: 0.2 } },
          turnSoftHz: 2,
          view: { distance: 2, above: 0.2 },
          outlineStyle: 'silhouette',
          outlineColor: '#ffffff',
          bands: 'soft',
        },
        { mixSec: 0.3, look: 0, enter: { animation: 'jump', after: ['idle'] }, leave: { animation: 'jump', before: ['idle', 'walk'] } },
      ),
    ).toBe('');
    for (const [want, over, sit] of [
      [/expressions\.happy\.bones\.head/, { expressions: { happy: { bones: { head: [1, 2] } } } }, {}],
      [/"ear"/, { expressions: { happy: { bones: { ear: [1, 2, 3] } } } }, {}],
      [/expressions\.happy\.sway/, { expressions: { happy: { sway: { hz: 0, bones: {} } } } }, {}],
      [/"pant"/, { expressions: { happy: { animation: 'pant' } } }, {}],
      [/gaze\.head/, { gaze: { node: 'head', head: { node: 'chest' } } }, {}],
      [/turnSoftHz/, { turnSoftHz: 0 }, {}],
      [/view/, { view: { distance: 0.5, above: 0 } }, {}],
      [/outlineStyle/, { outlineStyle: 'glow' }, {}],
      [/outlineColor/, { outlineColor: 'white' }, {}],
      [/bands/, { bands: 4 }, {}],
      [/clips\.sit\.mixSec/, {}, { mixSec: 0 }],
      [/clips\.sit\.look/, {}, { look: 2 }],
      [/clips\.sit\.enter/, {}, { enter: 'jump' }],
      [/"kneel"/, {}, { enter: { animation: 'kneel' } }],
      [/clips\.sit\.leave/, {}, { leave: { animation: 'jump' } }],
    ] as const)
      expect(withExtras(over, sit)).toMatch(want);
  });
});

describe('ClipClock', () => {
  const collect = (fn: (emit: (m: ContactMarker) => void) => void): ContactMarker[] => {
    const out: ContactMarker[] = [];
    fn((m) => out.push(m));
    return out;
  };

  it('时间驱动的循环片段每圈都发出标记，at = 0 的标记在进入时发出', () => {
    const c = new ClipClock();
    c.start({ duration: 1, loop: true, drive: 'time', speed: 1, markers: [{ at: 0, marker: 'landImpact' }, { at: 0.5, marker: 'footDown' }] }, 0);
    const got = collect((emit) => {
      for (let i = 0; i < 21; i++) c.advance(0.125, 0, emit);
    });
    expect(got.filter((m) => m === 'footDown').length).toBe(3);
    expect(got[0]).toBe('landImpact');
  });

  it('非循环片段停在末帧、标记只发一次；步态驱动随相位回绕', () => {
    const c = new ClipClock();
    c.start({ duration: 0.4, loop: false, drive: 'time', speed: 1, markers: [{ at: 0.4, marker: 'release' }] }, 0);
    const once = collect((emit) => {
      for (let i = 0; i < 20; i++) c.advance(0.05, 0, emit);
    });
    expect(once).toEqual(['release']);
    expect(c.time).toBeCloseTo(0.4);

    const g = new ClipClock();
    g.start({ duration: 1, loop: true, drive: 'gait', speed: 1, markers: [{ at: 0.25, marker: 'footDown' }, { at: 0.75, marker: 'footDown' }] }, 0);
    const steps = collect((emit) => {
      for (let i = 1; i <= 40; i++) g.advance(1 / 20, (i / 20) % 1, emit);
    });
    expect(steps.length).toBe(4);
  });
});
