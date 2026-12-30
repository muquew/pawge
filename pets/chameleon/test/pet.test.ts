import type { EffectTier, PageSnapshot, PetPeerInfo } from '@pawge/contracts';
import { allowedTierFor, HINT_AFTER_HELLO_SEC } from '@pawge/kit-skills';
import { Canvas2DPipeline } from '@pawge/kit-render-2d';
import {
  createFakeSkillContext,
  createFakeWorld,
  createSnapshot,
  describePetModuleConformance,
  describeSkillConformance,
  drivePet,
  drivePetAsync,
  entityId,
  platform,
  withSeededRandom,
} from '@pawge/testkit';
import { DOM_EFFECTS_POLICIES } from '@pawge/vocab';
import { describe, expect, it } from 'vitest';
import {
  CAMO_HOLD_SEC,
  chameleonPixelPack,
  CHAMELEON_CHARACTER,
  CHAMELEON_CONFIG,
  CHAMELEON_LOCALES,
  CHAMELEON_META,
  CHAMELEON_PERSONALITY,
  CHAMELEON_POSE_STYLE,
  CHAMELEON_PRIVATE_POSES,
  CHAMELEON_VOICE,
  HIDE_AND_PEEK,
  SHY_FREEZE,
  createChameleon,
  createChameleonPipeline,
  createChameleonSkills,
} from '../src/index.js';

const character = CHAMELEON_CHARACTER;

describePetModuleConformance('chameleon', { create: createChameleon, character });
for (const skill of createChameleonSkills()) {
  describeSkillConformance(`chameleon ${skill.meta.id}`, { create: () => createChameleonSkills().find((s) => s.meta.id === skill.meta.id) ?? skill });
}

/** Line table: key → [first Chinese line, first English line] (the shy voice of the behaviour redesign) */
const LINES: Readonly<Record<string, readonly [string, string]>> = {
  'line.hello.first': ['……你看得见我？', '...You can see me?'],
  'line.hello.again': ['……你又来了', '...You again.'],
  'line.hint.first': ['想看我的本事？右键点我。', 'Want to see my tricks? Right-click me.'],
  'line.hint.firstTouch': ['想看我的本事？长按我。', 'Want to see my tricks? Press and hold me.'],
  'line.petted': ['咕噜……', 'Purr...'],
  'line.poked.annoyed': ['别、别看我，我是背景', "D-don't look at me, I'm the background."],
  'line.thrown.dizzy': ['天、天在转……', 'The sky is spinning...'],
  'line.wake': ['我没睡！我在伪装！', "I wasn't asleep! I was camouflaged!"],
  'line.sleep': ['变成卡片的颜色……睡一会儿', 'Turning the color of the card... nap time.'],
  'line.skill.noTarget': ['找不到可以{verb}的东西', "Can't find anything to {verb}."],
  'line.skill.wait': ['等等，我舌头还没收回来', "Wait, my tongue's still out."],
  'line.skill.interrupted': ['……被发现了', '...You saw that.'],
  'line.peer.greet': ['嘘，你别暴露我', "Shh, don't give me away."],
  'line.route.new': ['新地方，先躲起来看看', 'New place. Hiding first.'],
  'line.roam.leave': ['我溜了', 'Slipping away.'],
  'line.privacy.cover': ['闭眼了！两只都闭了！', 'Eyes shut! Both of them!'],
};

/** The six skills: name, call, verbs, top tier, trigger and whether you pick the target */
const SKILLS: ReadonlyArray<{ id: string; name: readonly [string, string]; call: readonly [string, string]; verbs: string[]; maxTier: EffectTier; trigger: string; userTargeting: boolean }> = [
  { id: 'camouflage', name: ['拟态变色', 'Camouflage'], call: ['……我是背景', "...I'm the background."], verbs: ['mark'], maxTier: 'overlay', trigger: 'both', userTargeting: false },
  { id: 'cursor-catch', name: ['抓光标', 'Cursor Catch'], call: ['那个会动的……是虫子吗', 'That moving thing... is it a bug?'], verbs: [], maxTier: 'overlay', trigger: 'both', userTargeting: false },
  { id: 'tongue-pull', name: ['吐舌拽按钮', 'Tongue Tug'], call: ['嗖——', 'Thwip!'], verbs: ['tilt'], maxTier: 'composite', trigger: 'both', userTargeting: true },
  { id: 'tongue-glyph', name: ['舌卷一个字', 'Letter Snatch'], call: ['这个字归我了', 'This letter is mine.'], verbs: ['pluck'], maxTier: 'proxy', trigger: 'both', userTargeting: true },
  { id: 'badge-carry', name: ['叼走小徽章', 'Badge Heist'], call: ['借走一下下', 'Just borrowing it.'], verbs: ['lift'], maxTier: 'proxy', trigger: 'user', userTargeting: true },
  { id: 'tail-hang', name: ['尾巴倒挂', 'Tail Hang'], call: ['倒着看……也看得懂', 'I can read upside down too...'], verbs: [], maxTier: 'overlay', trigger: 'both', userTargeting: true },
];

