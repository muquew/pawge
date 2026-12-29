import type { CharacterSpec, ContactMarker, PetWorld, PuppetAdapter, PuppetCapabilities, PuppetFrameInput, Rect2D } from '@pawge/contracts';

/**
 * The grey box body: a rounded box with two eyes. Every pose has a shape of its own, and every contact marker fires at a
 * fixed moment, so that everything else can be tested before there is any art.
 */

interface MarkerCue {
  readonly at: number;
  readonly marker: ContactMarker;
}

/** How long a pose takes (seconds) and when its markers fire. Gait poses fire footDown when gaitPhase passes 0 and 0.5 */
const POSE_CYCLES: Readonly<Record<string, { readonly period: number; readonly cues: ReadonlyArray<MarkerCue> }>> = {
  stomp: { period: 0.6, cues: [{ at: 0.3, marker: 'footDown' }] },
  kick: { period: 0.8, cues: [{ at: 0.25, marker: 'footDown' }] },
  press: { period: 0.8, cues: [{ at: 0.25, marker: 'handHit' }] },
  push: { period: 0.8, cues: [{ at: 0.25, marker: 'handHit' }] },
  pull: { period: 0.8, cues: [{ at: 0.25, marker: 'grabClose' }] },
  grab: { period: 1, cues: [{ at: 0.2, marker: 'grabClose' }] },
  catch: { period: 1, cues: [{ at: 0.2, marker: 'grabClose' }] },
  carry: { period: 1, cues: [{ at: 0.2, marker: 'grabClose' }] },
  toss: { period: 1, cues: [{ at: 0.3, marker: 'release' }] },
  lick: { period: 0.8, cues: [{ at: 0.15, marker: 'tongueReach' }, { at: 0.45, marker: 'tongueRetract' }] },
  land: { period: 0.5, cues: [{ at: 0, marker: 'landImpact' }] },
};

const GAIT_POSES = new Set(['walk', 'run']);

/** Size of each pose relative to the standing box: [width, height] */
const POSE_SHAPE: Readonly<Record<string, readonly [number, number]>> = {
  sit: [1.05, 0.8],
  lie: [1.4, 0.5],
  sleep: [1.4, 0.45],
  jump: [0.9, 1.1],
  fall: [0.95, 1.05],
  land: [1.15, 0.85],
  climb: [0.85, 1.05],
  hang: [0.8, 1.15],
  dragged: [0.9, 1.1],
  thrown: [0.9, 1.05],
  windup: [1.1, 0.9],
  stomp: [1.1, 0.92],
  peek: [0.9, 1],
  coverEyes: [1, 0.95],
  turnAway: [0.9, 1],
};

export interface BoxPuppetOptions {
  readonly character: CharacterSpec;
}

function parseHex(c: string): readonly [number, number, number] {
  const h = c.replace('#', '');
  const full = h.length === 3 ? h.replace(/./g, '$&$&') : h;
  return [parseInt(full.slice(0, 2), 16), parseInt(full.slice(2, 4), 16), parseInt(full.slice(4, 6), 16)];
}

function mix(a: readonly [number, number, number], b: readonly [number, number, number], t: number): string {
  const c = a.map((v, i) => Math.round(v + ((b[i] ?? v) - v) * t));
  return `rgb(${String(c[0])}, ${String(c[1])}, ${String(c[2])})`;
}

export class BoxPuppet implements PuppetAdapter {
  readonly capabilities: PuppetCapabilities;
  readonly #spec: CharacterSpec;
  readonly #listeners = new Set<(m: ContactMarker) => void>();
  #viewport: PetWorld['viewport'] | null = null;
  #input: PuppetFrameInput | null = null;
  #pose = 'idle';
  #poseTime = 0;
  #lastGait = 0;
  #impulse = 0;
  #blinkTimer = 0;
  #blinking = false;
  #palette = 0;

  constructor(opts: BoxPuppetOptions) {
    this.#spec = opts.character;
    this.capabilities = {
      poses: opts.character.poses,
      expressions: opts.character.expressions,
      markers: opts.character.markers,
      turn: 'flip',
      paletteOverride: true,
    };
  }

  mount(viewport: PetWorld['viewport']): void {
    this.#viewport = viewport;
  }

  resize(viewport: PetWorld['viewport']): void {
    this.#viewport = viewport;
  }

  triggerImpulse(kind: 'poke' | 'pet' | 'land' | 'startle', intensity = 1): void {
    const base = kind === 'pet' ? 0.3 : kind === 'land' ? 0.6 : 0.8;
    this.#impulse = Math.min(1.5, this.#impulse + base * intensity);
  }

