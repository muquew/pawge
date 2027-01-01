/** Unpacks the sheepdog's model, once for all sheepdogs on the page. Its data is a chunk of its own, loaded only when a sheepdog is made. */
import { loadToonModel, type ToonModel } from '@pawge/kit-render-3d';

let loading: Promise<ToonModel> | null = null;

async function unpack(): Promise<ToonModel> {
  const { SHEEPDOG_GLB_GZ } = await import('./model-data.js');
  const packed = Uint8Array.from(atob(SHEEPDOG_GLB_GZ), (c) => c.charCodeAt(0));
  const stream = new Blob([packed]).stream().pipeThrough(new DecompressionStream('gzip'));
  return loadToonModel(new Uint8Array(await new Response(stream).arrayBuffer()));
}

/** The model, shared and read-only. Tries again next time if it fails */
export function loadSheepdogModel(): Promise<ToonModel> {
  loading ??= unpack().catch((error: unknown) => {
    loading = null;
    throw error;
  });
  return loading;
}