describe('像素变色龙角色档案', () => {
  it('性格、作息、体型与音色', () => {
    expect(CHAMELEON_PERSONALITY).toEqual({ curious: 0.95, playful: 0.75, studious: 0.3, social: 0.4, shy: 0.65 });
    expect(character.heightPx).toBe(64);
    expect(CHAMELEON_META.renderMode).toBe(character.variants.find((v) => v.id === character.defaultVariant)?.renderMode);
    expect(CHAMELEON_VOICE).toEqual({ pitch: 1.25, brightness: 0.8 });
  });

  it('私有姿态都有回退目标，且经 poseStyle 出现在日常里；摔趴下的那个（knockedDown）除外', () => {
    for (const pose of CHAMELEON_PRIVATE_POSES) {
      expect(character.fallback[pose]).toBeDefined();
      if (pose !== CHAMELEON_CONFIG.knockedDown?.pose) expect(Object.values(CHAMELEON_POSE_STYLE).flat().map(([p]) => p)).toContain(pose);
    }
    expect(character.fallback['x-sneaky']).toBe('happy');
    expect(character.fallback['x-blep']).toBe('curious');
  });

  it('词典：中英键集合一致；每条台词至少两条变体；首条与台词表一致', () => {
    const zh = CHAMELEON_LOCALES['zh'] ?? {};
    const en = CHAMELEON_LOCALES['en'] ?? {};
    expect(Object.keys(zh).sort()).toEqual(Object.keys(en).sort());
    for (const [key, [z, e]] of Object.entries(LINES)) {
      expect(zh[key], key).toBe(z);
      expect(en[key], key).toBe(e);
    }
    const lineKeys = Object.keys(zh).filter((k) => (k.startsWith('line.') || k.endsWith('.call')) && !k.includes('#'));
    for (const k of lineKeys) {
      expect(zh[`${k}#2`], `${k} 缺少第二条变体`).toBeDefined();
      const params = (s: string): string[] => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1] ?? '').sort();
      expect(params(zh[k] ?? ''), k).toEqual(params(en[k] ?? ''));
    }
    // 技能用到的每个动词都有词
    for (const s of createChameleonSkills()) for (const v of s.verbs) expect(zh[`verb.${v}`], v).toBeDefined();
  });

  it('六个技能：id、名称、喊名、动词、最高等级与触发方式；招牌技能是拟态变色', () => {
    const skills = createChameleonSkills();
    expect(skills.map((s) => s.meta.id)).toEqual(SKILLS.map((s) => s.id));
    for (const spec of SKILLS) {
      const s = skills.find((x) => x.meta.id === spec.id);
      expect(s).toBeDefined();
      if (!s) continue;
      expect([...s.verbs]).toEqual(spec.verbs);
      expect(s.meta.maxTier).toBe(spec.maxTier);
      expect(s.meta.trigger).toBe(spec.trigger);
      expect(s.meta.userTargeting).toBe(spec.userTargeting);
      expect(s.meta.nameKey).toBe(`skill.${spec.id}.name`);
      expect(CHAMELEON_LOCALES['zh']?.[`skill.${spec.id}.name`]).toBe(spec.name[0]);
      expect(CHAMELEON_LOCALES['en']?.[`skill.${spec.id}.name`]).toBe(spec.name[1]);
      expect(CHAMELEON_LOCALES['zh']?.[`skill.${spec.id}.call`]).toBe(spec.call[0]);
      expect(CHAMELEON_LOCALES['en']?.[`skill.${spec.id}.call`]).toBe(spec.call[1]);
    }
    expect(skills.filter((s) => s.meta.signature === true).map((s) => s.meta.id)).toEqual(['camouflage']);
  });

  it('管线：像素风 Canvas 2D（整像素吸附）', () => {
    expect(createChameleonPipeline('pixel')).toBeInstanceOf(Canvas2DPipeline);
  });
});

/** The default snapshot with a cream card, standing on it (camouflage works on what it stands on) */
function anchoredSnapshot(): PageSnapshot {
  const snap = createSnapshot();
  return { ...snap, platforms: snap.platforms.map((p) => (p.id === entityId('card-a') ? { ...p, surfaceColor: [250, 236, 200, 255] as const } : p)) };
}

