import { DUMMY_CHARACTER } from '@pawge/pet-dummy-box';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ArtBench } from './ArtBench.js';
import { placeholderAssets } from './backends.js';
import { PreviewEngine } from './preview.js';
import './art.css';

declare global {
  interface Window {
    /** 端到端用例入口（只在 Studio 中存在） */
    __pawgeArt?: { readonly engine: PreviewEngine; readonly ready: Promise<void> };
  }
}

async function start(): Promise<void> {
  const root = document.getElementById('root');
  if (!root) return;
  const character = DUMMY_CHARACTER;
  const engine = new PreviewEngine(character, await placeholderAssets(character));
  createRoot(root).render(
    <StrictMode>
      <ArtBench engine={engine} character={character} />
    </StrictMode>,
  );
  window.__pawgeArt = { engine, ready: Promise.resolve() };
}

void start();
