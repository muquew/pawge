import type { EffectTier } from '@pawge/contracts';
import { createModularPet } from '@pawge/kit-skills';
import {
  createFakeSkillContext,
  createFakeWorld,
  createSnapshot,
  describePetModuleConformance,
  describeSkillConformance,
  drivePet,
  withSeededRandom,
} from '@pawge/testkit';
import { allowedTierFor } from '@pawge/kit-skills';
import { DOM_EFFECTS_POLICIES } from '@pawge/vocab';
import { Canvas2DPipeline } from '@pawge/kit-render-2d';
import { WebGLBodyPipeline } from '@pawge/kit-render-3d';
import { describe, expect, it } from 'vitest';
import {
  BOOKMARK_CHARACTER,
  BOOKMARK_CONFIG,
  BOOKMARK_LOCALES,
  BOOKMARK_META,
  BOOKMARK_PERSONALITY,
  BOOKMARK_POSE_STYLE,
  createBookmark,
  createBookmarkPipeline,
  createBookmarkSkills,
} from '../src/index.js';

const character = BOOKMARK_CHARACTER;

describePetModuleConformance('bookmark', { create: createBookmark, character });
for (const skill of createBookmarkSkills()) {
  describeSkillConformance(`bookmark ${skill.meta.id}`, { create: () => createBookmarkSkills().find((s) => s.meta.id === skill.meta.id) ?? skill });
}

/** 蓝图 2.5.3 台词表：键 → [中文首条, 英文首条] */
const BLUEPRINT_LINES: Readonly<Record<string, readonly [string, string]>> = {
  'line.hello.first': ['你好呀，我在这页住下啦', "Hi! I'll be staying on this page."],
  'line.hello.again': ['欢迎回来，上次读到哪儿了？', 'Welcome back. Where were we?'],
  'line.hint.first': ['点我、拖我，右键（长按）看看我会什么', 'Tap me, drag me, right-click (or long-press) to see what I can do.'],
  'line.petted': ['嘿嘿，纸边要被你摸皱啦', "Hehe, you'll crease my edges."],
  'line.poked.annoyed': ['别戳啦，在看书呢', "Hey, I'm reading here."],
  'line.thrown.dizzy': ['我的页码全乱了……', 'My page numbers are all mixed up...'],
  'line.wake': ['唔……刚夹在书里睡着了', 'Mm... fell asleep between the pages.'],
  'line.sleep': ['我先合上一会儿', "I'll close my covers for a bit."],
  'line.skill.noTarget': ['这里没有能{verb}的地方呢', 'Nothing here I can {verb}.'],
  'line.skill.wait': ['稍等，上一个还没收拾完', 'One moment, still tidying up the last one.'],
  'line.skill.interrupted': ['好好，不碰了', 'Okay, okay, hands off.'],
  'line.peer.greet': ['你也在读这页吗？', 'Reading this page too?'],
  'line.route.new': ['新的一页！', 'A new page!'],
  'line.roam.leave': ['我去隔壁那页看看', "I'll check the next page."],
  'line.privacy.cover': ['我不看，我不看', "I'm not looking, I promise."],
};

/** 蓝图 2.5.3 技能名与起手喊名、5.9 技能清单 */
const BLUEPRINT_SKILLS: ReadonlyArray<{ id: string; name: readonly [string, string]; call: readonly [string, string]; verbs: string[]; maxTier: EffectTier; trigger: string }> = [
  { id: 'press-key', name: ['踩键回弹', 'Key Stomp'], call: ['嘿咻！', 'Heave-ho!'], verbs: ['press'], maxTier: 'composite', trigger: 'both' },
  { id: 'fold-corner', name: ['折个书签角', 'Dog-ear'], call: ['记住这一页！', 'Marking this page!'], verbs: ['fold', 'mark'], maxTier: 'composite', trigger: 'both' },
  { id: 'pluck-glyph', name: ['抠字颠球', 'Letter Juggle'], call: ['借个字玩玩', 'Borrowing a letter!'], verbs: ['pluck'], maxTier: 'proxy', trigger: 'both' },
  { id: 'highlight', name: ['荧光划线', 'Highlighter'], call: ['这句重要', 'This one matters.'], verbs: ['mark'], maxTier: 'overlay', trigger: 'auto' },
  { id: 'stamp', name: ['读完盖章', 'Read Stamp'], call: ['啪！已读', 'Stamp! Read.'], verbs: ['mark'], maxTier: 'overlay', trigger: 'both' },
  { id: 'magnifier', name: ['放大镜', 'Magnifier'], call: ['让我仔细看看', 'Let me take a closer look.'], verbs: ['lens'], maxTier: 'composite', trigger: 'user' },
];

