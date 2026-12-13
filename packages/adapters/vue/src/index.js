import { defineComponent, onMounted, onBeforeUnmount, watch } from 'vue';
import { mount } from '@pawge/pawge';

/**
 * Pawge Vue 3 适配组件（薄生命周期桥接，无额外 DOM 外壳，SSR/Nuxt 安全）
 */
export const PawgePet = defineComponent({
  name: 'PawgePet',
  props: {
    pet: { type: [Object, String], required: true },
    autonomy: { type: Boolean, default: undefined },
    spawn: { type: [String, Object], default: undefined },
    container: { type: Object, default: undefined },
    size: { type: Number, default: undefined },
    skills: { type: Boolean, default: undefined },
    speech: { type: Boolean, default: undefined },
    skillFrequency: { type: String, default: undefined },
    skillEffects: { type: String, default: undefined },
    onSkill: { type: Function, default: undefined },
    onStateChange: { type: Function, default: undefined },
  },
  setup(props) {
    let activeHandle = null;
    let mounted = false;

    const cleanup = () => {
      if (activeHandle) {
        activeHandle.destroy();
        activeHandle = null;
      }
    };

    const mountCurrent = () => {
      if (!mounted || typeof window === 'undefined' || typeof document === 'undefined') return;
      cleanup();
      if (!props.pet) return;
      activeHandle = mount({
        pet: props.pet,
        autonomy: props.autonomy,
        spawn: props.spawn,
        container: props.container,
        size: props.size,
        skills: props.skills,
        speech: props.speech,
        skillFrequency: props.skillFrequency,
        skillEffects: props.skillEffects,
        onSkill: typeof props.onSkill === 'function'
          ? (payload) => {
              if (typeof props.onSkill === 'function') {
                props.onSkill(payload);
              }
            }
          : undefined,
        onStateChange: typeof props.onStateChange === 'function'
          ? (snap) => {
              if (typeof props.onStateChange === 'function') {
                props.onStateChange(snap);
              }
            }
          : undefined,
      });
    };

    onMounted(() => {
      mounted = true;
      mountCurrent();
    });

    watch(
      () => props.pet,
      () => {
        if (mounted) {
          mountCurrent();
        }
      },
    );

    onBeforeUnmount(() => {
      mounted = false;
      cleanup();
    });

    return () => null;
  },
});

export default PawgePet;