  step(dt: number, input: PuppetFrameInput): void {
    const prevPose = this.#pose;
    if (input.pose !== prevPose) {
      this.#pose = input.pose;
      this.#poseTime = 0;
      const cycle = POSE_CYCLES[input.pose];
      for (const cue of cycle?.cues ?? []) if (cue.at === 0) this.#emit(cue.marker);
    } else {
      const cycle = POSE_CYCLES[input.pose];
      const before = this.#poseTime;
      this.#poseTime += dt;
      if (cycle) {
        const a = before % cycle.period;
        const b = this.#poseTime % cycle.period;
        for (const cue of cycle.cues) {
          const crossed = a < b ? a < cue.at && cue.at <= b : a < cue.at || cue.at <= b;
          if (crossed && cue.at > 0) this.#emit(cue.marker);
          if (cue.at === 0 && b < a) this.#emit(cue.marker);
        }
      }
    }
    if (GAIT_POSES.has(input.pose)) {
      const prev = this.#lastGait;
      const cur = input.gaitPhase % 1;
      const crossedHalf = prev < 0.5 && cur >= 0.5;
      const wrapped = cur < prev;
      if (crossedHalf || wrapped) this.#emit('footDown');
    }
    this.#lastGait = input.gaitPhase % 1;
    this.#impulse = Math.max(0, this.#impulse - dt * 3);
    const blinkEvery = input.blinkMode === 'fast' ? 2 : input.blinkMode === 'slow' ? 6 : 4;
    this.#blinkTimer += dt;
    this.#blinking = this.#blinkTimer % blinkEvery > blinkEvery - 0.12;
    this.#palette = input.paletteOverride ? Math.min(1, this.#palette + dt * 3) : Math.max(0, this.#palette - dt * 3);
    this.#input = input;
  }

  #emit(m: ContactMarker): void {
    if (!this.#spec.markers.includes(m)) return;
    for (const l of this.#listeners) l(m);
  }

  #size(): { w: number; h: number } {
    const scale = this.#viewport?.scale ?? 1;
    const h0 = this.#spec.heightPx * scale;
    const [kw, kh] = POSE_SHAPE[this.#pose] ?? [1, 1];
    const ss = this.#input?.squashStretch ?? { sx: 1, sy: 1, tiltRad: 0 };
    return { w: h0 * 0.75 * kw * ss.sx * (1 + this.#impulse * 0.06), h: h0 * kh * ss.sy * (1 - this.#impulse * 0.06) };
  }

  getBounds(): Rect2D | null {
    const i = this.#input;
    if (!i) return null;
    const { w, h } = this.#size();
    return { x: i.x - w / 2, y: i.y - h, width: w, height: h };
  }

  getPaintBounds(): Rect2D | null {
    const b = this.getBounds();
    if (!b || !this.#input) return null;
    const tilt = Math.abs(this.#input.squashStretch.tiltRad) + (this.#pose === 'dizzy' ? 0.2 : 0);
    const pad = Math.max(16, b.height * Math.sin(Math.min(tilt, Math.PI / 2)) + 10);
    return { x: b.x - pad, y: b.y - pad, width: b.width + pad * 2, height: b.height + pad + 6 };
  }

  hitTest(x: number, y: number): boolean {
    const b = this.getBounds();
    return b !== null && x >= b.x && x <= b.x + b.width && y >= b.y && y <= b.y + b.height;
  }

  render2D(ctx: CanvasRenderingContext2D): void {
    const i = this.#input;
    const b = this.getBounds();
    if (!i || !b) return;
    const { palette } = this.#spec;
    const override = i.paletteOverride ?? null;
    ctx.save();
    ctx.translate(i.x, i.y);
    const wobble = this.#pose === 'dizzy' ? Math.sin(this.#poseTime * 12) * 0.2 : 0;
    ctx.rotate(i.squashStretch.tiltRad + wobble);
    ctx.fillStyle = override && this.#palette > 0 ? mix(parseHex(palette.base), override, this.#palette) : palette.base;
    ctx.strokeStyle = palette.outline;
    ctx.lineWidth = 2;
    const r = Math.min(10, b.width / 4);
    ctx.beginPath();
    ctx.roundRect(-b.width / 2, -b.height, b.width, b.height, r);
    ctx.fill();
    ctx.stroke();
    // Eyes: just enough to show the expression and the facing
    const eyeY = -b.height * 0.68;
    const dx = b.width * 0.18;
    const look = i.facing * b.width * 0.08;
    ctx.fillStyle = palette.outline;
    const closed = this.#blinking || this.#pose === 'sleep' || this.#pose === 'coverEyes' || i.expression === 'sleepy';
    for (const sx of [-1, 1]) {
      const ex = sx * dx + look;
      if (closed) ctx.fillRect(ex - 4, eyeY, 8, 2);
      else if (i.expression === 'happy' || i.expression === 'joy' || i.expression === 'love') ctx.fillRect(ex - 4, eyeY - 2, 8, 3);
      else if (i.expression === 'dizzy') {
        ctx.beginPath();
        ctx.arc(ex, eyeY, 4, 0, Math.PI * 1.5);
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.arc(ex, eyeY, i.expression === 'surprised' ? 4.5 : 3, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // Action poses: an "arm" pointing the way, to tell them apart by eye
    if (POSE_CYCLES[this.#pose] || this.#pose === 'wave' || this.#pose === 'cheer') {
      ctx.strokeStyle = palette.accent;
      ctx.beginPath();
      ctx.moveTo(i.facing * b.width * 0.4, -b.height * 0.45);
      ctx.lineTo(i.facing * (b.width * 0.4 + 12), -b.height * (0.45 + 0.2 * Math.sin(this.#poseTime * 8)));
      ctx.stroke();
    }
    ctx.restore();
  }

  onMarker(cb: (marker: ContactMarker) => void): () => void {
    this.#listeners.add(cb);
    return () => this.#listeners.delete(cb);
  }

  dispose(): void {
    this.#listeners.clear();
    this.#input = null;
  }
}
