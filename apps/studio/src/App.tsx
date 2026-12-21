import type { JSX } from 'react';
import { useState } from 'react';
import { ControlPanel, type DebugFlags } from './ControlPanel.js';
import { DebugOverlay } from './DebugOverlay.js';
import { ArticlePage } from './playground/ArticlePage.js';
import { Playground } from './playground/Playground.js';
import type { StudioRuntime } from './runtime.js';

export function App({ runtime }: { readonly runtime: StudioRuntime }): JSX.Element {
  const [flags, setFlags] = useState<DebugFlags>({ platforms: false, materials: false, avoidZones: false, surfaces: false, layerBody: true, layerFxUnder: true, layerFxOver: true, rerender: true });
  return (
    <>
      {/* ?page=article：一篇普通随笔代替拓扑试验场 */}
      {new URLSearchParams(location.search).get('page') === 'article' ? <ArticlePage /> : <Playground rerender={flags.rerender} />}
      <DebugOverlay runtime={runtime} flags={flags} />
      <ControlPanel runtime={runtime} flags={flags} onFlags={setFlags} />
    </>
  );
}
