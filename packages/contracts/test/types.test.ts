import { describe, expectTypeOf, it } from 'vitest';
import type {
  BrainDecision,
  EntityId,
  PawgeRuntimeModules,
  PetDirectorCommand,
  PetModule,
  PetSkillMeta,
  PresenceAdapter,
  Rect2D,
  SafetyVerdict,
  SlotDomSandbox,
  StageHooks,
  StageInteractionEvent,
} from '../src/index.js';

/** 穷尽性辅助：联合类型新增成员而处理方未覆盖时编译失败 */
function assertNever(x: never): never {
  throw new Error(String(x));
}

describe('契约类型', () => {
  it('EntityId 是品牌类型，普通字符串不能冒充', () => {
    // @ts-expect-error 裸字符串不是 EntityId，必须经内核登记取得
    const id: EntityId = 'el-1';
    expectTypeOf(id).toExtend<string>();
  });

  it('兼容 exactOptionalPropertyTypes：可选成员显式接受 undefined', () => {
    const meta: PetSkillMeta = { id: 's', nameKey: 'k', maxTier: 'overlay', trigger: 'auto', descKey: undefined, cooldownSec: undefined };
    expectTypeOf(meta.descKey).toEqualTypeOf<string | undefined>();
  });

  it('只读：契约对象不可被写', () => {
    const r: Rect2D = { x: 0, y: 0, width: 1, height: 1 };
    // @ts-expect-error Rect2D 的全部成员都是只读的
    r.x = 1;
  });

  it('PetDirectorCommand 可穷尽处理', () => {
    const handle = (cmd: PetDirectorCommand): string => {
      switch (cmd.type) {
        case 'goToPlatform':
        case 'goToPoint':
        case 'castSkill':
        case 'say':
        case 'hostCue':
        case 'roamExit':
        case 'roamEnter':
        case 'rest':
          return cmd.type;
        default:
          return assertNever(cmd);
      }
    };
    expectTypeOf(handle).returns.toEqualTypeOf<string>();
  });

  it('StageInteractionEvent 与 BrainDecision 可穷尽处理', () => {
    const ev = (e: StageInteractionEvent): number => {
      switch (e.type) {
        case 'hoverStart':
        case 'hoverEnd':
        case 'tap':
        case 'doubleTap':
        case 'grabStart':
          return e.x;
        case 'pet':
          return e.intensity;
        case 'dragMove':
          return e.dx;
        case 'throwRelease':
          return e.vx;
        default:
          return assertNever(e);
      }
    };
    const dec = (d: BrainDecision): string => {
      switch (d.type) {
        case 'pose':
        case 'navigate':
        case 'wanderPlatform':
        case 'peek':
        case 'castSkill':
        case 'sleep':
          return d.type;
        default:
          return assertNever(d);
      }
    };
    expectTypeOf(ev).toBeFunction();
    expectTypeOf(dec).toBeFunction();
  });

  it('组装根契约：independent 模式漫游后端可为 null，舞台必须拿到 StageHooks', () => {
    expectTypeOf<ReturnType<PawgeRuntimeModules['createPresence']>>().toEqualTypeOf<PresenceAdapter | null>();
    expectTypeOf<Parameters<PawgeRuntimeModules['createStage']>[0]['hooks']>().toEqualTypeOf<StageHooks>();
  });

  it('宠物只能经槽位门面打开会话，拿不到根控制器', () => {
    expectTypeOf<SlotDomSandbox>().not.toHaveProperty('rollbackAll');
    expectTypeOf<SlotDomSandbox>().not.toHaveProperty('preemptAtPoint');
  });

  it('PetModule 的必备成员', () => {
    expectTypeOf<PetModule>().toHaveProperty('mount');
    expectTypeOf<PetModule>().toHaveProperty('update');
    expectTypeOf<PetModule>().toHaveProperty('hitTest');
    expectTypeOf<PetModule>().toHaveProperty('getPaintBounds');
    expectTypeOf<SafetyVerdict['mode']>().toEqualTypeOf<'normal' | 'avertGaze' | 'yieldInput' | 'yieldModal' | 'dragged' | 'quiet'>();
  });
});