describe('六个技能在四档 domEffects 策略下都完整表演', () => {
  const snap = anchoredSnapshot();
  const NORMAL = { mode: 'normal', avoidRects: [], allowSkills: true, allowDomEffects: true } as const;
  for (const skill of createChameleonSkills()) {
    for (const policy of DOM_EFFECTS_POLICIES) {
      it(`${skill.meta.id} · domEffects ${policy}：走完四个阶段、喊出起手台词、摆出姿态，结束零残留`, async () => {
        const s = createChameleonSkills().find((x) => x.meta.id === skill.meta.id) ?? skill;
        const fw = createFakeWorld({ snapshot: snap });
        fw.sandbox.setPolicy(policy);
        const probe = createFakeSkillContext(fw);
        probe.ctx.locomotion.navigateToPlatform(entityId('card-a'));
        const target = s.scoreSuitability(snap, probe.ctx.locomotion.getState()).targetId;
        if (s.verbs.length > 0 || s.meta.userTargeting === true) expect(target, '默认快照里应能找到目标').not.toBeNull();
        const platform = snap.platforms.find((p) => p.id === target) ?? null;
        const tier: EffectTier = allowedTierFor({ maxTier: s.meta.maxTier, policy, reducedMotion: false, safety: NORMAL, verbs: s.verbs, platform });
        const fc = createFakeSkillContext(fw, { allowedTier: tier, targetPlatformId: target, origin: 'user' });
        const st = { done: false };
        const p = s.execute(fc.ctx).finally(() => {
          st.done = true;
        });
        for (let t = 0; t < 30 && !st.done; t += 1 / 30) await fc.pump(1 / 30);
        await p;
        expect(st.done).toBe(true);
        expect(fc.stages).toEqual(['approach', 'windup', 'sustain', 'resolve']);
        expect(fc.poses.length).toBeGreaterThanOrEqual(3);
        expect(fw.bubbles.some((b) => b !== 'hide' && b.key === `skill.${s.meta.id}.call`)).toBe(true);
        expect(fw.sandbox.activeLeaseCount).toBe(0);
        expect(fc.liveLayers.size).toBe(0);
        if (policy === 'off' || policy === 'overlay-only') expect(fw.sandbox.leases.length, '只允许覆盖层时不签发 DOM 租约').toBe(0);
        // tongue skills all shoot the tongue; camouflage goes half way, then all the way to the card's colour, and back
        if (s.meta.id.startsWith('tongue') || s.meta.id === 'badge-carry' || s.meta.id === 'cursor-catch') expect(fc.poses.map((x) => x.pose)).toContain('x-tongueShot');
        if (s.meta.id === 'camouflage') {
          expect(fc.palette).toEqual([[149, 207, 158], [250, 236, 200], null]);
          expect(fc.poses.map((x) => x.pose)).toContain('x-camoFreeze');
        }
        if (s.meta.id === 'tail-hang') expect(fc.poses.map((x) => x.pose)).toContain('x-tailHang');
      });
    }
  }

  it.each(['tongue-pull', 'tongue-glyph', 'badge-carry', 'cursor-catch'])('%s：吐舌头之前只仰一次头，不仰了又站直、再仰一次', async (skill) => {
    // the shot has the wind-up in it: played on its own first, it would throw its head back twice
    const pack = chameleonPixelPack();
    const back = new Set(pack.clips['windup']?.frames ?? []);
    expect(back.size).toBeGreaterThan(0);
    const s = createChameleonSkills().find((x) => x.meta.id === skill);
    if (!s) throw new Error('skill');
    const fw = createFakeWorld({ snapshot: { ...snap, signals: { ...snap.signals, idleMs: 5000, pointer: { x: 300, y: 300, speed: 0, insideViewport: true } } } });
    const probe = createFakeSkillContext(fw);
    probe.ctx.locomotion.navigateToPlatform(entityId('card-a'));
    const target = s.scoreSuitability(snap, probe.ctx.locomotion.getState()).targetId;
    const fc = createFakeSkillContext(fw, { allowedTier: s.meta.maxTier, targetPlatformId: target, origin: 'user' });
    const st = { done: false };
    const run = s.execute(fc.ctx).finally(() => {
      st.done = true;
    });
    for (let t = 0; t < 30 && !st.done; t += 1 / 30) await fc.pump(1 / 30);
    await run;
    // every drawing it goes through up to the shot, one after the other
    const poses = fc.poses.map((x) => x.pose);
    const shot = poses.indexOf('x-tongueShot');
    expect(shot).toBeGreaterThan(0);
    const drawn = poses.slice(0, shot + 1).flatMap((p) => pack.clips[p]?.frames ?? []);
    const times = drawn.filter((f, i) => back.has(f) && !back.has(drawn[i - 1] ?? -1)).length;
    expect(times).toBe(1);
  });

  it('抓光标：指针停在上面老远（舌头够不着）先走到那一层、指针旁边的台面上再抓，不朝半空吐一截舌头', async () => {
    const s = createChameleonSkills().find((x) => x.meta.id === 'cursor-catch');
    if (!s) throw new Error('skill');
    const base = createSnapshot();
    const far = { ...base, signals: { ...base.signals, idleMs: 5000, pointer: { x: 300, y: 300, speed: 0, insideViewport: true } } };
    const fw = createFakeWorld({ snapshot: far });
    const fc = createFakeSkillContext(fw, { allowedTier: 'overlay', targetPlatformId: null, origin: 'user' });
    const st = { done: false };
    const p = s.execute(fc.ctx).finally(() => {
      st.done = true;
    });
    for (let t = 0; t < 30 && !st.done; t += 1 / 30) await fc.pump(1 / 30);
    await p;
    const log = (fc.ctx.locomotion as unknown as { log: string[] }).log;
    expect(log.some((l) => l.startsWith('navigate:'))).toBe(true);
    expect(fc.poses.map((x) => x.pose)).toContain('x-tongueShot');
    // 近在眼前的指针不挪窝
    const nearSnap = { ...base, signals: { ...base.signals, idleMs: 5000, pointer: { x: 330, y: 700, speed: 0, insideViewport: true } } };
    const fw2 = createFakeWorld({ snapshot: nearSnap });
    const fc2 = createFakeSkillContext(fw2, { allowedTier: 'overlay', targetPlatformId: null, origin: 'user' });
    const st2 = { done: false };
    const p2 = s.execute(fc2.ctx).finally(() => {
      st2.done = true;
    });
    for (let t = 0; t < 30 && !st2.done; t += 1 / 30) await fc2.pump(1 / 30);
    await p2;
    expect((fc2.ctx.locomotion as unknown as { log: string[] }).log.some((l) => l.startsWith('navigate:'))).toBe(false);
  });

  it('抓光标：指针和它一样高、可脚下这块离得老远就到头了，先跳到近处的台面再抓，不隔着大半页吐舌头；刚点进页面时等一下指针的消息', async () => {
    const s = createChameleonSkills().find((x) => x.meta.id === 'cursor-catch');
    if (!s) throw new Error('skill');
    const note = platform('note', { x: 60, y: 600, width: 160, height: 50 });
    const card = platform('card', { x: 760, y: 560, width: 240, height: 120 });
    const base = createSnapshot({ platforms: [note, card] });
    const at = { x: 1060, y: 560, speed: 0, insideViewport: true };
    const away = { ...base, signals: { ...base.signals, pointer: { ...at, insideViewport: false } } };
    const here = { ...base, signals: { ...base.signals, pointer: at } };
    for (const late of [false, true]) {
      const fw = createFakeWorld({ snapshot: late ? away : here });
      const fc = createFakeSkillContext(fw, { allowedTier: 'overlay', targetPlatformId: null, origin: 'user' });
      fc.ctx.locomotion.navigateToPlatform(note.id);
      await fc.pump(1);
      expect(fc.ctx.locomotion.getState().anchorPlatformId).toBe(note.id);
      const st = { done: false };
      const p = s.execute(fc.ctx).finally(() => {
        st.done = true;
      });
      await fc.pump(1 / 30);
      fw.snapshot = here;
      for (let t = 0; t < 30 && !st.done; t += 1 / 30) await fc.pump(1 / 30);
      await p;
      expect(fc.ctx.locomotion.getState().anchorPlatformId, late ? 'late' : 'known').toBe(card.id);
      expect(fc.poses.map((x) => x.pose)).toContain('x-tongueShot');
    }
  });

  it('抓光标：指针就在它身上，先退到一旁再抓，舌头不从自己头上倒着过去', async () => {
    const s = createChameleonSkills().find((x) => x.meta.id === 'cursor-catch');
    if (!s) throw new Error('skill');
    const base = createSnapshot();
    for (const off of [-20, 20]) {
      const fw = createFakeWorld({ snapshot: base });
      const fc = createFakeSkillContext(fw, { allowedTier: 'overlay', targetPlatformId: null, origin: 'user' });
      const at = fc.ctx.locomotion.getState();
      const x = at.x + off;
      fw.snapshot = { ...base, signals: { ...base.signals, idleMs: 5000, pointer: { x, y: at.y - 40, speed: 0, insideViewport: true } } };
      const st = { done: false };
      const p = s.execute(fc.ctx).finally(() => {
        st.done = true;
      });
      for (let t = 0; t < 30 && !st.done; t += 1 / 30) await fc.pump(1 / 30);
      await p;
      // stays on the side it was on, a mouth's length away from the pointer
      const away = (fc.ctx.locomotion.getState().x - x) * Math.sign(-off);
      expect(away).toBeGreaterThanOrEqual(45);
    }
  });

  it('拟态变色：点名的那块站不上去时原地变色，不跑到它跟前挡着它的字', async () => {
    const s = createChameleonSkills().find((x) => x.meta.id === 'camouflage');
    if (!s) throw new Error('skill');
    const note = platform('note', { x: 60, y: 60, width: 160, height: 50 }, { surfaceColor: [255, 225, 74, 255] });
    const under = platform('under', { x: 20, y: 130, width: 350, height: 2 }, { semantic: 'media' });
    const line = platform('line', { x: 20, y: 600, width: 350, height: 2 }, { semantic: 'media', surfaceColor: [250, 236, 200, 255] });
    const fw = createFakeWorld({ snapshot: createSnapshot({ platforms: [note, under, line] }) });
    const fc = createFakeSkillContext(fw, { allowedTier: 'overlay', targetPlatformId: note.id, origin: 'user' });
    const go = fc.ctx.locomotion.navigateToPlatform.bind(fc.ctx.locomotion);
    go(line.id);
    Object.assign(fc.ctx.locomotion, { navigateToPlatform: (...args: Parameters<typeof go>) => args[0] !== note.id && go(...args) });
    const st = { done: false };
    const p = s.execute(fc.ctx).finally(() => {
      st.done = true;
    });
    for (let t = 0; t < 30 && !st.done; t += 1 / 30) await fc.pump(1 / 30);
    await p;
    expect(fc.ctx.locomotion.getState().anchorPlatformId).toBe(line.id);
    expect(fc.stages).toContain('resolve');
    expect(fc.palette).toContainEqual([250, 236, 200]);
  });

  it('拟态变色：身子就挡在点名的那块前面，变成那块的颜色；踩在窗口下沿上（脚下什么也没有）变成网页底色，不变成远处那块的颜色；身后是一整块深色版块就变成版块的颜色', async () => {
    const s = createChameleonSkills().find((x) => x.meta.id === 'camouflage');
    if (!s) throw new Error('skill');
    const run = async (noteY: number, floor: boolean, behind: ReturnType<typeof platform>[] = []): Promise<ReadonlyArray<unknown>> => {
      const note = platform('note', { x: 60, y: noteY, width: 160, height: 60 }, { surfaceColor: [255, 225, 74, 255] });
      const line = platform('line', { x: 20, y: 600, width: 350, height: 2 }, { semantic: 'media', surfaceColor: [255, 255, 255, 255] });
      const fw = createFakeWorld({ snapshot: createSnapshot({ platforms: [note, line, ...behind] }) });
      const fc = createFakeSkillContext(fw, { allowedTier: 'overlay', targetPlatformId: note.id, origin: 'user' });
      const loco = fc.ctx.locomotion;
      loco.navigateToPlatform(line.id);
      const state = loco.getState.bind(loco);
      Object.assign(loco, {
        navigateToPlatform: () => false,
        getState: () => ({ ...state(), x: 140, y: 600, ...(floor ? { anchorPlatformId: null } : {}) }),
      });
      const st = { done: false };
      const p = s.execute(fc.ctx).finally(() => {
        st.done = true;
      });
      for (let t = 0; t < 30 && !st.done; t += 1 / 30) await fc.pump(1 / 30);
      await p;
      return fc.palette;
    };
    expect(await run(535, false)).toContainEqual([255, 225, 74]);
    expect(await run(100, false)).toContainEqual([255, 255, 255]);
    expect(await run(100, true)).toContainEqual([246, 246, 244]);
    const dark = platform('dark', { x: 0, y: 300, width: 414, height: 900 }, { surfaceColor: [20, 20, 22, 255] });
    const page = platform('page', { x: 0, y: 0, width: 414, height: 4000 }, { surfaceColor: [255, 255, 255, 255] });
    expect(await run(100, true, [page, dark])).toContainEqual([20, 20, 22]);
  });

  it('吐舌拽按钮：按钮靠着卡片右边、右边退不开，就换到左边去；右边宽敞时留在右边', async () => {
    const s = createChameleonSkills().find((x) => x.meta.id === 'tongue-pull');
    if (!s) throw new Error('skill');
    const button = { x: 220, y: 700, width: 70, height: 40 };
    const run = async (lineWidth: number): Promise<number> => {
      const line = platform('line', { x: 30, y: 770, width: lineWidth, height: 2 }, { semantic: 'media' });
      const fw = createFakeWorld({ snapshot: createSnapshot({ platforms: [line, platform('btn', button, { semantic: 'control' })] }) });
      const fc = createFakeSkillContext(fw, { allowedTier: 'composite', targetPlatformId: entityId('btn'), origin: 'user' });
      fc.ctx.locomotion.navigateToPlatform(entityId('line'));
      fc.ctx.locomotion.moveToPoint(295); // 原来就站在按钮右边
      const st = { done: false };
      const p = s.execute(fc.ctx).finally(() => {
        st.done = true;
      });
      let at = NaN;
      for (let t = 0; t < 30 && !st.done; t += 1 / 30) {
        await fc.pump(1 / 30);
        if (Number.isNaN(at) && fc.poses.some((x) => x.pose === 'x-tongueShot')) at = fc.ctx.locomotion.getState().x;
      }
      await p;
      return at;
    };
    expect(await run(300)).toBeLessThan(button.x);
    expect(await run(600)).toBeGreaterThan(button.x + button.width);
  });

  for (const id of ['tongue-pull', 'tongue-glyph', 'badge-carry']) {
    it(`${id}：从画外跳回来正好落在目标身上（旁边的台面还没认出来），下来再走近一次、接着演，不就这么算了`, async () => {
      const s = createChameleonSkills().find((x) => x.meta.id === id);
      if (!s) throw new Error('skill');
      const target = platform('btn', { x: 160, y: 500, width: 90, height: 40 }, { semantic: id === 'tongue-glyph' ? 'heading' : 'control' });
      const line = platform('line', { x: 20, y: 560, width: 370, height: 2 }, { semantic: 'media' });
      const fw = createFakeWorld({ snapshot: createSnapshot({ platforms: [target] }) });
      const fc = createFakeSkillContext(fw, { allowedTier: 'overlay', targetPlatformId: target.id, origin: 'user' });
      fc.ctx.locomotion.navigateToPlatform(target.id);
      const st = { done: false };
      const p = s.execute(fc.ctx).finally(() => {
        st.done = true;
      });
      fw.snapshot = createSnapshot({ platforms: [target, line] });
      for (let t = 0; t < 40 && !st.done; t += 1 / 30) await fc.pump(1 / 30);
      await p;
      expect(fc.stages).toEqual(['approach', 'windup', 'sustain', 'resolve']);
      expect(fc.ctx.locomotion.getState().anchorPlatformId).toBe(line.id);
    });
  }

  it('点了哪个技能都看得清、看得够：从摆架势到收尾，每个都演上几秒，不是一闪就过', async () => {
    const lasted: Record<string, number> = {};
    for (const s of createChameleonSkills()) {
      const fw = createFakeWorld({ snapshot: snap });
      const at = createFakeSkillContext(fw).ctx.locomotion;
      at.navigateToPlatform(entityId('card-a'));
      const target = s.scoreSuitability(snap, at.getState()).targetId;
      const fc = createFakeSkillContext(fw, { allowedTier: s.meta.maxTier, targetPlatformId: target, origin: 'user' });
      const st = { done: false };
      const p = s.execute(fc.ctx).finally(() => {
        st.done = true;
      });
      let sec = 0;
      for (let t = 0; t < 40 && !st.done; t += 1 / 30) {
        await fc.pump(1 / 30);
        if (fc.stages.includes('windup')) sec += 1 / 30;
      }
      await p;
      lasted[s.meta.id] = Math.round(sec * 10) / 10;
    }
    expect(Object.keys(lasted)).toHaveLength(6);
    for (const [id, sec] of Object.entries(lasted)) {
      expect(sec, `${id} ${JSON.stringify(lasted)}`).toBeGreaterThan(4);
      expect(sec, `${id} ${JSON.stringify(lasted)}`).toBeLessThan(16);
    }
  });

  describe('叼徽章', () => {
    const badge = platform('btn', { x: 420, y: 540, width: 90, height: 30 }, { semantic: 'control' });
    const stand = platform('line', { x: 100, y: 500, width: 700, height: 2 }, { semantic: 'media' });
    /** 演一遍：摆过哪些姿势、走到过哪儿 */
    const carry = async (allowedTier: EffectTier, peerX: number | null): Promise<{ readonly poses: string[]; readonly xs: number[] }> => {
      const s = createChameleonSkills().find((x) => x.meta.id === 'badge-carry');
      if (!s) throw new Error('skill');
      const peers: PetPeerInfo[] = peerX === null ? [] : [{ slotId: 'b', petId: 'b', x: peerX, y: 500, facing: 1, stance: 'grounded', anchorPlatformId: stand.id, action: 'idle', expression: 'neutral', bounds: null }];
      const fw = createFakeWorld({ snapshot: createSnapshot({ platforms: [badge, stand] }), peers });
      const fc = createFakeSkillContext(fw, { allowedTier, targetPlatformId: badge.id, origin: 'user' });
      fc.ctx.locomotion.navigateToPlatform(stand.id);
      const st = { done: false };
      const p = s.execute(fc.ctx).finally(() => {
        st.done = true;
      });
      const xs: number[] = [];
      for (let t = 0; t < 40 && !st.done; t += 1 / 30) {
        await fc.pump(1 / 30);
        xs.push(fc.ctx.locomotion.getState().x);
      }
      await p;
      return { poses: fc.poses.map((x) => x.pose), xs };
    };

    it('网页不借（真按钮叼不下来）：松开舌头、耸耸肩就算了，不空着嘴溜一圈', async () => {
      const r = await carry('overlay', null);
      expect(r.poses).toContain('shrug');
      expect(r.poses).not.toContain('carry');
      expect((await carry('proxy', null)).poses).toEqual(expect.arrayContaining(['carry', 'lick']));
    });

    it('叼着溜的时候离同伴远远的：徽章不糊到它脸上', async () => {
      const free = await carry('proxy', null);
      const from = free.xs[0] ?? NaN;
      const away = free.xs.find((x) => x !== from) ?? NaN;
      expect(away, '旁边没有同伴时往背对徽章的那边溜').toBeLessThan(from - 60);
      // 同伴就站在那边
      const r = await carry('proxy', from - 150);
      expect(Math.min(...r.xs) - (from - 150)).toBeGreaterThan(110);
      expect(Math.max(...r.xs)).toBeGreaterThan(from + 60);
    });
  });

  it(`拟态定格保持约 ${String(CAMO_HOLD_SEC)} 秒才变回来`, async () => {
    const s = createChameleonSkills()[0];
    if (!s) throw new Error('skill');
    const fw = createFakeWorld({ snapshot: snap });
    const fc = createFakeSkillContext(fw, { allowedTier: 'overlay', targetPlatformId: entityId('card-a') });
    const st = { done: false };
    const p = s.execute(fc.ctx).finally(() => {
      st.done = true;
    });
    let changedAt = -1;
    let restoredAt = -1;
    for (let t = 0; t < 30 && !st.done; t += 1 / 30) {
      await fc.pump(1 / 30);
      if (changedAt < 0 && fc.palette.length > 1) changedAt = t;
      if (restoredAt < 0 && fc.palette.length > 2) restoredAt = t;
    }
    await p;
    expect(restoredAt - changedAt).toBeGreaterThan(CAMO_HOLD_SEC - 0.2);
  });
});

