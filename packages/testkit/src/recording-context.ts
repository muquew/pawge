/**
 * 记录全部调用的 2D 绘制上下文替身：在没有真实 Canvas 的环境（Node、happy-dom）中，
 * 让躯体、管线与技能的绘制代码照常运行，并可断言画了什么、画在哪一层。
 */
export interface RecordedCall {
  readonly method: string;
  readonly args: ReadonlyArray<unknown>;
}

export interface RecordingContext2D {
  readonly ctx: CanvasRenderingContext2D;
  readonly calls: RecordedCall[];
  /** 被设置过的属性（fillStyle、globalCompositeOperation 等）的最新值 */
  readonly props: Map<string, unknown>;
  reset(): void;
}

/** 与 CanvasRenderingContext2D.setTransform 同序 */
export type Matrix = readonly [a: number, b: number, c: number, d: number, e: number, f: number];
export const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

export const times = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];

export function inverse(m: Matrix): Matrix {
  const det = m[0] * m[3] - m[1] * m[2];
  if (det === 0) return IDENTITY;
  return [m[3] / det, -m[1] / det, -m[2] / det, m[0] / det, (m[2] * m[5] - m[3] * m[4]) / det, (m[1] * m[4] - m[0] * m[5]) / det];
}

/** 这一笔挪动了坐标系的话，挪动以后的样子；不是挪动坐标系的是 null */
export function moved(m: Matrix, method: string, args: ReadonlyArray<unknown>): Matrix | null {
  const n = (i: number): number => Number(args[i] ?? 0);
  switch (method) {
    case 'transform':
      return times(m, [n(0), n(1), n(2), n(3), n(4), n(5)]);
    case 'translate':
      return times(m, [1, 0, 0, 1, n(0), n(1)]);
    case 'scale':
      return times(m, [n(0), 0, 0, n(1), 0, 0]);
    case 'rotate':
      return times(m, [Math.cos(n(0)), Math.sin(n(0)), -Math.sin(n(0)), Math.cos(n(0)), 0, 0]);
    default:
      return null;
  }
}

const GETTER_DEFAULTS: Readonly<Record<string, unknown>> = {
  globalAlpha: 1,
  globalCompositeOperation: 'source-over',
  lineWidth: 1,
  fillStyle: '#000000',
  strokeStyle: '#000000',
  imageSmoothingEnabled: true,
  font: '10px sans-serif',
  textAlign: 'start',
  textBaseline: 'alphabetic',
};

export function createRecordingContext2D(canvas?: unknown): RecordingContext2D {
  const calls: RecordedCall[] = [];
  const props = new Map<string, unknown>();
  const target: Record<string, unknown> = {};
  // 像素画要先问画布此刻的坐标系，再凑整到像素格：这里也照实回答
  let matrix = IDENTITY;
  // 属性也一样：restore 以后问到的是 save 那会儿的（globalAlpha *= 0.5 这种写法要先问再设）
  let live = new Map<string, unknown>();
  const stack: { readonly matrix: Matrix; readonly live: Map<string, unknown> }[] = [];
  const track = (method: string, args: ReadonlyArray<unknown>): void => {
    if (method === 'save') stack.push({ matrix, live: new Map(live) });
    else if (method === 'restore') ({ matrix, live } = stack.pop() ?? { matrix, live });
    else if (method === 'resetTransform') matrix = IDENTITY;
    else if (method === 'setTransform') matrix = args.slice(0, 6).map(Number) as unknown as Matrix;
    else matrix = moved(matrix, method, args) ?? matrix;
  };
  const ctx = new Proxy(target, {
    get(_t, key) {
      if (typeof key !== 'string') return undefined;
      if (key === 'canvas') return canvas;
      if (live.has(key)) return live.get(key);
      if (key in GETTER_DEFAULTS) return GETTER_DEFAULTS[key];
      if (key === 'measureText') {
        return (text: string) => {
          calls.push({ method: key, args: [text] });
          return { width: text.length * 8, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 };
        };
      }
      if (key === 'getTransform') {
        return () => {
          const [a, b, c, d, e, f] = matrix;
          return { a, b, c, d, e, f };
        };
      }
      if (key === 'createLinearGradient' || key === 'createRadialGradient' || key === 'createConicGradient' || key === 'createPattern') {
        return (...args: unknown[]) => {
          calls.push({ method: key, args });
          return { addColorStop: () => undefined };
        };
      }
      if (key === 'getImageData' || key === 'createImageData') {
        return (...args: unknown[]) => {
          calls.push({ method: key, args });
          const w = Number(args[key === 'getImageData' ? 2 : 0] ?? 1);
          const h = Number(args[key === 'getImageData' ? 3 : 1] ?? 1);
          return { width: w, height: h, data: new Uint8ClampedArray(Math.max(0, w * h * 4)) };
        };
      }
      return (...args: unknown[]) => {
        calls.push({ method: key, args });
        track(key, args);
        return undefined;
      };
    },
    set(_t, key, value) {
      if (typeof key === 'string') {
        props.set(key, value);
        live.set(key, value);
        calls.push({ method: `set:${key}`, args: [value] });
      }
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  return {
    ctx,
    calls,
    props,
    reset() {
      calls.length = 0;
      props.clear();
      live.clear();
      matrix = IDENTITY;
      stack.length = 0;
    },
  };
}
