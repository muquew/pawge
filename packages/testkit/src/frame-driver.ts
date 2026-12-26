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

/**
 * 与 drivePet 相同，但每帧之后让出一次宏任务。
 *
 * 真实页面里每帧是一个 requestAnimationFrame 回调，回调之间微任务都会跑完，技能协程里的 await 因此逐帧推进。
 * 同步的 drivePet 一口气跑完所有帧，期间协程停在第一个 await 上：技能一旦开始就“冻”在那一阶段。
 * 长时间自主生活这类要看技能演完再回到日常的测试，用这个版本。
 */
export async function drivePetAsync<S>(pet: PetModule, fw: FakeWorld, opts: DriveOptions, sample?: () => S): Promise<DriveResult<S>> {
  const total = Math.round(opts.seconds * opts.fps);
  const dt = Math.min(1 / opts.fps, MAX_DT_SEC);
  const every = opts.sampleEverySec ? Math.round(opts.sampleEverySec * opts.fps) : 0;
  const samples: Array<{ t: number; value: S }> = [];
  const yielder = macrotasks();
  try {
    for (let i = 1; i <= total; i++) {
      fw.advance(dt);
      pet.update(dt, fw.world);
      fw.surfaces.releaseIdle();
      opts.onFrame?.(i, i / opts.fps);
      if (sample && every > 0 && i % every === 0) samples.push({ t: i / opts.fps, value: sample() });
      await yielder.next();
    }
  } finally {
    yielder.close();
  }
  return { frames: total, samples };
}

/** 让出到下一个宏任务（此前排队的微任务全部跑完）；MessageChannel 不受 setTimeout 的最小延时钳制 */
export function macrotasks(): { next(): Promise<void>; close(): void } {
  if (typeof MessageChannel === 'undefined') {
    return { next: () => new Promise<void>((resolve) => setTimeout(resolve, 0)), close: () => undefined };
  }
  const channel = new MessageChannel();
  const queue: Array<() => void> = [];
  channel.port1.onmessage = () => queue.shift()?.();
  return {
    next: () =>
      new Promise<void>((resolve) => {
        queue.push(resolve);
        channel.port2.postMessage(null);
      }),
    close: () => {
      channel.port1.close();
      channel.port2.close();
    },
  };
}
