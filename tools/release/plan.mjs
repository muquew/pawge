// @ts-check
/** 发布脚本里的纯逻辑：发布顺序、失败怎么处理、发布说明取哪一段 */

/**
 * @typedef {{ name: string; version: string; dir: string; deps: readonly string[] }} Pkg
 */

/**
 * 被依赖的先发：中途停下时，已经发出去的包总能装上。同一层按名字排，每次顺序都一样。
 * @param {readonly Pkg[]} pkgs @returns {Pkg[]}
 */
export function publishOrder(pkgs) {
  const byName = new Map(pkgs.map((p) => [p.name, p]));
  /** @type {Pkg[]} */
  const out = [];
  /** @type {Set<string>} */
  const visiting = new Set();
  /** @param {Pkg} p */
  const visit = (p) => {
    if (out.includes(p)) return;
    if (visiting.has(p.name)) throw new Error(`依赖成环：${[...visiting, p.name].join(' → ')}`);
    visiting.add(p.name);
    for (const d of [...p.deps].sort()) {
      const dep = byName.get(d);
      if (dep) visit(dep);
    }
    visiting.delete(p.name);
    out.push(p);
  };
  for (const p of [...pkgs].sort((a, b) => a.name.localeCompare(b.name))) visit(p);
  return out;
}

/**
 * 全部包同一个版本号（.changeset/config.json 的 fixed）。
 * @param {readonly Pkg[]} pkgs
 */
export function releaseVersion(pkgs) {
  const versions = [...new Set(pkgs.map((p) => p.version))];
  const [version] = versions;
  if (version === undefined || versions.length !== 1) throw new Error(`各包版本号应当一致，现在有：${versions.join('、')}`);
  if (version === '0.0.0') throw new Error('版本号还是 0.0.0，先用 pnpm changeset version 定版');
  return version;
}

/**
 * npm publish 失败之后怎么办：
 * - `published`：这个版本已经在 npm 上了（上一次跑到一半，或正在等 npm 处理），当作发好了；
 * - `rate-limited`：发得太快，要等得久一点；
 * - `retry`：npm 或签名服务一时出错，过一会儿再试。换身份凭证失败时 npm 只报 ENEEDAUTH，也算在内；
 * - `fatal`：权限、包内容之类，再试也没用。
 * @param {string} output @returns {'published' | 'rate-limited' | 'retry' | 'fatal'}
 */
export function afterFailure(output) {
  if (/EPUBLISHCONFLICT|cannot publish over (?:the )?(?:previously )?(?:published|existing) version/i.test(output)) return 'published';
  if (/\bE429\b|too many requests/i.test(output)) return 'rate-limited';
  if (/\bE5\d\d\b|\bE409\b|ECONNRESET|ETIMEDOUT|EAI_AGAIN|ENOTFOUND|TLOG_|SIGNING_CERTIFICATE|IDENTITY_TOKEN_READ|ENEEDAUTH|rekor|fulcio|socket hang up|network/i.test(output)) return 'retry';
  return 'fatal';
}

/**
 * CHANGELOG.md 里这个版本的那一段，不含标题。
 * @param {string} changelog @param {string} version
 */
export function notesFor(changelog, version) {
  const lines = changelog.split('\n');
  const start = lines.findIndex((l) => l === `## ${version}` || l.startsWith(`## ${version} `));
  if (start < 0) throw new Error(`CHANGELOG.md 里没有 ## ${version}`);
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => l.startsWith('## '));
  const notes = (end < 0 ? rest : rest.slice(0, end)).join('\n').trim();
  if (notes === '') throw new Error(`CHANGELOG.md 的 ## ${version} 是空的`);
  return `${notes}\n`;
}
