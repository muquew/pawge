import type { ToonModel } from '@pawge/kit-render-3d';

const EVERY = 12;

/** The same skeleton and the same clips with one point of the coat in twelve, for tests about where it goes: working out the whole coat, frame after frame, takes minutes */
export function thinned(model: ToonModel): ToonModel {
  const thin = <T extends Float32Array | Uint16Array | Uint8Array | null>(a: T, per: number): T => (a === null ? a : (a.filter((_, i) => Math.floor(i / per) % EVERY === 0) as T));
  return {
    ...model,
    primitives: model.primitives.map((p) => ({
      ...p,
      vertexCount: Math.ceil(p.vertexCount / EVERY),
      positions: thin(p.positions, 3),
      normals: thin(p.normals, 3),
      smoothNormals: thin(p.smoothNormals, 3),
      uvs: thin(p.uvs, 2),
      joints: thin(p.joints, 4),
      weights: thin(p.weights, 4),
      chainVertex: thin(p.chainVertex, 1),
      targets: [],
      indices: new Uint32Array(0),
    })),
  };
}
