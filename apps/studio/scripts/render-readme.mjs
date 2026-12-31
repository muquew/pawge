/**
 * README 的门面动图和宣传短片（docs/BRAND.md 第 7 节）：真宠物在真网页上跑，鼠标是真的，逐帧截下来再按剪辑表剪。
 *
 *   pnpm --filter @pawge/studio build
 *   PAWGE_FILM_SANS_ZH=<Noto Sans SC 可变字体> node apps/studio/scripts/render-readme.mjs [zh|en] [story|stamp|tongue|film …]
 *
 * 要用到 python3 + Pillow、img2webp（libwebp）；短片还要 ffmpeg，写到 apps/studio/dist/film。PAWGE_KEEP_FILM=1 留下逐帧的图，方便自查。
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { CLOSE_UP, CUTS } from './readme/cuts.mjs';
import { FPS, frameFile, openRig, python, REPO, runTake, timeOf } from './readme/rig.mjs';
import { takes } from './readme/takes.mjs';

const args = process.argv.slice(2);
const langs = ['zh', 'en'].filter((l) => args.includes(l) || !args.some((a) => a === 'zh' || a === 'en'));
const names = Object.keys(CUTS).filter((n) => args.includes(n) || !args.some((a) => a in CUTS));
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
  const cut = CUTS[name], all = takes(lang), id = `${name}-${lang}`;
  const [width, height] = cut.size;
  const shots = cut.shots.map((s, n) => ({ take: cut.take, ...s, n }));
  const dir = (take) => join(WORK, `${id}-${take}`);
  /** @type {Record<string, Record<string, number>>} */
  const marks = {};
  const frame = (take, at) => Math.round(timeOf(at, marks[take]) * FPS);
  await Promise.all([...new Set(shots.map((s) => s.take))].map(async (take) => {
    marks[take] = await runTake(env, `${id} ${take}`, all[take]);
    const keep = shots.filter((s) => s.take === take).map(({ from, to, crop, n }) => [
      frame(take, from) / FPS, frame(take, to) / FPS,
      crop && { x: crop[0], y: crop[1], width: crop[2], height: crop[2] * height / width }, n,
    ]);
    // 两遍会差几帧；差多了，剪的地方就不对，重拍，三次还对不上就报错
    for (let tries = 1; ; tries++) {
      const again = await runTake(env, `${id} ${take}`, all[take], { outDir: dir(take), keep, dpr: all[take].w ? width / all[take].w : width / CLOSE_UP });
      const last = Math.max(...keep.map(([, to]) => to));
      const off = Object.entries(marks[take]).filter(([k, t]) => t < last && !(Math.abs(again[k] - t) <= 5 / FPS)).map(([k]) => k);
      if (off.length === 0) break;
      if (tries === 3) throw new Error(`${id} ${take}：正式拍的和空跑的对不上：${off.join('、')}`);
    }
  }));
  const still = cut.still && frame(cut.take, cut.still);
  const holder = still && shots.find((s) => s.take === cut.take && still >= frame(s.take, s.from) && still < frame(s.take, s.to));
  if (still && !holder) throw new Error(`${id}：静止的那张不在任何一刀里`);
  const spec = join(WORK, `${id}.json`);
  writeFileSync(spec, JSON.stringify({
    size: cut.size, quality: cut.quality, fade: cut.fade ?? 0,
    frames: shots.flatMap(({ take, from, to, n }) => Array.from({ length: frame(take, to) - frame(take, from) }, (_, i) => frameFile(dir(take), n, frame(take, from) + i))),
    ...(cut.out === 'webp' ? { webp: join(ASSETS, `${id}.webp`) } : { mp4: join(FILM, `pawge-film-${lang}.mp4`) }),
    ...(holder ? { still: { src: frameFile(dir(cut.take), holder.n, still), out: join(ASSETS, `${id}-still.webp`) } } : {}),
  }));
  return spec;
}

try {
  let specs;
  try {
    specs = await Promise.all(langs.flatMap((l) => names.map((n) => shoot(l, n))));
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
