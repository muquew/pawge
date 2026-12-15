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
  const ctx = new Proxy(target, {
    get(_t, key) {
      if (typeof key !== 'string') return undefined;
      if (key === 'canvas') return canvas;
      if (props.has(key)) return props.get(key);
      if (key in GETTER_DEFAULTS) return GETTER_DEFAULTS[key];
      if (key === 'measureText') {
        return (text: string) => {
          calls.push({ method: key, args: [text] });
          return { width: text.length * 8, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 };
        };
      }
      if (key === 'getTransform') return () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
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
        return undefined;
      };
    },
    set(_t, key, value) {
      if (typeof key === 'string') {
        props.set(key, value);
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
    },
  };
}
