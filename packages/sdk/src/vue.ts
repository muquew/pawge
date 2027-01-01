import type { PawgeInstance, PawgeOptions } from '@pawge/contracts';
import { defineComponent, onBeforeUnmount, onMounted, shallowRef, watch, type Component, type PropType, type ShallowRef } from 'vue';
import { createPawge } from './create.js';
import { withPetNames } from './declarative.js';
import { acquirePawge, applyLiveOptions, liveOptionsKey, type PawgeLease } from './shared.js';

/**
 * Vue 3 封装（蓝图 7.5）：onMounted 取用页面级实例，onBeforeUnmount 归还引用。服务端渲染时两个钩子都不执行。
 * The component's live options (muted, domEffects, scale, skillFrequency, locale) follow its `options` prop.
 */
export interface UsePawgeInput {
  readonly options?: PawgeOptions | undefined;
  /** 官方宠物名（`bookmark`、`chameleon`、`sheepdog`）；options.pets 非空时忽略 */
  readonly pets?: ReadonlyArray<string> | string | undefined;
}


export function usePawge(input: UsePawgeInput = {}): ShallowRef<PawgeInstance | null> {
  const instance = shallowRef<PawgeInstance | null>(null);
  let lease: PawgeLease | null = null;
  onMounted(() => {
    lease = acquirePawge(withPetNames(input.options, input.pets), createPawge);
    instance.value = lease.instance;
  });
  onBeforeUnmount(() => {
    lease?.release();
    lease = null;
    instance.value = null;
  });
  return instance;
}

/** 不渲染任何 DOM 的组件形式：`<PawgeCompanion pets="bookmark" @ready="..." />` */
export const PawgeCompanion: Component = defineComponent({
  name: 'PawgeCompanion',
  props: {
    options: { type: Object as PropType<PawgeOptions>, default: undefined },
    pets: { type: [String, Array] as PropType<string | ReadonlyArray<string>>, default: undefined },
  },
  emits: { ready: (pawge: PawgeInstance) => typeof pawge === 'object' },
  setup(props, { emit }) {
    const instance = usePawge({ options: props.options, pets: props.pets });
    onMounted(() => {
      if (instance.value) emit('ready', instance.value);
    });
    watch(
      () => liveOptionsKey(props.options),
      () => {
        if (instance.value) applyLiveOptions(instance.value, props.options);
      },
    );
    return () => null;
  },
});
