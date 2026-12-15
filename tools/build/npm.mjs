/**
 * Pawge 可发布 npm 包产物构建脚本（packages/pawge/dist/）
 * - 生成 ESM (index.mjs)、CJS (index.cjs)、宠物包模块 (pets/{bookmark,chameleon}.{mjs,cjs})
 * - 同步复制单文件浏览器脚本 (pawge.js / pawge.min.js) 与标准纯数据宠物包 (packs/*.petpack.*)
 * - 确保脚本直引（CDN）、ESM import 与 CJS require 共用同一份底座源码
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
import { ROOT_DIR } from '../lib/paths.mjs';
import { PUBLIC_EXPORTS, assemblePawgeBody } from '../lib/pawge-bundle.mjs';

const rootDistDir = path.join(ROOT_DIR, 'dist');
const npmDistDir = path.join(ROOT_DIR, 'packages', 'pawge', 'dist');

function ensurePrerequisiteArtifacts() {
  const required = [
    path.join(rootDistDir, 'pawge.js'),
    path.join(rootDistDir, 'pawge.min.js'),
    path.join(rootDistDir, 'packs', 'bookmark.petpack.json'),
    path.join(rootDistDir, 'packs', 'bookmark.petpack.js'),
    path.join(rootDistDir, 'packs', 'chameleon.petpack.json'),
    path.join(rootDistDir, 'packs', 'chameleon.petpack.js'),
  ];
  if (required.every((p) => fs.existsSync(p))) return;

  execFileSync(process.execPath, [path.join(ROOT_DIR, 'tools', 'pack', 'pack.mjs'), '--all'], { stdio: 'inherit' });
  execFileSync(process.execPath, [path.join(ROOT_DIR, 'tools', 'build', 'cdn.mjs')], { stdio: 'inherit' });
}

ensurePrerequisiteArtifacts();

const runtimeBody = assemblePawgeBody(ROOT_DIR);
const exportNames = PUBLIC_EXPORTS.map((name) => `  ${name},`).join('\n');

const esmEntry = `/*!
 * Pawge npm ESM Runtime (Puppet + Page Perception + Walker + BehaviourBrain + mount)
 */
const Pawge = (function (global) {
  'use strict';

${runtimeBody}

  return Pawge;
})(typeof window !== 'undefined' ? window : globalThis);

export const {
${exportNames}
} = Pawge;

export default Pawge;
`;

const cjsEntry = `/*!
 * Pawge npm CommonJS Runtime (Puppet + Page Perception + Walker + BehaviourBrain + mount)
 */
'use strict';

const Pawge = (function (global) {
${runtimeBody}

  return Pawge;
})(typeof window !== 'undefined' ? window : globalThis);

module.exports = Pawge;
`;

const PET_IDS = ['bookmark', 'chameleon'];
const petPackJson = Object.fromEntries(PET_IDS.map((id) => [
  id, fs.readFileSync(path.join(rootDistDir, 'packs', `${id}.petpack.json`), 'utf8').trim(),
]));
const petModule = (id) => ({
  esm: `const ${id} = ${petPackJson[id]};\nexport { ${id} };\nexport default ${id};\n`,
  cjs: `'use strict';\nmodule.exports = ${petPackJson[id]};\n`,
});

fs.rmSync(npmDistDir, { recursive: true, force: true });
fs.mkdirSync(path.join(npmDistDir, 'pets'), { recursive: true });
fs.mkdirSync(path.join(npmDistDir, 'packs'), { recursive: true });

const filesToWrite = [
  [path.join(npmDistDir, 'index.mjs'), esmEntry],
  [path.join(npmDistDir, 'index.cjs'), cjsEntry],
  ...PET_IDS.flatMap((id) => [
    [path.join(npmDistDir, 'pets', `${id}.mjs`), petModule(id).esm],
    [path.join(npmDistDir, 'pets', `${id}.cjs`), petModule(id).cjs],
  ]),
];

for (const [target, content] of filesToWrite) {
  fs.writeFileSync(target, content, 'utf8');
  if (target.endsWith('.cjs')) {
    new vm.Script(content, { filename: path.relative(ROOT_DIR, target) });
  } else {
    execFileSync(process.execPath, ['--check', target]);
  }
}

for (const rel of ['pawge.js', 'pawge.min.js', ...PET_IDS.flatMap((id) => [`packs/${id}.petpack.json`, `packs/${id}.petpack.js`])]) {
  fs.copyFileSync(path.join(rootDistDir, rel), path.join(npmDistDir, rel));
}

const esmKB = (Buffer.byteLength(esmEntry) / 1024).toFixed(2);
const cjsKB = (Buffer.byteLength(cjsEntry) / 1024).toFixed(2);
const packKB = PET_IDS.map((id) => `${id} ${(Buffer.byteLength(petPackJson[id]) / 1024).toFixed(2)} KB`).join(' | ');
console.log(`npm Package: packages/pawge/dist/ (ESM ${esmKB} KB | CJS ${cjsKB} KB | packs ${packKB})`);
