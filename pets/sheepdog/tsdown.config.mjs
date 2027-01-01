// @ts-check
import { libraryConfig } from '../../tsdown.base.mjs';

// the model is a file of its own, so that it is only loaded when a sheepdog is
export default libraryConfig({ entry: ['src/index.ts', 'src/card.ts', 'src/art/model-data.ts'] });
