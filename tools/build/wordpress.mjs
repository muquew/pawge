/**
 * Pawge WordPress 插件构建脚本（packages/adapters/wordpress/dist/）
 * - 自动拷贝仓库当前构建产出的 dist/pawge.min.js 与 dist/packs/bookmark.petpack.json
 * - 组装标准插件目录 packages/adapters/wordpress/dist/pawge/
 * - 生成可分发且跨平台零依赖的标准插件安装包 packages/adapters/wordpress/dist/pawge.zip
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { ROOT_DIR } from '../lib/paths.mjs';
import { renderWordPressPhpCatalog } from '../lib/i18n.mjs';
import { buildZipBuffer, collectFiles } from '../lib/zip.mjs';

const rootDistDir = path.join(ROOT_DIR, 'dist');
const wpPkgDir = path.join(ROOT_DIR, 'packages', 'adapters', 'wordpress');
const wpDistDir = path.join(wpPkgDir, 'dist');
const pluginStageDir = path.join(wpDistDir, 'pawge');
const zipOutPath = path.join(wpDistDir, 'pawge.zip');

function ensurePrerequisiteArtifacts() {
  const required = [
    path.join(rootDistDir, 'pawge.min.js'),
    path.join(rootDistDir, 'packs', 'bookmark.petpack.json'),
  ];
  if (required.every((p) => fs.existsSync(p))) return;

  execFileSync(process.execPath, [path.join(ROOT_DIR, 'tools', 'pack', 'pack.mjs'), '--all'], { stdio: 'inherit' });
  execFileSync(process.execPath, [path.join(ROOT_DIR, 'tools', 'build', 'cdn.mjs')], { stdio: 'inherit' });
}

ensurePrerequisiteArtifacts();

fs.rmSync(wpDistDir, { recursive: true, force: true });
fs.mkdirSync(path.join(pluginStageDir, 'assets', 'packs'), { recursive: true });

fs.copyFileSync(path.join(wpPkgDir, 'src', 'pawge.php'), path.join(pluginStageDir, 'pawge.php'));
fs.writeFileSync(path.join(pluginStageDir, 'i18n.php'), renderWordPressPhpCatalog(ROOT_DIR), 'utf8');
fs.copyFileSync(path.join(wpPkgDir, 'src', 'uninstall.php'), path.join(pluginStageDir, 'uninstall.php'));
fs.copyFileSync(path.join(wpPkgDir, 'src', 'readme.txt'), path.join(pluginStageDir, 'readme.txt'));
fs.copyFileSync(path.join(wpPkgDir, 'LICENSE'), path.join(pluginStageDir, 'LICENSE'));

// 严格拷贝仓库当前最新构建产物（不手抄、不外链）
fs.copyFileSync(path.join(rootDistDir, 'pawge.min.js'), path.join(pluginStageDir, 'assets', 'pawge.min.js'));
fs.copyFileSync(path.join(rootDistDir, 'packs', 'bookmark.petpack.json'), path.join(pluginStageDir, 'assets', 'packs', 'bookmark.petpack.json'));

const entries = collectFiles(pluginStageDir, 'pawge');
const zipBuf = buildZipBuffer(entries);
fs.writeFileSync(zipOutPath, zipBuf);

console.log(`WordPress  : packages/adapters/wordpress/dist/pawge.zip (${(zipBuf.length / 1024).toFixed(2)} KB | ${entries.length} files)`);
