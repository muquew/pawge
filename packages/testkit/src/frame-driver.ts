import type { PetModule } from '@pawge/contracts';
import { MAX_DT_SEC } from '@pawge/vocab';
import type { FakeWorld } from './fake-world.js';

/**
 * 以固定帧率驱动一只宠物（实施计划 0.5）：dt 与内核一致地钳制到 1/15 s。
 * sampleEverySec 用于在不同帧率下于相同模拟时刻采样，比较弹道一致性。
 */
export interface DriveOptions {
  readonly fps: number;
  readonly seconds: number;
  readonly sampleEverySec?: number | undefined;
  readonly onFrame?: ((frameIndex: number, simTimeSec: number) => void) | undefined;
}

export interface DriveResult<S> {
  readonly frames: number;
  readonly samples: Array<{ readonly t: number; readonly value: S }>;
}

export function drivePet<S>(pet: PetModule, fw: FakeWorld, opts: DriveOptions, sample?: () => S): DriveResult<S> {
  const total = Math.round(opts.seconds * opts.fps);
  const dt = Math.min(1 / opts.fps, MAX_DT_SEC);
  const every = opts.sampleEverySec ? Math.round(opts.sampleEverySec * opts.fps) : 0;
  const samples: Array<{ t: number; value: S }> = [];
  for (let i = 1; i <= total; i++) {
    fw.advance(dt);
    pet.update(dt, fw.world);
    fw.surfaces.releaseIdle();
    opts.onFrame?.(i, i / opts.fps);
    if (sample && every > 0 && i % every === 0) samples.push({ t: i / opts.fps, value: sample() });
  }
  return { frames: total, samples };
}
