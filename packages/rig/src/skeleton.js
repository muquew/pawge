/**
 * Skeleton: a pack-defined bone tree plus slots (draw-order entries that hold
 * one visible attachment each). Nothing here knows what the bones mean.
 *
 * Every frame: reset deltas -> animation tracks write deltas -> look offsets ->
 * resolve local pose (setup + delta) -> world matrices -> IK -> physics.
 */
import { matLocal, matMul } from './math.js';

export class Skeleton {
  constructor(data) {
    this.bones = [];
    this.boneIndex = new Map();
    for (const b of data.bones) {
      const parentIndex = b.parent == null ? -1 : this.boneIndex.get(b.parent);
      const bone = {
        name: b.name,
        parent: parentIndex,
        length: b.length ?? 0,
        setup: { x: b.x ?? 0, y: b.y ?? 0, rot: b.rotation ?? 0, sx: b.scaleX ?? 1, sy: b.scaleY ?? 1 },
        // animated deltas (rotation/translation add, scale multiplies)
        d: { r: 0, x: 0, y: 0, sx: 1, sy: 1 },
        // resolved local pose
        x: 0, y: 0, rot: 0, sx: 1, sy: 1,
        world: [1, 0, 0, 1, 0, 0],
      };
      this.boneIndex.set(b.name, this.bones.length);
      this.bones.push(bone);
    }

    this.slots = [];
    this.slotIndex = new Map();
    for (const s of data.slots) {
      this.slotIndex.set(s.name, this.slots.length);
      this.slots.push({
        name: s.name,
        bone: this.boneIndex.get(s.bone) ?? 0,
        setupAttachment: s.attachment ?? null,
        attachment: s.attachment ?? null,
        alpha: 1,
      });
    }
    this.setupOrder = this.slots.map((_, i) => i);
    this.order = this.setupOrder.slice();
    this.ikState = new Map(); // per-frame IK overrides from animation: name -> { mix, bend }
    this.resetDeltas();
    this.updateWorld();
    this.setupWorld = this.bones.map((b) => b.world.slice());
  }

  findBone(name) {
    const i = this.boneIndex.get(name);
    return i == null ? null : this.bones[i];
  }

  resetDeltas() {
    for (const b of this.bones) {
      b.d.r = 0; b.d.x = 0; b.d.y = 0; b.d.sx = 1; b.d.sy = 1;
    }
    for (const s of this.slots) {
      s.attachment = s.setupAttachment;
      s.alpha = 1;
    }
    this.order = this.setupOrder;
    this.ikState.clear();
  }

  /** setup + deltas -> local pose -> world matrices (bones are parent-first). */
  updateWorld() {
    for (const b of this.bones) {
      b.x = b.setup.x + b.d.x;
      b.y = b.setup.y + b.d.y;
      b.rot = b.setup.rot + b.d.r;
      b.sx = b.setup.sx * b.d.sx;
      b.sy = b.setup.sy * b.d.sy;
      this._world(b);
    }
  }

  /** Recompute world matrices only (local pose already resolved), e.g. after IK edits rot. */
  refreshWorld() {
    for (const b of this.bones) this._world(b);
  }

  _world(b) {
    const local = matLocal(b.x, b.y, b.rot, b.sx, b.sy);
    b.world = b.parent < 0 ? local : matMul(this.bones[b.parent].world, local);
  }
}
