import { buildPlaceholderGlb } from '@pawge/kit-render-3d';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ArtBench } from './ArtBench.js';
import { artSubjects } from './backends.js';
import { PreviewEngine } from './preview.js';
import '../ui.css';
import './art.css';

declare global {
  interface Window {
    /** 端到端用例入口（只在 Studio 中存在） */
    __pawgeArt?: { readonly engine: PreviewEngine; readonly ready: Promise<void>; readonly placeholderGlb: () => number[] };
  }
}

async function start(): Promise<void> {
  const root = document.getElementById('root');
  if (!root) return;
  const subjects = await artSubjects();
  const wanted = new URLSearchParams(location.search).get('subject');
  const first = subjects.find((x) => x.id === wanted) ?? subjects[0];
  if (!first) return;
  const engine = new PreviewEngine(first.character, first.assets);
  createRoot(root).render(
    <StrictMode>
      <ArtBench engine={engine} subjects={subjects} initial={first.id} />
    </StrictMode>,
  );
  window.__pawgeArt = { engine, ready: Promise.resolve(), placeholderGlb: () => Array.from(buildPlaceholderGlb(first.character)) };
}

void start();
