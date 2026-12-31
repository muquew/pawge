/**
 * README 的门面、转发链接时带出来的图和宣传短片（docs/BRAND.md 第 7 节）：真宠物在真网页上跑，鼠标是真的，逐帧截下来再按剪辑表剪。
 *
 *   pnpm --filter @pawge/studio build
 *   PAWGE_FILM_SANS_ZH=<Noto Sans SC 可变字体> node apps/studio/scripts/render-readme.mjs [zh|en] [story|share|film|buttons …]
 *
 * 要用到 python3 + Pillow、img2webp（libwebp）；短片还要 ffmpeg，写到 apps/studio/dist/film。PAWGE_KEEP_FILM=1 留下逐帧的图，方便自查。
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { CUTS } from './readme/cuts.mjs';
import { button, BUTTONS } from './readme/pages.mjs';
import { blankFile, FPS, frameFile, openRig, python, REPO, runTake, snap, timeOf } from './readme/rig.mjs';
import { take as takeOf } from './readme/takes.mjs';

const args = process.argv.slice(2);
const langs = ['zh', 'en'].filter((l) => args.includes(l) || !args.some((a) => a === 'zh' || a === 'en'));
const ALL = [...Object.keys(CUTS), 'buttons'];
// 写错一个字就会全部重拍，几分钟白跑，还盖掉已经看过的
const unknown = args.filter((a) => !['zh', 'en', ...ALL].includes(a));
if (unknown.length > 0) throw new Error(`不认识：${unknown.join('、')}。可以写 zh、en、${ALL.join('、')}`);
const names = ALL.filter((n) => args.includes(n) || !args.some((a) => ALL.includes(a)));
const ASSETS = join(REPO, '.github/assets');
const FILM = join(REPO, 'apps/studio/dist/film');

/** 缺什么先说，别拍了几分钟才发现 */
function preflight() {
  if (!existsSync(join(REPO, 'apps/studio/dist/set.html'))) throw new Error('没有 set.html，先跑 pnpm --filter @pawge/studio build');
  const zh = process.env.PAWGE_FILM_SANS_ZH;
  if (zh ? !existsSync(zh) : langs.includes('zh') && process.platform === 'linux') throw new Error('PAWGE_FILM_SANS_ZH 没设或者路径不对：拍中文要给它一份 Noto Sans SC 可变字体');
  const tools = [['python3 + Pillow', 'python3', '-c', 'import PIL'], ['img2webp', 'img2webp', '-version'], ['ffmpeg', 'ffmpeg', '-version']];
  for (const [what, cmd, ...rest] of tools.filter(([what]) => what !== 'ffmpeg' || names.includes('film'))) {
    try { execFileSync(cmd, rest, { stdio: 'ignore' }); } catch { throw new Error(`缺 ${what}`); }
  }
}
preflight();

const WORK = mkdtempSync(join(tmpdir(), 'pawge-readme-'));
const env = await openRig();

/** 先空跑量出每一步在第几秒，再按剪辑表只拍要用的那几段；返回给 assemble.py 的单子 */
async function shoot(lang, name) {
  const cut = CUTS[name], file = cut.file?.(lang) ?? (cut.shared ? name : `${name}-${lang}`), id = `${name}-${lang}`;
  const [width, height] = cut.size;
  // 只要一张的，就拍那一帧
  const shots = (cut.shots ?? [{ from: cut.still, to: cut.still }]).map((s, n) => ({ take: name, ...s, n }));
  const dir = (take) => join(WORK, `${id}-${take}`);
  /** @type {Record<string, Record<string, number>>} */
  const marks = {};
  const frame = (take, at) => Math.round(timeOf(at, marks[take]) * FPS);
  const end = (s) => Math.max(frame(s.take, s.to), frame(s.take, s.from) + 1);
  await Promise.all([...new Set(shots.map((s) => s.take))].map(async (take) => {
    const set = takeOf(lang, take, cut.wide), label = `${id} ${take}`;
    marks[take] = await runTake(env, label, set);
    const keep = shots.filter((s) => s.take === take).map((s) => [frame(take, s.from) / FPS, end(s) / FPS, s.n]);
    // 两遍会差几帧；差多了，剪的地方就不对，重拍，三次还对不上就报错
    for (let tries = 1; ; tries++) {
      const again = await runTake(env, label, set, { outDir: dir(take), keep, dpr: Math.min(width / (set.w + 2 * set.dx), height / (set.h + 2 * set.dy)) });
      const last = Math.max(...keep.map(([, to]) => to));
      const off = Object.entries(marks[take]).filter(([k, t]) => t < last && !(Math.abs(again[k] - t) <= 5 / FPS)).map(([k]) => k);
      if (off.length === 0) break;
      if (tries === 3) throw new Error(`${label}：正式拍的和空跑的对不上：${off.join('、')}`);
    }
  }));
  const still = cut.still !== undefined && frame(name, cut.still);
  const holder = still !== false && shots.find((s) => s.take === name && still >= frame(s.take, s.from) && still < end(s));
  if (still !== false && !holder) throw new Error(`${id}：停住的那张不在任何一刀里`);
  const spec = join(WORK, `${id}.json`);
  writeFileSync(spec, JSON.stringify({
    size: [width, height], quality: cut.quality, fade: cut.fade ?? 0, border: cut.border ?? 0,
    ...(cut.blank ? { blank: { src: blankFile(dir(name)), frames: cut.blank } } : {}),
    frames: shots.flatMap((s) => Array.from({ length: end(s) - frame(s.take, s.from) }, (_, i) => frameFile(dir(s.take), s.n, frame(s.take, s.from) + i))),
    ...(cut.out === 'webp' ? { webp: join(ASSETS, `${file}.webp`) } : cut.out === 'mp4' ? { mp4: join(FILM, `pawge-film-${lang}.mp4`) } : {}),
    ...(holder ? { still: { src: frameFile(dir(name), holder.n, still), out: join(ASSETS, cut.out === 'png' ? `${file}.png` : `${file}-still.webp`) } } : {}),
  }));
  return spec;
}

/** 按钮：GitHub 上放不了真按钮，拍成透明底的图 */
const buttons = (lang) => Promise.all(Object.entries(BUTTONS).map(([name, b]) => snap(env, button(lang, b), '#b', join(ASSETS, `button-${name}-${lang}.png`))));

try {
  let specs;
  try {
    specs = await Promise.all(langs.flatMap((l, i) => names.filter((n) => n !== 'buttons' && (i === 0 || !CUTS[n].shared)).map((n) => shoot(l, n))));
    if (names.includes('buttons')) await Promise.all(langs.map(buttons));
  } finally {
    await env.close();
  }
  // 全拍完再剪：剪的时候整个进程停着，夹在中间会让还没截完的那一帧超时
  mkdirSync(FILM, { recursive: true });
  for (const spec of specs) python('assemble.py', [spec]);
} finally {
  if (process.env.PAWGE_KEEP_FILM) console.log(`逐帧的图在 ${WORK}`);
  else rmSync(WORK, { recursive: true, force: true });
}
