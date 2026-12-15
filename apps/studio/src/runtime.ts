import type {
  ElementRegistrar,
  EntityId,
  PageSnapshot,
  PawgeRuntimeModules,
  PerceptionController,
  PetModule,
  PetWorld,
  Rect2D,
  SlotSurface,
  SlotSurfaces,
  StageController,
} from '@pawge/contracts';
import { createPerception } from '@pawge/perception';
import { createDummyBox } from '@pawge/pet-dummy-box';
import { createPawgeWith, type PawgeSdkInstance } from '@pawge/sdk';
import { createStage } from '@pawge/stage';
import { createFakeRuntime, type FakeDomSandbox } from '@pawge/testkit';

/** 可注入帧异常的宠物外壳（混沌注入器与阶段 1 熔断准出用） */
export interface FaultablePet extends PetModule {
  injectFaults(count: number): void;
  readonly pendingFaults: number;
}

export function faultable(inner: PetModule): FaultablePet {
  let pending = 0;
  const pet: FaultablePet = {
    meta: inner.meta,
    get variants() {
      return inner.variants;
    },
    get activeVariant() {
      return inner.activeVariant;
    },
    get pendingFaults() {
      return pending;
    },
    injectFaults(count) {
      pending += count;
    },
    mount: (world: PetWorld) => inner.mount(world),
    update(dt, world) {
      if (pending > 0) {
        pending--;
        throw new Error('studio injected fault');
      }
      inner.update(dt, world);
    },
    onInteraction: (event, world) => inner.onInteraction(event, world),
    hitTest: (x, y) => inner.hitTest(x, y),
    getPaintBounds: () => inner.getPaintBounds(),
    unmount: () => inner.unmount(),
  };
  if (inner.preload) pet.preload = inner.preload.bind(inner);
  if (inner.migrateMemory) pet.migrateMemory = inner.migrateMemory.bind(inner);
  if (inner.onResize) pet.onResize = inner.onResize.bind(inner);
  if (inner.onDirectorCommand) pet.onDirectorCommand = inner.onDirectorCommand.bind(inner);
  if (inner.getSkills) pet.getSkills = inner.getSkills.bind(inner);
  if (inner.getSkillStates) pet.getSkillStates = inner.getSkillStates.bind(inner);
  if (inner.getTargetCandidates) pet.getTargetCandidates = inner.getTargetCandidates.bind(inner);
  if (inner.onResetMemory) pet.onResetMemory = inner.onResetMemory.bind(inner);
  if (inner.getInspectState) pet.getInspectState = inner.getInspectState.bind(inner);
  if (inner.getBounds) pet.getBounds = inner.getBounds.bind(inner);
  if (inner.setVariant) pet.setVariant = inner.setVariant.bind(inner);
  return pet;
}

export interface SurfaceInfo {
  readonly slotId: string;
  readonly layer: SlotSurface['layer'];
  readonly rect: Rect2D;
}

/** 试验场运行时：真实舞台与感知，其余三域用 testkit 替身（阶段 1；沙箱阶段 2、存储音频漫游阶段 3 换成正式实现） */
export interface StudioRuntime {
  readonly pawge: PawgeSdkInstance;
  readonly pets: Map<string, FaultablePet>;
  addDummy(): Promise<string | null>;
  removeLast(): Promise<void>;
  injectFaults(count: number, slotId?: string): void;
  snapshot(): PageSnapshot | null;
  idOf(el: Element): EntityId | null;
  surfaces(): SurfaceInfo[];
  sandbox(): FakeDomSandbox | null;
  stage(): StageController | null;
}

export function createStudioRuntime(): StudioRuntime {
  const fake = createFakeRuntime();
  let perception: PerceptionController | null = null;
  let registrar: ElementRegistrar | null = null;
  let stage: StageController | null = null;
  const slotSurfaces = new Map<string, { surfaces: SlotSurfaces; acquired: Set<SlotSurface> }>();

  const modules: PawgeRuntimeModules = {
    ...fake.modules,
    createStage(opts) {
      const s = createStage(opts);
      const allocate = s.allocateSlotSurfaces.bind(s);
      const release = s.releaseSlotSurfaces.bind(s);
      // 只为调试叠加层记录包围盒，不改变舞台行为
      s.allocateSlotSurfaces = (slotId, mode) => {
        const surfaces = allocate(slotId, mode);
        const acquired = new Set<SlotSurface>();
        const acquire = surfaces.acquire.bind(surfaces);
        const wrapped: SlotSurfaces = {
          get body() {
            return surfaces.body;
          },
          acquire(layer) {
            const surface = acquire(layer);
            acquired.add(surface);
            return surface;
          },
          releaseIdle: () => surfaces.releaseIdle(),
        };
        slotSurfaces.set(slotId, { surfaces: wrapped, acquired });
        return wrapped;
      };
      s.releaseSlotSurfaces = (slotId) => {
        slotSurfaces.delete(slotId);
        release(slotId);
      };
      stage = s;
      return s;
    },
    createPerception(deps) {
      registrar = deps.registrar;
      perception = createPerception(deps);
      return perception;
    },
  };

  const pawge = createPawgeWith(modules, { shadowMode: 'open', presenceMode: 'independent', storage: 'memory', muted: true, maxPets: 8 });
  const pets = new Map<string, FaultablePet>();

  return {
    pawge,
    pets,
    async addDummy() {
      const pet = faultable(createDummyBox());
      try {
        const slotId = await pawge.addPet(pet);
        pets.set(slotId, pet);
        return slotId;
      } catch {
        return null;
      }
    },
    async removeLast() {
      const last = [...pets.keys()].at(-1);
      if (last === undefined) return;
      pets.delete(last);
      await pawge.removePet(last);
    },
    injectFaults(count, slotId) {
      const id = slotId ?? [...pets.keys()][0];
      if (id !== undefined) pets.get(id)?.injectFaults(count);
    },
    snapshot: () => perception?.getSnapshot() ?? null,
    idOf: (el) => registrar?.register(el) ?? null,
    surfaces() {
      const out: SurfaceInfo[] = [];
      for (const [slotId, { surfaces, acquired }] of slotSurfaces) {
        out.push({ slotId, layer: 'body', rect: surfaces.body.rect });
        for (const s of acquired) {
          if (s.canvas.isConnected) out.push({ slotId, layer: s.layer, rect: s.rect });
          else acquired.delete(s);
        }
      }
      return out;
    },
    sandbox: () => {
      try {
        return fake.sandbox();
      } catch {
        return null;
      }
    },
    stage: () => stage,
  };
}
