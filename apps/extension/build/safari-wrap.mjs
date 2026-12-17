// @ts-check
/**
 * Safari 包装工程（蓝图 7.7 第 3 条）：Safari 的 Web Extension 需要装进一个 macOS / iOS 应用里分发。
 * 在 macOS 上用 Xcode 自带的转换器把 dist/safari 生成 Xcode 工程（dist/safari-xcode）；其他系统上只说明怎么做。
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = path.join(root, 'dist', 'safari');
const out = path.join(root, 'dist', 'safari-xcode');
/** 发布者自己的包标识；默认值只用于本机试装 */
const bundleId = process.env['PAWGE_SAFARI_BUNDLE_ID'] ?? 'local.pawge.extension';

if (!existsSync(src)) {
  console.error('先运行 pnpm --filter @pawge/extension build 生成 dist/safari');
  process.exit(1);
}
if (process.platform !== 'darwin') {
  console.log(`Safari 包装工程需要在 macOS 上用 Xcode 生成：\n  xcrun safari-web-extension-converter "${src}" --project-location "${out}" --app-name Pawge --bundle-identifier ${bundleId} --swift --no-open --force`);
  process.exit(0);
}
const r = spawnSync('xcrun', ['safari-web-extension-converter', src, '--project-location', out, '--app-name', 'Pawge', '--bundle-identifier', bundleId, '--swift', '--no-open', '--force'], { stdio: 'inherit' });
process.exit(r.status ?? 1);
