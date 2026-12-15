import type { JSX } from 'react';
import { useEffect, useRef } from 'react';
import type { DebugFlags } from './ControlPanel.js';
import type { StudioRuntime } from './runtime.js';

const LAYER_COLORS = { fxUnder: '#8a5cf6', body: '#1f9d55', fxOver: '#e5484d' } as const;

/** 调试叠加层：在一张不接收指针、被感知忽略的画布上画出快照与分层画布的包围盒（蓝图 9.2 第 1、2 条） */
export function DebugOverlay({ runtime, flags }: { readonly runtime: StudioRuntime; readonly flags: DebugFlags }): JSX.Element {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    let raf = 0;
    const draw = (): void => {
      raf = requestAnimationFrame(draw);
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = window.innerWidth;
      const h = window.innerHeight;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      if (!flags.platforms && !flags.avoidZones && !flags.surfaces) return;
      const snap = runtime.snapshot();
      ctx.lineWidth = 1;
      if (snap && flags.platforms) {
        for (const p of snap.platforms) {
          ctx.strokeStyle = 'rgba(31, 111, 235, 0.55)';
          ctx.strokeRect(p.rect.x + 0.5, p.rect.y + 0.5, p.rect.width, p.rect.height);
          ctx.strokeStyle = '#1f6feb';
          ctx.lineWidth = 3;
          for (const [a, b] of p.walkableSegments) {
            ctx.beginPath();
            ctx.moveTo(a, p.rect.y);
            ctx.lineTo(b, p.rect.y);
            ctx.stroke();
          }
          ctx.lineWidth = 1;
          ctx.fillStyle = '#1f6feb';
          ctx.font = '10px system-ui';
          ctx.fillText(p.material, p.rect.x + 2, p.rect.y + 11);
        }
      }
      if (snap && flags.avoidZones) {
        for (const z of snap.avoidZones) {
          ctx.fillStyle = z.reason === 'sensitiveInput' ? 'rgba(229, 72, 77, 0.25)' : 'rgba(245, 159, 0, 0.2)';
          ctx.fillRect(z.rect.x, z.rect.y, z.rect.width, z.rect.height);
        }
      }
      if (flags.surfaces) {
        for (const s of runtime.surfaces()) {
          ctx.strokeStyle = LAYER_COLORS[s.layer];
          ctx.setLineDash(s.layer === 'body' ? [] : [4, 3]);
          ctx.strokeRect(s.rect.x + 0.5, s.rect.y + 0.5, s.rect.width, s.rect.height);
          ctx.setLineDash([]);
        }
      }
    };
    draw();
    return () => cancelAnimationFrame(raf);
  }, [runtime, flags]);
  return <canvas ref={ref} className="studio-overlay" data-pawge-ignore="" aria-hidden="true" />;
}
