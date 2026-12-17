import type { CharacterSpec, PetModule, StageInteractionEvent } from '@pawge/contracts';
import { API_VERSION, MAX_DT_SEC } from '@pawge/vocab';
import { describe, expect, it } from 'vitest';
import { PET_ID_PATTERN, validateCharacterSpec } from '../character.js';
import { createFakeWorld, type FakeWorldOptions } from '../fake-world.js';
import { drivePet } from '../frame-driver.js';
import { installLeakGuard } from '../leak-guard.js';
import { containsRect, isFiniteRect, privacyViolations } from './util.js';

export interface PetModuleConformanceOptions {
  readonly create: () => PetModule | Promise<PetModule>;
  /** 提供时同时校验角色规格 */
  readonly character?: CharacterSpec | undefined;
  readonly world?: FakeWorldOptions | undefined;
}

/** PetModule 一致性套件（蓝图 2.1、7.3、11.1、11.3） */
export function describePetModuleConformance(name: string, opts: PetModuleConformanceOptions): void {
  describe(`PetModule 一致性：${name}`, () => {
    it('meta 合规（id、契约主版本、记忆版本、渲染载体、多语言键集一致）', async () => {
      const pet = await opts.create();
      const { meta } = pet;
      expect(meta.id).toMatch(PET_ID_PATTERN);
      expect(meta.apiVersion).toBe(API_VERSION);
      expect(Number.isInteger(meta.schemaVersion) && meta.schemaVersion >= 1).toBe(true);
      const defaultVariant = pet.variants?.find((v) => v.id === pet.activeVariant) ?? pet.variants?.[0];
      if (defaultVariant) expect(defaultVariant.renderMode).toBe(meta.renderMode);
      if (meta.locales) {
        expect(Object.keys(meta.locales)).toContain(meta.defaultLocale);
        const reference = Object.keys(meta.locales[meta.defaultLocale] ?? {}).sort();
        for (const [lang, dict] of Object.entries(meta.locales)) expect(Object.keys(dict).sort(), `语言 ${lang} 的键集合`).toEqual(reference);
      }
      if (opts.character) expect(validateCharacterSpec(opts.character, meta)).toEqual([]);
    });

    it('技能元数据：id 唯一、至多一个招牌技能、状态表只含已声明技能', async () => {
      const pet = await opts.create();
      const skills = pet.getSkills?.() ?? [];
      const ids = skills.map((s) => s.id);
      expect(new Set(ids).size).toBe(ids.length);
      expect(skills.filter((s) => s.signature === true).length).toBeLessThanOrEqual(1);
      const fw = createFakeWorld(opts.world);
      await pet.preload?.();
      await pet.mount(fw.world);
      for (const st of pet.getSkillStates?.() ?? []) {
        expect(ids).toContain(st.id);
        expect(st.cooldownRemainingSec).toBeGreaterThanOrEqual(0);
      }
      await pet.unmount();
    });

    it('生命周期：挂载、60fps 运行 20s、卸载；状态上报、绘制与包围盒均有效，卸载后零残留', async () => {
      const guard = installLeakGuard();
      try {
        const pet = await opts.create();
        const fw = createFakeWorld(opts.world);
        await pet.preload?.();
        await pet.mount(fw.world);
        drivePet(pet, fw, {
          fps: 60,
          seconds: 20,
          onFrame: () => {
            const paint = pet.getPaintBounds();
            const bounds = pet.getBounds?.() ?? null;
            if (paint) expect(isFiniteRect(paint)).toBe(true);
            if (paint && bounds) expect(containsRect(paint, bounds), 'getPaintBounds 必须包含 getBounds').toBe(true);
          },
        });
        expect(fw.states.length).toBeGreaterThan(0);
        const last = fw.lastState();
        expect(last.action).not.toBe('');
        expect(last.expression).not.toBe('');
        expect(fw.surfaces.body.beginBounds.length, '宠物应向 body 层绘制').toBeGreaterThan(0);
        await fw.flush();
        await pet.unmount();
        fw.surfaces.releaseIdle();
        expect(fw.sandbox.activeLeaseCount, '卸载后不得残留 DOM 租约').toBe(0);
        expect(fw.flushHandlers.size, '卸载后应注销 onFlush 回调').toBe(0);
      } finally {
        guard.restore();
        expect(guard.outstanding(), `未释放的资源：${guard.listeners().join(', ')}`).toEqual({});
      }
    });

    it('按内核改选的 2D 方案挂载（PetWorld.variant，第 11.5 节：无 WebGL2 时 3D 宠物换用 2D 方案）', async () => {
      const probe = await opts.create();
      const flat = (probe.variants ?? []).filter((v) => v.renderMode === 'canvas2d');
      for (const v of flat) {
        const pet = await opts.create();
        const fw = createFakeWorld({ ...opts.world, renderMode: 'canvas2d', variant: v.id });
        await pet.preload?.();
        await pet.mount(fw.world);
        expect(pet.activeVariant, `挂载后应处于内核指定的方案 ${v.id}`).toBe(v.id);
        drivePet(pet, fw, { fps: 60, seconds: 1 });
        expect(fw.surfaces.body.beginBounds.length, `方案 ${v.id} 应向 body 层绘制`).toBeGreaterThan(0);
        await pet.unmount();
      }
    });

    it('在最大 dt（1/15 s）与极小 dt 下保持数值有限', async () => {
      const pet = await opts.create();
      const fw = createFakeWorld(opts.world);
      await pet.mount(fw.world);
      for (let i = 0; i < 300; i++) {
        const dt = i % 2 === 0 ? MAX_DT_SEC : 1 / 240;
        fw.advance(dt);
        pet.update(dt, fw.world);
        fw.surfaces.releaseIdle();
      }
      const paint = pet.getPaintBounds();
      expect(paint === null || isFiniteRect(paint)).toBe(true);
      const s = fw.lastState();
      for (const v of [s.x, s.y]) if (v !== undefined) expect(Number.isFinite(v)).toBe(true);
      await pet.unmount();
    });

    it('全部语义手势与宿主指令都不抛错', async () => {
      const pet = await opts.create();
      const fw = createFakeWorld(opts.world);
      await pet.mount(fw.world);
      drivePet(pet, fw, { fps: 60, seconds: 2 });
      const b = pet.getBounds?.() ?? pet.getPaintBounds() ?? { x: 100, y: 100, width: 40, height: 40 };
      const cx = b.x + b.width / 2;
      const cy = b.y + b.height / 2;
      const events: StageInteractionEvent[] = [
        { type: 'hoverStart', x: cx, y: cy },
        { type: 'pet', intensity: 0.8, x: cx, y: cy },
        { type: 'hoverEnd', x: cx, y: cy },
        { type: 'tap', x: cx, y: cy },
        { type: 'doubleTap', x: cx, y: cy },
        { type: 'grabStart', x: cx, y: cy },
        { type: 'dragMove', x: cx + 40, y: cy - 60, dx: 40, dy: -60 },
        { type: 'throwRelease', x: cx + 40, y: cy - 60, vx: 1400, vy: -300 },
      ];
      for (const e of events) {
        pet.onInteraction(e, fw.world);
        drivePet(pet, fw, { fps: 60, seconds: 0.2 });
      }
      drivePet(pet, fw, { fps: 60, seconds: 6 });
      const ground = fw.snapshot.platforms[0]?.id ?? null;
      for (const cmd of [
        { type: 'goToPoint', x: 300, y: 700 },
        { type: 'say', textOrKey: 'line.hello.first' },
        { type: 'hostCue', cueId: 'demo', targetId: ground },
        { type: 'castSkill', origin: 'user' },
      ] as const) {
        const r = pet.onDirectorCommand?.(cmd, fw.world);
        if (r !== undefined) expect(typeof r).toBe('boolean');
        drivePet(pet, fw, { fps: 60, seconds: 1 });
      }
      await pet.unmount();
    });

    it('持久化记忆只含脱敏数值与短枚举（隐私红线）', async () => {
      const pet = await opts.create();
      const fw = createFakeWorld(opts.world);
      await pet.mount(fw.world);
      drivePet(pet, fw, { fps: 30, seconds: 30 });
      await fw.flush();
      const state = await fw.storage.readState<unknown>();
      if (state !== null) expect(privacyViolations(state)).toEqual([]);
      await pet.unmount();
    });
  });
}
