import type { ContactMarker } from '@pawge/contracts';

export interface SpriteClip {
  /** 每帧时长（毫秒） */
  readonly frames: ReadonlyArray<{ readonly durationMs: number }>;
  readonly loop: boolean;
  /** 接触标记所在的帧号（蓝图 2.4 第 4 条：像素与图集后端以帧号声明） */
  readonly markers?: Readonly<Partial<Record<ContactMarker, number>>> | undefined;
}

/**
 * 精灵动画播放器（蓝图 8.1 第 3 条）：按帧时长推进、循环或停在末帧，
 * 进入声明了接触标记的那一帧时发出标记；同一帧内跨越多帧也不漏发。
 */
export class SpriteAnimator {
  #clip: SpriteClip | null = null;
  #clipId: string | null = null;
  #frame = 0;
  #t = 0;
  #finished = false;
  #speed = 1;

  play(id: string, clip: SpriteClip, opts: { readonly restart?: boolean | undefined; readonly speed?: number | undefined } = {}): void {
    this.#speed = opts.speed ?? 1;
    if (this.#clipId === id && opts.restart !== true) return;
    this.#clipId = id;
    this.#clip = clip;
    this.#frame = 0;
    this.#t = 0;
    this.#finished = false;
  }

  get clipId(): string | null {
    return this.#clipId;
  }

  get frame(): number {
    return this.#frame;
  }

  get finished(): boolean {
    return this.#finished;
  }

  /** 推进 dt 秒，返回本次进入的帧上的标记 */
  step(dt: number, out: ContactMarker[] = []): ContactMarker[] {
    const clip = this.#clip;
    if (!clip || clip.frames.length === 0 || this.#finished) return out;
    this.#t += dt * 1000 * this.#speed;
    for (let guard = 0; guard < 1000; guard++) {
      const dur = Math.max(1, clip.frames[this.#frame]?.durationMs ?? 100);
      if (this.#t < dur) break;
      this.#t -= dur;
      if (this.#frame + 1 < clip.frames.length) this.#frame++;
      else if (clip.loop) this.#frame = 0;
      else {
        this.#finished = true;
        this.#t = 0;
        break;
      }
      for (const [m, f] of Object.entries(clip.markers ?? {}) as Array<[ContactMarker, number]>) if (f === this.#frame) out.push(m);
    }
    return out;
  }
}