describe('怕生性格的专属意图', () => {
  const base = {
    reducedMotion: false,
    schedule: 1,
    personality: CHAMELEON_PERSONALITY,
    random: () => 0.3,
  };
  it('有卡片可躲时，“躲卡片后偷看”的效用高于内置的探访与巡逻上限', () => {
    const snap = createSnapshot();
    const withOcc = { ...snap, occluders: [{ id: 'occ', rect: { x: 0, y: 0, width: 100, height: 100 }, alwaysFront: false } as unknown as PageSnapshot['occluders'][number]] };
    const ctx = { ...base, snapshot: withOcc, stimuli: { arousal: 0, annoyance: 0, warmth: 0 } } as unknown as Parameters<typeof HIDE_AND_PEEK.score>[0];
    // 内置 visitInterestingElement 在好奇满值时最多 0.15 + 0.45 + 0.95 × 0.2 = 0.79；这里平时就接近它，被惹烦后更高
    expect(HIDE_AND_PEEK.score(ctx)).toBeGreaterThan(0.68);
    expect(HIDE_AND_PEEK.decide(ctx)).toMatchObject({ type: 'peek', occluderId: 'occ' });
    const noOcc = { ...ctx, snapshot: { ...snap, occluders: [] } } as typeof ctx;
    expect(HIDE_AND_PEEK.score(noOcc)).toBe(0);
  });

  it('在气头上（被连戳、被高速抛掷以后）才缩成一团，一直缩到气消，不反复演拟态', () => {
    const calm = { ...base, cross: false, stimuli: { arousal: 0, annoyance: 40, warmth: 0 }, availableSkills: [] } as unknown as Parameters<typeof SHY_FREEZE.score>[0];
    expect(SHY_FREEZE.score(calm), '气已经消了，数值还没归零也不算').toBe(0);
    const upset = { ...calm, cross: true, stimuli: { arousal: 0, annoyance: 60, warmth: 0 } } as typeof calm;
    expect(SHY_FREEZE.score(upset)).toBeGreaterThan(0.9);
    const ready = { ...upset, availableSkills: [{ meta: { id: 'camouflage' }, ready: true, bestTargetId: 'card-a', score: 0.6 }] } as unknown as typeof calm;
    expect(SHY_FREEZE.decide(ready)).toMatchObject({ type: 'pose', pose: 'x-camoFreeze', expression: 'shy' });
    expect(SHY_FREEZE).toMatchObject({ whenCross: true, untilCalm: true });
  });
});

