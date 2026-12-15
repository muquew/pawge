/**
 * 交付级自动化回归测试脚本（零外部测试框架依赖）
 * 覆盖：
 * 1. 所有宠物包 Schema 与完整性校验（含生产导出包无本地路径泄露检查）
 * 2. 引擎全姿态 × 全表情多帧步进无 NaN / 无异常
 * 3. 核心状态机契约：睡眠/醒来自动三段衔接、跳跃自动衔接落地与站立、走路自动目视前方、睡眠防穿地与眼睛抑制
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { validatePetPack } from '../pack/validate.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '../..');
const require = createRequire(import.meta.url);

// 1. 校验源码包与生产导出包（含 SVG 与 Pixel 宠物包）
for (const rel of [
  'pets/bookmark/petpack.json',
  'pets/chameleon/petpack.json',
  'pets/_template/petpack.json',
  'dist/packs/bookmark.petpack.json',
  'dist/packs/chameleon.petpack.json',
]) {
  const abs = path.join(rootDir, rel);
  assert.ok(fs.existsSync(abs), `缺少文件: ${rel}`);
  const pack = JSON.parse(fs.readFileSync(abs, 'utf8'));
  const res = validatePetPack(pack, path.dirname(abs));
  assert.ok(res.valid, `${rel} 校验未通过: ${res.errors.join('; ')}`);
  if (rel.startsWith('dist/')) {
    assert.equal(pack.referenceImage, undefined, '生产导出包不应包含本地 referenceImage 路径');
  }
}

// 2. 加载生产压缩版引擎并验证核心状态机契约
const api = require(path.join(rootDir, 'dist', 'pet-engine.min.js'));
const bookmarkPack = JSON.parse(fs.readFileSync(path.join(rootDir, 'dist', 'packs', 'bookmark.petpack.json'), 'utf8'));

let lastFrame = null;
const mockRenderer = {
  mount() {},
  render(frame) { lastFrame = frame; },
  destroy() {},
};

const pet = new api.PetPuppetEngine({}, mockRenderer, bookmarkPack);
assert.ok(lastFrame !== null, 'loadPet 应立即完成首帧同步渲染');

// 遍历全部支持姿态与全部表情
for (const p of pet.getRegisteredPoses()) {
  pet.setPose(p.name, { immediate: true }).setSpeed(p.name === 'stand' ? 60 : 0);
  for (let i = 0; i < 30; i++) pet.step(1 / 60);
  assert.ok(!Number.isNaN(lastFrame.pose.root.y), `姿态 ${p.name} 出现 NaN`);
  for (const pt of lastFrame.chains.ribbon) {
    assert.ok(!Number.isNaN(pt.x) && !Number.isNaN(pt.y), `姿态 ${p.name} 丝带节点出现 NaN`);
  }
}

for (const e of pet.getRegisteredExpressions()) {
  pet.setExpression(e.name).triggerBlink();
  for (let i = 0; i < 15; i++) pet.step(1 / 60);
}

// 验证统一 sleep() -> sleep_enter -> sleep -> wake() -> sleep_wake -> stand
pet.setPose('stand', { immediate: true });
pet.sleep();
assert.equal(pet.getState().pose, 'sleep_enter', 'sleep() 应先进入躺下过渡');
for (let i = 0; i < 70; i++) pet.step(1 / 60);
assert.equal(pet.getState().pose, 'sleep', '躺下完成后应自动进入睡眠循环');
assert.equal(pet.getTelemetry().eyesSuppressed, true, '睡眠中眼睛层必须处于抑制态');

const maxRibbonWorldY = Math.max(...lastFrame.chains.ribbon.map((pt) => pt.y + lastFrame.pose.root.y));
assert.ok(maxRibbonWorldY <= 2, `睡眠时丝带不应穿透地面线 (maxY=${maxRibbonWorldY})`);

pet.wake();
assert.equal(pet.getState().pose, 'sleep_wake', 'wake() 应进入醒来过渡');
for (let i = 0; i < 75; i++) pet.step(1 / 60);
assert.equal(pet.getState().pose, 'stand', '醒来完成后应自动回到站立');

// 验证走路时自动目视前方（忽略反方向鼠标视线）
pet.setFacing(1).setPose('stand').setSpeed(58).setLook(-100, 0);
for (let i = 0; i < 30; i++) pet.step(1 / 60);
assert.equal(pet.getTelemetry().gazeSource, 'forward', '走路时视线应由行进方向主导');

// 验证 jump -> land -> stand 全自动衔接
pet.setPose('jump');
for (let i = 0; i < 115; i++) pet.step(1 / 60);
assert.equal(pet.getState().pose, 'stand', '跳跃落地缓冲后应自动回到站立');

// 3. 验证 Core / World 策略解耦与契约导出
const coreApi = require(path.join(rootDir, 'dist', 'pawge-core.min.js'));
const chameleonPack = JSON.parse(fs.readFileSync(path.join(rootDir, 'dist', 'packs', 'chameleon.petpack.json'), 'utf8'));
assert.equal(typeof coreApi.createWorld, 'function', '应导出统一 createWorld 工厂');
assert.equal(typeof coreApi.createPageWorld, 'function', '应导出 createPageWorld');
assert.equal(typeof coreApi.createPixelWorld, 'function', '应导出 createPixelWorld');
assert.equal(typeof coreApi.resolveWorldStrategy, 'function', '应导出 resolveWorldStrategy');
assert.deepEqual(
  coreApi.resolveWorldStrategy(bookmarkPack),
  { rendererMode: 'svg', behaviorStrategy: 'page-world' },
  'SVG 宠物包应解析为 svg + page-world'
);
assert.deepEqual(
  coreApi.resolveWorldStrategy(chameleonPack),
  { rendererMode: 'pixel', behaviorStrategy: 'pixel-native' },
  'Pixel 宠物包应解析为 pixel + pixel-native'
);
assert.deepEqual(
  coreApi.resolveWorldStrategy(chameleonPack, { behaviorStrategy: 'page-world' }),
  { rendererMode: 'pixel', behaviorStrategy: 'page-world' },
  '应允许显式覆盖 behaviorStrategy 实现与 renderer 解耦'
);

console.log('✓ 全部交付级回归断言通过 (Schema / 首帧渲染 / 全动作无NaN / 睡眠三段 / 跳跃落地 / 视线仲裁 / 丝带防穿地 / World策略解耦)');
