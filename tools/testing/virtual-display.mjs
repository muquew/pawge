// @ts-check
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';

/** 无 GPU 的 CI 上 Firefox 默认拿不到 WebGL：越过驱动黑名单、在内容进程里用 Mesa 软件渲染（其余引擎忽略这些选项） */
export const SOFTWARE_WEBGL_PREFS = {
  'webgl.force-enabled': true,
  'webgl.forbid-software': false,
  'webgl.disabled': false,
  'webgl.enable-webgl2': true,
  'webgl.out-of-process': false,
  'layers.gpu-process.enabled': false,
};

/**
 * 无头 Firefox 在 Linux 上没有可用的原生 GL（FEATURE_FAILURE_WEBGL_EXHAUSTED_DRIVERS），而 Firefox 不提供软件 WebGL 路径。
 * CI 上为 Firefox 起一个 Xvfb 虚拟显示，以有头模式运行，经 Mesa llvmpipe 拿到 WebGL2；其余引擎照常无头。
 * 本地没有 Xvfb 时不做任何事；已有显示时直接用它。
 *
 * @param {readonly string[]} browsers 这一轮要跑的引擎
 * @returns {boolean} Firefox 能不能以有头模式跑
 */
export function ensureVirtualDisplay(browsers) {
  if (process.platform !== 'linux' || !process.env['CI'] || !browsers.includes('firefox')) return false;
  if (process.env['DISPLAY']) return true;
  if (spawnSync('sh', ['-c', 'command -v Xvfb'], { stdio: 'ignore' }).status !== 0) return false;
  const display = ':97';
  const xvfb = spawn('Xvfb', [display, '-screen', '0', '1280x1024x24', '-nolisten', 'tcp'], { stdio: 'ignore', detached: true });
  xvfb.unref();
  process.on('exit', () => {
    try {
      xvfb.kill();
    } catch {
      // 已退出
    }
  });
  const socket = `/tmp/.X11-unix/X${display.slice(1)}`;
  const deadline = Date.now() + 5000;
  const sleeper = new Int32Array(new SharedArrayBuffer(4));
  while (!existsSync(socket) && Date.now() < deadline) Atomics.wait(sleeper, 0, 0, 50);
  if (!existsSync(socket)) return false;
  process.env['DISPLAY'] = display;
  return true;
}
