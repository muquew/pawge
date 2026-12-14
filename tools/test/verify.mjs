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

// 1. 校验源码包与生产导出包
for (const rel of ['pets/bookmark/petpack.json', 'pets/_template/petpack.json', 'dist/packs/bookmark.petpack.json']) {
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

console.log('✓ 全部交付级回归断言通过 (Schema / 首帧渲染 / 全动作无NaN / 睡眠三段 / 跳跃落地 / 视线仲裁 / 丝带防穿地)');

// ===================================================================
// 4. 通用 2D 骨骼内核（formatVersion 2）：契约、序列、IK、物理、镜像
// ===================================================================
const rig = require(path.join(rootDir, 'dist', 'pawge-rig.min.js'));
const blobPath = path.join(rootDir, 'apps', 'lab', 'fixtures', 'test-blob.petpack.json');
const blob = JSON.parse(fs.readFileSync(blobPath, 'utf8'));
{
  const res = validatePetPack(blob, path.dirname(blobPath));
  assert.ok(res.valid, `测试团子 v2 校验未通过: ${res.errors.join('; ')}`);
}
const nullRenderer = { mount() {}, render() {}, destroy() {} };
const rp = new rig.RigPet({}, blob, { renderer: nullRenderer });
const finite = () => rp.sk.bones.every((b) => b.world.every(Number.isFinite));
const boneAngle = (n) => { const b = rp.sk.findBone(n); return Math.atan2(b.world[1], b.world[0]) * 180 / Math.PI; };
const run = (frames) => { for (let i = 0; i < frames; i++) rp.step(1 / 60); };

// 全部契约动作（含本宠物没有、需回退的）与全部契约表情：无 NaN，回退结果是宠物真有的动作
for (const a of Object.keys(rig.ACTION_FALLBACKS)) {
  rp.setAction(a);
  run(40);
  assert.ok(finite(), `动作 ${a} 出现非有限值`);
  assert.ok(rp.can(rp.getState().action), `动作 ${a} 回退到了宠物没有的动作 ${rp.getState().action}`);
}
for (const e of rig.CONTRACT_EXPRESSIONS) {
  rp.setExpression(e).blink(2);
  run(15);
  assert.ok(finite(), `表情 ${e} 出现非有限值`);
}

// 进入/循环/退出与 then 衔接
rp.setAction('stand', { immediate: true });
run(10);
rp.setAction('sleep');
assert.equal(rp.getState().phase, 'enter', 'sleep 应先播放进入段');
run(60);
assert.equal(rp.getState().phase, 'loop', '进入段结束后应进入循环');
assert.equal(rp.getState().eyesClosed, true, '睡眠由动作接管脸部，眼睛应视为闭合');
rp.setAction('stand');
assert.equal(rp.getState().phase, 'exit', '离开 sleep 应先播放退出段');
run(50);
assert.equal(rp.getState().action, 'stand', '退出段结束后应进入下一个动作');
rp.setAction('jump');
run(40);
assert.equal(rp.getState().action, 'fall', 'jump 播完应经 then 自动转入 fall');

// 走路：按速度切换循环片段与播放速率
rp.setAction('stand').setSpeed(60);
run(10);
assert.equal(rp.getState().clip, 'walk', '速度超过阈值应播放 walk');
rp.setSpeed(0);
run(10);
assert.equal(rp.getState().clip, 'idle', '速度归零应回到 idle');

// IK：站立时脚尖落在目标上
run(30);
{
  const shin = rp.sk.findBone('shinL');
  const foot = rp.sk.findBone('footL');
  const tipX = shin.world[0] * shin.length + shin.world[4];
  const tipY = shin.world[1] * shin.length + shin.world[5];
  const err = Math.hypot(tipX - foot.world[4], tipY - foot.world[5]);
  assert.ok(err < 0.5, `IK 未到达目标 (误差 ${err.toFixed(2)})`);
}

// 物理：只旋转不拉伸；宠物被拎起时尾巴滞后下垂，停下后回弹到静止形状
const tailLen = () => {
  const bs = ['tail1', 'tail2', 'tail3', 'tail4'].map((n) => rp.sk.findBone(n));
  return bs.map((b) => Math.hypot(b.world[0], b.world[1]) * b.length);
};
rp.setAction('drag').setGround(80);
run(60);
const len0 = tailLen();
const rest = ['tail2', 'tail3', 'tail4'].map(boneAngle);
rp.setVelocity(0, -500);
run(18);
const lifted = ['tail2', 'tail3', 'tail4'].map(boneAngle);
assert.ok(lifted.some((a, i) => Math.abs(a - rest[i]) > 4), '拎起时尾巴应因惯性偏离静止形状');
tailLen().forEach((l, i) => assert.ok(Math.abs(l - len0[i]) < 1e-6, '物理链不得改变骨骼长度'));
rp.setVelocity(0, 0);
run(240);
const settled = ['tail2', 'tail3', 'tail4'].map(boneAngle);
settled.forEach((a, i) => assert.ok(Math.abs(a - rest[i]) < 6, `停下后尾巴应回到静止形状 (${a.toFixed(1)} vs ${rest[i].toFixed(1)})`));

// 镜像转身：物理点随镜像翻转，世界位置连续
rp.setFacing(-1);
run(1);
assert.equal(rp.visual, -1, '无 turn 动画的宠物应立即镜像');
run(30);
assert.ok(finite(), '镜像后出现非有限值');

// 新书签纸灵（v2）：校验 + 全契约动作与表情无非有限值
{
  const bmPath = path.join(rootDir, 'apps', 'lab', 'fixtures', 'bookmark.petpack.json');
  const bm = JSON.parse(fs.readFileSync(bmPath, 'utf8'));
  const res = validatePetPack(bm, path.dirname(bmPath));
  assert.ok(res.valid, `书签纸灵 v2 校验未通过: ${res.errors.join('; ')}`);
  const bp = new rig.RigPet({}, bm, { renderer: nullRenderer });
  for (const a of Object.keys(rig.ACTION_FALLBACKS)) {
    bp.setAction(a).setSpeed(a === 'stand' ? 70 : 0);
    for (let i = 0; i < 40; i++) bp.step(1 / 60);
    assert.ok(bp.sk.bones.every((b) => b.world.every(Number.isFinite)), `书签纸灵动作 ${a} 出现非有限值`);
  }
  for (const e of rig.CONTRACT_EXPRESSIONS) { bp.setExpression(e); for (let i = 0; i < 10; i++) bp.step(1 / 60); }
}

console.log('✓ 2D 骨骼内核回归断言通过 (v2 校验 / 契约全动作与回退 / 进入-循环-退出 / then 衔接 / 速度切换 / IK / 物理不拉伸与回弹 / 镜像)');
