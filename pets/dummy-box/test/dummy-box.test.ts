import { createFakeWorld, drivePet, isFiniteRect, withSeededRandom } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';
import { createDummyBox } from '../src/index.js';

/** 144fps × 600s 是 8.6 万帧的同步模拟，CI 上约 5s，超过 Vitest 默认 5s 时限；这是计算量，不是挂起 */
const LONG_RUN_TIMEOUT_MS = 60_000;

describe('dummy-box 长时运行（阶段 0 准出）', () => {
  for (const fps of [15, 30, 60, 144]) {
    it(`${String(fps)}fps 自主生活 600s：数值有限、始终回到可见区、不陷入单一行为`, async () => {
      await withSeededRandom(fps, async () => {
        const pet = createDummyBox();
        const fw = createFakeWorld();
        await pet.mount(fw.world);
        const vp = fw.world.viewport;
        const actions = new Set<string>();
        let offscreenFrames = 0;
        let longestOffscreen = 0;
        drivePet(pet, fw, {
          fps,
          seconds: 600,
          onFrame: () => {
            const s = fw.states.at(-1);
            if (!s) return;
            actions.add(s.action);
            const x = s.x ?? 0;
            const y = s.y ?? 0;
            expect(Number.isFinite(x) && Number.isFinite(y)).toBe(true);
            const inside = x >= -1 && x <= vp.width + 1 && y >= 0 && y <= vp.height + 1;
            offscreenFrames = inside ? 0 : offscreenFrames + 1;
            longestOffscreen = Math.max(longestOffscreen, offscreenFrames / fps);
          },
        });
        expect(longestOffscreen).toBeLessThan(5);
        expect(actions.size).toBeGreaterThanOrEqual(3);
        const paint = pet.getPaintBounds();
        expect(paint === null || isFiniteRect(paint)).toBe(true);
        pet.unmount();
      });
    }, LONG_RUN_TIMEOUT_MS);
  }
});

