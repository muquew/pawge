// @vitest-environment node
import { createBookmark as peer } from '@pawge/pet-bookmark';
import { createSheepdogFrom, loadSheepdogModel } from '@pawge/pet-sheepdog';
import { describeBehaviourConformance } from '@pawge/testkit';

type Model = Awaited<ReturnType<typeof loadSheepdogModel>>;

/**
 * 同一副骨架、同样的动画，身上的点只留十二分之一、一个面也不画。这里看的是它去哪儿、做什么，
 * 不是它画成什么样（那归 pets/sheepdog/test）；整副身子要一帧一帧算上百万遍，光算它就要十几分钟。
 */
function sparse(model: Model): Model {
  const EVERY = 12;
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

const model = sparse(await loadSheepdogModel());

/** 牧羊犬和书签精灵同在一页，挨个状态、挨个状况走一遍：不能有说不通的举动 */
describeBehaviourConformance('sheepdog', { create: () => createSheepdogFrom(model), peer, hides: false });
