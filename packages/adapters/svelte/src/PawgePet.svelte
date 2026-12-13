<script>
  import { onMount, onDestroy } from 'svelte';
  import { mount } from '@pawge/pawge';

  export let pet;
  export let autonomy = undefined;
  export let spawn = undefined;
  export let container = undefined;
  export let size = undefined;
  export let skills = undefined;
  export let speech = undefined;
  export let skillFrequency = undefined;
  export let skillEffects = undefined;
  export let onSkill = undefined;
  export let onStateChange = undefined;

  let mounted = false;
  let activeHandle = null;
  let activePetRef;

  function syncPet(nextPet) {
    if (!mounted || typeof window === 'undefined' || typeof document === 'undefined') return;
    if (activeHandle) {
      activeHandle.destroy();
      activeHandle = null;
    }
    activePetRef = nextPet;
    if (!nextPet) return;
    activeHandle = mount({
      pet: nextPet,
      autonomy,
      spawn,
      container,
      size,
      skills,
      speech,
      skillFrequency,
      skillEffects,
      onSkill: typeof onSkill === 'function'
        ? (payload) => {
            if (typeof onSkill === 'function') {
              onSkill(payload);
            }
          }
        : undefined,
      onStateChange: typeof onStateChange === 'function'
        ? (snap) => {
            if (typeof onStateChange === 'function') {
              onStateChange(snap);
            }
          }
        : undefined,
    });
  }

  onMount(() => {
    mounted = true;
    syncPet(pet);
  });

  $: if (mounted && pet !== activePetRef) {
    syncPet(pet);
  }

  onDestroy(() => {
    mounted = false;
    activePetRef = undefined;
    if (activeHandle) {
      activeHandle.destroy();
      activeHandle = null;
    }
  });
</script>