describe('dummy-box 行为', () => {
  // 种子挑的是那一刻它正在做的事：1 站在地上；295 刚从墙上爬下来，要先走两步站稳；2864、2964 还在墙上，下来以后要走（跑）一会儿
  it.each([1, 295, 2864, 2964])('敏感输入聚焦时捂眼并回报 safetyAck（蓝图 7.2）：站着的马上捂，在墙上的爬下来、走稳了就捂（种子 %i）', async (seed) => {
    await withSeededRandom(seed, async () => {
      const pet = createDummyBox();
      const fw = createFakeWorld();
      await pet.mount(fw.world);
      drivePet(pet, fw, { fps: 60, seconds: 3 });
      fw.setSafety('avertGaze');
      const onFeet: string[] = [];
      drivePet(pet, fw, {
        fps: 60,
        seconds: 12,
        onFrame: () => {
          const s = fw.states.at(-1);
          if (!s) return;
          if (s.stance === 'grounded') onFeet.push(s.action);
          expect(s.safetyAck).toBe('avertGaze');
        },
      });
      const settled = onFeet.filter((a) => a !== 'walk' && a !== 'run');
      expect(new Set(settled)).toEqual(new Set(['coverEyes']));
      // 3000 个种子里最慢的一回是落地以后 2.65 秒
      expect(onFeet.length).toBeGreaterThan(60 * 3);
      expect(onFeet.slice(60 * 3).every((a) => a === 'coverEyes'), '落地以后三秒里总得捂上').toBe(true);
      pet.unmount();
    });
  });

  it('正爬着墙、在半空时敏感输入聚焦：落到台面上就站住捂眼，不接着走到原来要去的地方', async () => {
    let caught = 0;
    for (let seed = 1; seed <= 300; seed++) {
      await withSeededRandom(seed, async () => {
        const pet = createDummyBox();
        const fw = createFakeWorld();
        await pet.mount(fw.world);
        drivePet(pet, fw, { fps: 60, seconds: 3 });
        if (fw.states.at(-1)?.stance !== 'grounded') {
          const from = fw.states.length;
          fw.setSafety('avertGaze');
          drivePet(pet, fw, { fps: 60, seconds: 3 });
          const landed = fw.states.findIndex((s, i) => i >= from && s.stance === 'grounded');
          // 墙太高、三秒还没爬到头的不算。落地后头几帧还在收步子
          if (landed > 0 && landed + 10 < fw.states.length) {
            caught++;
            expect(new Set(fw.states.slice(landed + 4).map((s) => s.action)), `种子 ${String(seed)}`).toEqual(new Set(['coverEyes']));
          }
        }
        pet.unmount();
      });
    }
    expect(caught).toBeGreaterThan(5);
  }, 30_000);

  it('必须远离的区域：站在上面时会走开', async () => {
    await withSeededRandom(5, async () => {
      const pet = createDummyBox();
      const fw = createFakeWorld();
      await pet.mount(fw.world);
      drivePet(pet, fw, { fps: 60, seconds: 4 });
      const b = pet.getBounds();
      expect(b).not.toBeNull();
      if (!b) return;
      const zone = { x: b.x - 20, y: b.y - 20, width: b.width + 40, height: b.height + 40 };
      fw.setSafety('yieldInput', [zone]);
      drivePet(pet, fw, { fps: 60, seconds: 6 });
      const after = pet.getBounds();
      expect(after).not.toBeNull();
      if (after) expect(after.x + after.width <= zone.x || after.x >= zone.x + zone.width).toBe(true);
      pet.unmount();
    });
  });

  it('拎起、拖动、抛出：跟手并最终落地', async () => {
    // 随机数定死：偶尔它正好走到窗口右边，一拎就出了窗口
    await withSeededRandom(2, async () => {
      const pet = createDummyBox();
      const fw = createFakeWorld();
      await pet.mount(fw.world);
      drivePet(pet, fw, { fps: 60, seconds: 3 });
      const b = pet.getBounds();
      if (!b) throw new Error('无包围盒');
      const cx = b.x + b.width / 2;
      const cy = b.y + b.height / 2;
      pet.onInteraction({ type: 'grabStart', x: cx, y: cy }, fw.world);
      drivePet(pet, fw, { fps: 60, seconds: 0.1 });
      expect(fw.states.at(-1)?.stance).toBe('dragged');
      pet.onInteraction({ type: 'dragMove', x: cx + 200, y: cy - 200, dx: 200, dy: -200 }, fw.world);
      drivePet(pet, fw, { fps: 60, seconds: 0.1 });
      expect(Math.abs((fw.states.at(-1)?.x ?? 0) - (cx + 200))).toBeLessThan(20);
      pet.onInteraction({ type: 'throwRelease', x: cx + 200, y: cy - 200, vx: 1600, vy: -300 }, fw.world);
      drivePet(pet, fw, { fps: 60, seconds: 0.05 });
      expect(fw.states.at(-1)?.stance).toBe('airborne');
      // 一路翻着跟头，落了地才说晕
      expect(fw.states.at(-1)?.action).toBe('thrown');
      const saidDizzy = (): boolean => fw.bubbles.some((x) => x !== 'hide' && x.key === 'line.thrown.dizzy');
      expect(saidDizzy()).toBe(false);
      // 大脑在落地后随时可能再起跳，所以断言“抛出后曾经落地”，而不是看最后一帧
      const from = fw.states.length;
      drivePet(pet, fw, { fps: 60, seconds: 8 });
      expect(fw.states.slice(from).some((s) => s.stance === 'grounded' || s.stance === 'climbing')).toBe(true);
      expect(saidDizzy()).toBe(true);
      pet.unmount();
    });
  });

  it('记忆经 onFlush 落盘，重新挂载后恢复', async () => {
    const pet = createDummyBox();
    const fw = createFakeWorld();
    await pet.mount(fw.world);
    drivePet(pet, fw, { fps: 60, seconds: 1 });
    for (let i = 0; i < 3; i++) pet.onInteraction({ type: 'tap', x: 0, y: 0 }, fw.world);
    await fw.flush();
    pet.unmount();
    const saved = await fw.storage.readState<{ interactions: number }>();
    expect(saved?.interactions).toBe(3);

    const again = createDummyBox();
    await again.mount(fw.world);
    await fw.flush();
    expect((await fw.storage.readState<{ interactions: number }>())?.interactions).toBe(3);
    again.onResetMemory();
    await fw.flush();
    expect((await fw.storage.readState<{ interactions: number }>())?.interactions).toBe(0);
    again.unmount();
  });

  it('宿主指令：say 用词典键显示气泡，未知技能指令返回 false，缺省点播招牌技能', async () => {
    const pet = createDummyBox();
    const fw = createFakeWorld();
    await pet.mount(fw.world);
    drivePet(pet, fw, { fps: 60, seconds: 2 });
    expect(pet.onDirectorCommand({ type: 'say', textOrKey: 'line.hello.first' }, fw.world)).toBe(true);
    expect(fw.bubbles.at(-1)).toMatchObject({ key: 'line.hello.first' });
    expect(pet.onDirectorCommand({ type: 'castSkill', skillId: 'no-such-skill', origin: 'user' }, fw.world)).toBe(false);
    // 不指定技能即点播招牌技能（press）
    expect(pet.onDirectorCommand({ type: 'castSkill', origin: 'user' }, fw.world)).toBe(true);
    expect(pet.getSkills().map((s) => s.id)).toEqual(['press', 'tilt', 'bump', 'fold', 'pluck', 'lift', 'lens', 'mark']);
    pet.unmount();
  });

  it('空闲时请求降帧，移动时恢复 active', async () => {
    await withSeededRandom(9, async () => {
      const pet = createDummyBox();
      const fw = createFakeWorld();
      await pet.mount(fw.world);
      drivePet(pet, fw, { fps: 60, seconds: 60 });
      expect(fw.frameRateRequests).toContain('idle');
      expect(fw.frameRateRequests).toContain('active');
      pet.unmount();
    });
  });
});
