import type { JSX } from 'react';
import { useState } from 'react';
import { ControlPanel, type DebugFlags } from './ControlPanel.js';
import { DebugOverlay } from './DebugOverlay.js';
import { Playground } from './playground/Playground.js';
import type { StudioRuntime } from './runtime.js';

export function App({ runtime }: { readonly runtime: StudioRuntime }): JSX.Element {
  const [flags, setFlags] = useState<DebugFlags>({ platforms: false, materials: false, avoidZones: false, surfaces: false, layerBody: true, layerFxUnder: true, layerFxOver: true, rerender: true });
  return (
    <>
      <Playground rerender={flags.rerender} />
      <DebugOverlay runtime={runtime} flags={flags} />
      <ControlPanel runtime={runtime} flags={flags} onFlags={setFlags} />
    </>
  );
}
