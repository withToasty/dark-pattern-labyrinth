import { useEffect, useRef } from 'react';
import type { Engine } from '../audio/engine';

interface Props {
  engine: Engine | null;
  line1: string;
  line2: string;
  flash: string;
  rec: boolean;
  beatPos: string;
}

/** Retro LCD with a live oscilloscope of the master output. */
export function Lcd({ engine, line1, line2, flash, rec, beatPos }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = canvas.current;
    if (!cv) return;
    const g = cv.getContext('2d')!;
    let raf = 0;
    const data = new Uint8Array(1024);
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = cv.clientWidth * dpr;
      const h = cv.clientHeight * dpr;
      if (cv.width !== w || cv.height !== h) {
        cv.width = w;
        cv.height = h;
      }
      g.clearRect(0, 0, w, h);
      g.fillStyle = 'rgba(30,40,20,0.12)';
      for (let x = 0; x < w; x += 4 * dpr) g.fillRect(x, 0, 1, h);
      g.strokeStyle = '#1d2614';
      g.lineWidth = 2 * dpr;
      g.beginPath();
      if (engine) {
        engine.analyser.getByteTimeDomainData(data);
        // trigger on a rising zero crossing for a stable picture
        let start = 0;
        for (let i = 1; i < 512; i++) if (data[i - 1] < 128 && data[i] >= 128) {
          start = i;
          break;
        }
        const n = 480;
        for (let i = 0; i < n; i++) {
          const v = (data[start + i] - 128) / 128;
          const x = (i / (n - 1)) * w;
          const y = h / 2 - v * h * 0.45;
          if (i) g.lineTo(x, y);
          else g.moveTo(x, y);
        }
      } else {
        g.moveTo(0, h / 2);
        g.lineTo(w, h / 2);
      }
      g.stroke();
    };
    draw();
    return () => cancelAnimationFrame(raf);
  }, [engine]);
  return (
    <div className="lcd">
      <div className="lcd-glass">
        <div className="lcd-top">
          <span className="lcd-l1">{flash || line1}</span>
          <span className={`lcd-rec${rec ? ' on' : ''}`}>● REC</span>
        </div>
        <canvas ref={canvas} className="lcd-scope" />
        <div className="lcd-bottom">
          <span>{line2}</span>
          <span className="lcd-pos">{beatPos}</span>
        </div>
      </div>
    </div>
  );
}
