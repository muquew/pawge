// @ts-check
import { playwright } from '@vitest/browser-playwright';
import { defineProject } from 'vitest/config';

/** WebGL2 渲染、上下文丢失恢复与射线拾取要在真实浏览器中验证：Vitest Browser Mode（本地用 PAWGE_E2E_BROWSERS 限定引擎，CI 跑三引擎） */
const browsers = (process.env['PAWGE_E2E_BROWSERS'] ?? 'chromium,firefox,webkit').split(',');

export default defineProject({
  resolve: { conditions: ['@pawge/source'] },
  test: {
    name: 'kit-render-3d',
    include: ['test/**/*.test.ts'],
    browser: {
      enabled: true,
      headless: true,
      // 无 GPU 的 CI 上 Firefox 无头模式默认拿不到 WebGL：越过驱动黑名单、在内容进程里用 Mesa 软件渲染（其余引擎忽略该选项）
      provider: playwright({
        launchOptions: {
          firefoxUserPrefs: {
            'webgl.force-enabled': true,
            'webgl.forbid-software': false,
            'webgl.disabled': false,
            'webgl.enable-webgl2': true,
            'webgl.out-of-process': false,
            'layers.gpu-process.enabled': false,
          },
        },
      }),
      instances: browsers.map((browser) => ({ browser })),
      screenshotFailures: false,
    },
  },
});