describe('组装后的像素变色龙', () => {
  it('叫它过来：去离指针最近、身子又不压字的那一处；已经在那儿了就原地跳一下', async () => {
    await withSeededRandom(5, async () => {
      const pet = createChameleon();
      const title = platform('title', { x: 100, y: 250, width: 330, height: 40 }, { semantic: 'heading', framed: false, walkableSegments: [], climbLeft: false, climbRight: false });
      const near = platform('near', { x: 100, y: 300, width: 650, height: 2 }, { semantic: 'media' });
      const next = platform('next', { x: 100, y: 420, width: 400, height: 2 }, { semantic: 'media' });
      const fw = createFakeWorld({ snapshot: createSnapshot({ viewport: { width: 1280, height: 800 }, platforms: [title, near, next, platform('far', { x: 800, y: 600, width: 300, height: 100 })] }) });
      await pet.mount(fw.world);
      await drivePetAsync(pet, fw, { fps: 60, seconds: 2 });
      const at = { x: 200, y: 310 };
      expect(pet.onDirectorCommand({ type: 'goToPoint', ...at }, fw.world)).toBe(true);
      for (let i = 0; i < 24 && fw.lastState().anchorPlatformId !== next.id; i++) await drivePetAsync(pet, fw, { fps: 60, seconds: 0.25 });
      await drivePetAsync(pet, fw, { fps: 60, seconds: 0.4 });
      expect(fw.lastState().anchorPlatformId).toBe(next.id);
      const x = fw.lastState().x ?? 0;
      expect(Math.abs(x - at.x)).toBeLessThan(30);
      expect(pet.onDirectorCommand({ type: 'goToPoint', ...at, x }, fw.world)).toBe(true);
      await drivePetAsync(pet, fw, { fps: 60, seconds: 0.1 });
      expect(fw.lastState().stance).toBe('airborne');
      pet.unmount();
    });
  });

  it('约定台词：初次招呼后说操作提示；进入隐私回避时说“闭眼了”', async () => {
    await withSeededRandom(9, async () => {
      const pet = createChameleon();
      const fw = createFakeWorld();
      await pet.mount(fw.world);
      const keys = (): string[] => fw.bubbles.flatMap((b) => (b !== 'hide' && b.key !== undefined ? [b.key] : []));
      // it says hello once it is on its feet after the first 7.5 s (a first trip up a wall can delay it),
      // and the hint follows the hello
      for (let t = 0; t < 30 && !keys().includes('line.hello.first'); t += 0.5) drivePet(pet, fw, { fps: 60, seconds: 0.5 });
      expect(keys()).toContain('line.hello.first');
      expect(keys()).not.toContain('line.hint.first');
      drivePet(pet, fw, { fps: 60, seconds: HINT_AFTER_HELLO_SEC + 0.5 });
      expect(keys()).toContain('line.hint.first');
      fw.setSafety('avertGaze');
      drivePet(pet, fw, { fps: 60, seconds: 0.5 });
      expect(keys()).toContain('line.privacy.cover');
      pet.unmount();
    });
  });

  it('60fps 自主生活 600s：数值有限、动作多样、会说台词', async () => {
    await withSeededRandom(64, async () => {
      const pet = createChameleon();
      const fw = createFakeWorld();
      await pet.mount(fw.world);
      const actions = new Set<string>();
      await drivePetAsync(pet, fw, {
        fps: 60,
        seconds: 600,
        onFrame: () => {
          const s = fw.states.at(-1);
          if (!s) return;
          actions.add(s.action);
          expect(Number.isFinite(s.x ?? 0) && Number.isFinite(s.y ?? 0)).toBe(true);
        },
      });
      expect(actions.size).toBeGreaterThanOrEqual(4);
      expect(fw.bubbles.some((b) => b !== 'hide' && b.key?.startsWith('line.') === true)).toBe(true);
      pet.unmount();
    });
  }, 120_000);
});
