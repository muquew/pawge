declare module '*.svelte' {
  import type { Component } from 'svelte';
  const component: Component<Record<string, never>, { toggle(): void }>;
  export default component;
}
