import type { JSX } from 'react';
import { useEffect, useRef, useState } from 'react';

/** 播放中视频（蓝图 4.3 activeMediaPlaying、video 回避区）：画布流作为视频源，零网络请求 */
export function VideoBox(): JSX.Element {
  const video = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    const v = video.current;
    if (!v) return;
    const canvas = document.createElement('canvas');
    canvas.width = 320;
    canvas.height = 180;
    const ctx = canvas.getContext('2d');
    if (!ctx || typeof canvas.captureStream !== 'function') return;
    let raf = 0;
    let t = 0;
    const paint = (): void => {
      raf = requestAnimationFrame(paint);
      t++;
      ctx.fillStyle = `hsl(${String(t % 360)} 60% 45%)`;
      ctx.fillRect(0, 0, 320, 180);
      ctx.fillStyle = '#fff';
      ctx.fillRect((t * 3) % 320, 80, 20, 20);
    };
    paint();
    v.srcObject = canvas.captureStream(30);
    return () => {
      cancelAnimationFrame(raf);
      v.srcObject = null;
    };
  }, []);
  return (
    <section id="pg-video" className="pg-section">
      <h2>播放中的视频</h2>
      <video ref={video} id="pg-video-el" className="pg-video" playsInline onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} />
      {/* 按钮文字跟随浏览器的媒体播放状态（WebKit 可能自行开始播放画布流视频），不属于宿主 DOM 的静态结构：零残留比对时跳过。
          播放状态本身不是 DOM 属性，快照原本也看不到它；视频元素仍在比对范围内 */}
      <div className="row" data-studio-volatile="">
        <button type="button" id="pg-video-toggle" onClick={() => void (playing ? video.current?.pause() : video.current?.play())}>
          {playing ? '暂停' : '播放'}
        </button>
      </div>
    </section>
  );
}
