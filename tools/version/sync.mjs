/**
 * Pawge 版本号单一源同步与校验工具
 * 权威源头：仓库根目录 package.json 的 "version" 字段
 *
 * 用法：
 *   node tools/version/sync.mjs          # 同步根版本号到全仓发布包、peer 范围与 WordPress 插件（--sync）
 *   node tools/version/sync.mjs --check  # 只检查不写入；任一处与根版本号漂移即明确报错并退出非零
 */
import fs from 'node:fs';
import path from 'node:path';
import { ROOT_DIR } from '../lib/paths.mjs';

const SEMVER_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

const PACKAGE_JSON_TARGETS = [
  'packages/pawge/package.json',
  'packages/adapters/react/package.json',
  'packages/adapters/vue/package.json',
  'packages/adapters/svelte/package.json',
  'packages/adapters/angular/package.json',
  'packages/adapters/wordpress/package.json',
  'packages/i18n/package.json',
  'packages/puppet/package.json',
  'packages/rig/package.json',
  'packages/core/package.json',
  'packages/cdn/package.json',
];

const PEER_PAWGE_TARGETS = [
  'packages/adapters/react/package.json',
  'packages/adapters/vue/package.json',
  'packages/adapters/svelte/package.json',
  'packages/adapters/angular/package.json',
];

const TEXT_PATTERN_TARGETS = [
  {
    rel: 'packages/adapters/wordpress/src/pawge.php',
    field: 'Plugin Header Version',
    re: /^([ \t]*\*[ \t]*Version:[ \t]*)([^\r\n]+?)([ \t]*\r?)$/m,
  },
  {
    rel: 'packages/adapters/wordpress/src/pawge.php',
    field: 'PAWGE_VERSION',
    re: /(define\(\s*'PAWGE_VERSION',\s*')([^']+)('\s*\);)/,
  },
  {
    rel: 'packages/adapters/wordpress/src/readme.txt',
    field: 'Stable tag',
    re: /^(Stable tag:[ \t]*)([^\r\n]+?)([ \t]*\r?)$/m,
  },
];

function serializeLikeOriginal(obj, raw) {
  const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  const endsWithNewline = raw.endsWith('\n');
  const trimmed = raw.trimEnd();
  const isSingleLine = !trimmed.includes('\n');
  let body = isSingleLine ? JSON.stringify(obj) : JSON.stringify(obj, null, 2).replace(/\n/g, eol);
  if (endsWithNewline) body += eol;
  return body;
}

function readSourceVersion() {
  const rootPkgPath = path.join(ROOT_DIR, 'package.json');
  const rootPkg = JSON.parse(fs.readFileSync(rootPkgPath, 'utf8'));
  const ver = typeof rootPkg.version === 'string' ? rootPkg.version.trim() : '';
  if (!SEMVER_RE.test(ver)) {
    throw new Error(`根 package.json 的 version 格式无效: ${JSON.stringify(rootPkg.version)}`);
  }
  return ver;
}

const isCheck = process.argv.includes('--check');
const version = readSourceVersion();
const peerRange = `^${version}`;

const drifts = [];
const synced = [];
let totalChecks = 0;

for (const rel of PACKAGE_JSON_TARGETS) {
  const abs = path.join(ROOT_DIR, rel);
  const raw = fs.readFileSync(abs, 'utf8');
  const pkg = JSON.parse(raw);
  let modified = false;

  totalChecks += 1;
  if (pkg.version !== version) {
    if (isCheck) {
      drifts.push({ rel, field: '.version', expected: version, actual: pkg.version });
    } else {
      pkg.version = version;
      modified = true;
      synced.push(`${rel} (.version -> ${version})`);
    }
  }

  if (PEER_PAWGE_TARGETS.includes(rel)) {
    totalChecks += 1;
    const actualPeer = pkg.peerDependencies?.['@pawge/pawge'];
    if (actualPeer !== peerRange) {
      if (isCheck) {
        drifts.push({ rel, field: ".peerDependencies['@pawge/pawge']", expected: peerRange, actual: actualPeer });
      } else {
        pkg.peerDependencies = pkg.peerDependencies || {};
        pkg.peerDependencies['@pawge/pawge'] = peerRange;
        modified = true;
        synced.push(`${rel} (.peerDependencies['@pawge/pawge'] -> ${peerRange})`);
      }
    }
  }

  if (modified) {
    fs.writeFileSync(abs, serializeLikeOriginal(pkg, raw), 'utf8');
  }
}

for (const spec of TEXT_PATTERN_TARGETS) {
  const abs = path.join(ROOT_DIR, spec.rel);
  const raw = fs.readFileSync(abs, 'utf8');
  const m = raw.match(spec.re);
  totalChecks += 1;
  if (!m) {
    drifts.push({ rel: spec.rel, field: spec.field, expected: version, actual: '<未匹配到版本标记>' });
    continue;
  }
  const actual = m[2].trim();
  if (actual !== version) {
    if (isCheck) {
      drifts.push({ rel: spec.rel, field: spec.field, expected: version, actual });
    } else {
      const updated = raw.replace(spec.re, (_, prefix, _old, suffix) => `${prefix}${version}${typeof suffix === 'string' ? suffix : ''}`);
      fs.writeFileSync(abs, updated, 'utf8');
      synced.push(`${spec.rel} (${spec.field} -> ${version})`);
    }
  }
}

if (isCheck) {
  if (drifts.length > 0) {
    console.error(`版本单一源校验失败（源: package.json = ${version}），发现 ${drifts.length} 处漂移:`);
    for (const d of drifts) {
      console.error(`  [DRIFT] ${d.rel} (${d.field}): 期望 ${JSON.stringify(d.expected)}，实际 ${JSON.stringify(d.actual)}`);
    }
    process.exit(1);
  }
  console.log(`[OK] 版本单一源校验通过 (package.json = ${version}，共核对 ${totalChecks} 处目标)`);
} else {
  if (synced.length > 0) {
    console.log(`[SYNC] 已从根 package.json (${version}) 同步 ${synced.length} 处版本:`);
    synced.forEach((line) => console.log(`  - ${line}`));
  } else {
    console.log(`[OK] 全部 ${totalChecks} 处目标已与根 package.json (${version}) 保持一致`);
  }
}
