<script>
  import { onMount, onDestroy } from 'svelte';
  import { mount } from '@pawge/pawge';

  export let pet;
  export let autonomy = undefined;
  export let spawn = undefined;
  export let container = undefined;
  export let size = undefined;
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
