// @ts-check
import react from '@vitejs/plugin-react';
import { defaultClientConditions, defineConfig } from 'vite';

/**
 * 试验场以严苛 CSP 运行（蓝图 9.2 第 1 条、11.4）：无内联脚本、无内联样式表、无 eval。
 * 跨域 iframe 由同一份构建在相邻端口提供（端口不同即不同源）。
 */
export const STUDIO_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data: blob:",
  "media-src 'self' blob: mediastream:",
  "frame-src http://127.0.0.1:* http://localhost:*",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

export default defineConfig({
  plugins: [react()],
  resolve: { conditions: ['@pawge/source', ...defaultClientConditions] },
  build: { target: 'es2022', sourcemap: true, rollupOptions: { input: { main: 'index.html', frame: 'frame.html', roam: 'roam.html', art: 'art.html', strict: 'strict.html' } } },
  preview: { headers: { 'Content-Security-Policy': STUDIO_CSP } },
});
