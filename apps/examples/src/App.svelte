<script lang="ts">
  import { pawge } from '@pawge/sdk/svelte';

  let shown = $state(true);

  /** 卸载 / 重新挂载挂着 action 的元素 */
  export function toggle(): void {
    shown = !shown;
  }
</script>

{#if shown}
  <div use:pawge={{ pets: 'bookmark,chameleon' }}></div>
{/if}
