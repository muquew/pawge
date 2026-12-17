// @ts-check
import noHostContentRead from './rules/no-host-content-read.mjs';
import noNetwork from './rules/no-network.mjs';
import noUnsafeHtml from './rules/no-unsafe-html.mjs';
import noUnload from './rules/no-unload.mjs';
import noToplevelBrowserGlobals from './rules/no-toplevel-browser-globals.mjs';
import noTabUrlTitle from './rules/no-tab-url-title.mjs';

/** @type {import('eslint').ESLint.Plugin} */
const plugin = /** @type {any} */ ({
  meta: { name: '@pawge/eslint-plugin', version: '0.0.0' },
  rules: {
    'no-host-content-read': noHostContentRead,
    'no-network': noNetwork,
    'no-unsafe-html': noUnsafeHtml,
    'no-unload': noUnload,
    'no-toplevel-browser-globals': noToplevelBrowserGlobals,
    'no-tab-url-title': noTabUrlTitle,
  },
});

export default plugin;