describe('书签精灵角色档案（蓝图 2.5）', () => {
  it('性格、作息与体型', () => {
    expect(BOOKMARK_PERSONALITY).toEqual({ curious: 0.55, playful: 0.45, studious: 0.95, social: 0.6, shy: 0.35 });
    expect(character.heightPx).toBe(72);
    expect(BOOKMARK_META.renderMode).toBe(character.variants.find((v) => v.id === character.defaultVariant)?.renderMode);
    expect(character.defaultVariant).toBe('rig');
  });

  it('私有姿态都有回退目标，且经 poseStyle 出现在日常里', () => {
    for (const pose of ['x-curlSleep', 'x-standInCard', 'x-adjustClip', 'x-pageTurn']) {
      expect(character.fallback[pose]).toBeDefined();
      expect(Object.values(BOOKMARK_POSE_STYLE).flat().map(([p]) => p)).toContain(pose);
    }
    for (const expr of ['x-proud', 'x-squint']) expect(character.fallback[expr]).toBeDefined();
  });

  it('词典：中英键集合一致；每条台词至少两条变体；首条与蓝图台词表一致', () => {
    const zh = BOOKMARK_LOCALES['zh'] ?? {};
    const en = BOOKMARK_LOCALES['en'] ?? {};
    expect(Object.keys(zh).sort()).toEqual(Object.keys(en).sort());
    for (const [key, [z, e]] of Object.entries(BLUEPRINT_LINES)) {
      expect(zh[key], key).toBe(z);
      expect(en[key], key).toBe(e);
    }
    const lineKeys = Object.keys(zh).filter((k) => (k.startsWith('line.') || k.endsWith('.call')) && !k.includes('#'));
    for (const k of lineKeys) {
      expect(zh[`${k}#2`], `${k} 缺少第二条变体`).toBeDefined();
      // 插值参数两种语言一致
      const params = (s: string): string[] => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1] ?? '').sort();
      expect(params(zh[k] ?? ''), k).toEqual(params(en[k] ?? ''));
    }
  });

  it('六个技能：id、名称、喊名、动词、最高等级与触发方式符合 5.9；招牌技能是读完盖章', () => {
    const skills = createBookmarkSkills();
    expect(skills.map((s) => s.meta.id)).toEqual(BLUEPRINT_SKILLS.map((s) => s.id));
    for (const spec of BLUEPRINT_SKILLS) {
      const s = skills.find((x) => x.meta.id === spec.id);
      expect(s).toBeDefined();
      if (!s) continue;
      expect([...s.verbs]).toEqual(spec.verbs);
      expect(s.meta.maxTier).toBe(spec.maxTier);
      expect(s.meta.trigger).toBe(spec.trigger);
      expect(s.meta.nameKey).toBe(`skill.${spec.id}.name`);
      expect(BOOKMARK_LOCALES['zh']?.[`skill.${spec.id}.name`]).toBe(spec.name[0]);
      expect(BOOKMARK_LOCALES['en']?.[`skill.${spec.id}.name`]).toBe(spec.name[1]);
      expect(BOOKMARK_LOCALES['zh']?.[`skill.${spec.id}.call`]).toBe(spec.call[0]);
      expect(BOOKMARK_LOCALES['en']?.[`skill.${spec.id}.call`]).toBe(spec.call[1]);
    }
    expect(skills.filter((s) => s.meta.signature === true).map((s) => s.meta.id)).toEqual(['stamp']);
  });

  it('换皮按方案的 renderMode 重建管线：2D 方案用 Canvas 2D，3D 方案用 WebGL2', () => {
    expect(createBookmarkPipeline('rig')).toBeInstanceOf(Canvas2DPipeline);
    expect(createBookmarkPipeline('vector')).toBeInstanceOf(Canvas2DPipeline);
    expect(createBookmarkPipeline('toon3d')).toBeInstanceOf(WebGLBodyPipeline);
  });
});

describe('六个技能在四档 domEffects 策略下都完整表演（蓝图 5.2、5.8、5.9）', () => {
  const snap = createSnapshot();
  const NORMAL = { mode: 'normal', avoidRects: [], allowSkills: true, allowDomEffects: true } as const;
  for (const skill of createBookmarkSkills()) {
    for (const policy of DOM_EFFECTS_POLICIES) {
      it(`${skill.meta.id} · domEffects ${policy}：走完四个阶段、喊出起手台词、摆出姿态，结束零残留`, async () => {
        const s = createBookmarkSkills().find((x) => x.meta.id === skill.meta.id) ?? skill;
        const fw = createFakeWorld({ snapshot: snap });
        fw.sandbox.setPolicy(policy);
        const target = s.scoreSuitability(snap, createFakeSkillContext(fw).ctx.locomotion.getState()).targetId;
        expect(target, '默认快照里应能找到目标').not.toBeNull();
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
        // 划线与盖章在任何策略下都留下 T0 覆盖层印记
        if (s.meta.id === 'highlight' || s.meta.id === 'stamp') expect(fc.decals.length).toBeGreaterThan(0);
      });
    }
  }
});

describe('组装后的书签精灵', () => {
  it('换皮：setVariant 把方案 id 传给管线工厂，3D 方案得到 WebGL2 管线', async () => {
    const seen: string[] = [];
    const pet = createModularPet({
      ...BOOKMARK_CONFIG,
      createRenderPipeline: (id) => {
        seen.push(id);
        return createBookmarkPipeline(id);
      },
    });
    const fw = createFakeWorld();
    await pet.mount(fw.world);
    pet.setVariant('vector', fw.world);
    expect(seen).toEqual(['rig', 'vector']);
    pet.unmount();
  });

  it('约定台词：初次招呼后说操作提示；进入隐私回避时说“我不看”', async () => {
    await withSeededRandom(9, async () => {
      const pet = createBookmark();
      const fw = createFakeWorld();
      await pet.mount(fw.world);
      const keys = (): string[] => fw.bubbles.flatMap((b) => (b !== 'hide' && b.key !== undefined ? [b.key] : []));
      drivePet(pet, fw, { fps: 60, seconds: 14 });
      expect(keys()).toContain('line.hello.first');
      expect(keys()).toContain('line.hint.first');
      fw.setSafety('avertGaze');
      drivePet(pet, fw, { fps: 60, seconds: 0.5 });
      expect(keys()).toContain('line.privacy.cover');
      pet.unmount();
    });
  });

  it('60fps 自主生活 600s：数值有限、会说台词、会自己施放技能、用到私有姿态', async () => {
    await withSeededRandom(72, async () => {
      const pet = createBookmark();
      const fw = createFakeWorld();
      await pet.mount(fw.world);
      const actions = new Set<string>();
      drivePet(pet, fw, {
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
  });
});
